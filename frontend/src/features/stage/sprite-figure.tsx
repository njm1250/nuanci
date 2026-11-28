"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import * as THREE from "three";
import type { Expression, Motion } from "@/features/scene/types";
import type { CastId, Placement, PropId, Worn } from "./types";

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
  motions: Partial<Record<Motion, { frames: number[]; fps: number; loop: boolean }>>;
  // 칸마다 머리 기준점 [정수리 줄, 머리 가운데 x]. 주인공 시트에만 있고, 꾸미기 아이템을 얹을 때 쓴다
  anchors?: ([number, number] | null)[];
};

// 꾸미기 아이템 그림(public/sprites/wear.png)과 머리 기준점에서의 자리.
// top: 아이템 아래쪽이 정수리+dy, center: 가운데가 정수리+dy, below: 위쪽이 정수리+dy. dx는 보는 쪽으로 민 칸 수
type WearMeta = {
  width: number;
  height: number;
  items: Record<string, { x: number; y: number; w: number; h: number; place: "top" | "center" | "below"; dy: number; dx: number }>;
};

const KEY = "nuanci.sprites";
const subscribe = (on: () => void) => {
  window.addEventListener("storage", on);
  return () => window.removeEventListener("storage", on);
};
const readOn = () => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};

// 도트 캐릭터로 그릴지. 아직 시험 중이라 기기에 nuanci.sprites=1 을 둔 사람에게만 켠다
export function useSpritesOn() {
  return useSyncExternalStore(subscribe, readOn, () => false);
}

const cache = new Map<string, Promise<{ meta: SpriteMeta; texture: THREE.Texture } | null>>();
// 시트를 한 번만 받는다. 앉은 자세 시트처럼 아직 없는 그림이면 null을 돌려줘서 기존 3D 인물로 그리게 한다
function loadSprite(name: string) {
  let p = cache.get(name);
  if (!p) {
    p = Promise.all([
      fetch(`/sprites/${name}.json`).then((r) => {
        if (!r.ok) throw new Error(name);
        return r.json() as Promise<SpriteMeta>;
      }),
      new THREE.TextureLoader().loadAsync(`/sprites/${name}.png`),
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
    fetch("/sprites/props.json").then((r) => {
      if (!r.ok) throw new Error("props");
      return r.json() as Promise<PropsMeta>;
    }),
    new THREE.TextureLoader().loadAsync("/sprites/props.png"),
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
    fetch("/sprites/wear.json").then((r) => {
      if (!r.ok) throw new Error("wear");
      return r.json() as Promise<WearMeta>;
    }),
    new THREE.TextureLoader().loadAsync("/sprites/wear.png"),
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
}) {
  const sit = placement.posture === "sit";
  const name = sit ? `${id}-sit` : id;
  const [missing, setMissing] = useState<string | null>(null);
  const [sprite, setSprite] = useState<{ meta: SpriteMeta; texture: THREE.Texture } | null>(null);
  // 칸을 바꿀 때마다 텍스처 offset을 고쳐 쓴다. 상태 값은 고칠 수 없어서 같은 텍스처를 ref로도 들고 있는다
  const tex = useRef<THREE.Texture | null>(null);
  useEffect(() => {
    let alive = true;
    let texture: THREE.Texture | null = null;
    loadSprite(name).then((s) => {
      if (!alive) return;
      if (!s) return setMissing(name);
      texture = s.texture.clone();
      texture.repeat.set(1 / s.meta.cols, 1 / Math.ceil(s.meta.count / s.meta.cols));
      texture.needsUpdate = true;
      tex.current = texture;
      setSprite({ meta: s.meta, texture });
    });
    return () => {
      alive = false;
      texture?.dispose();
    };
  }, [name]);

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
  const [worn, setWorn] = useState<{ meta: WearMeta; textures: Record<string, THREE.Texture> } | null>(null);
  const wearIds = (wear ?? []).map((w) => w.id).join(",");
  useEffect(() => {
    let alive = true;
    const made: THREE.Texture[] = [];
    if (!wearIds) return;
    loadWear().then((s) => {
      if (!alive || !s) return;
      const textures: Record<string, THREE.Texture> = {};
      for (const id of wearIds.split(",")) {
        const box = s.meta.items[id];
        if (!box) continue;
        const t = s.texture.clone();
        t.repeat.set(box.w / s.meta.width, box.h / s.meta.height);
        t.offset.set(box.x / s.meta.width, 1 - (box.y + box.h) / s.meta.height);
        t.needsUpdate = true;
        textures[id] = t;
        made.push(t);
      }
      setWorn({ meta: s.meta, textures });
    });
    return () => {
      alive = false;
      made.forEach((t) => t.dispose());
    };
  }, [wearIds]);
  const wearMeshes = useRef<Record<string, THREE.Mesh | null>>({});
  const wearAt = useRef(new THREE.Vector3());
  const propAt = useRef(new THREE.Vector3());

  const mesh = useRef<THREE.Mesh>(null!);
  const started = useRef({ key: motionKey, at: 0 });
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
      if (face !== undefined) return face;
      return reduced ? meta.idle.frames[0] : meta.idle.frames[Math.floor(now * meta.idle.fps) % meta.idle.frames.length];
    };
    let index = rest();
    // 앉은 자세 시트에는 동작 줄이 없어서, 앉아 있는 동안에는 표정과 숨쉬기만 보여 준다
    const m = motion !== "idle" ? meta.motions[motion] : undefined;
    if (m && !reduced) {
      const step = Math.floor((now - started.current.at) * m.fps);
      if (m.loop) index = m.frames[step % m.frames.length];
      else if (step < m.frames.length) index = m.frames[step];
    }
    setCell(texture, meta, index);

    // 무대 한 칸의 크기(세계 좌표). Figure와 같은 계산이다
    const unit = 1 / (state.camera.zoom * state.viewport.dpr);
    const size = meta.cell * unit;
    mesh.current.scale.set(size * flip, size, 1);
    mesh.current.quaternion.copy(state.camera.quaternion);

    // 발 밑(불투명한 맨 아래 줄)이 바닥에 닿게 판의 가운데를 정하고, 카메라 기준 좌표에서 픽셀 격자에 맞춘다
    view.set(placement.x, baseY + (meta.bottom + 1 - meta.cell / 2) * unit, baseZ).applyMatrix4(state.camera.matrixWorldInverse);
    const half = { x: (state.size.width * state.viewport.dpr) / 2, y: (state.size.height * state.viewport.dpr) / 2 };
    view.x = (Math.round(view.x / unit + half.x - meta.cell / 2) - half.x + meta.cell / 2) * unit;
    view.y = (Math.round(view.y / unit + half.y - meta.cell / 2) - half.y + meta.cell / 2) * unit;
    // 화면 기준 좌표(칸 단위)는 소품 자리를 잡을 때 다시 쓴다
    const cellLeft = view.x / unit + half.x - meta.cell / 2;
    const cellBottom = view.y / unit + half.y - meta.cell / 2;
    const viewZ = view.z;
    mesh.current.position.copy(view.applyMatrix4(state.camera.matrixWorld));

    // 소품: 몸 앞쪽 손 높이. 인물과 같은 방식으로 왼쪽·아래 모서리를 화면 픽셀에 맞춘다
    const box = prop && held ? held.meta.props[prop] : undefined;
    if (propMesh.current) propMesh.current.visible = Boolean(box && propTex.current);
    if (box && propTex.current && propMesh.current) {
      const t = propTex.current;
      t.repeat.set(box.w / held!.meta.width, box.h / held!.meta.height);
      t.offset.set(box.x / held!.meta.width, 1 - (box.y + box.h) / held!.meta.height);
      const feet = cellBottom + (meta.cell - (meta.bottom + 1));
      const height = meta.bottom - meta.top + 1;
      const cx = cellLeft + meta.cell / 2 + flip * (sit ? 14 : 12);
      const cy = feet + height * (sit ? 0.34 : 0.4);
      const left = Math.round(cx - box.w / 2);
      const bottom = Math.round(cy - box.h / 2);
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

    if (target) target.set(placement.x, baseY + (meta.bottom - meta.top + 1) * unit + 0.12, placement.z ?? 0);
  });

  if (missing === name) return <>{fallback}</>;
  return (
    <group>
      {ground && baseY === 0 && !sit && (
        <mesh position={[placement.x, -0.05, 1.215]} scale={[0.3, 0.04, 1]}>
          <circleGeometry args={[1, 20]} />
          <meshBasicMaterial color={new THREE.Color(ground).multiplyScalar(0.76)} />
        </mesh>
      )}
      {sprite && (
        <mesh ref={mesh}>
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial map={sprite.texture} transparent alphaTest={0.5} toneMapped={false} />
        </mesh>
      )}
      {worn &&
        Object.entries(worn.textures).map(([id, texture]) => (
          <mesh key={id} ref={(m) => void (wearMeshes.current[id] = m)} visible={false}>
            <planeGeometry args={[1, 1]} />
            <meshBasicMaterial map={texture} transparent alphaTest={0.5} toneMapped={false} />
          </mesh>
        ))}
      {held && (
        <mesh ref={propMesh} visible={false}>
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial map={held.texture} transparent alphaTest={0.5} toneMapped={false} />
        </mesh>
      )}
    </group>
  );
}

// 세트에 놓는 작은 도트 그림(지금은 구석의 Mochi 장식). 인물처럼 카메라를 정면으로 보게 세우고 발밑을 바닥 높이 y에 맞춘다
export function SpriteDecor({ src, x, y, z }: { src: string; x: number; y: number; z: number }) {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    let alive = true;
    let t: THREE.Texture | null = null;
    new THREE.TextureLoader().loadAsync(src).then((loaded) => {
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
    const v = at.current.set(x, y, z).applyMatrix4(state.camera.matrixWorldInverse);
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
      <meshBasicMaterial map={texture} transparent alphaTest={0.5} toneMapped={false} />
    </mesh>
  );
}
