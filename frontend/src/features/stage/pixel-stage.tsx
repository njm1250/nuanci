"use client";

import { ThinkCloud } from "./think-cloud";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { Expression, Motion } from "@/features/scene/types";
import { CAST, HEROES } from "./cast";
import { DecorPieces, decorAt } from "./decor";
import { StaticBatch } from "./static-batch";
import { Figure, headTop } from "./figure";
import { UploadDesk, type UploadPhase } from "./upload-desk";
import { plateFailed, sprite, SpriteDecor, SpriteFigure, SpritePlate, spriteLoadsPending, usePlate, useSpritesOn } from "./sprite-figure";
import { useReactionLightOn } from "./stage-light";
import { C, shade, warmTone } from "./palette";
import { REACTION_SYMBOLS } from "./reactions";
import { SETS } from "./sets";
import { smoothStage, stagePixel } from "./stage-px";
import type { PropId, StageSpec } from "./types";

const EDGE = 8;
const BUBBLE_MAX = 208;
// 생각 풍선이 옆 풍선이 비운 자리를 빌려 넓힐 때의 최대 너비. 생각 풍선 클래스의 max-w-[14rem]과 같다
const THINK_MAX = 224;
// 도트 인물과 함께 쓸 세트 외곽선 색. 인물 외곽선(진갈색)보다 한 단계 밝게 둬서 인물이 앞에 서 보이게 한다
const SET_OUTLINE = "#3a2118";

// 말풍선 아래 꼬리 자리. 말풍선 클래스의 bottom-[9px]와 같다
const BUBBLE_GAP = 9;

type Who = "me" | "partner";
type Slot = { wrap: HTMLDivElement | null; bubble: HTMLDivElement | null };

function Rig() {
  const get = useThree((s) => s.get);
  const size = useThree((s) => s.size);
  useEffect(() => {
    const camera = get().camera;
    camera.zoom = Math.min(size.width / 5.6, size.height / 3.85);
    camera.lookAt(0, 1.35, 0);
    camera.updateProjectionMatrix();
  }, [get, size]);
  return null;
}

// 무대를 한 장 그려 그림 주소로 넘긴다. 그리고 바로 읽어서 그리기 버퍼를 남겨 두지 않아도 된다.
// 카메라 줌과 인물 자세가 자리 잡도록 잠깐 기다렸다가 한 번만 찍는다
function Snapshot({ onSnapshot, broken }: { onSnapshot: (url: string, keep: boolean) => void; broken: () => boolean }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const callback = useRef(onSnapshot);
  const brokenRef = useRef(broken);
  useEffect(() => {
    callback.current = onSnapshot;
    brokenRef.current = broken;
  });
  // 도트 그림(배경·인물 시트)을 다 받고 화면에 한 번 그려진 뒤에 찍는다. 받는 동안 찍으면 3D 대체 그림이 썸네일로 남는다.
  // 받을 것이 없으면 250ms 뒤, 오래 걸려도 6초 뒤에는 찍는다
  useEffect(() => {
    const start = performance.now();
    let idle = 0;
    const t = window.setInterval(() => {
      const waited = performance.now() - start;
      idle = spriteLoadsPending() === 0 ? idle + 1 : 0;
      if ((waited >= 250 && idle >= 3) || waited > 6000) {
        window.clearInterval(t);
        gl.render(scene, camera);
        // 배경을 받다 실패했거나, 배경이 무대에 올라오기 전이거나, 다 받기 전에 시간이 다 됐으면 이번 그림은 기기에 남기지 않는다.
        // 배경 자리가 빈 채 찍힌 썸네일이 기기에 남아 그림 버전을 올린 뒤에도 계속 보였다(12/11)
        const keep = waited <= 6000 && !brokenRef.current();
        callback.current(gl.domElement.toDataURL("image/png"), keep);
      }
    }, 100);
    return () => window.clearInterval(t);
  }, [gl, scene, camera]);
  return null;
}

// 무대 너비와 상관없이 가로 200픽셀 안팎으로 그리도록 해상도 배율을 정한다.
// 화면의 실제 픽셀 수를 정수로 나눈 만큼만 그려서, 무대 한 칸이 늘 같은 개수의 화면 픽셀로 커진다.
// 200으로 딱 맞추면 7.8배처럼 배율이 소수가 되어 칸마다 굵기가 달라지고, 큰 화면에서 도트가 지저분하게 깨져 보인다.
// Canvas의 dpr 속성으로 넘겨야 다시 그릴 때마다 기본값으로 돌아가 픽셀 크기가 바뀌는 일이 없다
function usePixelDpr() {
  const box = useRef<HTMLDivElement>(null);
  const [dpr, setDpr] = useState(0.5);
  const [smooth, setSmooth] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      if (width <= 0) return;
      const device = window.devicePixelRatio || 1;
      setDpr(1 / stagePixel(width, device));
      setSmooth(smoothStage(width, device));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { box, dpr, smooth };
}

// 말풍선 너비를 ResizeObserver로 기억해 둔다. 매 프레임 offsetWidth를 읽으면 그때마다 브라우저가 레이아웃을 다시 계산해서 무대가 무거워진다
function useBubbleWidths() {
  const [tracker] = useState(() => {
    const widths = new WeakMap<Element, number>();
    const heights = new WeakMap<Element, number>();
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver((entries) => {
            for (const e of entries) {
              widths.set(e.target, e.borderBoxSize?.[0]?.inlineSize ?? (e.target as HTMLElement).offsetWidth);
              heights.set(e.target, e.borderBoxSize?.[0]?.blockSize ?? (e.target as HTMLElement).offsetHeight);
            }
          });
    return { widths, heights, observer };
  });
  useEffect(() => () => tracker.observer?.disconnect(), [tracker]);
  return tracker;
}

// 같은 값을 다시 쓰지 않아서, 무대가 멈춰 있을 때는 말풍선 스타일을 건드리지 않는다
function setStyle(el: HTMLElement, name: string, value: string | null) {
  if (value === null) {
    if (!el.style.getPropertyValue(name)) return false;
    el.style.removeProperty(name);
    return true;
  }
  if (el.style.getPropertyValue(name) === value) return false;
  el.style.setProperty(name, value);
  return true;
}

// 머리 위 3D 좌표를 화면 좌표로 옮기고, 말풍선은 화면 안에 들어오게 밀되 꼬리는 머리를 가리키게 한다.
// 두 사람 말풍선이 함께 떠 있으면 두 머리 사이 중간에서 나눠 각자 자기 쪽 안에서만 펼쳐지게 한다.
// scale은 말풍선을 키운 배율. 말풍선 안쪽 치수(너비·높이·left)는 키우기 전 값이라, 화면 거리를 배율로 나눠서 맞춘다
function Anchors({
  targets,
  slots,
  widths,
  heights,
  observer,
  scale,
  head,
  freezeHead,
}: {
  targets: Record<Who, THREE.Vector3>;
  slots: React.RefObject<Record<Who, Slot>>;
  widths: WeakMap<Element, number>;
  heights: WeakMap<Element, number>;
  observer: ResizeObserver | null;
  scale: number;
  // 상대 머리 위 기준점을 이 칸의 CSS 변수(--head-x, --head-y)로 적는다. 클로즈업이 이 점을 가운데로 당긴다.
  // 클로즈업 중에는 그대로 둔다(동작 칸마다 머리 자리가 1~2칸 움직여 화면 전체가 떨렸다)
  head?: React.RefObject<HTMLDivElement | null>;
  freezeHead?: boolean;
}) {
  const v = useRef(new THREE.Vector3());
  // 지금 너비를 재고 있는 말풍선. 말풍선이 바뀌면 예전 것은 그만 잰다
  const watched = useRef<Record<Who, Element | null>>({ me: null, partner: null });
  // 클로즈업이 시작될 때의 상대 머리 기준점. 클로즈업 중에는 이 점을 축으로 화면이 2배라, 말풍선은 그 안에서 보이는 칸에 맞춘다
  const headAt = useRef({ x: 0, y: 0 });
  useFrame((state) => {
    const { width, height } = state.size;
    const xs = { me: 0, partner: 0 };
    const ys = { me: 0, partner: 0 };
    for (const who of ["me", "partner"] as const) {
      const p = v.current.copy(targets[who]).project(state.camera);
      xs[who] = (p.x * 0.5 + 0.5) * width;
      ys[who] = (-p.y * 0.5 + 0.5) * height;
      const wrap = slots.current[who].wrap;
      if (wrap) setStyle(wrap, "transform", `translate(${xs[who]}px, ${ys[who]}px)`);
      // 클로즈업에는 상대만 담긴다. 내 말풍선은 화면 밖 엉뚱한 곳에 걸리지 않게 숨긴다
      if (wrap && who === "me") setStyle(wrap, "visibility", freezeHead ? "hidden" : null);
    }
    if (!freezeHead) headAt.current = { x: Math.round(xs.partner), y: Math.round(ys.partner) };
    if (head?.current && !freezeHead) {
      head.current.style.setProperty("--head-x", `${headAt.current.x}px`);
      head.current.style.setProperty("--head-y", `${headAt.current.y}px`);
    }
    // 컷신이면 화면이 상대 머리를 축으로 3배다. 말풍선은 1/3 크기로 그려(화면에서는 원래 크기) 보이는 칸(머리 기준 가로 ±1/6) 안에 둔다
    const zoom = freezeHead ? CLOSE_UP_ZOOM : 1;
    const k = scale / zoom;
    const E = EDGE / zoom;
    const win = freezeHead
      ? { x0: headAt.current.x - width / (2 * zoom), x1: headAt.current.x + width / (2 * zoom), y0: headAt.current.y - (CLOSE_UP_Y * height - SHOT_BAR_H * scale) / zoom }
      : { x0: 0, x1: width, y0: 0 };
    const both = !freezeHead && Boolean(slots.current.me.bubble && slots.current.partner.bubble);
    const mid = (xs.me + xs.partner) / 2;
    // 두 풍선이 함께 뜨면 한쪽은 자기 절반 안에 먼저 두고, 다른 쪽(속마음 생각 풍선, 아니면 상대)은 먼저 둔 풍선이 실제로 차지한 곳 바로 옆까지 넓힌다.
    // 절반으로만 나누면 짧은 "Cheer up!" 옆의 긴 속마음이 좁은 칸에서 네 줄로 늘어나 무대 위로 넘치고, 아래로 밀려 상대 얼굴을 가렸다
    const thinks = (who: Who) => slots.current[who].bubble?.dataset.think === "1";
    const order: Who[] = thinks("me") && !thinks("partner") ? ["partner", "me"] : ["me", "partner"];
    let placed: { who: Who; left: number; right: number } | null = null;
    for (const who of order) {
      const bubble = slots.current[who].bubble;
      if (watched.current[who] !== bubble) {
        if (watched.current[who]) observer?.unobserve(watched.current[who]);
        if (bubble) observer?.observe(bubble);
        watched.current[who] = bubble;
      }
      if (!bubble) continue;
      const borrow = both && placed !== null;
      const [from, to] = !both
        ? [win.x0 + E, win.x1 - E]
        : borrow
          ? who === "me"
            ? [EDGE, Math.max(mid, placed!.left) - EDGE / 2]
            : [Math.min(mid, placed!.right) + EDGE / 2, width - EDGE]
          : who === "me"
            ? [EDGE, mid - EDGE / 2]
            : [mid + EDGE / 2, width - EDGE];
      const cap = borrow && thinks(who) ? THINK_MAX : BUBBLE_MAX;
      const maxW = both || freezeHead ? `${Math.max(96, Math.floor(Math.min((to - from) / k, cap)))}px` : null;
      const maxChanged = setStyle(bubble, "max-width", maxW);
      // max-width가 방금 바뀌었거나 처음 뜬 말풍선은 캐시 대신 현재 너비를 직접 잰다
      const w = maxChanged ? bubble.offsetWidth : (widths.get(bubble) ?? bubble.offsetWidth);
      const x = xs[who];
      // 왼쪽·오른쪽 무대 벽은 절대 넘지 않게 바깥 경계를 마지막으로 한 번 더 잠근다
      const hardMin = (win.x0 + E - x) / k;
      const hardMax = (win.x1 - E - x) / k - w;
      const inner = Math.min(Math.max(-w / 2, (from - x) / k), (to - x) / k - w);
      const left = Math.max(hardMin, Math.min(inner, hardMax));
      setStyle(bubble, "left", `${left}px`);
      placed = { who, left: x + left * k, right: x + (left + w) * k };
      // 키 큰 캐릭터 위로 두 줄짜리 말풍선이 뜨면 무대 위로 잘리지 않게 아래로 내려 머리와 살짝 겹치게 둔다.
      // 이때 꼬리는 머리를 가리킬 자리가 없어 풍선 글자 위에 겹쳐 보이므로 숨긴다
      const h = maxChanged ? bubble.offsetHeight : (heights.get(bubble) ?? bubble.offsetHeight);
      const top = ys[who] - (BUBBLE_GAP + h) * k;
      const pushed = top < win.y0 + E / 2;
      setStyle(bubble, "bottom", pushed ? `${BUBBLE_GAP - (win.y0 + E / 2 - top) / k}px` : null);
      slots.current[who].wrap?.querySelectorAll<HTMLElement>("[data-tail]").forEach((t) => setStyle(t, "visibility", pushed ? "hidden" : null));
    }
  });
  return null;
}

// 반응 컷신: 상대 머리 위 기준점(--head-x, --head-y)을 축으로 정확히 3배 키운 뒤(도트가 번지지 않는 정수 배율), 그 점을 무대 가로 가운데·세로 20% 자리로 옮긴다.
// 3배면 상대가 가슴 위만 화면에 차는 가슴샷이 된다. 휴대폰은 무대 아래쪽을 글 칸이 덮어서 얼굴을 위쪽에 둔다
const CLOSE_UP_ZOOM = 3;
const CLOSE_UP_Y = 0.2;
const CLOSE_UP: React.CSSProperties = {
  transformOrigin: "var(--head-x, 70%) var(--head-y, 40%)",
  transform: `translate(calc(50% - var(--head-x, 70%)), calc(${CLOSE_UP_Y * 100}% - var(--head-y, 40%))) scale(${CLOSE_UP_ZOOM})`,
};
// 컷신 배경(집중선). 그 말이 어떻게 닿았는지에 따라 색만 바꾼다: 다르게 들림은 밤 남색, 애매함은 회청색, 통함은 핑크
const SHOT_PALETTE = {
  bad: { bg: "#0b1a44", line: "#24397c" },
  meh: { bg: "#34446c", line: "#4b5d8f" },
  good: { bg: "#fd91cc", line: "#ffc6e5" },
  angry: { bg: "#7a1630", line: "#a8284a" },
} as const;
// 집중선: 얼굴(세로 44% 자리)에서 바깥으로 뻗는 쐐기들. 얼굴 둘레는 비워 둔다. 각도·굵기를 고정 표로 흩어 매번 같은 그림이 나온다
const RAYS = Array.from({ length: 40 }, (_, i) => {
  const a = (i / 40) * Math.PI * 2 + ((i * 37) % 7) * 0.012;
  const w = 0.012 + ((i * 53) % 5) * 0.006;
  const r0 = 105 + ((i * 29) % 4) * 14;
  const cx = 200, cy = 140, R = 520;
  const p = (ang: number, r: number) => `${Math.round(cx + Math.cos(ang) * r)},${Math.round(cy + Math.sin(ang) * r * 0.82)}`;
  return `${p(a, r0)} ${p(a - w, R)} ${p(a + w, R)}`;
});
function ShotBackdrop({ mood }: { mood: keyof typeof SHOT_PALETTE }) {
  const c = SHOT_PALETTE[mood];
  return (
    <svg aria-hidden className="absolute inset-0 size-full" viewBox="0 0 400 320" preserveAspectRatio="xMidYMid slice" shapeRendering="crispEdges">
      <rect width="400" height="320" fill={c.bg} />
      {RAYS.map((pts, i) => (
        <polygon key={i} points={pts} fill={c.line} />
      ))}
    </svg>
  );
}

// 그늘선(縦線): 낙담·민망할 때 이마 위로 내려오는 세로줄. 도트 1칸 굵기, 길이를 들쭉날쭉하게
const GLOOM = [10, 14, 8, 16, 12, 9];
function GloomLines() {
  return (
    <svg aria-hidden width="24" height="16" viewBox="0 0 24 16" shapeRendering="crispEdges">
      {GLOOM.map((h, i) => (
        <rect key={i} x={1 + i * 4} y={0} width={1} height={h} fill="#3b4a7a" />
      ))}
    </svg>
  );
}

// 컷신 띠의 순서: 켜지면 닫혀 있던 띠가 열리며 컷신이 보인다(on). 꺼지면 컷신 위로 띠가 닫혔다가(shut) 무대로 바뀌며 다시 열린다(reveal)
// 컷신 위아래 띠 높이(무대 도트 칸). 말풍선은 위 띠 아래까지만 올라간다
const SHOT_BAR_H = 14;
type ShotPhase = "off" | "on" | "shut" | "reveal";
const SHOT_BAR: Record<ShotPhase, string> = { off: "", on: "animate-shot-open", shut: "animate-shot-shut", reveal: "animate-shot-reveal" };
function useShot(closeUp: StageState["closeUp"]) {
  const on = Boolean(closeUp);
  const [phase, setPhase] = useState<ShotPhase>("off");
  const [was, setWas] = useState(on);
  // 띠가 닫히는 동안(shut)에도 방금 컷신을 그대로 보여 주려고 마지막 컷신 내용을 붙잡아 둔다
  const [kept, setKept] = useState(closeUp);
  if (closeUp && (kept?.line !== closeUp.line || kept?.mood !== closeUp.mood || kept?.name !== closeUp.name)) setKept(closeUp);
  if (on !== was) {
    setWas(on);
    setPhase(on ? "on" : "shut");
  }
  useEffect(() => {
    if (phase !== "shut" && phase !== "reveal") return;
    const t = window.setTimeout(() => setPhase(phase === "shut" ? "reveal" : "off"), phase === "shut" ? 120 : 160);
    return () => clearTimeout(t);
  }, [phase]);
  return { phase, shot: phase === "on" || phase === "shut" ? kept : undefined };
}

// 컷인 칸의 크기. 무대 너비에 대한 비율과 가로세로 비율(5:4). 화면의 테두리 칸(HTML)과 그리는 칸(WebGL)이 같은 값을 쓴다
const CUT_W = 0.3;
const CUT_EDGE = 8;
// 컷인 카메라가 담는 세계 크기(가로 절반). 얼굴과 어깨 위가 들어온다
const CUT_HALF = 0.62;
// 컷인에는 상대만 그린다. 상대와 조명을 이 레이어에도 올리고, 컷인 카메라는 이 레이어만 본다
const CUT_LAYER = 1;
// 컷인 바탕. 만화 컷처럼 단색으로 깔아 잘린 소품 조각이 섞이지 않게 한다
const CUT_BG = new THREE.Color("#ffe48a");
// 이보다 좁은 무대(작은 폰)에서는 컷인이 무대를 너무 가려서 띄우지 않는다
export const CUT_MIN_WIDTH = 380;

// 반응 순간 상대 얼굴을 무대 구석의 작은 칸에 한 번 더 그린다(만화·격투 게임의 컷인). 본 무대는 당기지 않고 그대로 둔다.
// 같은 장면을 두 번째 카메라로 한 번 더 그려서 WebGL 컨텍스트를 하나만 쓴다. 우선순위를 주면 기본 그리기를 이 함수가 맡는다
// low면 칸을 오른쪽 아래(바닥 쪽)에 둔다. 말풍선을 키운 넓은 무대에서는 상대 말풍선이 위쪽을 채워서 오른쪽 위에 두면 얼굴이 가린다
function CutIn({ target, on, low }: { target: THREE.Vector3; on: boolean; low: boolean }) {
  const cam = useMemo(() => {
    const c = new THREE.OrthographicCamera(-CUT_HALF, CUT_HALF, CUT_HALF * 0.8, -CUT_HALF * 0.8, 0.1, 50);
    c.layers.set(CUT_LAYER);
    return c;
  }, []);
  const clearColor = useMemo(() => new THREE.Color(), []);
  useFrame(({ gl, scene, camera, size }) => {
    gl.setScissorTest(false);
    gl.setViewport(0, 0, size.width, size.height);
    gl.render(scene, camera);
    if (!on || size.width < CUT_MIN_WIDTH) return;
    // 표정·소품이 바뀌면 상대 아래 물체도 바뀌어서, 띄울 때마다 상대와 조명을 컷인 레이어에 올린다
    scene.getObjectByName("cut-partner")?.traverse((o) => o.layers.enable(CUT_LAYER));
    scene.traverse((o) => (o as THREE.Light).isLight && o.layers.enable(CUT_LAYER));
    const w = Math.round(size.width * CUT_W);
    const h = Math.round(w * 0.8);
    // WebGL 좌표는 왼쪽 아래가 원점이다. 칸은 상대가 서 있는 오른쪽 위에 둔다
    const x = size.width - w - CUT_EDGE;
    const y = low ? CUT_EDGE : size.height - h - CUT_EDGE;
    cam.position.set(target.x, target.y - 0.32, 10);
    cam.lookAt(target.x, target.y - 0.32, 0);
    cam.updateProjectionMatrix();
    const clear = gl.autoClear;
    gl.autoClear = false;
    gl.setScissorTest(true);
    gl.setScissor(x, y, w, h);
    gl.setViewport(x, y, w, h);
    gl.getClearColor(clearColor);
    const alpha = gl.getClearAlpha();
    gl.setClearColor(CUT_BG, 1);
    gl.clear();
    gl.render(scene, cam);
    gl.setClearColor(clearColor, alpha);
    gl.setScissorTest(false);
    gl.setViewport(0, 0, size.width, size.height);
    gl.autoClear = clear;
  }, 1);
  return null;
}

// 움직이는 동안 초당 30번만 다시 그린다. 가로 200픽셀짜리 픽셀 무대라 60번은 필요 없고, 그만큼 메인 스레드가 쉰다
const FPS = 30;

function Ticker() {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const id = window.setInterval(() => invalidate(), 1000 / FPS);
    return () => clearInterval(id);
  }, [invalidate]);
  return null;
}

function TypingDots() {
  return (
    <span role="img" className="flex h-[1.4em] items-center gap-1 px-1" aria-label="내 차례">
      {[0, 1, 2].map((i) => (
        <span key={i} className="size-1.5 animate-typing bg-current" style={{ animationDelay: `${i * 160}ms` }} />
      ))}
    </span>
  );
}

// 벽과 바닥. 실내는 벽 아래에 걸레받이를 두르고, 바닥 앞면 맨 윗줄을 밝게 해서 벽과 바닥이 만나는 곳에 깊이가 생기게 한다
function Backdrop({ wall, floor = C.floor, indoor }: { wall: string; floor?: string; indoor: boolean }) {
  return (
    <>
      <mesh position={[0, 1.5, -1.2]}>
        <planeGeometry args={[30, 6]} />
        <meshBasicMaterial color={wall} />
      </mesh>
      {indoor && (
        <mesh position={[0, 0.05, -1.195]}>
          <planeGeometry args={[30, 0.1]} />
          <meshBasicMaterial color={shade(wall, -0.16)} />
        </mesh>
      )}
      <mesh position={[0, -0.02, 1.205]}>
        <planeGeometry args={[30, 0.04]} />
        <meshBasicMaterial color={shade(floor, 0.12)} />
      </mesh>
      <mesh position={[0, -1.5, 0]}>
        <boxGeometry args={[30, 3, 2.4]} />
        <meshBasicMaterial color={floor} />
      </mesh>
    </>
  );
}

export type StageState = {
  upload?: UploadPhase;
  meMotion?: Motion;
  meKey?: number;
  meProp?: PropId;
  partnerProp?: PropId;
  partnerMotion: Motion;
  partnerKey: number;
  talkKey: number;
  reaction: Expression | null;
  meLine?: string;
  // 대사 대신 주인공 말풍선에 잠깐 띄우는 그림과 글. meNoteKey가 바뀔 때마다 새로 뜬다
  meNote?: React.ReactNode;
  meNoteKey?: string;
  partnerLine?: string;
  // 고른 말을 들은 뒤 상대가 하는 반응. 있으면 반응 기호 대신 말풍선으로 띄운다.
  // 반응은 한국어 속마음이라 생각 풍선으로 그린다. 입으로 하는 말(영어)은 말풍선, 머릿속 말(한국어)은 생각 풍선이다
  partnerSays?: string;
  meTurn?: boolean;
  // 내가 고를 차례에 내 머리 위 생각 풍선에 띄우는 속마음(하고 싶은 말). 없으면 점 세 개로 차례만 알린다
  meThink?: string;
  // 보기 위에 마우스를 올리거나 키보드로 짚었을 때, 그 말을 속마음 아래에 미리 얹어 본다. 오른쪽 보기가 곧 내 캐릭터가 할 말이라는 걸 무대에서 바로 보여 준다
  meTry?: string;
  // 켜면 무대 구석 작은 칸에 상대 얼굴을 크게 한 번 더 보여 준다(컷인)
  cutIn?: boolean;
  // 반응 컷신. 주면 배경·주인공을 걷어 내고 상대만 3배 크기 가슴샷으로, 집중선 배경 위에 보여 준다.
  // mood는 그 말이 어떻게 닿았는지(배경 색)
  closeUp?: { line: string; name: string; mood: "good" | "meh" | "bad" | "angry" };
  // 머무는 반응: 상대 이마에 그늘선(縦線)을 내린다. dim이면 무대를 살짝 어둡게 한다(슬픔·졸림)
  gloom?: boolean;
  dim?: boolean;
  // 상대가 지금 반응하는 중인지. reaction은 말을 고르는 순간부터 차 있어서, 반응 조명은 이 값이 켜진 뒤에만 준다
  reacting?: boolean;
  // 주인공이 상대 반응을 받는 표정(기쁨·민망). 없으면 무표정
  meReaction?: Expression | null;
  // 고른 말을 들은 상대가 입 밖으로 하는 영어 한마디(겉말). 반응 기호와 속마음보다 먼저 말풍선으로 띄운다
  partnerSpeaks?: string;
};

// 상대가 입 밖으로 하는 반응(겉말)의 목소리 크기. 놀람·화남은 크게 떨리고, 울음·졸림은 작게 말한다(동물의 숲 말풍선처럼 감정이 글자에 드러나게)
const LOUD: ReadonlySet<string> = new Set(["shocked", "angry", "dizzy"]);
const SOFT: ReadonlySet<string> = new Set(["crying", "sleepy"]);
function SpeakText({ text, mood }: { text: string; mood: Expression | null }) {
  if (mood && LOUD.has(mood)) return <span className="inline-block origin-bottom-left animate-shout text-body font-bold">{text}</span>;
  if (mood && SOFT.has(mood)) return <span className="text-meta text-ink-muted">{text}</span>;
  return <>{text}</>;
}

// 메시지 장면(chat)에서 내 말풍선 색. 한국 메신저의 내 말풍선처럼 노랗게 칠한다
const CHAT_ME = "#ffe14d";

// 하늘이 벽 자리에 오는 바깥 세트. 걸레받이를 그리지 않는다
const OUTDOOR: ReadonlySet<string> = new Set(["park", "street", "market"]);

// 대사 길이에 맞춘 말하는 시간(초). 짧은 한마디는 금방 끝나고 긴 문장은 입을 더 오래 움직인다
const talkSeconds = (line: string | undefined) => Math.min(2.6, Math.max(0.7, 0.5 + (line?.length ?? 0) * 0.045));

// 대사 글자에서 뽑은 번호. 대사가 바뀌면 번호가 바뀌어 말하는 동작이 새로 시작되고, 대사가 없으면 0이다
function lineKey(line: string | undefined) {
  if (!line) return 0;
  let h = 7;
  for (let i = 0; i < line.length; i++) h = (h * 31 + line.charCodeAt(i)) | 0;
  return h || 1;
}

// 계속 반복되는 동작. 이 동작 중에는 무대를 계속 그린다
const LOOPING: ReadonlySet<Motion> = new Set(["shiver", "dance", "panic", "sob", "wave", "facepalm", "patBelly"]);
// 한 번 하고 멈추는 동작이 끝나고 자세가 제자리를 찾기까지 걸리는 시간
const SETTLE_MS = 2500;

// 무대가 바뀐 직후와 반복 동작 중에만 계속 그리고, 멈춰 있을 때는 그리기를 쉬어 배터리와 CPU를 아낀다.
// 크기가 바뀌거나 무대 내용이 바뀌면 three.js가 알아서 한 번 다시 그린다
function useBusy(spec: StageSpec, state: StageState | undefined, reduced: boolean) {
  // 말풍선 그림(meNote)은 React 요소라 글자로 바꿀 수 없어서 빼고, 대신 meNoteKey로 바뀐 것을 안다
  const busyKey = JSON.stringify([spec, state], (key, value) => (key === "meNote" ? undefined : value));
  const looping = !reduced || LOOPING.has(state?.partnerMotion ?? "idle") || LOOPING.has(state?.meMotion ?? "idle");
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    if (looping) return;
    const t = setTimeout(() => setSettled(busyKey), reduced ? 100 : SETTLE_MS);
    return () => clearTimeout(t);
  }, [busyKey, looping, reduced]);
  return settled !== busyKey || looping;
}

// 세트·시간·등장인물 조합을 픽셀 무대로 그리고, 캐릭터 머리 위에 말풍선과 반응 기호를 붙인다
// onSnapshot을 주면 snapshotKey가 바뀔 때마다 무대를 한 장 찍어 넘긴다(장면 목록 썸네일)
function pickHandlers(onPick: ((who: "me" | "partner") => void) | undefined, who: "me" | "partner") {
  if (!onPick) return {};
  return {
    onClick: (e: { stopPropagation: () => void }) => (e.stopPropagation(), onPick(who)),
    onPointerOver: () => void (document.body.style.cursor = "pointer"),
    onPointerOut: () => void (document.body.style.cursor = ""),
  };
}

export function PixelStage({
  spec,
  state,
  reduced = false,
  paused = false,
  onSnapshot,
  snapshotKey,
  onPick,
  bubbleScale = 1,
}: {
  spec: StageSpec;
  state?: StageState;
  reduced?: boolean;
  // 말풍선과 반응 기호를 키우는 배율. 넓은 무대에서 도트 크기만큼 주면 인물과 글자의 비율이 휴대폰 무대와 같아진다(stage-px.ts)
  bubbleScale?: number;
  // 켜면 그리기를 멈춰 캐릭터 움직임까지 정지한다
  paused?: boolean;
  onSnapshot?: (url: string, keep: boolean) => void;
  snapshotKey?: string;
  // 주인공이나 상대를 누르면 누가 눌렸는지 알려 준다. 넘기면 그 캐릭터 위에서 손 모양 커서가 된다
  onPick?: (who: "me" | "partner") => void;
}) {
  const set = SETS[spec.set];
  const evening = spec.time === "evening";
  // 장면 화면은 고를 때마다 무대 설정을 새로 만들어서, 내용이 같으면 같은 Set을 쓰도록 글자로 비교한다
  const flagsKey = (spec.flags ?? []).join(",");
  const flags = useMemo(() => new Set(flagsKey ? flagsKey.split(",") : []), [flagsKey]);
  // flags에 bare가 있으면 세트 기본 소품을 빼고 장면이 직접 적은 소품만 붙인다(식탁 세트를 식당으로 쓸 때처럼)
  // flags에 chat이 있으면 메시지로 주고받는 장면이다. 두 사람이 폰을 들고, 내 말풍선은 메신저처럼 노란색이 된다
  const chat = flags.has("chat");
  const meProp = state?.meProp ?? (chat ? "phone" : undefined);
  const partnerProp = state?.partnerProp ?? (chat ? "phone" : undefined);
  const decor = useMemo(() => [...(flags.has("bare") ? [] : (set.decor ?? [])), ...(spec.decor ?? [])], [set, flags, spec.decor]);
  const targets = useMemo(
    () => ({
      me: new THREE.Vector3(set.me.x, headTop(set.me) + 0.12, set.me.z ?? 0),
      partner: new THREE.Vector3(set.partner.x, headTop(set.partner, CAST[spec.partner]) + 0.12, set.partner.z ?? 0),
    }),
    [set, spec.partner],
  );
  const slots = useRef<Record<Who, Slot>>({ me: { wrap: null, bubble: null }, partner: { wrap: null, bubble: null } });
  const sprites = useSpritesOn();
  // 도트 인물을 켰고 이 세트의 배경 그림이 있으면, 3D 벽·바닥·가구 대신 그 그림을 쓴다
  const plate = usePlate(spec.set, spec.time, sprites);
  // 반응 조명 실험(?light=0이면 끔). 장면 목록 썸네일처럼 찍기만 하는 무대에는 켜지 않는다
  const reactionLight = useReactionLightOn() && !onSnapshot;
  // 도트 인물을 켜면 벽·바닥 색도 인물 팔레트 쪽으로 데운다
  const wall = sprites ? warmTone(set.wall[spec.time]) : set.wall[spec.time];
  const symbol = state?.reaction ? REACTION_SYMBOLS[state.reaction] : null;
  const ink = evening && spec.set === "street" ? "text-fg" : "text-ink";
  // 벽·가구·소품은 말을 고를 때마다 바뀌지 않는다. 같은 요소를 다시 쓰면 React가 수백 개의 메시를 다시 맞춰 보지 않고 넘어가서 누른 뒤 반응이 빨라진다
  const scenery = useMemo(
    () =>
      plate ? (
        <>
          <SpritePlate plate={plate} on={new Set([...flags, ...decor.map((d) => d.id)])} reduced={reduced} />
          {decor.filter((d) => d.id === "mochi").map((d, i) => <SpriteDecor key={`mochi-${i}`} src={sprite("mochi-mini.png")} {...decorAt(d)} platePpu={plate.meta.ppu} tint={plate.meta.tint} />)}
        </>
      ) : (
      <>
        <Backdrop wall={wall} floor={sprites ? warmTone(set.floor ?? C.floor) : set.floor} indoor={!OUTDOOR.has(spec.set)} />
        <StaticBatch outline={sprites ? SET_OUTLINE : undefined} tone={sprites ? warmTone : undefined}>
          <set.Scenery evening={evening} flags={flags} />
          {/* 도트 인물을 켜면 구석의 Mochi 장식도 같은 도트 그림으로 바꾼다. 움직이지 않는 묶음(StaticBatch) 밖에 둔다 */}
          <DecorPieces items={sprites ? decor.filter((d) => d.id !== "mochi") : decor} />
        </StaticBatch>
        {sprites &&
          decor.filter((d) => d.id === "mochi").map((d, i) => <SpriteDecor key={`mochi-${i}`} src={sprite("mochi-mini.png")} {...decorAt(d)} />)}
      </>
      ),
    [set, wall, evening, flags, decor, spec.set, sprites, plate, reduced],
  );
  const ground = set.floor ?? C.floor;
  const partnerSpeech = state?.partnerSpeaks ?? state?.partnerSays ?? state?.partnerLine;
  // 소리 내어 하는 말만. 속마음(생각 풍선)일 때는 도트 인물이 입을 움직이지 않는다
  const partnerSpoken = state?.partnerSpeaks ?? (state?.partnerSays ? undefined : state?.partnerLine);
  const busy = useBusy(spec, state, reduced);
  const { box, dpr, smooth } = usePixelDpr();
  const { widths, heights, observer } = useBubbleWidths();
  // 머리 위 기준점에서부터 키운다. 1배일 때는 스타일을 걸지 않아 휴대폰 무대는 전과 똑같이 그려진다
  const { phase: shotPhase, shot } = useShot(state?.closeUp);
  // 컷신 중에는 화면째 3배라 말풍선을 1/3로 그려 화면에서 원래 크기로 보이게 한다
  const bubbleK = shot ? bubbleScale / CLOSE_UP_ZOOM : bubbleScale;
  const scaled = bubbleK === 1 ? undefined : { transform: `scale(${bubbleK})` };

  // think는 생각 풍선. 말풍선(흰 바탕, 계단 모서리, 뾰족한 꼬리)과 같은 도트 결이되, 위·아래가 도트 구름 혹으로 울퉁불퉁한 테두리(ThinkCloud), 옅은 회청색 바탕, 작아지는 도트 동그라미 꼬리로 갈라 보이게 그린다.
  // 무대 위 말풍선이라 밤 화면에서도 같은 색을 쓴다
  const bubble = (who: Who, text: React.ReactNode, key: string, think = false, mark?: React.ReactNode) => (
    <div ref={(el) => void (slots.current[who].wrap = el)} className="absolute left-0 top-0">
      {mark && (
        <div style={scaled} className="origin-top-left">
          {/* 반응 표시는 머리 위 기준점에서 바깥쪽(무대 가장자리 쪽) 머리 옆에 붙인다. 말풍선은 기준점 위에 뜨니 같이 떠도 겹치지 않는다.
              예전에는 말풍선이 있으면 표시를 숨겨서, 반응 대사가 붙는 대부분의 반응에서 표시가 나오지 않았다 */}
          {/* 갸웃은 한 박자 쉰 뒤에 뜬다. 놀람은 바로 터지고, 생각하는 반응은 늦게 온다 */}
          <div key={`mark-${state?.reaction}-${state?.partnerKey}`} className="absolute bottom-[-10px] left-[18px] animate-pop" style={state?.reaction === "puzzled" ? { animationDelay: "400ms" } : undefined}>
            {mark}
          </div>
        </div>
      )}
      {who === "partner" && state?.gloom && (
        <div style={scaled} className="origin-top-left">
          {/* 그늘선: 머리 위 기준점 바로 아래(이마·앞머리 위)에 세로줄을 내린다 */}
          <div key={`gloom-${state.partnerKey}`} className="absolute -left-3 top-2.5 animate-gloom">
            <GloomLines />
          </div>
        </div>
      )}
      {text && (
        <div style={scaled} className="origin-top-left">
        {/* 말풍선은 꼬리(머리 위 기준점)에서 톡 튀어나오고, 생각 풍선은 조금 느리게 떠오른다. 움직임으로도 말과 생각이 갈린다 */}
        <div key={key} className={think ? "animate-think" : "animate-pop"}>
          <div className="blk-frame-sm">
            {think ? (
              <ThinkCloud
                ref={(el) => void (slots.current[who].bubble = el)}
                className="absolute bottom-[12px] w-max max-w-[14rem] px-3.5 py-3 font-stage text-stage leading-snug break-keep text-ink-fixed"
              >
                {text}
              </ThinkCloud>
            ) : (
              <div
                ref={(el) => void (slots.current[who].bubble = el)}
                className="blk absolute bottom-[9px] w-max max-w-[13rem] bg-white px-2.5 py-1.5 font-stage text-stage leading-snug break-keep text-ink"
                style={chat && who === "me" ? { background: CHAT_ME } : undefined}
              >
                {text}
              </div>
            )}
            {!think && (
              <>
                <span data-tail className="absolute bottom-[5px] left-0 h-[5px] w-[10px] -translate-x-1/2 bg-white" style={chat && who === "me" ? { background: CHAT_ME } : undefined} />
                <span data-tail className="absolute bottom-[1px] left-0 h-[5px] w-[4px] -translate-x-1/2 bg-white" style={chat && who === "me" ? { background: CHAT_ME } : undefined} />
              </>
            )}
          </div>
          {think && (
            <>
              {/* 꼬리는 머리 쪽으로 갈수록 작아지는 도트 동그라미 두 개 */}
              {/* 선은 풍선 몸통과 같은 1칸 굵기 */}
              <svg data-tail aria-hidden width="10" height="7" viewBox="0 0 10 7" shapeRendering="crispEdges" className="absolute bottom-[4px] left-0 -translate-x-1/2">
                <path d="M3 0h4v1H3zM1 1h2v1H1zM7 1h2v1H7zM0 2h1v3H0zM9 2h1v3H9zM1 5h2v1H1zM7 5h2v1H7zM3 6h4v1H3z" fill="var(--color-ink-fixed)" />
                <path d="M3 1h4v1H3zM1 2h8v3H1zM3 5h4v1H3z" fill="var(--blue-100)" />
              </svg>
              <svg data-tail aria-hidden width="6" height="5" viewBox="0 0 6 5" shapeRendering="crispEdges" className="absolute -bottom-[3px] left-[5px]">
                <path d="M1 0h4v1H1zM0 1h1v3H0zM5 1h1v3H5zM1 4h4v1H1z" fill="var(--color-ink-fixed)" />
                <path d="M1 1h4v3H1z" fill="var(--blue-100)" />
              </svg>
            </>
          )}
        </div>
        </div>
      )}
    </div>
  );

  // 기존 3D 인물. 도트 캐릭터를 끈 사람에게, 또 그 자세의 도트 그림이 아직 없을 때 쓴다
  const meFigure = (
    <Figure
      placement={set.me}
      look={{ ...CAST[HEROES[spec.hero ?? "girl"]], wear: spec.wear }}
      motion={state?.meMotion ?? "idle"}
      motionKey={state?.meKey ?? 0}
      talkKey={state?.talkKey ?? 0}
      reduced={reduced}
      prop={meProp}
      talkFor={talkSeconds(state?.meLine)}
      ground={ground}
    />
  );
  const partnerFigure = (
    <Figure
      placement={set.partner}
      look={CAST[spec.partner]}
      motion={state?.partnerMotion ?? "idle"}
      motionKey={state?.partnerKey ?? 0}
      talkKey={lineKey(partnerSpeech)}
      reduced={reduced}
      prop={partnerProp}
      expression={state?.reaction}
      talkFor={talkSeconds(partnerSpeech)}
      ground={ground}
    />
  );

  return (
    <div ref={box} className={`absolute inset-0 animate-fade overflow-hidden ${paused ? "[&_*]:[animation-play-state:paused]" : ""}`} style={{ background: plate ? plate.meta.sky : wall }}>
      {/* 클로즈업: 그림(캔버스)과 말풍선을 한 덩어리로 정확히 2배 키우고 상대 머리를 무대 가운데로 당긴다. 2배라 도트가 한 칸도 번지지 않는다.
          카메라를 당기면 도트 인물은 화면 크기를 지키느라 같이 커지지 않아서 화면째 키운다. 넘어가는 움직임 없이 툭 끊는다(게임 컷신) */}
      {shot && <ShotBackdrop mood={shot.mood} />}
      {/* 슬픔·졸림: 무대를 살짝 어둡게. 말풍선은 이 위에 그려져 그대로 밝다 */}
      {state?.dim && !shot && <span aria-hidden className="pointer-events-none absolute inset-0 z-[1] animate-fade bg-ink-fixed/15" />}
      <div className="absolute inset-0" style={shot ? CLOSE_UP : undefined}>
      <Canvas
        flat
        frameloop={paused ? "never" : "demand"}
        orthographic
        dpr={dpr}
        camera={{ position: [0, 1.6, 10], zoom: 70, near: 0.1, far: 50 }}
        gl={{ antialias: false }}
        style={{ imageRendering: smooth ? "auto" : "pixelated" }}
        // 크기는 화면에 보이는 크기가 아니라 자리 크기(offsetWidth)로 잰다. 클로즈업 중 화면째 2배가 된 크기를 재 두면 클로즈업이 끝나도 무대가 엉뚱한 곳을 그렸다
        resize={{ offsetSize: true }}
      >
        <Rig />
        {onSnapshot && <Snapshot key={snapshotKey} onSnapshot={onSnapshot} broken={() => sprites && (plate === undefined || plateFailed(spec.set, spec.time))} />}
        {busy && !paused && <Ticker />}
        {state && <Anchors targets={targets} slots={slots} widths={widths} heights={heights} observer={observer} scale={bubbleScale} head={box} freezeHead={Boolean(shot)} />}
        {state && <CutIn target={targets.partner} on={Boolean(state.cutIn)} low={bubbleScale > 1} />}
        {/* 도트 인물을 켜면 인물 그림처럼 왼쪽 위에서 오는 따뜻한 빛과, 살짝 차가운 그늘색으로 세트를 비춘다 */}
        <ambientLight intensity={evening ? 1.7 : 2.1} color={sprites ? "#eeeaff" : undefined} />
        <directionalLight position={[-3, 4, 6]} intensity={evening ? 0.9 : 1.2} color={sprites ? "#ffe9cc" : undefined} />

        {/* 반응 컷신에는 상대만 담는다. 배경 그림과 주인공은 숨겨 두고(지우지 않아 돌아올 때 다시 받지 않는다), 집중선 배경이 캔버스 뒤에서 비친다 */}
        <group visible={!shot}>{scenery}</group>
        <group visible={!shot} {...pickHandlers(onPick, "me")}>
        {sprites ? (
          <SpriteFigure
            id={HEROES[spec.hero ?? "girl"]}
            placement={set.me}
            expression={state?.meReaction}
            hairColor={spec.hairColor}
            motion={state?.meMotion ?? "idle"}
            motionKey={state?.meKey ?? 0}
            reduced={reduced}
            ground={ground}
            target={targets.me}
            fallback={meFigure}
            prop={meProp}
            wear={spec.wear}
            flatFloor={Boolean(plate)}
            plate={plate?.meta}
            talkKey={state?.talkKey ?? 0}
            talkLine={state?.meLine}
            voice="me"
          />
        ) : (
          meFigure
        )}
        </group>
        <group name="cut-partner" {...pickHandlers(onPick, "partner")}>
        {sprites ? (
          <SpriteFigure
            id={spec.partner}
            placement={set.partner}
            motion={state?.partnerMotion ?? "idle"}
            motionKey={state?.partnerKey ?? 0}
            expression={state?.reaction}
            reduced={reduced}
            ground={ground}
            target={targets.partner}
            fallback={partnerFigure}
            prop={partnerProp}
            flatFloor={Boolean(plate)}
            plate={plate?.meta}
            uploadSpeech={!!state?.upload && !!state.partnerSpeaks}
            talkKey={lineKey(partnerSpoken)}
            talkLine={partnerSpoken}
            voice="partner"
            light={reactionLight ? { expression: state?.reacting ? state.reaction : null, gloom: state?.gloom, shot: shot?.mood, reduced } : undefined}
            fx={state?.reacting && state.reaction === "dizzy" ? "dizzy" : null}
          />
        ) : (
          partnerFigure
        )}
        </group>
        {plate && state?.upload && !shot && (
          <UploadDesk key={state.talkKey} plate={plate.meta} phase={state.upload} reduced={!!reduced} />
        )}
      </Canvas>

      {state?.cutIn && (
        <div
          aria-hidden
          className="pointer-events-none absolute animate-pop outline outline-2 outline-ink-fixed max-[379px]:hidden"
          style={{ right: CUT_EDGE, [bubbleScale > 1 ? "bottom" : "top"]: CUT_EDGE, width: `${CUT_W * 100}%`, aspectRatio: "5 / 4" }}
        />
      )}
      {state && (
        <div className={`pointer-events-none absolute inset-0 ${ink}`}>
          {state.meNote
            ? bubble("me", state.meNote, `note-${state.meNoteKey ?? ""}`)
            : state.meLine
              ? bubble("me", state.meLine, state.meLine)
              : state.meTurn && state.meThink
                ? bubble(
                    "me",
                    <>
                      <span aria-label={`내 속마음: ${state.meThink}`}>{state.meThink}</span>
                      {state.meTry && (
                        <span key={state.meTry} aria-hidden className="mt-1 block animate-fade border-t border-dashed border-ink-fixed/40 pt-1">
                          {state.meTry}
                        </span>
                      )}
                    </>,
                    `think-${state.meThink}`,
                    true,
                  )
                : bubble("me", state.meTurn ? <TypingDots /> : null, "turn")}
          {state.partnerSpeaks ? (
            bubble("partner", <SpeakText text={state.partnerSpeaks} mood={state.reaction} />, `speaks-${state.partnerKey}`, false, symbol)
          ) : state.partnerSays ? (
            bubble(
              "partner",
              <>
                <span aria-label={`상대 속마음: ${state.partnerSays}`}>{state.partnerSays}</span>
              </>,
              `says-${state.partnerKey}`,
              true,
              symbol,
            )
          ) : symbol ? (
            bubble("partner", null, "mark", false, symbol)
          ) : (
            bubble("partner", state.partnerLine, state.partnerLine ?? "")
          )}
        </div>
      )}
      </div>
      {shotPhase !== "off" && (
        <div aria-hidden className="pointer-events-none absolute inset-0" style={{ "--bar-h": `${SHOT_BAR_H * bubbleScale}px` } as React.CSSProperties}>
          <span key={`top-${shotPhase}`} className={`absolute inset-x-0 top-0 bg-ink-fixed ${SHOT_BAR[shotPhase]}`} />
          {shotPhase === "on" && <span className="absolute inset-0 animate-shot-flash bg-white" />}
          {/* 휴대폰은 아래 글 칸이 무대 바닥을 덮으니 그 위에 둔다 */}
          <span key={`bottom-${shotPhase}`} className={`absolute inset-x-0 bottom-0 bg-ink-fixed max-md:bottom-[var(--stage-tuck,0px)] ${SHOT_BAR[shotPhase]}`} />
        </div>
      )}
    </div>
  );
}
