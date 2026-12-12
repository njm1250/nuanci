"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { plateCorner, type PlateMeta } from "./sprite-figure";

export type UploadPhase = "waiting" | "sending" | "sent";
const W = 180;
const H = 130;

// 거실 배경과 같은 도트 격자에 놓는다. 타이머 없이 무대의 시계와 일시 정지를 따른다.
function paint(ctx: CanvasRenderingContext2D, progress: number, burst: number) {
  ctx.clearRect(0, 0, W, H);
  const ink = "#241f40";
  function box(x: number, y: number, w: number, h: number, color: string) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }
  function panel(x: number, y: number, w: number, h: number, color: string) {
    box(x + 2, y, w - 4, h, ink);
    box(x, y + 2, w, h - 4, ink);
    box(x + 2, y + 2, w - 4, h - 4, color);
  }
  // 원목 탁자, 그림자와 머그
  box(18, 120, 144, 7, "#24244766");
  for (const x of [28, 143]) panel(x, 108, 10, 17, "#995345");
  panel(20, 98, 140, 17, "#c67455");
  box(22, 100, 136, 9, "#ffca85");
  box(24, 100, 132, 2, "#fff0bc");
  box(24, 109, 132, 1, "#904448");
  box(30, 104, 22, 3, "#bc7053");
  panel(29, 92, 10, 10, "#ffce93");
  panel(34, 89, 16, 16, "#f58794");
  box(36, 91, 12, 3, "#844141");
  box(37, 95, 2, 6, "#fff4dc");
  // 화면 뒷면의 재생 배지와 전송 상태
  box(52, 104, 76, 4, "#b4684f");
  panel(60, 67, 60, 37, "#8185c5");
  box(62, 69, 56, 29, "#a8b3ed");
  box(63, 69, 54, 2, "#e4eeff");
  box(62, 71, 2, 25, "#c6d4ff");
  panel(54, 100, 72, 7, "#cad6ff");
  box(84, 102, 12, 2, "#7377af");
  const sent = progress === 1;
  panel(80, 76, 20, 15, sent ? "#16af88" : "#ed4668");
  if (sent) {
    for (let j = 0; j < 4; j++) box(84 + j, 82 + j, 2, 2, "white");
    for (let j = 0; j < 7; j++) box(87 + j, 85 - j, 2, 2, "white");
  } else {
    for (let j = 0; j < 5; j++) box(88 + j, 79 + j, 1, 9 - 2 * j, "white");
  }
  box(70, 94, 40, 3, "#464579");
  box(70, 94, Math.round(40 * progress), 3, "#78ffcf");
  if (burst <= 0 || burst >= 1) return;
  const colors = ["#ff7194", "#ffdf65", "#65ffd2", "#fff7dd"];
  for (let i = 0; i < 24; i++) {
    const x = 90 + Math.sin(i * 7) * burst * 89;
    const y = 80 - burst * (213 + (i % 5) * 19) + 254 * burst ** 2;
    if (y > 97) continue;
    const color = colors[i % colors.length];
    box(x, y, 2, 4, color);
    if (i % 3 === 0) box(x - 1, y + 1, 4, 2, color);
  }
}

export function UploadDesk({ plate, phase, reduced }: { plate: PlateMeta; phase: UploadPhase; reduced: boolean }) {
  const mesh = useRef<THREE.Mesh>(null);
  const animation = useRef({ phase, start: -1, last: -1 });
  const art = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const texture = new THREE.CanvasTexture(canvas);
    texture.magFilter = texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.colorSpace = THREE.SRGBColorSpace;
    const ctx = canvas.getContext("2d")!;
    return {
      texture,
      update(progress: number, burst: number) {
        paint(ctx, progress, burst);
        texture.needsUpdate = true;
      },
    };
  }, []);
  useEffect(() => () => art.texture.dispose(), [art]);

  useFrame((state) => {
    const m = mesh.current;
    if (!m) return;
    const { camera, size, viewport, clock } = state;
    const unit = 1 / (camera.zoom * viewport.dpr);
    const { left, bottom, z } = plateCorner(state, plate);
    const x = left + Math.round(plate.width / 2);
    const y = bottom + plate.height - plate.floor - 31 + H / 2;
    m.position.set((x - size.width * viewport.dpr / 2) * unit, (y - size.height * viewport.dpr / 2) * unit, z).applyMatrix4(camera.matrixWorld);
    m.quaternion.copy(camera.quaternion);
    m.scale.set(W * unit, H * unit, 1);
    const anim = animation.current;
    if (anim.phase !== phase || anim.start < 0) {
      anim.phase = phase;
      anim.start = clock.elapsedTime;
      anim.last = -1;
    }
    const frame = reduced || phase === "waiting" ? 0 : Math.min(24, Math.floor((clock.elapsedTime - anim.start) * 20));
    if (frame === anim.last) return;
    anim.last = frame;
    const progress = phase === "sent" ? 1 : phase === "sending" && !reduced ? 0.9 * (1 - (1 - frame / 24) ** 2) : 0;
    art.update(progress, phase === "sent" ? frame / 24 : 0);
  });
  return (
    <mesh ref={mesh} renderOrder={20} frustumCulled={false}>
      <planeGeometry />
      <meshBasicMaterial map={art.texture} transparent depthTest={false} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}
