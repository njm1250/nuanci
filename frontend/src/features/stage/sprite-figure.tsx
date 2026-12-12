"use client";

import { type RootState, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import * as THREE from "three";
import type { Expression, Motion } from "@/features/scene/types";
import type { CastId, Placement, PropId, Worn } from "./types";
import { SPRITE_VERSION } from "./sprite-version";
import { speechLevel } from "@/features/scene/sfx";
import { mouthAt, mouthBeats, mouthFromLevel, newMouthMeter } from "./mouth";
import { hairColor as findHairColor } from "./hair";
import { aimReactionLight, makeLitUniforms, type ReactionLight, useLit, useNormal } from "./stage-light";

// 손으로 그린 도트 캐릭터 시트(public/sprites/<id>.png)와 그 설명(<id>.json).
// 숨쉬기·동작·표정 프레임이 128칸 정사각형으로 한 장에 들어 있고, 설명이 어느 칸이 무엇인지 적는다
type SpriteMeta = {
  cell: number;
  cols: number;
  count: number;
  top: number;
  bottom: number;
  idle: { frames: number[]; fps: number };
  expressions: Partial<Record<Expression, number>>;
  // 표정마다 숨쉬기 6칸. 없으면 표정 한 장을 그대로 둔다
  exprIdle?: Partial<Record<Expression, number[]>>;
  // durations: 칸마다 보여 줄 시간(ms). 첫 칸(준비)과 마지막 칸(멈춤)을 조금 길게 둬서 같은 간격으로 넘기는 것보다 부드럽다. 없으면 fps로 넘긴다
  motions: Partial<Record<Motion, { frames: number[]; fps: number; loop: boolean; durations?: number[] }>>;
  // 칸마다 앞손 위치 [x, 줄]. 소품을 이 손에 쥐어 주고, 손 둘레를 소품 위에 한 번 더 그려 쥔 것처럼 보이게 한다
  hands?: ([number, number] | null)[];
  // 숨쉬기 칸 번호 → 눈 감은 칸(깜빡임), 숨쉬기 칸 번호 → [입 벌린 칸, 입 조금 벌린 칸](말하기). 몸은 숨쉬기 칸 그대로다
  blink?: Record<string, number>;
  talk?: Record<string, [number, number]>;
  // 칸마다 머리 기준점 [정수리 줄, 머리 가운데 x]. 주인공 시트에만 있고, 꾸미기 아이템을 얹을 때 쓴다
  anchors?: ([number, number] | null)[];
  // 앉은 자세 시트의 엉덩이 점 [x, 허벅지 아랫면 줄]. 배경 그림의 좌석 점에 겹쳐 앉힌다
  hip?: [number, number];
  // 주인공 시트의 머리 밝기 범위(어두운 5%, 밝은 95% 지점, sRGB 0~1). 머리색을 바꿀 때 이 범위를 고른 색 단계에 맞춘다
  hair?: { lo: number; hi: number };
};

// 꾸미기 아이템 그림(public/sprites/wear.png)과 머리 기준점에서의 자리.
// top: 아이템 아래쪽이 정수리+dy, center: 가운데가 정수리+dy, below: 위쪽이 정수리+dy. dx는 보는 쪽으로 민 칸 수
type WearMeta = {
  width: number;
  height: number;
  // colors: 받을 때 고른 색(#hex)마다 같은 크기로 다시 칠한 그림의 자리
  items: Record<string, { x: number; y: number; w: number; h: number; place: "top" | "center" | "below"; dy: number; dx: number; colors?: Record<string, { x: number; y: number; w: number; h: number }> }>;
};

// 도트 그림 파일은 저장소에 두지 않고(콘텐츠 비공개 원칙) 음성과 같은 CDN의 /sprites 아래에 올린다. 로컬 개발은 public/sprites에서 읽는다.
// 그림을 다시 올리면 sprite-version.ts의 SPRITE_VERSION을 바꿔 브라우저·CDN 캐시를 비켜 간다
export const sprite = (path: string) => `${process.env.NEXT_PUBLIC_VOICE_BASE ?? ""}/sprites/${path}?v=${SPRITE_VERSION}`;
// 인물 컴포넌트 안에서는 시트 상태 이름(sprite)이 이 함수를 가려서 따로 둔다
const spriteAt = sprite;

// 아직 받는 중인 도트 그림 수. 장면 목록 썸네일은 이 수가 0이 된 뒤에 찍는다(CDN에서 받는 동안 찍으면 3D 대체 그림이 찍혀 기기에 남았다)
let pending = 0;
export const spriteLoadsPending = () => pending;
function track<T>(p: Promise<T>): Promise<T> {
  pending++;
  return p.finally(() => {
    pending--;
  });
}
const loadTex = (url: string) => track(new THREE.TextureLoader().loadAsync(url));
const trackedFetch = (url: string) => track(fetch(url));

const KEY = "nuanci.sprites";
const subscribe = (on: () => void) => {
  window.addEventListener("storage", on);
  return () => window.removeEventListener("storage", on);
};
// 주소에 ?sprites=1(또는 0)을 붙여 열면 그 값을 기기에 기억한다. 시험 중에 콘솔 없이 켜고 끄려고 둔다
const readOn = () => {
  try {
    const asked = new URLSearchParams(location.search).get("sprites");
    if (asked === "1" || asked === "0") localStorage.setItem(KEY, asked);
    return localStorage.getItem(KEY) !== "0";
  } catch {
    return false;
  }
};

// 도트 캐릭터로 그릴지. 기본으로 켜고, 주소에 ?sprites=0 을 붙여 연 기기만 예전 3D 인물로 그린다
export function useSpritesOn() {
  return useSyncExternalStore(subscribe, readOn, () => false);
}

const cache = new Map<string, Promise<{ meta: SpriteMeta; texture: THREE.Texture } | null>>();
// 시트를 한 번만 받는다. 앉은 자세 시트처럼 아직 없는 그림이면 null을 돌려줘서 기존 3D 인물로 그리게 한다
function loadSprite(name: string) {
  let p = cache.get(name);
  if (!p) {
    p = Promise.all([
      trackedFetch(sprite(`${name}.json`)).then((r) => {
        if (!r.ok) throw new Error(name);
        return r.json() as Promise<SpriteMeta>;
      }),
      loadTex(sprite(`${name}.png`)),
    ]).then(([meta, texture]) => {
      texture.magFilter = THREE.NearestFilter;
      texture.minFilter = THREE.NearestFilter;
      texture.generateMipmaps = false;
      texture.colorSpace = THREE.SRGBColorSpace;
      return { meta, texture };
    }).catch(() => null);
    cache.set(name, p);
  }
  return p;
}

// 손에 드는 소품 그림(public/sprites/props.png)과 각 소품의 자리. 인물과 같은 도트 크기로 그려 두었다
type PropsMeta = { width: number; height: number; props: Partial<Record<PropId, { x: number; y: number; w: number; h: number }>> };
let propsSheet: Promise<{ meta: PropsMeta; texture: THREE.Texture } | null> | null = null;
function loadProps() {
  propsSheet ??= Promise.all([
    trackedFetch(sprite("props.json")).then((r) => {
      if (!r.ok) throw new Error("props");
      return r.json() as Promise<PropsMeta>;
    }),
    loadTex(sprite("props.png")),
  ])
    .then(([meta, texture]) => {
      texture.magFilter = THREE.NearestFilter;
      texture.minFilter = THREE.NearestFilter;
      texture.generateMipmaps = false;
      texture.colorSpace = THREE.SRGBColorSpace;
      return { meta, texture };
    })
    .catch(() => null);
  return propsSheet;
}

let wearSheet: Promise<{ meta: WearMeta; texture: THREE.Texture } | null> | null = null;
function loadWear() {
  wearSheet ??= Promise.all([
    trackedFetch(sprite("wear.json")).then((r) => {
      if (!r.ok) throw new Error("wear");
      return r.json() as Promise<WearMeta>;
    }),
    loadTex(sprite("wear.png")),
  ])
    .then(([meta, texture]) => {
      texture.magFilter = THREE.NearestFilter;
      texture.minFilter = THREE.NearestFilter;
      texture.generateMipmaps = false;
      texture.colorSpace = THREE.SRGBColorSpace;
      return { meta, texture };
    })
    .catch(() => null);
  return wearSheet;
}

// 칸 번호를 시트 안의 위치(텍스처 offset)로 바꾼다. 위쪽 줄이 텍스처 좌표로는 위(1)에 있다
// 소품을 쥔 손 덮개의 크기(칸)
const HAND_W = 6;
const HAND_H = 7;

// 동작이 시작된 뒤 지난 시간(ms)에 보여 줄 칸 번호. 끝난 한 번짜리 동작이면 null(표정·숨쉬기로 돌아간다)
function frameAt(m: { frames: number[]; fps: number; loop: boolean; durations?: number[] }, ms: number): number | null {
  const d = m.durations ?? m.frames.map(() => 1000 / m.fps);
  const total = d.reduce((a, b) => a + b, 0);
  if (!m.loop && ms >= total) return null;
  let t = m.loop ? ms % total : ms;
  for (let i = 0; i < d.length; i++) {
    if (t < d[i]) return i;
    t -= d[i];
  }
  return d.length - 1;
}

function setCell(texture: THREE.Texture, meta: SpriteMeta, index: number) {
  const rows = Math.ceil(meta.count / meta.cols);
  texture.offset.set((index % meta.cols) / meta.cols, 1 - (Math.floor(index / meta.cols) + 1) / rows);
}

// 무대 위 도트 캐릭터 한 명. 그림을 통째로 바꿔 끼우기만 하고 늘리거나 돌리지 않는다.
// 판은 카메라를 정면으로 보게 세우고, 위치는 화면 픽셀 격자에 맞춰서 그림의 한 칸이 무대의 한 칸에 정확히 겹치게 한다
export function SpriteFigure({
  id,
  placement,
  motion,
  motionKey,
  expression,
  reduced,
  ground,
  target,
  fallback,
  prop,
  wear,
  flatFloor = false,
  plate,
  talkKey = 0,
  talkLine,
  voice,
  talkMouth,
  light,
  fx,
  hairColor,
}: {
  id: CastId;
  placement: Placement;
  motion: Motion;
  motionKey: number;
  expression?: Expression | null;
  reduced: boolean;
  ground?: string;
  // 말풍선 기준점. 그림의 머리 위로 옮겨 둔다
  target?: THREE.Vector3;
  // 이 자세의 그림이 아직 없을 때 대신 그릴 인물(기존 3D 인물)
  fallback?: React.ReactNode;
  // 손에 든 소품. 몸 앞쪽 손 높이에 얹는다
  prop?: PropId;
  // 주인공이 쓴 꾸미기 아이템. 머리 모양 아이템은 그림이 없어 그리지 않는다
  wear?: Worn[];
  // 세트 배경을 그림 한 장으로 그릴 때. 그림자를 발밑에 붙인다
  flatFloor?: boolean;
  // 배경 그림의 설명. 주면 가로 자리를 세계 좌표 대신 그림 칸 수(ppu)로 잡아 그림 속 의자·문과 맞추고,
  // 앉을 때 그림에 좌석 점이 있으면 엉덩이 점을 그 좌석에 겹친다
  plate?: PlateMeta;
  // 말하기: talkKey가 바뀌면 talkLine을 말한다. voice(내 쪽·상대 쪽) 말소리가 나고 있으면 그 소리 크기로, 없으면 글자 박자로 입을 여닫는다
  talkKey?: number;
  talkLine?: string;
  voice?: "me" | "partner";
  // 앉은 보리처럼 표정 칸에 말하는 입이 없는 시트에, 말하는 동안 작은 입을 덧붙인다
  talkMouth?: boolean;
  // 반응 조명(실험). 주면 반응하는 동안 감정에 맞는 빛을 받는다
  light?: ReactionLight;
  // 주인공 머리색 id. 주면 시트의 머리 칸(<이름>-hair.png)만 그 색 단계로 다시 칠한다
  hairColor?: string | null;
  // 반응하는 동안 머리 둘레에 도는 효과. dizzy면 별과 새가 머리 둘레를 돈다(pixelfx status/stunned를 구운 칸 그림)
  fx?: "dizzy" | null;
}) {
  // 받지 못한 시트 이름들. 앉은 시트가 없으면 서 있는 도트 그림으로 그리고(3D 인물이 도트 사이에 섞이지 않게), 서 있는 시트도 없을 때만 3D 인물로 그린다
  const [missing, setMissing] = useState<string[]>([]);
  const sit = placement.posture === "sit" && !missing.includes(`${id}-sit`);
  const name = sit ? `${id}-sit` : id;
  const tint = useTint(plate?.tint);
  const [sprite, setSprite] = useState<{ meta: SpriteMeta; texture: THREE.Texture } | null>(null);
  // 칸을 바꿀 때마다 텍스처 offset을 고쳐 쓴다. 상태 값은 고칠 수 없어서 같은 텍스처를 ref로도 들고 있는다
  const tex = useRef<THREE.Texture | null>(null);
  // 손 덮개: 소품을 쥔 손 둘레(가로 HAND_W, 세로 HAND_H칸)만 같은 시트에서 한 번 더 잘라 소품 위에 그린다
  const [handTex, setHandTex] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    let alive = true;
    let texture: THREE.Texture | null = null;
    let hand: THREE.Texture | null = null;
    loadSprite(name).then((s) => {
      if (!alive) return;
      if (!s) return setMissing((m) => (m.includes(name) ? m : [...m, name]));
      const rows = Math.ceil(s.meta.count / s.meta.cols);
      texture = s.texture.clone();
      texture.repeat.set(1 / s.meta.cols, 1 / rows);
      texture.needsUpdate = true;
      tex.current = texture;
      hand = s.texture.clone();
      hand.repeat.set(HAND_W / (s.meta.cols * s.meta.cell), HAND_H / (rows * s.meta.cell));
      hand.needsUpdate = true;
      setSprite({ meta: s.meta, texture });
      setHandTex(hand);
    });
    return () => {
      alive = false;
      texture?.dispose();
      hand?.dispose();
    };
  }, [name]);
  const handMesh = useRef<THREE.Mesh>(null);
  // 이 칸에 그린 머리 자리(캔버스 픽셀)와 깊이. 머리 둘레 효과가 따라간다
  const headAt = useRef<{ cx: number; crown: number; z: number } | null>(null);
  // 반응 조명: light를 받은 인물(상대)만 시트·소품과 같은 배치의 노멀맵을 받아, 반응하는 동안 감정별 빛을 받는다
  // 노멀맵은 시트를 다 받은 뒤에 받는다. 첫 화면에 쓰는 그림과 같이 받으면 무대가 늦게 뜬다
  const lightOn = Boolean(light);
  const fetchNormals = lightOn && sprite !== null;
  const litU = useMemo(() => (lightOn ? makeLitUniforms() : null), [lightOn]);
  const bodyLit = useLit(useNormal(fetchNormals ? spriteAt(`normals/${name}.png`) : null), litU);
  const propLit = useLit(useNormal(fetchNormals ? spriteAt("normals/props.png") : null), litU);
  const wearLit = useLit(useNormal(fetchNormals ? spriteAt("normals/wear.png") : null), litU);
  const lightStart = useRef({ key: "", at: 0 });
  const hairLit = useHairColor(useNormal(hairColor && sprite !== null ? spriteAt(`${name}-hair.png`) : null), sprite?.meta.hair, hairColor);
  // 반응 조명을 받는 인물(상대)과 머리색을 바꾸는 인물(주인공)은 겹치지 않는다. 조명이 있으면 조명을 쓴다
  const bodyMat = bodyLit.onBeforeCompile ? bodyLit : hairLit;

  const [held, setHeld] = useState<{ meta: PropsMeta; texture: THREE.Texture } | null>(null);
  const propTex = useRef<THREE.Texture | null>(null);
  useEffect(() => {
    let alive = true;
    let texture: THREE.Texture | null = null;
    loadProps().then((s) => {
      if (!alive || !s) return;
      texture = s.texture.clone();
      texture.needsUpdate = true;
      propTex.current = texture;
      setHeld({ meta: s.meta, texture });
    });
    return () => {
      alive = false;
      texture?.dispose();
    };
  }, []);
  const propMesh = useRef<THREE.Mesh>(null);
  const [wornState, setWorn] = useState<{ key: string; meta: WearMeta; textures: Record<string, THREE.Texture> } | null>(null);
  // 아이템 id와 고른 색을 함께 키로 쓴다. 색을 바꾸면 그 색으로 칠한 그림으로 다시 자른다
  const wearIds = (wear ?? []).map((w) => `${w.id}:${w.color?.toLowerCase() ?? ""}`).join(",");
  // 지금 쓰는 목록으로 자른 그림만 그린다. 다 벗으면(목록이 비면) 새로 자르지 않아서, 예전 그림이 남아 벗은 아이템이 계속 보였다
  const worn = wornState?.key === wearIds ? wornState : null;
  useEffect(() => {
    let alive = true;
    const made: THREE.Texture[] = [];
    if (!wearIds) return;
    loadWear().then((s) => {
      if (!alive || !s) return;
      const textures: Record<string, THREE.Texture> = {};
      for (const key of wearIds.split(",")) {
        const [id, color] = key.split(":");
        const item = s.meta.items[id];
        if (!item) continue;
        const box = (color && item.colors?.[color]) || item;
        const t = s.texture.clone();
        t.repeat.set(box.w / s.meta.width, box.h / s.meta.height);
        t.offset.set(box.x / s.meta.width, 1 - (box.y + box.h) / s.meta.height);
        t.needsUpdate = true;
        textures[id] = t;
        made.push(t);
      }
      setWorn({ key: wearIds, meta: s.meta, textures });
    });
    return () => {
      alive = false;
      made.forEach((t) => t.dispose());
    };
  }, [wearIds]);
  const wearMeshes = useRef<Record<string, THREE.Mesh | null>>({});
  const wearAt = useRef(new THREE.Vector3());
  const propAt = useRef(new THREE.Vector3());
  const handAt = useRef(new THREE.Vector3());

  const mesh = useRef<THREE.Mesh>(null!);
  // 발밑 그림자. 배경 그림 위에서는 3D 바닥 앞면이 없어서, 카메라를 보게 세워 발 바로 밑에 붙인다
  const shadow = useRef<THREE.Mesh>(null);
  const lips = useRef<THREE.Group>(null);
  const started = useRef({ key: motionKey, at: 0 });
  const talking = useRef({ key: talkKey, at: -99 });
  const beats = useMemo(() => mouthBeats(talkLine ?? ""), [talkLine]);
  const meter = useRef(newMouthMeter());
  // 다음 깜빡임 시각(초). 사람마다 2.5~5.5초 사이로 흩어 둘이 동시에 깜빡이지 않게 한다
  const nextBlink = useRef(0);
  const scratch = useRef(new THREE.Vector3());
  const baseZ = (placement.z ?? 0) + (sit ? 0.26 : 0.08);
  // 카운터 뒤에 선 사람은 발판 높이만큼 올린다(Figure와 같은 값)
  const baseY = (placement.z ?? 0) < -0.4 ? 0.92 : 0;
  const flip = placement.facing < 0 ? -1 : 1;

  useFrame((state) => {
    const texture = tex.current;
    if (!sprite || !texture || !mesh.current) return;
    const { meta } = sprite;
    const view = scratch.current;
    const now = state.clock.elapsedTime;
    if (started.current.key !== motionKey) started.current = { key: motionKey, at: now };

    // 지금 보여 줄 칸: 동작 중이면 동작 칸, 끝났으면 표정, 표정이 없으면 숨쉬기
    const rest = () => {
      const face = expression && expression !== "neutral" ? meta.expressions[expression] : undefined;
      // 표정이 떠 있는 동안에도 숨은 쉰다. 표정 한 장으로 멈춰 있으면 반응하는 내내 사진처럼 굳어 보였다
      const breath = expression && !reduced ? meta.exprIdle?.[expression] : undefined;
      if (breath?.length) return breath[Math.floor(now * meta.idle.fps) % breath.length];
      if (face !== undefined) return face;
      return reduced ? meta.idle.frames[0] : meta.idle.frames[Math.floor(now * meta.idle.fps) % meta.idle.frames.length];
    };
    let index = rest();
    // 숨쉬기 칸일 때만 얼굴을 움직인다(표정·동작 칸은 그림 자체가 얼굴이다)
    if (talking.current.key !== talkKey) talking.current = { key: talkKey, at: now };
    const resting = !(expression && expression !== "neutral") && meta.idle.frames.includes(index);
    if (resting && !reduced) {
      const mouth = meta.talk?.[String(index)];
      const level = voice ? speechLevel(voice) : -1;
      const shape = !mouth ? 0 : level >= 0 ? mouthFromLevel(meter.current, level, now) : talkKey > 0 ? mouthAt(beats, now - talking.current.at) : 0;
      if (mouth && shape > 0) {
        index = shape === 2 ? mouth[0] : mouth[1];
      } else if (meta.blink?.[String(index)] !== undefined) {
        if (nextBlink.current === 0 || now > nextBlink.current + 0.13) nextBlink.current = now + (nextBlink.current === 0 ? 1 : 2.5) + Math.random() * 3;
        if (now >= nextBlink.current) index = meta.blink[String(index)];
      }
    }
    // 시트에 해당 동작이 없으면 표정과 숨쉬기를 유지한다
    const m = motion !== "idle" ? meta.motions[motion] : undefined;
    if (m && !reduced) {
      const step = frameAt(m, (now - started.current.at) * 1000);
      if (step !== null) index = m.frames[step];
    }
    // 앉은 보리의 표정 칸에는 talk가 없다. 고개가 돌아간 동작 칸은 건너뛰고
    // 숨쉬기 칸의 주둥이 위치에만 작은 입을 붙인다. 좌표는 원본 시트 기준이다.
    if (lips.current) {
      const frame = expression ? meta.exprIdle?.[expression]?.indexOf(index) ?? -1 : -1;
      const level = voice ? speechLevel(voice) : -1;
      const shape = level >= 0 ? mouthFromLevel(meter.current, level, now) : mouthAt(beats, now - talking.current.at);
      const puzzled = expression === "puzzled";
      const smile = expression === "delighted";
      lips.current.visible = frame >= 0 && shape > 0 && (puzzled || smile || expression === "awkward");
      const x = puzzled ? 69 : smile ? 64 : 66;
      const y = (puzzled ? 69 : 67) + (frame >= 2 && frame <= 4 ? 1 : 0);
      const h = shape === 2 ? 5 : 3;
      lips.current.position.set((x - 64) / 128, (64 - y - h / 2) / 128, 0.002);
      lips.current.scale.set((smile ? 8 : 6) / 128, h / 128, 1);
    }
    setCell(texture, meta, index);

    // 무대 한 칸의 크기(세계 좌표). Figure와 같은 계산이다
    const unit = 1 / (state.camera.zoom * state.viewport.dpr);
    const size = meta.cell * unit;
    mesh.current.scale.set(size * flip, size, 1);
    mesh.current.quaternion.copy(state.camera.quaternion);

    // 발 밑(불투명한 맨 아래 줄)이 바닥에 닿게 판의 가운데를 정하고, 카메라 기준 좌표에서 픽셀 격자에 맞춘다
    let x = plate ? placement.x * plate.ppu * unit : placement.x;
    view.set(x, baseY + (meta.bottom + 1 - meta.cell / 2) * unit, baseZ).applyMatrix4(state.camera.matrixWorldInverse);
    const half = { x: (state.size.width * state.viewport.dpr) / 2, y: (state.size.height * state.viewport.dpr) / 2 };
    view.x = (Math.round(view.x / unit + half.x - meta.cell / 2) - half.x + meta.cell / 2) * unit;
    view.y = (Math.round(view.y / unit + half.y - meta.cell / 2) - half.y + meta.cell / 2) * unit;
    // 앉을 때: 왼쪽을 보는(뒤집은) 인물은 오른쪽 의자, 아니면 왼쪽 의자. 시트의 엉덩이 칸이 그림의 좌석 칸에 오게 칸의 왼쪽·아래 모서리를 정한다
    const seat = sit && plate && meta.hip ? plate.seats?.[flip < 0 ? "right" : "left"] : undefined;
    if (seat && meta.hip) {
      const corner = plateCorner(state, plate!);
      const hipX = flip < 0 ? meta.cell - 1 - meta.hip[0] : meta.hip[0];
      view.x = (corner.left + seat[0] - hipX + meta.cell / 2 - half.x) * unit;
      view.y = (corner.bottom + plate!.height - seat[1] - meta.cell + meta.hip[1] + meta.cell / 2 - half.y) * unit;
    }
    // 서는 자리가 그림에 적혀 있으면 칸의 가운데를 그 x에 둔다(카운터 안쪽 사람도 가로는 이것을 쓴다)
    const stand = !sit && plate ? plate.stands?.[flip < 0 ? "right" : "left"] : undefined;
    if (stand !== undefined) {
      const corner = plateCorner(state, plate!);
      view.x = (corner.left + stand - half.x) * unit;
    }
    // 카운터 안쪽에 선 사람: 키의 30%가 카운터 윗면 아래로 들어가게 발 줄을 정한다. 3D 발판 높이(baseY) 대신 쓴다
    if (!sit && baseY > 0 && plate?.behind !== undefined) {
      const corner = plateCorner(state, plate);
      const feet = plate.behind + Math.round((meta.bottom - meta.top + 1) * 0.3);
      view.y = (corner.bottom + plate.height - feet - meta.cell + meta.bottom + meta.cell / 2 - half.y) * unit;
    }
    // 화면 기준 좌표(칸 단위)는 소품 자리를 잡을 때 다시 쓴다
    const cellLeft = view.x / unit + half.x - meta.cell / 2;
    const cellBottom = view.y / unit + half.y - meta.cell / 2;
    const viewZ = view.z;
    {
      const crownRow = meta.anchors?.[index]?.[0] ?? meta.top;
      headAt.current = { cx: Math.round(cellLeft + meta.cell / 2), crown: cellBottom + meta.cell - crownRow, z: viewZ };
    }
    if (litU) {
      // 한 반응(무대 반응 번호 + 표정)에 한 번만 시작 시각을 잡는다. 컷신이 열리고 닫혀도 다시 잡지 않아야 번쩍이 한 번만 터진다
      const key = light?.expression ? `${motionKey}:${light.expression}` : "";
      if (lightStart.current.key !== key) lightStart.current = { key, at: now };
      const crown = cellBottom + meta.cell - (meta.anchors?.[index]?.[0] ?? meta.top);
      const body = { cx: cellLeft + meta.cell / 2, crown, face: crown - 28, feet: cellBottom + meta.cell - (meta.bottom + 1) };
      if (aimReactionLight(litU, light, now - lightStart.current.at, body, flip)) state.invalidate();
    }
    mesh.current.position.copy(view.applyMatrix4(state.camera.matrixWorld));
    // 좌석·서는 자리에 맞춰 옮겼으면 말풍선과 그림자도 옮긴 자리를 따라간다
    if (seat || stand !== undefined) x = mesh.current.position.x;

    // 소품: 이 칸의 앞손에 쥐어 준다. 손잡이 자리(뒤쪽 30%, 아래쪽 35%)가 손에 오게 놓고, 손 둘레를 소품 위에 다시 그린다.
    // 손 위치가 없는 시트(앉은 자세)는 몸 앞쪽 손 높이로 어림한다. 인물과 같은 방식으로 왼쪽·아래 모서리를 화면 픽셀에 맞춘다
    const box = prop && held ? held.meta.props[prop] : undefined;
    const grip = box ? meta.hands?.[index] : undefined;
    if (propMesh.current) propMesh.current.visible = Boolean(box && propTex.current);
    if (handMesh.current) handMesh.current.visible = Boolean(box && grip && handTex);
    if (box && propTex.current && propMesh.current) {
      const t = propTex.current;
      t.repeat.set(box.w / held!.meta.width, box.h / held!.meta.height);
      t.offset.set(box.x / held!.meta.width, 1 - (box.y + box.h) / held!.meta.height);
      let left: number;
      let bottom: number;
      if (grip) {
        const hx = cellLeft + (flip > 0 ? grip[0] : meta.cell - 1 - grip[0]) + 0.5;
        const hy = cellBottom + meta.cell - 1 - grip[1] + 0.5;
        left = Math.round(hx - (flip > 0 ? 0.3 : 0.7) * box.w);
        bottom = Math.round(hy - 0.35 * box.h);
        if (handMesh.current && handTex) {
          // 손 둘레 덮개: 손끝에서 몸 쪽으로 HAND_W칸, 손 위아래로 3칸
          const px = grip[0] - (HAND_W - 1);
          const py = grip[1] - 3;
          const rows = Math.ceil(meta.count / meta.cols);
          handTex.offset.set(((index % meta.cols) * meta.cell + px) / (meta.cols * meta.cell), 1 - (Math.floor(index / meta.cols) * meta.cell + py + HAND_H) / (rows * meta.cell));
          const hl = cellLeft + (flip > 0 ? px : meta.cell - px - HAND_W);
          const hb = cellBottom + meta.cell - (py + HAND_H);
          const hat = handAt.current.set((hl + HAND_W / 2 - half.x) * unit, (hb + HAND_H / 2 - half.y) * unit, viewZ + 0.04);
          handMesh.current.position.copy(hat.applyMatrix4(state.camera.matrixWorld));
          handMesh.current.quaternion.copy(state.camera.quaternion);
          handMesh.current.scale.set(HAND_W * unit * flip, HAND_H * unit, 1);
        }
      } else {
        const feet = cellBottom + (meta.cell - (meta.bottom + 1));
        const height = meta.bottom - meta.top + 1;
        const cx = cellLeft + meta.cell / 2 + flip * (sit ? 14 : 12);
        const cy = feet + height * (sit ? 0.34 : 0.4);
        left = Math.round(cx - box.w / 2);
        bottom = Math.round(cy - box.h / 2);
      }
      const at = propAt.current.set((left + box.w / 2 - half.x) * unit, (bottom + box.h / 2 - half.y) * unit, viewZ + 0.03);
      propMesh.current.position.copy(at.applyMatrix4(state.camera.matrixWorld));
      propMesh.current.quaternion.copy(state.camera.quaternion);
      propMesh.current.scale.set(box.w * unit * flip, box.h * unit, 1);
    }

    // 꾸미기 아이템: 이 칸의 정수리와 머리 가운데를 기준으로 얹는다. 인물을 뒤집었으면 자리도 뒤집는다
    const head = meta.anchors?.[index];
    for (const id of Object.keys(worn?.textures ?? {})) {
      const m = wearMeshes.current[id];
      const box = worn?.meta.items[id];
      if (!m || !box) continue;
      m.visible = Boolean(head);
      if (!head) continue;
      const [crown, cx] = head;
      const xInCell = Math.round(cx - box.w / 2 + box.dx);
      const yTop = box.place === "top" ? crown + box.dy - box.h : box.place === "center" ? Math.round(crown + box.dy - box.h / 2) : crown + box.dy;
      const left = cellLeft + (flip > 0 ? xInCell : meta.cell - xInCell - box.w);
      const bottom = cellBottom + meta.cell - (yTop + box.h);
      const at = wearAt.current.set((left + box.w / 2 - half.x) * unit, (bottom + box.h / 2 - half.y) * unit, viewZ + 0.02);
      m.position.copy(at.applyMatrix4(state.camera.matrixWorld));
      m.quaternion.copy(state.camera.quaternion);
      m.scale.set(box.w * unit * flip, box.h * unit, 1);
    }

    if (flatFloor && shadow.current) {
      shadow.current.quaternion.copy(state.camera.quaternion);
      shadow.current.position.set(x, baseY - 1.5 * unit, baseZ - 0.02);
      shadow.current.scale.set(0.24, 0.035, 1);
    }

    // 말풍선 기준점: 이 칸에 실제로 그린 머리 꼭대기(화면 칸)에서 4칸 위. 앉은 자리·카운터 안쪽처럼 3D 바닥 높이와 그림 자리가 다른 경우에도
    // 꼬리가 머리를 가리키게, 세계 높이로 어림하지 않고 그린 자리에서 바로 잰다
    if (target) {
      const crown = meta.anchors?.[index]?.[0] ?? meta.top;
      const headTop = cellBottom + meta.cell - crown + 4;
      target.set((cellLeft + meta.cell / 2 - half.x) * unit, (headTop - half.y) * unit, viewZ).applyMatrix4(state.camera.matrixWorld);
    }
  });

  if (missing.includes(name)) return <>{fallback}</>;
  // 머리 둘레 효과 칸(80×40)의 자리. 고리 가운데가 정수리보다 7칸 아래(머리 윗부분)에 오고, 뒤쪽 반은 인물 뒤, 앞쪽 반은 인물 앞에 둔다
  const ringPlace = (dz: number) => (): FxPlace | null =>
    headAt.current ? { left: headAt.current.cx - RING_W / 2, bottom: headAt.current.crown - 22, z: headAt.current.z + dz } : null;
  return (
    <group>
      {ground && baseY === 0 && !sit && (
        <mesh ref={shadow} position={[placement.x, -0.05, 1.215]} scale={[0.3, 0.04, 1]}>
          <circleGeometry args={[1, 20]} />
          <meshBasicMaterial color={new THREE.Color(ground).multiplyScalar(0.76)} />
        </mesh>
      )}
      {fx === "dizzy" && !reduced && (
        <>
          <BakedFx name="dizzy-ring-back" {...RING} place={ringPlace(-0.01)} />
          <BakedFx name="dizzy-ring-front" {...RING} place={ringPlace(0.05)} />
        </>
      )}
      {sprite && (
        <mesh ref={mesh}>
          {talkMouth && !reduced && name === "bori-sit" && sprite.meta.cell === 128 && (
            <group ref={lips} visible={false}>
              <mesh>
                <planeGeometry />
                <meshBasicMaterial color="#63292b" toneMapped={false} transparent />
              </mesh>
              <mesh position={[0, -0.22, 0.001]}>
                <planeGeometry args={[0.6, 0.38]} />
                <meshBasicMaterial color="#fc8a82" toneMapped={false} transparent />
              </mesh>
            </group>
          )}
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial key={bodyMat.onBeforeCompile ? `lit-${hairColor ?? ""}` : "flat"} map={sprite.texture} color={tint} transparent alphaTest={0.5} toneMapped={false} {...bodyMat} />
        </mesh>
      )}
      {worn &&
        Object.entries(worn.textures).map(([id, texture]) => (
          <mesh key={id} ref={(m) => void (wearMeshes.current[id] = m)} visible={false}>
            <planeGeometry args={[1, 1]} />
            <meshBasicMaterial key={wearLit.onBeforeCompile ? "lit" : "flat"} map={texture} color={tint} transparent alphaTest={0.5} toneMapped={false} {...wearLit} />
          </mesh>
        ))}
      {held && (
        <mesh ref={propMesh} visible={false}>
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial key={propLit.onBeforeCompile ? "lit" : "flat"} map={held.texture} color={tint} transparent alphaTest={0.5} toneMapped={false} {...propLit} />
        </mesh>
      )}
      {handTex && (
        <mesh ref={handMesh} visible={false}>
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial key={bodyMat.onBeforeCompile ? `lit-${hairColor ?? ""}` : "flat"} map={handTex} color={tint} transparent alphaTest={0.5} toneMapped={false} {...bodyMat} />
        </mesh>
      )}
    </group>
  );
}

// 세트에 놓는 작은 도트 그림(지금은 구석의 Mochi 장식). 인물처럼 카메라를 정면으로 보게 세우고 발밑을 바닥 높이 y에 맞춘다
export function SpriteDecor({ src, x, y, z, platePpu, tint: tintRgb }: { src: string; x: number; y: number; z: number; platePpu?: number; tint?: [number, number, number] }) {
  const tint = useTint(tintRgb);
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    let alive = true;
    let t: THREE.Texture | null = null;
    loadTex(src).then((loaded) => {
      if (!alive) return;
      loaded.magFilter = THREE.NearestFilter;
      loaded.minFilter = THREE.NearestFilter;
      loaded.generateMipmaps = false;
      loaded.colorSpace = THREE.SRGBColorSpace;
      t = loaded;
      setTexture(loaded);
    });
    return () => {
      alive = false;
      t?.dispose();
    };
  }, [src]);
  const mesh = useRef<THREE.Mesh>(null);
  const at = useRef(new THREE.Vector3());
  useFrame((state) => {
    const image = texture?.image as { width: number; height: number } | undefined;
    if (!mesh.current || !image) return;
    const unit = 1 / (state.camera.zoom * state.viewport.dpr);
    const half = { x: (state.size.width * state.viewport.dpr) / 2, y: (state.size.height * state.viewport.dpr) / 2 };
    const v = at.current.set(platePpu ? x * platePpu * unit : x, y, z).applyMatrix4(state.camera.matrixWorldInverse);
    const left = Math.round(v.x / unit + half.x - image.width / 2);
    const bottom = Math.round(v.y / unit + half.y);
    v.x = (left + image.width / 2 - half.x) * unit;
    v.y = (bottom + image.height / 2 - half.y) * unit;
    mesh.current.position.copy(v.applyMatrix4(state.camera.matrixWorld));
    mesh.current.quaternion.copy(state.camera.quaternion);
    mesh.current.scale.set(image.width * unit, image.height * unit, 1);
  });
  if (!texture) return null;
  return (
    <mesh ref={mesh}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={texture} color={tint} transparent alphaTest={0.5} toneMapped={false} />
    </mesh>
  );
}

// 세트 배경 한 장(public/sprites/bg/<세트>-<낮밤>.png). 인물과 같은 화풍으로 그린 그림이라, 있으면 3D 벽·바닥·가구 대신 그린다.
// floor는 무대 바닥(y=0)에 닿는 줄, sky는 그림이 덮지 못한 위쪽을 칠할 색이다
// ppu는 세계 좌표 1이 그림에서 몇 칸인지. 인물 자리(placement.x)를 그림의 의자·문 자리에 맞추려고 그림마다 잰다
// seats는 의자가 있는 그림에서 좌석 윗면에 엉덩이가 닿는 점 [x, 줄]. left는 오른쪽을 보고 앉는 자리, right는 그 반대다.
// front가 있으면 인물 앞을 가리는 가구(카운터 등)만 남긴 같은 크기의 그림(<이름>-front.png)을 인물 사이에 한 겹 더 얹는다.
// behind는 카운터 윗면 줄이다. 카운터 안쪽에 선 사람은 키의 30%가 그 아래로 가려지게 세운다(사람·동물 키가 달라 비율로 잡는다)
export type PlateMeta = {
  width: number;
  height: number;
  floor: number;
  sky: string;
  ppu: number;
  seats?: Partial<Record<"left" | "right", [number, number]>>;
  // 서는 자리: 그림 속 가구를 피해 잡은 발 가운데 x. 있으면 세계 좌표(placement.x) 대신 쓴다
  stands?: Partial<Record<"left" | "right", number>>;
  front?: boolean;
  behind?: number;
  // 캐릭터·소품·꾸미기 그림에 곱하는 색(sRGB 0~1). 배경 색 기운을 살짝 입히고 저녁에는 어둡게 해 인물이 배경에서 떠 보이지 않게 한다
  tint?: [number, number, number];
  // 장면의 깃발(flags)이나 장식(decor) id가 켜질 때만 얹는 덧그림. [그림 이름(bg/extras/<이름>.png), 왼쪽 x, 위 y]
  extras?: Record<string, [string, number, number][]>;
  // 배경 위에서 계속 도는 덧그림(창빛 속 나뭇잎 그림자 등). 같은 크기 칸을 cols x rows 격자로 묶은 그림(bg/extras/<이름>.png)을 fps로 넘긴다
  // when이 있으면 그 깃발·장식 id 중 하나가 켜졌을 때만 돈다(크리스마스 장면의 창밖 눈). over면 다른 도는 덧그림 앞에 둔다
  loops?: { name: string; x: number; y: number; cols: number; rows: number; frames: number; fps: number; when?: string[]; over?: boolean }[];

};
type Plate = { meta: PlateMeta; texture: THREE.Texture; front?: THREE.Texture };

const cornerAt = new THREE.Vector3();
// 배경 그림의 왼쪽·아래 모서리(화면 픽셀, 아래에서 위로 센다). 바닥 줄이 무대 바닥에, 가로 가운데가 무대 가운데에 온다.
// 배경과 앉은 인물이 같은 계산을 써야 좌석이 칸 단위로 맞는다
export function plateCorner(state: RootState, { width, height, floor }: PlateMeta) {
  const unit = 1 / (state.camera.zoom * state.viewport.dpr);
  const half = { x: (state.size.width * state.viewport.dpr) / 2, y: (state.size.height * state.viewport.dpr) / 2 };
  const v = cornerAt.set(0, 0, -1.25).applyMatrix4(state.camera.matrixWorldInverse);
  return { left: Math.round(v.x / unit + half.x - width / 2), bottom: Math.round(v.y / unit + half.y - (height - floor)), z: v.z };
}

// 배경의 tint를 재질 색으로 바꾼다. sRGB 값으로 넣어야 화면에서 그림판의 곱하기와 같은 결과가 된다
export function useTint(tint?: [number, number, number]) {
  const key = tint?.join(",") ?? "";
  return useMemo(() => {
    const [r, g, b] = key ? key.split(",").map(Number) : [1, 1, 1];
    return new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
  }, [key]);
}

const plates = new Map<string, Promise<Plate | null>>();
const loadTexture = (url: string) =>
  loadTex(url).then((texture) => {
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  });
// 마지막으로 받다가 실패한 배경 그림(그림이 없는 것은 빼고 네트워크·CDN 오류만). 썸네일은 그 세트 배경이 실패한 채 찍혔으면 기기에 남기지 않는다
const failedPlates = new Set<string>();
export const plateFailed = (set: string, time: string) => failedPlates.has(`${set}-${time}`) || failedPlates.has(`${set}-day`);
function loadPlate(name: string) {
  let p = plates.get(name);
  if (!p) {
    p = trackedFetch(sprite(`bg/${name}.json`))
      .then((r) => {
        // 그림이 없는 세트(노래방·스튜디오의 저녁 등)는 실패가 아니다. 낮 그림으로 넘어간다
        if (r.status === 404 || r.status === 403) return null;
        if (!r.ok) throw new Error(name);
        return r.json() as Promise<PlateMeta>;
      })
      .then(async (meta) => {
        if (!meta) return null;
        const [texture, front] = await Promise.all([loadTexture(sprite(`bg/${name}.png`)), meta.front ? loadTexture(sprite(`bg/${name}-front.png`)) : undefined]);
        failedPlates.delete(name);
        return { meta, texture, front };
      })
      .catch(() => {
        // 한 번 실패를 기억해 두면 그 방문 내내 모든 무대·썸네일이 배경 없이 그려졌다(12/05). 다음에 다시 받게 지운다
        failedPlates.add(name);
        plates.delete(name);
        return null;
      });
    plates.set(name, p);
  }
  return p;
}

// 이 세트의 배경 그림. 밤 그림이 없으면 낮 그림을 쓴다. 아직 모르면 undefined, 없으면 null
export function usePlate(set: string, time: string, on: boolean) {
  const [plate, setPlate] = useState<{ key: string; value: Plate | null } | null>(null);
  const key = `${set}-${time}`;
  useEffect(() => {
    if (!on) return;
    let alive = true;
    loadPlate(key)
      .then((p) => p ?? (time === "day" ? null : loadPlate(`${set}-day`)))
      .then((value) => alive && setPlate({ key, value }));
    return () => {
      alive = false;
    };
  }, [key, set, time, on]);
  if (!on) return null;
  return plate?.key === key ? plate.value : undefined;
}

// 배경 그림을 카메라 정면에 1:1 도트로 세운다. 바닥 줄이 무대 바닥에 오게 하고, 가로 가운데를 무대 가운데에 맞춘다
// 앞 레이어는 카운터 안쪽 사람(z -0.65)과 손님(z 0) 사이 깊이에 둔다
const FRONT_Z = -0.3;
const frontAt = new THREE.Vector3();

const extraTextures = new Map<string, Promise<THREE.Texture | null>>();
function loadExtra(name: string) {
  let p = extraTextures.get(name);
  if (!p) {
    p = loadTexture(sprite(`bg/extras/${name}.png`)).catch(() => null);
    extraTextures.set(name, p);
  }
  return p;
}

// 덧그림 하나. 배경과 같은 모서리에서 칸 단위로 자리를 잡고, 배경 바로 앞에 둔다
function PlateExtra({ meta, name, x, y }: { meta: PlateMeta; name: string; x: number; y: number }) {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    let alive = true;
    loadExtra(name).then((t) => alive && setTexture(t));
    return () => {
      alive = false;
    };
  }, [name]);
  const mesh = useRef<THREE.Mesh>(null);
  const at = useRef(new THREE.Vector3());
  useFrame((state) => {
    const image = texture?.image as { width: number; height: number } | undefined;
    if (!mesh.current || !image) return;
    const unit = 1 / (state.camera.zoom * state.viewport.dpr);
    const half = { x: (state.size.width * state.viewport.dpr) / 2, y: (state.size.height * state.viewport.dpr) / 2 };
    const { left, bottom } = plateCorner(state, meta);
    const depth = at.current.set(0, 0, EXTRA_Z).applyMatrix4(state.camera.matrixWorldInverse).z;
    const v = at.current.set((left + x + image.width / 2 - half.x) * unit, (bottom + meta.height - y - image.height / 2 - half.y) * unit, depth);
    mesh.current.position.copy(v.applyMatrix4(state.camera.matrixWorld));
    mesh.current.quaternion.copy(state.camera.quaternion);
    mesh.current.scale.set(image.width * unit, image.height * unit, 1);
  });
  if (!texture) return null;
  return (
    <mesh ref={mesh}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={texture} transparent alphaTest={0.5} toneMapped={false} />
    </mesh>
  );
}
const EXTRA_Z = -1.2;

// 머리 둘레 별 고리. pixelfx status/stunned를 ~/dev/nuanci-art/tools/pixelfx-bake.mjs로 구운 칸 그림(sprites/fx/)이다.
// 고리 폭은 머리 폭에 맞춰 넓혔고 도트 크기는 그대로, 외곽선은 무대 잉크 색이다. 뒤쪽 반과 앞쪽 반을 따로 구워 인물 뒤·앞에 둔다
const RING_W = 80;
const RING = { w: RING_W, h: 40, cols: 10, rows: 3, frames: 30, fps: 15 };

type FxPlace = { left: number; bottom: number; z: number };
const fxTextures = new Map<string, Promise<THREE.Texture | null>>();
// 구운 효과 칸 그림 하나를 칸 단위 자리에 두고 시계에 맞춰 칸을 넘긴다. place가 효과 칸의 왼쪽·아래 모서리(캔버스 픽셀)와 깊이를 준다
function BakedFx({ name, w, h, cols, rows, frames, fps, place }: { name: string; w: number; h: number; cols: number; rows: number; frames: number; fps: number; place: (state: RootState) => FxPlace | null }) {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    let alive = true;
    let p = fxTextures.get(name);
    if (!p) {
      p = loadTexture(sprite(`fx/${name}.png`)).catch(() => null);
      fxTextures.set(name, p);
    }
    p.then((t) => {
      if (!alive || !t) return;
      const own = t.clone();
      own.repeat.set(1 / cols, 1 / rows);
      setTexture(own);
    });
    return () => {
      alive = false;
    };
  }, [name, cols, rows]);
  const mesh = useRef<THREE.Mesh>(null);
  const at = useRef(new THREE.Vector3());
  useFrame((state) => {
    if (!mesh.current || !texture) return;
    const p = place(state);
    mesh.current.visible = Boolean(p);
    if (!p) return;
    const cell = Math.floor(state.clock.elapsedTime * fps) % frames;
    texture.offset.set((cell % cols) / cols, 1 - (Math.floor(cell / cols) + 1) / rows);
    const unit = 1 / (state.camera.zoom * state.viewport.dpr);
    const half = { x: (state.size.width * state.viewport.dpr) / 2, y: (state.size.height * state.viewport.dpr) / 2 };
    const v = at.current.set((p.left + w / 2 - half.x) * unit, (p.bottom + h / 2 - half.y) * unit, p.z);
    mesh.current.position.copy(v.applyMatrix4(state.camera.matrixWorld));
    mesh.current.quaternion.copy(state.camera.quaternion);
    mesh.current.scale.set(w * unit, h * unit, 1);
  });
  if (!texture) return null;
  return (
    <mesh ref={mesh} visible={false}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={texture} transparent alphaTest={0.5} toneMapped={false} />
    </mesh>
  );
}
// 도는 덧그림은 배경 바로 앞, 크리스마스 장식 같은 덧그림 뒤에 둔다
const LOOP_Z = -1.22;
const LOOP_OVER_Z = -1.21;

// 도는 덧그림 하나. 격자 그림을 칸 크기로 잘라 보이고 시계에 맞춰 칸을 넘긴다. 칸은 늘 정수 칸 자리에 놓인다
function PlateLoop({ meta, loop }: { meta: PlateMeta; loop: NonNullable<PlateMeta["loops"]>[number] }) {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    let alive = true;
    loadExtra(loop.name).then((t) => {
      if (!alive || !t) return;
      // 같은 그림을 여러 무대(썸네일 포함)가 함께 쓰므로 칸 자리는 복사본에만 적는다
      const own = t.clone();
      own.repeat.set(1 / loop.cols, 1 / loop.rows);
      setTexture(own);
    });
    return () => {
      alive = false;
    };
  }, [loop.name, loop.cols, loop.rows]);
  const mesh = useRef<THREE.Mesh>(null);
  const at = useRef(new THREE.Vector3());
  useFrame((state) => {
    const image = texture?.image as { width: number; height: number } | undefined;
    if (!mesh.current || !texture || !image) return;
    const cell = Math.floor(state.clock.elapsedTime * loop.fps) % loop.frames;
    texture.offset.set((cell % loop.cols) / loop.cols, 1 - (Math.floor(cell / loop.cols) + 1) / loop.rows);
    const w = image.width / loop.cols, h = image.height / loop.rows;
    const unit = 1 / (state.camera.zoom * state.viewport.dpr);
    const half = { x: (state.size.width * state.viewport.dpr) / 2, y: (state.size.height * state.viewport.dpr) / 2 };
    const { left, bottom } = plateCorner(state, meta);
    const depth = at.current.set(0, 0, loop.over ? LOOP_OVER_Z : LOOP_Z).applyMatrix4(state.camera.matrixWorldInverse).z;
    const v = at.current.set((left + loop.x + w / 2 - half.x) * unit, (bottom + meta.height - loop.y - h / 2 - half.y) * unit, depth);
    mesh.current.position.copy(v.applyMatrix4(state.camera.matrixWorld));
    mesh.current.quaternion.copy(state.camera.quaternion);
    mesh.current.scale.set(w * unit, h * unit, 1);
  });
  if (!texture) return null;
  return (
    <mesh ref={mesh}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={texture} transparent alphaTest={0.5} toneMapped={false} />
    </mesh>
  );
}

// on: 이 장면에서 켜진 깃발과 장식 id. 배경 설명의 extras 중 켜진 것만 얹는다
// reduced: 움직임 줄이기를 켰으면 도는 덧그림을 빼고 배경(첫 칸과 같은 그림)만 둔다
export function SpritePlate({ plate, on, reduced }: { plate: Plate; on?: Set<string>; reduced?: boolean }) {
  const mesh = useRef<THREE.Mesh>(null);
  const front = useRef<THREE.Mesh>(null);
  const at = useRef(new THREE.Vector3());
  const extras = Object.entries(plate.meta.extras ?? {}).flatMap(([key, list]) => (on?.has(key) ? list : []));

  useFrame((state) => {
    if (!mesh.current) return;
    const { width, height } = plate.meta;
    const unit = 1 / (state.camera.zoom * state.viewport.dpr);
    const half = { x: (state.size.width * state.viewport.dpr) / 2, y: (state.size.height * state.viewport.dpr) / 2 };
    const { left, bottom, z } = plateCorner(state, plate.meta);
    // 앞 레이어도 같은 칸에 맞추고 깊이만 다르게 둔다
    for (const [m, depth] of [
      [mesh.current, z],
      [front.current, frontAt.set(0, 0, FRONT_Z).applyMatrix4(state.camera.matrixWorldInverse).z],
    ] as const) {
      if (!m) continue;
      const v = at.current.set((left + width / 2 - half.x) * unit, (bottom + height / 2 - half.y) * unit, depth);
      m.position.copy(v.applyMatrix4(state.camera.matrixWorld));
      m.quaternion.copy(state.camera.quaternion);
      m.scale.set(width * unit, height * unit, 1);
    }
  });
  return (
    <>
      <mesh ref={mesh} renderOrder={-1}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={plate.texture} toneMapped={false} />
      </mesh>
      {!reduced && plate.meta.loops?.filter((loop) => !loop.when || loop.when.some((key) => on?.has(key))).map((loop) => <PlateLoop key={loop.name} meta={plate.meta} loop={loop} />)}
      {extras.map(([name, x, y]) => (
        <PlateExtra key={`${name}-${x}-${y}`} meta={plate.meta} name={name} x={x} y={y} />
      ))}
      {plate.front && (
        <mesh ref={front}>
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial map={plate.front} transparent alphaTest={0.5} toneMapped={false} />
        </mesh>
      )}
    </>
  );
}

const toRgb = (hex: string) => new THREE.Vector3(parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255);
// 주인공 머리색: 머리 칸만 원래 밝기(sRGB)를 시트의 머리 밝기 범위에 맞춰 0~1로 펴고, 고른 색의 어두운·가운데·밝은 세 색 사이에 옮겨 칠한다.
// 칸마다 원래 밝기 단계가 그대로라 도트 명암이 남는다. 배경 tint(재질 색)는 다시 곱한다
function useHairColor(mask: THREE.Texture | null, range: SpriteMeta["hair"], id: string | null | undefined) {
  const lo = range?.lo;
  const hi = range?.hi;
  return useMemo(() => {
    const color = findHairColor(id);
    if (!mask || !color || lo === undefined || hi === undefined) return {};
    const uniforms = {
      uHairMask: { value: mask },
      uHairDark: { value: toRgb(color.ramp[0]) },
      uHairMid: { value: toRgb(color.ramp[1]) },
      uHairLight: { value: toRgb(color.ramp[2]) },
      uHairLo: { value: lo },
      uHairHi: { value: hi },
    };
    return {
      customProgramCacheKey: () => "nuanci-hair",
      onBeforeCompile: (shader: THREE.WebGLProgramParametersWithUniforms) => {
        Object.assign(shader.uniforms, uniforms);
        shader.fragmentShader = shader.fragmentShader
          .replace(
            "void main() {",
            "uniform sampler2D uHairMask;\nuniform vec3 uHairDark;\nuniform vec3 uHairMid;\nuniform vec3 uHairLight;\nuniform float uHairLo;\nuniform float uHairHi;\nvoid main() {",
          )
          .replace(
            "#include <map_fragment>",
            `#include <map_fragment>
            if (texture2D(uHairMask, vMapUv).r > 0.5) {
              vec3 src = pow(max(texture2D(map, vMapUv).rgb, 0.0), vec3(1.0 / 2.2));
              float t = clamp((dot(src, vec3(0.299, 0.587, 0.114)) - uHairLo) / max(uHairHi - uHairLo, 0.01), 0.0, 1.0);
              vec3 c = t < 0.5 ? mix(uHairDark, uHairMid, t * 2.0) : mix(uHairMid, uHairLight, t * 2.0 - 1.0);
              diffuseColor.rgb = pow(c, vec3(2.2)) * diffuse;
            }`,
          );
      },
    };
  }, [mask, id, lo, hi]);
}
