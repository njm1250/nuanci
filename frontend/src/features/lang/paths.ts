import type { Learn } from "@/features/scene/types";

// 판마다 주소가 따로다. 원래 판은 / 와 /scenes/n, 영어 화면으로 한국어를 배우는 외국인용 판은 /en 아래(/en, /en/scenes/n)에 둔다.
// 공유한 링크만 보고도 어느 판인지 알 수 있고, 검색과 지표도 주소로 갈린다
export const homePath = (learn: Learn | undefined) => (learn === "ko" ? "/en" : "/");
export const scenePath = (number: number, learn: Learn | undefined) => (learn === "ko" ? `/en/scenes/${number}` : `/scenes/${number}`);
