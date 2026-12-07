"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import * as THREE from "three";
import type { Expression } from "@/features/scene/types";
import { IMPACT } from "./reaction-fx";

// 반응 조명(실험). 상대가 반응하는 순간에만 상대 그림에 빛을 준다. 같은 감정에는 늘 같은 빛이다.
// - 충격(shocked): 정면에서 번쩍 한 뒤, 반응하는 동안 핏기가 가신 푸른 빛이 남는다
// - 어지러움(dizzy): 머리 둘레를 빛 하나가 돈다
// - 분노(angry): 턱 밑에서 붉은 빛이 올려 비춘다
// - 낙담(그늘선이 내릴 때): 머리 위 빛만 남아 몸 아래쪽이 푸른 그늘로 가라앉는다
// - 반응 컷신: 위 빛에 더해, 집중선 배경 색의 역광이 실루엣 가장자리를 두른다
// 명암은 그림마다 둔 노멀맵(public/sprites/normals/<같은 이름>.png)으로 칸마다 계산하고, 도트 원칙대로 단을 끊고 단 경계에만 체크무늬를 넣는다
const MAX = 2;

const KEY = "nuanci.light";
const subscribe = (on: () => void) => {
  window.addEventListener("storage", on);
  return () => window.removeEventListener("storage", on);
};
// 주소에 ?light=0을 붙여 연 기기만 끈다(비교용)
const readOn = () => {
  try {
    const asked = new URLSearchParams(location.search).get("light");
    if (asked === "1" || asked === "0") localStorage.setItem(KEY, asked);
    return localStorage.getItem(KEY) !== "0";
  } catch {
    return false;
  }
};
export function useReactionLightOn() {
  return useSyncExternalStore(subscribe, readOn, () => false);
}

export type ShotMood = "good" | "meh" | "bad" | "angry";
export type ReactionLight = { expression?: Expression | null; gloom?: boolean; shot?: ShotMood; reduced?: boolean };

// 역광 색: 컷신 배경(SHOT_PALETTE)보다 몇 단 밝은 같은 색
const RIM: Record<ShotMood, [number, number, number]> = {
  bad: [0.55, 0.68, 1],
  meh: [0.75, 0.8, 0.95],
  good: [1, 0.82, 0.92],
  angry: [1, 0.42, 0.5],
};

export type LitUniforms = {
  uFlip: { value: number };
  uLightPos: { value: THREE.Vector4[] };
  uLightPool: { value: THREE.Vector3[] };
  uSink: { value: number };
  uRim: { value: THREE.Vector3 };
};

export function makeLitUniforms(): LitUniforms {
  return {
    uFlip: { value: 1 },
    uLightPos: { value: Array.from({ length: MAX }, () => new THREE.Vector4()) },
    uLightPool: { value: Array.from({ length: MAX }, () => new THREE.Vector3()) },
    uSink: { value: 0 },
    uRim: { value: new THREE.Vector3() },
  };
}

// 이 칸에 그린 상대의 자리(캔버스 픽셀, 아래에서 위로)
export type Body = { cx: number; face: number; crown: number; feet: number };

// 반응과 반응이 시작된 뒤 지난 시간(초)으로 빛 자리와 색을 정해 적는다. 빛이 움직이는 동안이면 true(다음 칸을 다시 그려야 한다)
export function aimReactionLight(u: LitUniforms, light: ReactionLight | undefined, since: number, body: Body, flip: number) {
  const pos = u.uLightPos.value;
  const pool = u.uLightPool.value;
  pos.forEach((p) => p.set(0, 0, 1, 0));
  pool.forEach((p) => p.set(0, 0, 0));
  u.uRim.value.set(0, 0, 0);
  u.uSink.value = 0;
  u.uFlip.value = flip;
  const e = light?.expression;
  if (!light || !e) return false;
  const still = Boolean(light.reduced);
  let moving = false;
  if (e === "shocked") {
    // 번쩍: 0.12초씩 세 단(흰 빛 밝음 → 중간 → 약함)으로 줄고, 그 뒤 반응하는 동안은 핏기가 가신 푸른 빛이 머리 앞 위에서 계속 비춘다.
    // 움직임 줄이기면 번쩍 없이 푸른 빛만 둔다
    const flash = still ? 0 : Math.max(0, 3 - Math.floor(since / 0.12));
    moving = flash > 0;
    if (flash > 0) {
      pos[0].set(body.cx + flip * 24, body.face + 6, 40, 300);
      const k = (flash + 1) / 4;
      pool[0].set(1.1 * k, 1.1 * k, 1.15 * k);
    } else {
      pos[0].set(body.cx + flip * 18, body.face + 34, 44, 240);
      pool[0].set(0.3, 0.42, 0.75);
    }
  } else if (e === "dizzy") {
    const a = still ? 0.6 : since * Math.PI * 2 * 1.1;
    moving = !still;
    pos[0].set(body.cx + Math.cos(a) * 34, body.crown - 6 + Math.sin(a) * 10, 18, 110);
    pool[0].set(0.7, 0.62, 0.25);
  } else if (e === "angry") {
    // 턱 바로 밑 앞쪽에서 올려 비춘다. 아래를 향한 턱·앞머리 밑은 붉게, 위를 향한 정수리는 그늘로
    pos[0].set(body.cx + flip * 4, body.face - 30, 20, 120);
    pool[0].set(0.95, 0.14, 0.1);
  } else if (light.gloom) {
    pos[0].set(body.cx, body.crown + 30, 14, 150);
    u.uSink.value = 0.3;
  }
  if (light.shot && IMPACT.has(e)) u.uRim.value.set(...RIM[light.shot]);
  return moving;
}

const normalCache = new Map<string, Promise<THREE.Texture | null>>();
// 노멀맵 한 장. 없으면 null(그 그림은 빛을 받지 않는다)
function loadNormal(url: string) {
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
uniform float uSink;
uniform vec3 uRim;
`;

// 그늘: 한 단에 sRGB 약 0.9배(선형 0.79), 살짝 푸르게, 최대 3단. uSink만큼 빛에서 먼 곳을 더 낮춘다(낙담).
// 빛 웅덩이: 빛 색으로 물들이는 단, 최대 6단.
// 역광: 실루엣 바깥(투명)이 옆·위로 2칸째에 있고(1칸 띠) 노멀도 그쪽을 보는 칸만 역광 색으로 반쯤 칠한다. 맨 바깥 외곽선 칸은 그대로 둔다
const BODY = /* glsl */ `
{
  vec3 nrm = texture2D(uNormalMap, vMapUv).xyz * 2.0 - 1.0;
  nrm.x *= uFlip;
  nrm = normalize(nrm);
  vec2 cell = floor(gl_FragCoord.xy) + 0.5;
  float checker = mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0);
  float delta = 0.0;
  vec3 pool = vec3(0.0);
  for (int i = 0; i < ${MAX}; i++) {
    if (uLightPos[i].w <= 0.0) continue;
    vec3 L = vec3(uLightPos[i].xy - cell, uLightPos[i].z);
    float d = length(L);
    L /= d;
    float att = pow(clamp(1.0 - d / uLightPos[i].w, 0.0, 1.0), 1.1);
    float lit = max(dot(nrm, L), 0.0);
    delta += 1.6 * (lit - L.z) * att;
    if (i == 0) delta -= uSink * (1.0 - att);
    pool += uLightPool[i] * lit * att;
  }
  float x = delta / 0.08;
  float f = fract(x);
  float q = abs(f - 0.5) < 0.18 ? floor(x) + checker : floor(x + 0.5);
  diffuseColor.rgb *= pow(vec3(0.79, 0.79, 0.91), vec3(clamp(-q, 0.0, 3.0)));
  float pm = max(pool.r, max(pool.g, pool.b));
  if (pm > 0.0) {
    float y = pm / 0.05;
    float g = fract(y);
    float k = abs(g - 0.5) < 0.18 ? floor(y) + checker : floor(y + 0.5);
    // 빛 색 쪽 채널은 올리고 나머지는 살짝 눌러 색이 물들게 한다(빨간 빛이면 초록·파랑이 내려간다)
    diffuseColor.rgb *= 1.0 + (pool / pm - 0.35) * min(k, 6.0) * 0.07;
  }
  if (uRim.r + uRim.g + uRim.b > 0.0) {
    vec2 texel = 1.0 / vec2(textureSize(map, 0));
    float side = 0.0;
    for (int s = 2; s <= 2; s++) {
      float fs = float(s);
      side = max(side, step(texture2D(map, vMapUv + vec2(texel.x * fs * uFlip, 0.0)).a, 0.5) * step(0.2, nrm.x));
      side = max(side, step(texture2D(map, vMapUv - vec2(texel.x * fs * uFlip, 0.0)).a, 0.5) * step(0.2, -nrm.x));
      side = max(side, step(texture2D(map, vMapUv + vec2(0.0, texel.y * fs)).a, 0.5) * step(0.2, nrm.y));
    }
    float edge = max(max(step(texture2D(map, vMapUv + vec2(texel.x, 0.0)).a, 0.5), step(texture2D(map, vMapUv - vec2(texel.x, 0.0)).a, 0.5)), step(texture2D(map, vMapUv + vec2(0.0, texel.y)).a, 0.5));
    diffuseColor.rgb = mix(diffuseColor.rgb, pow(uRim, vec3(2.2)), 0.55 * side * (1.0 - edge));
  }
}
`;

// 재질에 넘길 onBeforeCompile. 빛이 꺼졌거나 노멀맵이 없으면 빈 값을 돌려 기본 재질 그대로 그린다
export function useLit(normal: THREE.Texture | null, shared: LitUniforms | null) {
  const own = useMemo(() => ({ uNormalMap: { value: normal } }), [normal]);
  return useMemo(() => {
    if (!shared || !normal) return {};
    return {
      customProgramCacheKey: () => "nuanci-reaction-lit",
      onBeforeCompile: (shader: THREE.WebGLProgramParametersWithUniforms) => {
        Object.assign(shader.uniforms, shared, own);
        shader.fragmentShader = shader.fragmentShader
          .replace("void main() {", `${FRAG}\nvoid main() {`)
          .replace("#include <alphatest_fragment>", `#include <alphatest_fragment>\n${BODY}`);
      },
    };
  }, [shared, normal, own]);
}
