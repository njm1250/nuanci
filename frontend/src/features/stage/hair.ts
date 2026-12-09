import type { AccessoryId, Hero, Look } from "./types";

// 머리 아이템 하나에 여자·남자 모습이 함께 있다. 주인공을 바꿔도 얻은 머리가 짝이 되는 모습으로 그대로 이어진다
export const HAIR_ITEMS = {
  "hair-1": { girl: { style: "bob", name: "단발머리" }, boy: { style: "mash", name: "덮은 머리" } },
  "hair-2": { girl: { style: "twintail", name: "양갈래 머리" }, boy: { style: "part", name: "가르마 머리" } },
  "hair-3": { girl: { style: "ribbon", name: "리본 긴 머리" }, boy: { style: "perm", name: "뽀글 파마" } },
  "hair-4": { girl: { style: "spacebuns", name: "만두 머리" }, boy: { style: "spiky", name: "삐죽 머리" } },
  "hair-5": { girl: { style: "sidepony", name: "옆으로 묶은 머리" }, boy: { style: "wolf", name: "울프컷" } },
  "hair-6": { girl: { style: "wave", name: "웨이브 머리" }, boy: { style: "pomp", name: "올림 머리" } },
} as const satisfies Partial<Record<AccessoryId, Record<Hero, { style: Look["hairStyle"]; name: string }>>>;

export type HairItemId = keyof typeof HAIR_ITEMS;

export function isHairItem(id: string): id is HairItemId {
  return id in HAIR_ITEMS;
}

// 주인공 머리색. 아지트에서 고르고, 무대는 시트의 머리 칸(<이름>-hair.png)만 이 색 단계로 다시 칠한다.
// 원래 머리의 밝기 순서를 어두운·가운데·밝은 세 색 사이에 옮겨 칠해서 도트 명암이 그대로 남는다. id는 서버(MeController)와 같다
export const HAIR_COLORS = [
  { id: "black", name: "흑발", ramp: ["#15141c", "#2c2b38", "#4d4c60"] },
  { id: "milk", name: "밀크 브라운", ramp: ["#4a2e22", "#8a5a40", "#c08a64"] },
  { id: "blonde", name: "금발", ramp: ["#7a5320", "#d8a84a", "#f6d98a"] },
  { id: "pink", name: "핑크", ramp: ["#8a3a5e", "#e682ac", "#ffc2dc"] },
  { id: "blue", name: "블루", ramp: ["#1c2c66", "#3f5fb8", "#7f9fe6"] },
  { id: "wine", name: "와인", ramp: ["#3e1220", "#7c2a42", "#b45a72"] },
] as const;

export type HairColorId = (typeof HAIR_COLORS)[number]["id"];

export function hairColor(id: string | null | undefined) {
  return HAIR_COLORS.find((c) => c.id === id) ?? null;
}
