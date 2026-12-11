import type { PropId, StageSpec } from "@/features/stage/types";
import type { FeatureSlug } from "./collections";

export type Expression =
  | "neutral"
  | "happy"
  | "delighted"
  | "puzzled"
  | "awkward"
  | "stuffed"
  | "dizzy"
  | "love"
  | "angry"
  | "shocked"
  | "sleepy"
  | "crying";

export type Motion =
  | "idle"
  | "nod"
  | "tilt"
  | "bounce"
  | "shrug"
  | "patBelly"
  | "lean"
  | "faint"
  | "flop"
  | "spin"
  | "shiver"
  | "aim"
  | "point"
  | "facepalm"
  | "wave"
  | "bow"
  | "clap"
  | "sob"
  | "dance"
  | "panic";

// 판정은 들었을 때 어떤지(O / △ / X), 함정은 왜 어색한지다. 자연스러운 말에는 함정이 없다
export type Verdict = "good" | "meh" | "bad";

export type Trap = "literal" | "konglish" | "answer" | "textbook" | "blunt" | "formal" | "context" | "misread" | "culture";

export const TRAP_LABELS: Record<Trap, string> = {
  literal: "직역",
  konglish: "콩글리시",
  answer: "어긋난 대답",
  textbook: "교과서식",
  blunt: "너무 직설적",
  formal: "과한 격식",
  context: "상황에 안 맞음",
  misread: "다른 뜻으로 들림",
  culture: "문화 차이",
};

// 장면이 가르치는 말. en은 한국어 화면으로 영어를 배우는 원래 판, ko는 영어 화면으로 한국어를 배우는 외국인용 판이다
export type Learn = "en" | "ko";

export type Choice = {
  id: string;
  line: string;
  meaning: string;
  // 한국어판에서 한국어 대사의 로마자 표기. 한글을 막 뗀 사람이 소리를 따라오게 한다
  roman?: string;
  verdict: Verdict;
  trap?: Trap;
  reaction: string;
  tags: string[];
  why: string;
  detail: string;
  expression: Expression;
  motion: Motion;
  meMotion?: Motion;
  meProp?: PropId;
  partnerProp?: PropId;
  flags?: string[];
  // 상대가 이 말을 듣고 머릿속에 떠올린 엉뚱한 그림. 고른 직후 생각 말풍선으로 잠깐 보여준다
  imagine?: { icon: string; caption: string };
  // 상대가 실제로 입 밖에 내는 영어 한마디(겉말). 있으면 이 말을 먼저 말풍선으로 하고, reaction(속마음)은 그 뒤에 생각 풍선으로 뜬다
  says?: string;
  // 실제 대화에서 이 말이 낼 사고의 크기. small은 알아듣고 넘어가지만 살짝 걸리고, big은 진짜 오해가 생긴다. 자연스러운 말에는 없다
  stakes?: "small" | "big";
};

// 질문 전에 저절로 흘러가는 대사 한 줄. 기본 상황에서는 빌드업, 만약에 상황에서는 앞 장면과 잇는 대사다.
// 말하는 사람의 동작·소품을 붙일 수 있고, flags는 그 줄부터 이 상황이 끝날 때까지 무대에 남는다(냉장고가 비어 있음 등)
export type Beat = { who: "partner" | "me" | "mochi"; line: string; meaning: string; roman?: string; motion?: Motion; prop?: PropId; flags?: string[] };

export type Situation = {
  context: string;
  intent: string;
  partnerLine: string;
  // 한국어판에서 상대 말의 영어 뜻과 로마자. 원래 판은 상대 말을 영어 그대로 알아듣게 둔다
  partnerMeaning?: string;
  partnerRoman?: string;
  partnerIdle: { expression: Expression; motion: Motion; prop?: PropId };
  meIdle?: { motion: Motion; prop?: PropId };
  choices: Choice[];
  stage?: StageSpec;
  lead?: Beat[];
  // 이 상황에서 배우는 구어 표현이 실제로 쓰인 곳. 드라마 대사(예: "Friends S03E05")나 사전에서 직접 확인한 것만 적는다
  sources?: { phrase: string; from: string }[];
};

// 장면을 다 본 뒤 무대에서 저절로 재생되는 마지막 한 컷. 상대나 Mochi가 상황을 한 단계 더 키우는 한마디를 던진다
export type Ending = {
  who: "partner" | "mochi";
  line: string;
  meaning: string;
  roman?: string;
  motion?: Motion;
};

export type Scene = {
  id: string;
  version: number;
  number: number;
  // 없으면 원래 판(en)
  learn?: Learn;
  title: string;
  relation: string;
  place: string;
  partnerName: string;
  base: Situation;
  // time이 있으면 "만약에" 대신 시간이 흐른 이어지는 장면("10분 뒤")으로 보여준다
  followUp: Situation & { prompt: string; from: string; to: string; time?: string };
  discovery: string;
  ending?: Ending;
  // 연속극 장면에서 앞 화 완료 버튼에 띄울 다음 화 예고. 없으면 대사에서 뽑는다
  teaser?: string;
  // 상황별 보기에서 관계·장소와 상관없이 따로 묶을 장면. 병맛 대회 같은 연속극(meme)과 특집(collections.ts의 slug: dev, xmas…)에 쓴다
  category?: SceneCategory;
};

export type SceneCategory = "meme" | FeatureSlug;

export type SceneSummary = {
  id: string;
  number: number;
  title: string;
  version: number;
  learn?: Learn;
};
