import { sendEvent, uuid } from "@/features/scene/track";
import type { CastId, SetId, Time } from "@/features/stage/types";

export type LiveState = "WAITING" | "OPEN" | "CLOSED";
// 보기 하나. short는 결과 막대 옆 짧은 이름, heard는 "이럴 때 그렇게 들린다"는 설명. 맞고 틀림은 없다
export type LiveChoice = { id: string; label: string; short: string; heard: string };
export type LiveTopic = {
  partnerName: string;
  line: string;
  situation: string;
  talk?: string | null;
  stage?: { set: SetId; time: Time; partner: CastId } | null;
  choices: LiveChoice[];
};
export type LiveResult = { counts: Record<string, number>; total: number };
export type LiveRoom = { code: string; state: LiveState; topic: LiveTopic; result: LiveResult | null };
export type LiveAnswer = { choiceId: string | null; seq: number };
export type LiveProgress = { joined: number; answered: number };

const ORDER: Record<LiveState, number> = { WAITING: 0, OPEN: 1, CLOSED: 2 };

// 한번 본 상태보다 앞선 상태만 받아들인다. 결과를 본 뒤 옛 상태가 와도 "답하는 중"으로 돌아가지 않는다
export function advance(prev: LiveRoom | null, next: LiveRoom) {
  return !prev || ORDER[next.state] >= ORDER[prev.state] ? next : prev;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 서버가 바쁘거나(5xx) 연결이 끊기면 0.3~1초 사이 무작위로 쉬었다가 같은 요청을 다시 보낸다. 다시 보내도 두 번 세지 않아서 마음 놓고 다시 보낸다.
// 화면을 떠나면(alive가 false) 멈추고 null을 돌려준다
async function send(path: string, init: RequestInit, alive: () => boolean = () => true): Promise<Response | null> {
  while (alive()) {
    try {
      const res = await fetch(path, { ...init, cache: "no-store" });
      if (res.status < 500) return res;
    } catch {}
    await wait(300 + Math.random() * 700);
  }
  return null;
}

const json = (body: unknown): RequestInit => ({ headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export async function createRoom(): Promise<{ code: string; hostKey: string } | "no-topic" | null> {
  try {
    const res = await fetch("/api/live/rooms", { method: "POST" });
    if (res.status === 503) return "no-topic";
    if (!res.ok) return null;
    const room = (await res.json()) as { code: string; hostKey: string };
    saveHostKey(room.code, room.hostKey);
    sendEvent({ type: "live_room_created", choiceId: room.code });
    return room;
  } catch {
    return null;
  }
}

export async function getRoom(code: string): Promise<LiveRoom | "missing" | null> {
  try {
    const res = await fetch(`/api/live/rooms/${code}`, { cache: "no-store" });
    if (res.status === 404) return "missing";
    return res.ok ? ((await res.json()) as LiveRoom) : null;
  } catch {
    return null;
  }
}

// 참가자 번호와 마지막으로 보낸 번호(seq)는 방마다 이 브라우저에 둔다. 새로고침해도 같은 사람으로 이어진다
type Seat = { key: string; seq: number };
const seatKey = (code: string) => `nuanci.live.${code}`;
export function seat(code: string): Seat {
  try {
    const saved = JSON.parse(localStorage.getItem(seatKey(code)) ?? "null") as Seat | null;
    if (saved?.key) return saved;
  } catch {}
  const created = { key: uuid(), seq: 0 };
  saveSeat(code, created);
  return created;
}
export function saveSeat(code: string, s: Seat) {
  try {
    localStorage.setItem(seatKey(code), JSON.stringify(s));
  } catch {}
}

export async function join(code: string, key: string, alive: () => boolean): Promise<LiveState | "missing" | "full" | null> {
  const res = await send(`/api/live/rooms/${code}/join`, { method: "POST", ...json({ participantKey: key }) }, alive);
  if (!res) return null;
  if (res.status === 404) return "missing";
  if (res.status === 409) return "full";
  return res.ok ? ((await res.json()) as { state: LiveState }).state : null;
}

export async function myAnswer(code: string, key: string, alive: () => boolean): Promise<LiveAnswer | null> {
  const res = await send(`/api/live/rooms/${code}/me?participant=${key}`, {}, alive);
  return res?.ok ? ((await res.json()) as LiveAnswer) : null;
}

// 답을 보내고 서버에 지금 저장된 답을 받는다. 들어온 기록이 없다고 하면(404) 다시 입장한 뒤 같은 번호로 보낸다
export async function answer(code: string, key: string, choiceId: string, seq: number, alive: () => boolean): Promise<(LiveAnswer & { state: LiveState }) | null> {
  for (let i = 0; i < 3 && alive(); i++) {
    const res = await send(`/api/live/rooms/${code}/answer`, { method: "PUT", ...json({ participantKey: key, choiceId, seq }) }, alive);
    if (!res) return null;
    if (res.ok) return (await res.json()) as LiveAnswer & { state: LiveState };
    if (res.status !== 404) return null;
    await join(code, key, alive);
  }
  return null;
}

// 진행자 열쇠. 주소에 넣지 않는다(진행자 화면은 빔프로젝터에 비친다)
const hostKeyOf = (code: string) => `nuanci.live.host.${code}`;
function saveHostKey(code: string, key: string) {
  try {
    localStorage.setItem(hostKeyOf(code), key);
  } catch {}
}
export function hostKey(code: string): string | null {
  try {
    return localStorage.getItem(hostKeyOf(code));
  } catch {
    return null;
  }
}

async function hostCall(code: string, key: string, path: string, method: "GET" | "POST", alive: () => boolean) {
  const res = await send(`/api/live/rooms/${code}${path}`, { method, headers: { "X-Live-Host-Key": key } }, alive);
  return res?.ok ? res.json() : null;
}

export const startRoom = (code: string, key: string, alive: () => boolean) => hostCall(code, key, "/start", "POST", alive) as Promise<LiveRoom | null>;
export const closeRoom = (code: string, key: string, alive: () => boolean) => hostCall(code, key, "/close", "POST", alive) as Promise<LiveRoom | null>;

// 진행 중 몇 명이 들어왔고 몇 명이 답했는지. 1초마다 묻는 값이라 실패하면 다시 보내지 않고 다음 차례를 기다린다
export async function getProgress(code: string, key: string): Promise<LiveProgress | null> {
  try {
    const res = await fetch(`/api/live/rooms/${code}/progress`, { cache: "no-store", headers: { "X-Live-Host-Key": key } });
    return res.ok ? ((await res.json()) as LiveProgress) : null;
  } catch {
    return null;
  }
}
