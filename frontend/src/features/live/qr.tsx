import { encode } from "uqr";

// 주소를 QR로 그린다. 칸마다 사각형 하나라 도트 그림처럼 또렷하고, 빔프로젝터에서도 흰 테두리를 넉넉히 둬서 잘 읽힌다
export function Qr({ value, className = "" }: { value: string; className?: string }) {
  const { size, data } = encode(value, { ecc: "M", border: 2 });
  const cells = data.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x} ${y}h1v1h-1z`] : [])));
  return (
    <svg viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" role="img" aria-label={`${value} 주소 QR`} className={`bg-white text-ink-fixed ${className}`}>
      <path d={cells.join("")} fill="currentColor" />
    </svg>
  );
}
