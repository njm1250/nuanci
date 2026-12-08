// pixelfx(patch-gg/pixelfx)는 타입 없는 JS 라이브러리라 무대에서 쓰는 만큼만 적는다
declare module "pixelfx" {
  export type PixelFrame = { w: number; h: number; color: Uint32Array; light: Uint32Array };
  export type PixelFxModule = { meta: Record<string, unknown> };
  export type PixelFxInstance = { update(dt: number): void; draw(frame: PixelFrame, layer?: "back" | "front"): void };
  export function createFrame(w: number, h: number): PixelFrame;
  export function clearFrame(frame: PixelFrame): void;
  export function createFx(mod: PixelFxModule, options?: Record<string, unknown>): PixelFxInstance;
  export function composite(frame: PixelFrame, out: Uint8Array | Uint8ClampedArray, bg?: number | null, lightK?: number): Uint8Array;
}
declare module "pixelfx/fx/*" {
  export const meta: Record<string, unknown>;
}
