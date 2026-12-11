"use client";

import { useSyncExternalStore } from "react";
import type { AccessoryId, Hero } from "@/features/stage/types";

// wear는 쓰고 있는 아이템(머리·얼굴·목에 하나씩), placed는 아지트에 둔 물건 id다. 얻어도 사용자가 쓰거나 두기 전에는 그대로 둔다.
// placed가 없고 hidden이 있으면 얻은 물건이 모두 놓이던 때의 기록이라, 얻은 물건 중 hidden에 없는 것을 둔 것으로 본다
// badge는 이름 옆에 다는 연속 기록 뱃지(며칠짜리), 0이면 달지 않는다
// hairColor는 주인공 머리색 id. 없으면 그림의 기본 머리색
export type Avatar = { hero: Hero; wear: AccessoryId[]; placed?: string[]; hidden?: string[]; badge?: number; hairColor?: string | null };

const KEY = "nuanci.avatar";
const HERO_RESET_KEY = "nuanci.heroReset";
const DEFAULT: Avatar = { hero: "girl", wear: [], placed: [] };

// 도트 주인공에 맞게 아이템을 다시 그리면서 옛 아이템을 같은 보상 자리의 새 아이템으로 바꿨다(서버 V42와 같은 표). 비니·꽃 핀은 자리가 없어 벗긴다
const RENAMED: Partial<Record<AccessoryId, AccessoryId | null>> = {
  cap: "ribbon",
  glasses: "heart-glasses",
  headphones: "earmuffs",
  scarf: "chick-nest",
  "cat-ears": "bear-beanie",
  crown: "reindeer",
  sunglasses: "sheep-towel",
  bowtie: "pearl-pins",
  badge: "cup-noodle",
  beanie: null,
  flower: null,
};
// 새 아이템은 하트 안경(얼굴)만 빼고 모두 머리 자리라, 예전에 모자+목도리처럼 다른 자리에 같이 쓰던 것이 머리 둘로 바뀐다.
// 서버는 한 자리에 둘을 거절하고(머리색을 바꿔도 계정에 저장되지 않았다) 받은 보상은 그대로 두므로, 쓰는 것만 앞의 하나로 줄인다
const renamed = (wear: AccessoryId[]) => {
  let head = false;
  return wear.flatMap((id) => {
    if (!(id in RENAMED)) return [id];
    const to = RENAMED[id];
    if (!to) return [];
    if (to === "heart-glasses") return [to];
    if (head) return [];
    head = true;
    return [to];
  });
};

// 아이템을 하나만 쓰던 때 저장한 accessory를 wear 목록으로 바꾼다
function normalize(raw: Partial<Avatar> & { accessory?: AccessoryId | null }): Avatar {
  const { accessory, ...rest } = raw;
  const legacy = rest.placed === undefined && rest.hidden !== undefined;
  // 서버는 기본 머리색을 "natural"로 돌려준다
  const hairColor = rest.hairColor && rest.hairColor !== "natural" ? rest.hairColor : null;
  return { ...DEFAULT, ...rest, hairColor, placed: legacy ? undefined : (rest.placed ?? []), wear: renamed(rest.wear?.length ? rest.wear : accessory ? [accessory] : []) };
}
const listeners = new Set<() => void>();
let lastRaw: string | null = null;
let lastValue: Avatar = DEFAULT;

// 기본 주인공을 여자로 바꾸면서 이 기기에 저장된 선택도 한 번만 여자로 맞춘다. 그 뒤에 남자를 고르면 그대로 둔다
function resetHeroOnce() {
  if (localStorage.getItem(HERO_RESET_KEY)) return;
  localStorage.setItem(HERO_RESET_KEY, "1");
  const raw = localStorage.getItem(KEY);
  if (raw) localStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(raw), hero: "girl" }));
}

function snapshot(): Avatar {
  let raw: string | null = null;
  try {
    resetHeroOnce();
    raw = localStorage.getItem(KEY);
  } catch {}
  if (raw !== lastRaw) {
    lastRaw = raw;
    try {
      lastValue = raw ? normalize(JSON.parse(raw)) : DEFAULT;
    } catch {
      lastValue = DEFAULT;
    }
  }
  return lastValue;
}

// 아지트에서 꾸민 주인공 모습. 이 기기에 두고, 로그인했으면 계정에도 저장한다
export function useAvatar() {
  return useSyncExternalStore(
    (on) => {
      listeners.add(on);
      return () => listeners.delete(on);
    },
    snapshot,
    () => DEFAULT,
  );
}

export function currentAvatar() {
  return snapshot();
}

export function setAvatar(value: Avatar, saveToAccount: boolean) {
  const { hidden, ...next } = value.placed === undefined ? value : { ...value, hidden: undefined };
  void hidden;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {}
  listeners.forEach((l) => l());
  if (saveToAccount) {
    // 머리색을 기본으로 돌리면 "natural"을 보낸다. 빼고 보내면 서버는 저장된 색을 그대로 둔다
    void fetch("/api/me/avatar", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...next, hairColor: next.hairColor ?? "natural" }) }).catch(() => {});
  }
}

// 계정에 저장된 모습을 이 기기에 받아 온다
export function adoptAvatar(saved: (Partial<Avatar> & { accessory?: AccessoryId | null }) | null) {
  if (!saved) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(normalize(saved)));
  } catch {}
  listeners.forEach((l) => l());
}
