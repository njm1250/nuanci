import type { Expression } from "@/features/scene/types";

// 반응 연출의 갈래. 같은 감정에는 늘 같은 연출이 나와야 사용자가 효과만 보고도 반응을 읽는다(12/04 연출 원칙).
// - 때리는 반응(IMPACT): 갑자기 터지는 감정. 흔들림·번쩍·집중선 컷신(큰 오해일 때)처럼 순간에 때리는 효과를 쓴다
// - 머무는 반응(LINGER): 천천히 가라앉는 감정. 흔들지 않고 땀방울이 흐르거나 그늘선이 내려오는 식으로 머문다
// - 갸웃(puzzled): 한 박자 쉰 뒤 "?"가 하나씩 뜬다. 두 사람 사이의 어긋남이 웃음이라 클로즈업하지 않고 두 사람을 그대로 둔다
export const IMPACT: ReadonlySet<Expression> = new Set<Expression>(["shocked", "dizzy", "angry"]);
export const LINGER: ReadonlySet<Expression> = new Set<Expression>(["awkward", "crying", "sleepy"]);
// 그늘선(縦線)과 무대를 살짝 어둡게: 슬픔·졸림은 늘, 민망은 큰 오해일 때만
export const SAD: ReadonlySet<Expression> = new Set<Expression>(["crying", "sleepy"]);
