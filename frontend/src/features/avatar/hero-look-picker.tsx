"use client";

import { SceneThumb, ThumbStudio } from "@/features/landing/scene-thumb";
import { sfx } from "@/features/scene/sfx";
import { HAIR_COLORS } from "@/features/stage/hair";
import type { Hero, StageSpec } from "@/features/stage/types";
import { setAvatar, type Avatar } from "./avatar";

// 모습 고르기는 그림으로 하고, 이 이름은 화면 낭독기에만 읽힌다
const HERO_STAGE: StageSpec = { set: "room", time: "day", partner: "mochi", flags: ["bare"] };
const HERO_LABELS: Record<Hero, string> = { boy: "남자", girl: "여자" };
// 머리색 '기본' 칸에 보여 줄 그림 속 기본 머리색(가운데 단계)
const NATURAL_HAIR: Record<Hero, string> = { girl: "#4a2e27", boy: "#26304f" };

// 주인공 모습과 머리색을 고르는 칸. 아지트 옷장과 첫 장면 뒤 모습 고르기가 같이 쓴다. 누르는 즉시 저장되고 무대에 바로 보인다
export function HeroLookPicker({ avatar, member, idPrefix = "hero", onChange }: { avatar: Avatar; member: boolean; idPrefix?: string; onChange?: () => void }) {
  const change = (next: Avatar) => (setAvatar(next, member), onChange?.());
  return (
    <>
      <span id={`${idPrefix}-label`} className="font-label text-ui text-fg-muted">
        내 모습
      </span>
      {/* 포켓몬 9세대처럼 성별 글자 없이 모습 그림으로 고른다. 화면 낭독기에는 여자·남자로 읽힌다 */}
      <div role="group" aria-labelledby={`${idPrefix}-label`} className="mt-2 grid grid-cols-2 gap-2.5">
        {(["girl", "boy"] as const).map((hero) => {
          const on = avatar.hero === hero;
          return (
            <button
              key={hero}
              type="button"
              aria-label={HERO_LABELS[hero]}
              onClick={() => (sfx.heroHi(hero), change({ ...avatar, hero }))}
              aria-pressed={on}
              className={`relative block aspect-[4/3] overflow-hidden border-2 transition-colors duration-fast ${on ? "border-fg" : "border-line hover:border-fg"}`}
            >
              {/* 아지트 무대 그림을 주인공 쪽으로 크게 잘라 얼굴과 몸이 보이게 한다 */}
              <SceneThumb stage={HERO_STAGE} hero={hero} hairColor={avatar.hairColor} className="absolute left-[-18%] top-[-62%] h-[200%] w-[200%]" />
              {on && <span aria-hidden className="absolute right-1.5 top-1.5 grid size-5 place-items-center bg-fg font-label text-meta leading-none text-page">✓</span>}
            </button>
          );
        })}
      </div>
      <span id={`${idPrefix}-hair-label`} className="mt-4 block font-label text-ui text-fg-muted">
        머리색
      </span>
      {/* 색 칸만 늘어놓는다. 고른 색은 굵은 테두리와 체크로 보이고, 화면 낭독기에는 색 이름으로 읽힌다 */}
      <div role="radiogroup" aria-labelledby={`${idPrefix}-hair-label`} className="mt-2 grid grid-cols-7 gap-2">
        {[{ id: null, name: "기본", swatch: NATURAL_HAIR[avatar.hero] }, ...HAIR_COLORS.map((c) => ({ id: c.id, name: c.name, swatch: c.ramp[1] }))].map((c) => {
          const on = (avatar.hairColor ?? null) === c.id;
          return (
            <button
              key={c.id ?? "natural"}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={c.name}
              onClick={() => (sfx.tap(), change({ ...avatar, hairColor: c.id }))}
              className={`relative aspect-square min-h-11 border-2 transition-colors duration-fast ${on ? "border-fg" : "border-line hover:border-fg"}`}
            >
              <span aria-hidden className="absolute inset-1" style={{ backgroundColor: c.swatch }} />
              {on && <span aria-hidden className="absolute right-0.5 top-0.5 grid size-4 place-items-center bg-fg font-label text-meta leading-none text-page">✓</span>}
            </button>
          );
        })}
      </div>
      <ThumbStudio />
    </>
  );
}
