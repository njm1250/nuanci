"use client";

import { createContext, useContext, useLayoutEffect } from "react";
import { setEventLearn } from "@/features/scene/track";
import type { Learn } from "@/features/scene/types";
import { COPY, uiOf } from "./copy";

const LearnContext = createContext<Learn>("en");

// 이 화면이 어느 판인지 아래 부품에 알린다. 화면 문구의 언어와 이벤트의 판 표시가 여기서 정해진다
export function LearnProvider({ learn, children }: { learn: Learn; children: React.ReactNode }) {
  // 장면 화면의 이벤트는 그린 뒤(useEffect)에 나가서, 그보다 먼저 도는 useLayoutEffect에서 판을 정해 둔다
  useLayoutEffect(() => {
    setEventLearn(learn);
    return () => setEventLearn("en");
  }, [learn]);
  return <LearnContext value={learn}>{children}</LearnContext>;
}

export const useLearn = () => useContext(LearnContext);
export const useCopy = () => COPY[uiOf(useLearn())];
