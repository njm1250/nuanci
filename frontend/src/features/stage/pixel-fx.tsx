"use client";

import { type RootState, useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { clearFrame, composite, createFrame, createFx, type PixelFxModule } from "pixelfx";

// pixelfx 효과 하나를 무대에 그린다(실험). 효과가 매 칸 그린 픽셀을 w×h 텍스처로 올려, 무대 한 칸 = 효과 한 칸으로 세운다.
// 도트 원칙대로 효과의 번지는 빛 층은 버리고(lightK 0), 반투명 칸은 반을 기준으로 있음·없음으로 자른다.
// mask를 주면 그 사각형들(효과 칸 좌표, 위에서 아래로) 안만 남긴다. 창 유리 안에만 눈이 내리게 할 때 쓴다
export type FxPlace = { left: number; bottom: number; z: number };

export function PixelFx({
  module,
  w,
  h,
  options,
  layer,
  mask,
  cut = 128,
  shadow,
  place,
}: {
  module: PixelFxModule;
  w: number;
  h: number;
  options: Record<string, unknown>;
  // both면 뒤·앞 층을 한 칸에 같이 그린다
  layer: "back" | "front" | "both";
  mask?: [number, number, number, number][];
  // 이 투명도(0~255) 이상인 칸을 남긴다. 기본은 반(128). 흐린 점이 많은 눈은 낮춰서 남긴다
  cut?: number;
  // 주면 남은 칸의 아래·오른쪽 빈칸에 이 색(#rgb 16진수)으로 1칸 그림자를 찍는다. 흰 눈이 밝은 유리에 묻히지 않게 한다
  shadow?: number;
  // 효과 칸의 왼쪽·아래 모서리(캔버스 픽셀, 아래에서 위로)와 깊이(카메라 기준 z). null이면 숨긴다
  place: (state: RootState) => FxPlace | null;
}) {
  const optionsKey = JSON.stringify(options);
  const maskKey = JSON.stringify(mask ?? null);
  // 매 칸 고치는 버퍼와 텍스처는 ref로 들고 고친다. 텍스처는 만든 뒤 재질에 바로 끼운다
  const live = useRef<{ fx: ReturnType<typeof createFx>; frame: ReturnType<typeof createFrame>; scratch: Uint8Array; texture: THREE.DataTexture; keep: Uint8Array | null } | null>(null);
  const material = useRef<THREE.MeshBasicMaterial>(null);
  useEffect(() => {
    const t = new THREE.DataTexture(new Uint8Array(w * h * 4), w, h, THREE.RGBAFormat);
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.colorSpace = THREE.SRGBColorSpace;
    const rects = JSON.parse(maskKey) as [number, number, number, number][] | null;
    let keep: Uint8Array | null = null;
    if (rects) {
      keep = new Uint8Array(w * h);
      for (const [x0, y0, x1, y1] of rects) for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) keep.fill(1, y * w + Math.max(0, x0), y * w + Math.min(w, x1));
    }
    live.current = { fx: createFx(module, JSON.parse(optionsKey)), frame: createFrame(w, h), scratch: new Uint8Array(w * h * 4), texture: t, keep };
    if (material.current) {
      material.current.map = t;
      material.current.needsUpdate = true;
    }
    return () => {
      live.current = null;
      t.dispose();
    };
  }, [module, optionsKey, maskKey, w, h]);
  const mesh = useRef<THREE.Mesh>(null);
  const at = useRef(new THREE.Vector3());

  useFrame((state, dt) => {
    const l = live.current;
    if (!mesh.current || !l) return;
    const { fx, frame, scratch, keep } = l;
    const p = place(state);
    mesh.current.visible = Boolean(p);
    if (!p) return;
    fx.update(Math.min(dt, 0.1));
    clearFrame(frame);
    fx.draw(frame, layer === "both" ? undefined : layer);
    composite(frame, scratch, null, 0);
    // 효과 칸은 위에서 아래로, 텍스처는 아래에서 위로 줄을 센다
    const out = l.texture.image.data as Uint8Array;
    for (let y = 0; y < h; y++) {
      const src = y * w * 4;
      const dst = (h - 1 - y) * w * 4;
      for (let x = 0; x < w; x++) {
        const i = src + x * 4;
        const o = dst + x * 4;
        const on = scratch[i + 3] >= cut && (!keep || keep[y * w + x]);
        out[o] = scratch[i];
        out[o + 1] = scratch[i + 1];
        out[o + 2] = scratch[i + 2];
        out[o + 3] = on ? 255 : 0;
      }
    }
    if (shadow !== undefined) {
      // 텍스처 줄은 아래에서 위로라, 그림의 한 칸 아래는 텍스처의 한 줄 앞이다
      for (let y = 1; y < h; y++)
        for (let x = 0; x < w - 1; x++) {
          const o = (y * w + x) * 4;
          if (out[o + 3] !== 255 || out[o + 3 + 1] === undefined) continue;
          for (const t of [((y - 1) * w + x) * 4, (y * w + x + 1) * 4]) {
            const fx2 = (t / 4) % w;
            const fy = h - 1 - Math.floor(t / 4 / w);
            if (out[t + 3] === 255 || (keep && !keep[fy * w + fx2])) continue;
            out[t] = (shadow >> 16) & 255;
            out[t + 1] = (shadow >> 8) & 255;
            out[t + 2] = shadow & 255;
            out[t + 3] = 254;
          }
        }
      for (let i = 3; i < out.length; i += 4) if (out[i] === 254) out[i] = 255;
    }
    l.texture.needsUpdate = true;
    const unit = 1 / (state.camera.zoom * state.viewport.dpr);
    const half = { x: (state.size.width * state.viewport.dpr) / 2, y: (state.size.height * state.viewport.dpr) / 2 };
    const v = at.current.set((p.left + w / 2 - half.x) * unit, (p.bottom + h / 2 - half.y) * unit, p.z);
    mesh.current.position.copy(v.applyMatrix4(state.camera.matrixWorld));
    mesh.current.quaternion.copy(state.camera.quaternion);
    mesh.current.scale.set(w * unit, h * unit, 1);
    state.invalidate();
  });

  return (
    <mesh ref={mesh} visible={false}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial ref={material} transparent alphaTest={0.5} toneMapped={false} />
    </mesh>
  );
}
