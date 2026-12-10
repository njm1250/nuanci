import { quotedIntent, spoken } from "@/features/collection/pairs";
import type { Learn } from "@/features/scene/types";

// 하고 싶던 말을 화면 문장에 끼울 때 쓴다. 원래 판은 「」로 감싼 한국어 따옴말, 한국어판은 큰따옴표로 감싼 영어 한마디다
export function introOf(intent: string, learn: Learn) {
  return learn === "ko" ? `“${spoken(intent)}”` : quotedIntent(intent);
}
