"use client";

import { Mascot } from "@/features/mascot/mascot";

const KEY = "nuanci.heroAsked";

export function heroAsked() {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return true;
  }
}

export function markHeroAsked(value: string) {
  try {
    localStorage.setItem(KEY, value);
  } catch {}
}

export const HERO_QUESTION = "방금 그거 너였어! 넌 어느 쪽이야?";

// 첫 장면 뒤 모습 고르기에서 무대 위쪽(벽 자리)에 띄우는 Mochi의 질문. 동물의 숲 대화창처럼 무대 말풍선과 같은 결로 그린다.
// 고르는 칸은 아래 패널에 있고, 무대의 캐릭터를 직접 눌러도 고른다
export function HeroAsk({ className = "" }: { className?: string }) {
  return (
    <div className={`pointer-events-none absolute inset-x-3 top-3 flex justify-center md:top-5 ${className}`}>
      <div className="blk-frame-sm w-full max-w-[19rem] animate-pop">
        <div className="blk flex items-center gap-2 bg-white px-2.5 py-1.5 text-ink-fixed">
          <Mascot scale={2} className="shrink-0" />
          <p className="font-stage text-stage leading-snug">{HERO_QUESTION}</p>
        </div>
      </div>
    </div>
  );
}
