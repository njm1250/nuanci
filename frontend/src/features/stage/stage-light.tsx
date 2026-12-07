"use client";

import { useFrame } from "@react-three/fiber";
import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import * as THREE from "three";
import type { PlateMeta } from "./sprite-figure";

// 움직이는 빛(실험). 도트 그림마다 노멀맵(public/sprites/normals/<같은 이름>.png)을 두고, 무대의 점광원으로 칸마다 명암을 계산한다.
// 도트 원칙대로 부드러운 그라데이션 대신 단을 끊어 칠하고, 단 경계에만 체크무늬를 넣는다.
// 빛 쪽은 원래 그림 그대로 두고 반대쪽만 푸른 그늘로 낮춘다(밝히면 피부가 하얗게 바랬다). 빛 웅덩이(pool)는 평평한 면도 밝힌다
export type PlateLight = {
  // 배경 그림 칸 좌표(왼쪽 위 기준)와 그림 앞으로 떨어진 높이(칸), 닿는 반경(칸)
  x: number;
  y: number;
  z?: number;
  r: number;
  // 빛 웅덩이 색(sRGB 0~1). 없으면 명암만 만든다
  pool?: [number, number, number];
  // 좌우로 흔들리는 폭(칸)과 한 번 오가는 시간(초). 노래방 조명처럼 움직이는 빛
  sway?: [number, number];
};

const MAX = 4;
const KEY = "nuanci.light";
const subscribe = (on: () => void) => {
  window.addEventListener("storage", on);
  return () => window.removeEventListener("storage", on);
};
// 주소에 ?light=1(세트 빛), ?light=mouse(누른 곳·커서를 따라오는 빛), ?light=0(끔)을 붙여 열면 기기에 기억한다
const readMode = () => {
  try {
    const asked = new URLSearchParams(location.search).get("light");
    if (asked === "1" || asked === "0" || asked === "mouse") localStorage.setItem(KEY, asked);
    return localStorage.getItem(KEY) ?? "0";
  } catch {
    return "0";
  }
};
export function useLightMode() {
  return useSyncExternalStore(subscribe, readMode, () => "0");
}

export type LightUniforms = {
  uLightPos: { value: THREE.Vector4[] };
  uLightPool: { value: THREE.Vector3[] };
};
export const LightContext = createContext<LightUniforms | null>(null);

export function makeLightUniforms(): LightUniforms {
  return {
    uLightPos: { value: Array.from({ length: MAX }, () => new THREE.Vector4()) },
    uLightPool: { value: Array.from({ length: MAX }, () => new THREE.Vector3()) },
  };
}

// 세트에 빛이 적혀 있지 않으면 인물 그림의 빛 방향(왼쪽 위 창)에 해를 하나 둔다
const DEFAULT_LIGHTS: PlateLight[] = [{ x: -60, y: 40, z: 90, r: 900 }];

// 빛 위치를 매 칸 화면 픽셀(gl_FragCoord)로 옮겨 적는다. 캔버스는 무대 한 칸 = 그리기 픽셀 하나로 그려서 gl_FragCoord가 곧 무대 칸이다
export function StageLights({ uniforms, meta, corner, mode }: { uniforms: LightUniforms; meta?: PlateMeta; corner: (s: Parameters<Parameters<typeof useFrame>[0]>[0]) => { left: number; bottom: number }; mode: string }) {
  const lights = (meta as (PlateMeta & { lights?: PlateLight[] }) | undefined)?.lights ?? DEFAULT_LIGHTS;
  const moving = mode === "mouse" || lights.some((l) => l.sway);
  useFrame((state) => {
    const h = state.size.height * state.viewport.dpr;
    const w = state.size.width * state.viewport.dpr;
    const c = meta ? corner(state) : { left: 0, bottom: 0 };
    const top = c.bottom + (meta?.height ?? h);
    const t = state.clock.elapsedTime;
    const list = mode === "mouse" ? [{ x: 0, y: 0, z: 30, r: 240, pool: [0.5, 0.42, 0.26] as [number, number, number] }] : lights.slice(0, MAX);
    list.forEach((l, i) => {
      let x = c.left + l.x;
      let y = top - l.y;
      if (mode === "mouse") {
        x = ((state.pointer.x + 1) / 2) * w;
        y = ((state.pointer.y + 1) / 2) * h;
      } else if (l.sway) {
        x += Math.sin((t / l.sway[1]) * Math.PI * 2) * l.sway[0];
      }
      uniforms.uLightPos.value[i].set(Math.round(x), Math.round(y), l.z ?? 40, l.r);
      const p = l.pool ?? [0, 0, 0];
      // 셰이더는 선형 색으로 계산한다
      uniforms.uLightPool.value[i].set(p[0], p[1], p[2]);
    });
    // 쓰지 않는 자리는 반경 0으로 둬 셰이더가 건너뛴다
    for (let i = list.length; i < MAX; i++) uniforms.uLightPos.value[i].set(0, 0, 1, 0);
    if (moving) state.invalidate();
  });
  return null;
}

const normalCache = new Map<string, Promise<THREE.Texture | null>>();
// 노멀맵 한 장. 없으면 null(그 그림은 빛을 받지 않는다)
export function loadNormal(url: string) {
  let p = normalCache.get(url);
  if (!p) {
    p = new THREE.TextureLoader()
      .loadAsync(url)
      .then((t) => {
        t.magFilter = THREE.NearestFilter;
        t.minFilter = THREE.NearestFilter;
        t.generateMipmaps = false;
        t.colorSpace = THREE.NoColorSpace;
        return t;
      })
      .catch(() => null);
    normalCache.set(url, p);
  }
  return p;
}

export function useNormal(url: string | null) {
  const [got, setGot] = useState<{ url: string; tex: THREE.Texture | null } | null>(null);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    loadNormal(url).then((tex) => alive && setGot({ url, tex }));
    return () => {
      alive = false;
    };
  }, [url]);
  return url && got?.url === url ? got.tex : null;
}

const FRAG = /* glsl */ `
uniform sampler2D uNormalMap;
uniform float uFlip;
uniform vec4 uLightPos[${MAX}];
uniform vec3 uLightPool[${MAX}];
`;

// 단 크기·그늘 색·경계 체크무늬 폭. 그늘은 한 단에 sRGB로 약 0.9배(선형 0.79), 살짝 푸르게
const BODY = /* glsl */ `
{
  vec3 nrm = texture2D(uNormalMap, vMapUv).xyz * 2.0 - 1.0;
  nrm.x *= uFlip;
  nrm = normalize(nrm);
  vec2 cell = floor(gl_FragCoord.xy) + 0.5;
  float delta = 0.0;
  vec3 pool = vec3(0.0);
  for (int i = 0; i < ${MAX}; i++) {
    if (uLightPos[i].w <= 0.0) continue;
    vec3 L = vec3(uLightPos[i].xy - cell, uLightPos[i].z);
    float d = length(L);
    L /= d;
    float att = pow(clamp(1.0 - d / uLightPos[i].w, 0.0, 1.0), 1.2);
    delta += 1.4 * (max(dot(nrm, L), 0.0) - L.z) * att;
    pool += uLightPool[i] * max(dot(nrm, L), 0.0) * att;
  }
  float checker = mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0);
  float x = delta / 0.08;
  float f = fract(x);
  float q = abs(f - 0.5) < 0.18 ? floor(x) + checker : floor(x + 0.5);
  float s = clamp(-q, 0.0, 3.0);
  diffuseColor.rgb *= pow(vec3(0.79, 0.79, 0.91), vec3(s));
  float pm = max(pool.r, max(pool.g, pool.b));
  if (pm > 0.0) {
    float y = pm / 0.05;
    float g = fract(y);
    float k = abs(g - 0.5) < 0.18 ? floor(y) + checker : floor(y + 0.5);
    diffuseColor.rgb *= 1.0 + (pool / pm) * min(k, 4.0) * 0.05;
  }
}
`;

// 재질에 넘길 onBeforeCompile. 빛이 꺼졌거나 노멀맵이 없으면 undefined를 돌려 기본 재질 그대로 그린다
export function useLit(normal: THREE.Texture | null, flip = 1) {
  const uniforms = useContext(LightContext);
  const own = useMemo(() => ({ uNormalMap: { value: normal }, uFlip: { value: flip } }), [normal, flip]);
  return useMemo(() => {
    if (!uniforms || !normal) return {};
    return {
      customProgramCacheKey: () => "nuanci-lit",
      onBeforeCompile: (shader: THREE.WebGLProgramParametersWithUniforms) => {
        Object.assign(shader.uniforms, uniforms, own);
        shader.fragmentShader = shader.fragmentShader
          .replace("void main() {", `${FRAG}\nvoid main() {`)
          .replace("#include <alphatest_fragment>", `#include <alphatest_fragment>\n${BODY}`);
      },
    };
  }, [uniforms, normal, own]);
}
