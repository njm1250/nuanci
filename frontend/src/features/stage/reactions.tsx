import type { Expression } from "@/features/scene/types";

// 상대 머리 옆에 잠깐 뜨는 반응 표시(메이플식 감정 표시). 무대 위 다른 그림과 같이 도트 1칸 = 무대 1칸이고, 외곽선은 1칸 잉크다.
// 예전에는 도트 하나를 화면 3px로 그리고 일부는 일반 글꼴 글자(?, !)나 2px 선 벡터(땀방울)라, 1칸 선인 캐릭터·말풍선 옆에서 혼자 굵었다(12/03 점검).
// k 잉크, w 흰색, r 빨강, h 밝은 점, b 물방울 파랑, p 핑크
const INK = "#1b2547";
const PAL: Record<string, string> = { k: INK, w: "#ffffff", r: "#d4265f", h: "#ffc8d7", b: "#7fb4d8", p: "#fd91cc" };

const MARKS: Partial<Record<Expression, string[]>> = {
  // 갸웃: 물음표
  puzzled: [
    "...kkkkk...",
    "..kwwwwwk..",
    ".kwwwwwwwk.",
    "kwwwkkkwwwk",
    "kwwk...kwwk",
    ".kk....kwwk",
    ".....kkwwwk",
    "....kwwwwk.",
    "...kwwwkk..",
    "...kwwwk...",
    "...kwwwk...",
    "....kkk....",
    "...kwwwk...",
    "...kwwwk...",
    "....kkk....",
  ],
  // 반가움: 느낌표
  delighted: [
    ".kkk.",
    "kwwwk",
    "kwwwk",
    "kwwwk",
    "kwwwk",
    "kwwwk",
    "kwwwk",
    "kwwwk",
    ".kwk.",
    ".kkk.",
    "kwwwk",
    "kwwwk",
    ".kkk.",
  ],
  // 기분 좋음: 음표
  happy: [
    "......kkkk..",
    ".....kppppk.",
    ".....kpppppk",
    ".....kpkkppk",
    ".....kpk.kpk",
    ".....kpk..k.",
    "...kkkpk....",
    "..kppppk....",
    ".kpppppk....",
    ".kpppppk....",
    "..kpppk.....",
    "...kkk......",
  ],
  // 당황: 땀방울
  awkward: [
    "....k....",
    "...kbk...",
    "..kbbbk..",
    "..kbbbk..",
    ".kbbbbbk.",
    ".khbbbbk.",
    "kbhbbbbbk",
    "kbhbbbbbk",
    "kbbbbbbbk",
    "kbbbbbbbk",
    ".kbbbbbk.",
    "..kbbbk..",
    "...kkk...",
  ],
  // 무덤덤: 말줄임 점
  neutral: [
    "kkk.kkk.kkk",
    "kkk.kkk.kkk",
    "kkk.kkk.kkk",
  ],
  // 반함: 하트
  love: [
    "...kkk...kkk...",
    "..krrrk.krrrk..",
    ".krrrrrkrrrrrk.",
    "krhhrrrrrrrrrrk",
    "krhrrrrrrrrrrrk",
    "krrrrrrrrrrrrrk",
    ".krrrrrrrrrrrk.",
    "..krrrrrrrrrk..",
    "...krrrrrrrk...",
    "....krrrrrk....",
    ".....krrrk.....",
    "......krk......",
    ".......k.......",
  ],
  // 화남: 만화식 핏대
  angry: [
    "..kk.....kk..",
    ".krrk...krrk.",
    "krrrrk.krrrrk",
    "krrrrrkrrrrrk",
    ".krrrrkrrrrk.",
    "..krrk.krrk..",
    "...kk...kk...",
    "..krrk.krrk..",
    ".krrrrkrrrrk.",
    "krrrrrkrrrrrk",
    "krrrrk.krrrrk",
    ".krrk...krrk.",
    "..kk.....kk..",
  ],
  // 충격: 느낌표 둘
  shocked: [
    ".kkk.kkk.",
    "kwwwkwwwk",
    "kwwwkwwwk",
    "kwwwkwwwk",
    "kwwwkwwwk",
    "kwwwkwwwk",
    "kwwwkwwwk",
    "kwwwkwwwk",
    ".kwk.kwk.",
    ".kkk.kkk.",
    "kwwwkwwwk",
    "kwwwkwwwk",
    ".kkk.kkk.",
  ],
  // 졸림: Zz
  sleepy: [
    "kkkkkk......",
    "....kk......",
    "...kk.......",
    "..kk........",
    ".kk...kkkkk.",
    "kkkkkk...kk.",
    "........kk..",
    ".......kk...",
    "......kkkkk.",
  ],
  // 울음: 눈물 두 방울
  crying: [
    "...k.......k...",
    "..kbk.....kbk..",
    ".kbbbk...kbbbk.",
    ".khbbk...khbbk.",
    "kbhbbbk.kbhbbbk",
    "kbbbbbk.kbbbbbk",
    ".kbbbk...kbbbk.",
    "..kkk.....kkk..",
  ],
  // 기절: 머리 위로 빠져나가는 영혼
  dizzy: [
    "....kkkkk....",
    "..kkwwwwwkk..",
    ".kwwwwwwwwwk.",
    "kwwwwwwwwwwwk",
    "kwwkwwwkwwwwk",
    "kwwkwwwkwwwwk",
    "kwwwwwwwwwwwk",
    "kwwwwwwwwwwwk",
    "kwwwwwkwwwwwk",
    "kwwwwwwwwwwwk",
    "kwwkwwkwwkwwk",
    ".kk.kk.kk.kk.",
  ],
};

// 한 줄 안에서 같은 색이 이어지는 칸을 사각형 하나로 묶어 그린다
function Dots({ rows, className }: { rows: string[]; className?: string }) {
  const rects: React.ReactNode[] = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      let end = x + 1;
      while (end < row.length && row[end] === ch) end++;
      if (ch !== ".") rects.push(<rect key={`${x}-${y}`} x={x} y={y} width={end - x} height={1} fill={PAL[ch]} />);
      x = end;
    }
  });
  return (
    <svg width={rows[0].length} height={rows.length} viewBox={`0 0 ${rows[0].length} ${rows.length}`} shapeRendering="crispEdges" className={className} aria-hidden>
      {rects}
    </svg>
  );
}

// 갸웃은 "?" 하나가 뜨고 잠시 뒤 작은 "?"가 하나 더 붙는다(한 박자 늦게 오는 반응). 민망은 땀방울이 칸칸이 흘러내린다
function Puzzled() {
  return (
    <span className="relative block">
      <Dots rows={MARKS.puzzled!} />
      <span className="absolute -right-4 top-3 block animate-pop" style={{ animationDelay: "350ms" }}>
        <Dots rows={MARKS.puzzled!} />
      </span>
    </span>
  );
}

export const REACTION_SYMBOLS: Partial<Record<Expression, React.ReactNode>> = {
  ...Object.fromEntries(Object.entries(MARKS).map(([k, rows]) => [k, <Dots key={k} rows={rows!} className={k === "dizzy" ? "animate-soul" : k === "awkward" ? "animate-drip" : undefined} />])),
  puzzled: <Puzzled />,
};
