"use client";

import { useAvatar } from "@/features/avatar/avatar";
import { isHairItem } from "@/features/stage/hair";
import { COLOR_HEX, type RewardColor } from "./rewards";

// 보상 아이템의 12×12 픽셀 아이콘. c는 고른 색이 들어가는 자리다
const INK: Record<string, string> = {
  k: "#1b1b1a",
  w: "#f2f0eb",
  y: "#e8b931",
  g: "#4f7a4a",
  b: "#bfe3f2",
  o: "#f08a24",
  r: "#b4452f",
  p: "#f08aa8",
  n: "#7a4a22",
  m: "#8c9296",
  d: "#7a3c21",
  s: "#e6bf98",
  u: "#f2d34a",
  t: "#2f7f7a",
  e: "#e3d3b0",
  B: "#09318d",
  T: "#c8a77e",
  q: "#f6d0dc",
  Q: "#e39ab4",
  R: "#c4517f",
  N: "#e04a3a",
};

const ICONS: Record<string, string[]> = {
  // 도트 주인공용으로 다시 그린 꾸미기 아이템
  ribbon: ["", ".pp......pp.", "pppp....pppp", "ppppp..ppppp", "pppppRRppppp", "ppppp..ppppp", "pppp.RR.pppp", ".pp.pp..pp..", "....pp..pp..", "...pp....pp.", "...p......p."],
  "heart-glasses": ["", "", "", "pp.pp..pp.pp", "pbpbppppbpbp", "pbbbp..pbbbp", ".pbp....pbp.", "..p......p.."],
  earmuffs: ["....BBBB....", "..BB....BB..", ".B........B.", ".B........B.", ".TT......TT.", "TeeT....TeeT", "TeeeT..TeeeT", "TeeT....TeeT", ".TT......TT."],
  "chick-nest": ["", "....uuu.....", "...uuuuu....", "...uukuuo...", "...uuuuuoo..", "..uuuuuuu...", "..nuuuuuun..", ".nnennnenn..", "nnnnnnnnnnnn", ".nnnnnnnnnn."],
  "bear-beanie": [".ee......ee.", "eTTe....eTTe", "eTTeeeeeeTTe", ".eeeeeeeeee.", "eeeeeeeeeeee", "eeeeeeeeeeee", "TTTTTTTTTTTT", "eTeTeTeTeTeT", "TTTTTTTTTTTT"],
  reindeer: ["n.n......n.n", "nnn......nnn", ".n........n.", ".dgNddddddd.", "d..........d", "d..........d", "", "....NN......", "....NN......"],
  "sheep-towel": ["....qqqq....", "..qqqqqqqq..", "qqqqqqqqqqqq", "qQQqqqqqqQQq", "QqQqqqqqqQqQ", "qQQq....qQQq", ".qq......qq."],
  "pearl-pins": ["", "........y...", ".......yyy..", ".qq...yyyyy.", "qqqQ...yyy..", "qqqQ...y.y..", ".QQ..qq.....", "....qqqQ....", "....qqqQ....", ".....QQ....."],
  "cup-noodle": ["......e..e..", "......e.e...", ".mmmmmmmmmm.", "..rrrrrrrr..", "..rwwwwwwr..", "..rwyywwwr..", "..rrrrrrrr..", "...rrrrrr...", "...rrrrrr..."],
  cap: ["", "", ".....kk.....", "....cccc....", "...cccccc...", "..cccccccc..", "..cccccccc..", "..cccccccccc", "..kkkkkkkkkk"],
  glasses: ["", "", "", "", "ccccc..ccccc", ".cbbccccbbc.", ".cbbc..cbbc.", ".cccc..cccc."],
  headphones: ["", "...kkkkkk...", "..k......k..", ".k........k.", ".k........k.", "cc........cc", "cc........cc", "cc........cc", ".c........c."],
  crown: ["", "", "y....yy....y", "yy..yyyy..yy", "yyy.yyyy.yyy", "yyyyyyyyyyyy", "yyryyyyyyryy", "yyyyyyyyyyyy"],
  plant: [".....g......", "...g.gg.g...", "...gggggg...", "..gggggggg..", "...gggggg...", ".....gg.....", "...rrrrrr...", "...rrrrrr...", "....rrrr....", "....rrrr...."],
  poster: ["..kkkkkkkk..", "..rrrrrrrr..", "..rryyyyrr..", "..rryyyyrr..", "..rryyyyrr..", "..rrrrrrrr..", "..rrwwwwrr..", "..rrrrrrrr..", "..rrrrrrrr.."],
  pudding: ["", "", "....nnnn....", "...nnnnnn...", "...uuuuuu...", "..uuuuuuuu..", "..uuuuuuuu..", ".uuuuuuuuuu.", "wwwwwwwwwwww"],
  fishbowl: ["", "...kkkkkk...", "..bbbbbbbb..", ".bbbbbbbbbb.", ".bbboobbbbb.", ".bboooobbbb.", ".bbboobbbbb.", "..bbbbbbbb..", "...dddddd..."],
  cake: [".....y......", ".....r......", "..wwwwwwww..", "..pppppppp..", "..wwwwwwww..", "..pppppppp..", ".wwwwwwwwww."],
  mic: ["....mmmm....", "...mmmmmm...", "...mmmmmm...", "....mmmm....", ".....kk.....", ".....kk.....", ".....kk.....", ".....kk.....", "....kkkk...."],
  frame: ["", ".dddddddddd.", ".dbbbbbbbbd.", ".dbsbbbbsbd.", ".dbrbbbbobd.", ".dbrbbbbobd.", ".dggggggggd.", ".dddddddddd."],
  rug: ["", "", "", "pppppppppppp", "pwpwpwpwpwpw", "pppppppppppp", "pwpwpwpwpwpw", "pppppppppppp"],
  lamp: ["...yyyyyy...", "..yyyyyyyy..", ".yyyyyyyyyy.", ".....kk.....", ".....kk.....", ".....kk.....", ".....kk.....", ".....kk.....", ".....kk.....", "...kkkkkk..."],
  trophy: ["..yyyyyyyy..", "yyyyyyyyyyyy", "y.yyyyyyyy.y", ".yyyyyyyyyy.", "...yyyyyy...", ".....yy.....", ".....yy.....", "...kkkkkk...", "...kkkkkk..."],
  clock: ["....kkkk....", "..kkwwwwkk..", ".kwwwkwwwwk.", ".kwwwkwwwwk.", "kwwwwkwwwwwk", "kwwwwkkkkwwk", "kwwwwwwwwwwk", ".kwwwwwwwwk.", ".kwwwwwwwwk.", "..kkwwwwkk..", "....kkkk...."],
  beanie: [".....ww.....", "....cccc....", "...cccccc...", "..cccccccc..", "..cccccccc..", ".cccccccccc.", ".wwwwwwwwww.", ".wwwwwwwwww."],
  "cat-ears": ["", ".c........c.", ".cc......cc.", ".cpc....cpc.", ".cppc..cppc.", ".cccccccccc.", "cc........cc"],
  flower: ["....cccc....", "...cccccc...", "..cccyyccc..", "..ccyyyycc..", "..ccyyyycc..", "..cccyyccc..", "...cccccc...", "....cccc....", ".....gg.....", ".....gg....."],
  sunglasses: ["", "", "", "", "kkkkkkkkkkkk", ".kwkk..kwkk.", ".kkkk..kkkk.", "..kk....kk.."],
  scarf: ["", "..cccccccc..", ".cccccccccc.", ".cwcwcwcwcc.", ".cccccccccc.", "......ccc...", "......ccc...", "......cwc...", "......ccc..."],
  bowtie: ["", "", "cc........cc", "cccc.kk.cccc", "ccccckkccccc", "cccc.kk.cccc", "cc........cc"],
  badge: ["..t......t..", "...t....t...", "....t..t....", ".....tt.....", "...wwwwww...", "...tttttt...", "...wwwwww...", "...wkkkkw...", "...wwwwww..."],
  gamepad: ["", "", "..kkkkkkkk..", ".kkkkkkkkkk.", "kkwkkkkkrkkk", "kwwwkkkrkrkk", "kkwkkkkkrkkk", "kkkk....kkkk", ".kk......kk."],
  dumbbell: ["", "", "", "kk........kk", "kkk......kkk", "kkkmmmmmmkkk", "kkk......kkk", "kk........kk"],
  ramen: ["", "..wwwwwwww..", ".rrrrrrrrrr.", "..rrrrrrrr..", "..rwwwwwwr..", "..rwyywwwr..", "..rrrrrrrr..", "...rrrrrr...", "...rrrrrr..."],
  camera: ["", "", "...kkk......", ".kkkkkkkkkk.", ".kmmmmmmmmk.", ".kmmkkkkmmk.", ".kmkbbbbkmk.", ".kmkbbbbkmk.", ".kmmkkkkmmk.", ".kkkkkkkkkk."],
  vase: ["..p..r..p...", ".ppp.rrppp..", "..p..r..p...", "..g..g..g...", "...g.g.g....", "....ggg.....", "...bbbbb....", "..bbbbbbb...", "..bbbbbbb...", "...bbbbb...."],
  mirror: ["....dddd....", "...dbbbbd...", "..dbbwbbbd..", "..dbwbbbbd..", "..dbbbbbbd..", "..dbbbbbbd..", "..dbbbbbbd..", "...dbbbbd...", "....dddd....", "....dddd....", "...dddddd..."],
  coffee: ["...m..m.....", "....m..m....", "..ttttttt...", "..tnnnnnttt.", "..ttttttt.t.", "..ttttttttt.", "..ttttttt...", "...ttttt....", ".ttttttttt.."],
  mirrorball: [".....kk.....", ".....kk.....", "....mmmm....", "...mwmmwm...", "..mmmwmmmm..", "..mwmmmmwm..", "..mmmmwmmm..", "...mwmmmm...", "....mmmm...."],
  guitar: ["........kk..", ".......kk...", "......nk....", ".....nn.....", "..oooo......", ".oookoo.....", ".ookkko.....", ".oookoo.....", "..ooo......."],
  lights: ["", "", "kk........kk", "y.kk....kk.b", "y...kkkk...b", "...r.yy.p...", "...r.yy.p..."],
  beanbag: ["", "", "", "...oooooo...", "..oooooooo..", ".oooooooooo.", "oooooooooooo", "oooooooooooo", ".oooooooooo."],
  "hair-1": ["...cccccc...", "..cccccccc..", ".cccccccccc.", ".ccsssssscc.", ".ccskssskcc.", ".ccsssssscc.", ".ccsssssscc.", ".cc......cc."],
  "hair-2": ["...cccccc...", "..cccccccc..", "ppccssssccpp", "ccccskskcccc", "cc.ssssss.cc", "cc........cc", ".c........c."],
  "hair-3": [".ppp.kk.ppp.", ".pppkkkkppp.", "...cccccc...", "..cccccccc..", ".ccsssssscc.", ".ccskssskcc.", ".cc.ssss.cc.", ".cc......cc.", ".cc......cc."],
  "hair-4": [".cc......cc.", "cccc....cccc", "cccc.cc.cccc", ".pccccccccp.", "..cccccccc..", "..cssssssc..", "..cskssksc..", "...ssssss..."],
  "hair-5": ["...cccccc.cc", "..ccccccccpc", "..cccccccccc", "..csssssc.cc", "..cskssks.cc", "..cssssss.cc", "...ssssss.c.", "..........c."],
  "hair-6": ["...cccccc...", "..cccccccc..", ".ccsssssscc.", ".ccskssskcc.", "cc.ssssss.cc", ".cc......cc.", "cc........cc", ".cc......cc."],
  "hair-1-boy": ["...cccccc...", "..cccccccc..", ".cccccccccc.", ".cccccccccc.", ".ccsssssscc.", ".csskssksc..", "..ssssssss..", "...ssssss..."],
  "hair-2-boy": ["...cccccc...", "..ccccccccc.", ".cccccccccc.", ".ccccsssscc.", ".cssssssssc.", "..sskssks...", "..ssssssss..", "...ssssss..."],
  "hair-3-boy": ["..cc.cc.cc..", ".cccccccccc.", "cccccccccccc", "cccccccccccc", ".csccccccsc.", "..sskssks...", "..ssssssss..", "...ssssss..."],
  "hair-4-boy": ["..c..c..c...", ".cc.ccc.cc..", ".ccccccccc..", "cccccccccccc", ".cssssssssc.", "..sskssks...", "..ssssssss..", "...ssssss..."],
  "hair-5-boy": ["...cccccc...", "..cccccccc..", ".cccccccccc.", ".ccsssssscc.", ".cskssksscc.", "cc.ssssss.cc", "c..ssssss..c"],
  "hair-6-boy": ["..cccccccc..", ".cccccccccc.", ".cccccccccc.", "..cc....cc..", "..cssssssc..", "..sskssks...", "..ssssssss..", "...ssssss..."],
  // 생각 말풍선(상대가 오해해서 떠올린 그림)에 쓰는 그림
  "imagine-food": ["....nnnn....", "...wwwwww...", "...nnnnnn...", "..wwwwwwww..", "..nnnnnnnn..", ".wwwwwwwwww.", ".nnnnnnnnnn.", "nnnnnnnnnnnn"],
  "imagine-stomachs": [".pppp..pppp.", "pppppppppppp", "pppprppprppp", "pppppppppppp", ".pppp..pppp.", "..pp....pp..", "...p....p..."],
  "imagine-net": ["......kkkk..", ".....k....k.", ".....k.bb.k.", ".....k....k.", "......kkkk..", ".....k......", "....k.......", "...k........", "..k.........", ".k.........."],
  "imagine-bone": ["..ee....ee..", ".eeee..eeee.", ".eeeeeeeeee.", "..eeeeeeee..", "..eeeeeeee..", ".eeeeeeeeee.", ".eeee..eeee.", "..ee....ee.."],
  "imagine-empty-cup": ["..........k.", ".........k..", "........k...", "..mmmmmkmm..", "..m...k..m..", "..m..k...m..", "...mk...m...", "...mmmmmm..."],
  box: ["", ".nnnnnnnnnn.", ".nddddddddn.", ".nnnnnnnnnn.", ".nnnwwwnnnn.", ".nnnnnwnnnn.", ".nnnnwnnnnn.", ".nnnnnnnnnn.", ".nnnnwnnnnn.", ".nnnnnnnnnn."],
  locked: ["", "", "....kkkk....", "...k....k...", "...k....k...", "..kkkkkkkk..", "..kkkwwkkk..", "..kkkwwkkk..", "..kkkkkkkk.."],
};

export function RewardIcon({ id, color, size = 36, className }: { id: string; color?: RewardColor | null; size?: number; className?: string }) {
  const { hero } = useAvatar();
  const rows = ICONS[isHairItem(id) && hero === "boy" ? `${id}-boy` : id] ?? ICONS.locked;
  // 아이콘마다 줄 수가 달라서 세로 가운데에 놓는다
  const top = Math.floor((12 - rows.length) / 2);
  const rects: React.ReactNode[] = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      let end = x + 1;
      while (end < row.length && row[end] === ch) end++;
      if (ch !== ".") {
        const fill = ch === "c" ? COLOR_HEX[color ?? "red"] : INK[ch];
        rects.push(<rect key={`${y}-${x}`} x={x} y={y + top} width={end - x} height={1} fill={fill} />);
      }
      x = end;
    }
  });
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" shapeRendering="crispEdges" aria-hidden className={className}>
      {rects}
    </svg>
  );
}
