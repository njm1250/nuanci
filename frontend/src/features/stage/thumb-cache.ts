"use client";

import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import type { StageSpec } from "./types";
import { SPRITE_VERSION } from "./sprite-version";

// 장면 목록 카드에 쓰는 무대 썸네일. 화면 밖 무대 하나(thumb-studio)가 차례로 그려 그림으로 남기고, 이 기기에 저장해 두어 다음에 와도 다시 그리지 않는다.
// 다 그려 둔 뒤에는 three.js를 받지 않아도 되게, 그리는 쪽과 파일을 나눈다. 무대 코드가 바뀌면 VERSION을, 도트 그림을 다시 올리면 SPRITE_VERSION을
// 올리고, 둘 중 하나라도 바뀌면 키가 달라져 예전 썸네일을 버린다(저녁 그림을 바꿔도 예전 썸네일이 남았다)
const VERSION = 13;
const KEY = `nuanci.thumbs.v${VERSION}-${SPRITE_VERSION}`;

type Job = { key: string; spec: StageSpec; attempt?: number };

const urls = new Map<string, string>();
const queue: Job[] = [];
const listeners = new Set<() => void>();
let loaded = false;

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    // 지금 키가 아닌 예전 썸네일은 모두 지운다(버전이 여러 번 바뀌어도 남지 않게)
    for (const k of Object.keys(localStorage)) if (k.startsWith("nuanci.thumbs.") && k !== KEY) localStorage.removeItem(k);
    const raw = localStorage.getItem(KEY);
    if (raw) Object.entries(JSON.parse(raw) as Record<string, string>).forEach(([k, v]) => urls.set(k, v));
  } catch {}
}

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(on: () => void) {
  listeners.add(on);
  return () => listeners.delete(on);
}

export function thumbKey(spec: StageSpec) {
  // 머리색은 고른 경우에만 붙인다. 붙이지 않은 무대는 이미 저장된 그림을 그대로 쓴다
  return JSON.stringify([spec.set, spec.time, spec.partner, spec.hero ?? "girl", spec.wear ?? [], spec.flags ?? [], spec.decor ?? [], ...(spec.hairColor ? [spec.hairColor] : [])]);
}

// 이 무대의 썸네일 주소. 아직 없고 wanted(카드가 화면 가까이 왔을 때)면 그릴 차례에 올리고 null을 돌려준다
export function useThumb(spec: StageSpec | null, wanted = true) {
  const key = spec ? thumbKey(spec) : null;
  const url = useSyncExternalStore(
    subscribe,
    () => {
      load();
      return key ? (urls.get(key) ?? null) : null;
    },
    () => null,
  );
  const enqueueThumb = useEffectEvent(() => {
    if (!wanted || !spec || !key || urls.has(key) || queue.some((j) => j.key === key)) return;
    queue.push({ key, spec });
    emit();
  });
  useEffect(() => enqueueThumb(), [key, wanted]);
  return url;
}

// 그릴 썸네일이 남아 있는지. 다 그려 두었으면 그리는 쪽(three.js)을 아예 받지 않는다
export function useThumbJobs() {
  return useSyncExternalStore(subscribe, () => queue.length > 0, () => false);
}

// 지금 그릴 차례인 무대
export function useNextThumb() {
  return useSyncExternalStore(subscribe, () => queue[0] ?? null, () => null);
}

// 저장 공간이 모자라면 오래된 그림부터 절반씩 덜어 내고 다시 저장한다. 사파리는 한도가 작아서, 그냥 포기하면 하나도 남지 않아 올 때마다 전부 다시 그리게 된다.
// 화면에 떠 있는 그림은 그대로 두고 저장하는 쪽만 줄인다
function save() {
  let kept = [...urls].filter(([k]) => !transient.has(k));
  while (kept.length > 0) {
    try {
      localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept)));
      return;
    } catch {
      kept = kept.slice(Math.ceil(kept.length / 2));
    }
  }
}

// 주인공 모습을 바꿀 때마다 새 그림이 쌓이므로, 오래된 것부터 지워 저장 공간을 이만큼 안에서 쓴다
const MAX_SAVED = 150;

// 이번 방문에만 쓰고 기기에는 남기지 않는 그림(배경을 받다 실패한 채 찍힌 것). 다음 방문에 다시 찍는다
const transient = new Set<string>();
// 실패한 채 찍힌 무대를 한 번은 바로 다시 찍어 본다
const retried = new Set<string>();

export function finishThumb(key: string, url: string, keep = true) {
  const i0 = queue.findIndex((j) => j.key === key);
  if (!keep && !retried.has(key) && i0 >= 0) {
    retried.add(key);
    // 새 일감으로 맨 뒤에 다시 올린다. 같은 일감이면 찍는 쪽이 다시 찍지 않는다(snapshotKey에 attempt가 붙는다)
    const [job] = queue.splice(i0, 1);
    queue.push({ ...job, attempt: (job.attempt ?? 0) + 1 });
    emit();
    return;
  }
  if (keep) transient.delete(key);
  else transient.add(key);
  urls.set(key, url);
  for (const old of urls.keys()) {
    if (urls.size <= MAX_SAVED) break;
    urls.delete(old);
  }
  const i = queue.findIndex((j) => j.key === key);
  if (i >= 0) queue.splice(i, 1);
  save();
  emit();
}
