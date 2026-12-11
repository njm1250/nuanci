export type TrackEvent = {
  type: "scene_viewed" | "lead_finished" | "choice_selected" | "alternative_viewed" | "scene_completed" | "wrap_viewed" | "next_clicked" | "share_link_copied" | "reply_link_copied" | "reply_viewed" | "push_offer_shown" | "push_subscribed" | "free_line_opened" | "free_line_pick" | "reward_shown" | "reward_equipped" | "hero_shown" | "hero_picked";
  sceneId: string;
  sceneVersion: number;
  attemptId: string;
  step?: "base" | "followUp";
  choiceId?: string;
  entry?: "home" | "next" | "share" | "direct";
};

const VISITOR_KEY = "nuanci.visitor";
const ENTRY_KEY = "nuanci.entry";
const PLAYED_KEY = "nuanci.played";
export const SHARE_PARAM = "s";
// 문제를 낸 사람이 첫 질문에서 처음 고른 보기 id. 받은 사람이 고른 뒤 그 보기에 "친구 선택"으로 표시한다
export const FRIEND_PARAM = "f";
// 받은 친구가 같은 장면에 자기 첫 답을 실어 되돌려 보낸 답장 링크. 처음 보낸 사람이 열면 왕복 한 번이 된다
export const REPLY_PARAM = "rp";
// 홈에서 보기를 바로 고르고 들어올 때 고른 보기 id를 싣는 주소 꼬리표
export const PICK_PARAM = "pick";
// 공유 링크로 연 장면이면 링크 주인의 공유 코드를 남겨 둔다. 그 장면을 끝낼 때 보상 서버에 함께 보낸다
export const VIA_KEY = "nuanci.via";
let fallbackVisitor: string | null = null;

// 같은 와이파이의 http 주소에서도 동작하도록 crypto.randomUUID 대신 직접 만든다
export function uuid() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function visitorId() {
  try {
    const saved = localStorage.getItem(VISITOR_KEY);
    if (saved) return saved;
    const created = uuid();
    localStorage.setItem(VISITOR_KEY, created);
    return created;
  } catch {
    fallbackVisitor ??= uuid();
    return fallbackVisitor;
  }
}

// 처음 들어온 경로. utm 꼬리표가 있으면 그것을, 없으면 다른 사이트에서 넘어왔을 때 그 주소를 한 번만 저장한다
type Source = { utmSource?: string; utmMedium?: string; utmCampaign?: string; referrer?: string };
const SOURCE_KEY = "nuanci.source";
// 우리 도메인끼리 오가거나 구글 로그인에서 돌아온 건 들어온 경로가 아니다
const OWN_REFERRER = /(^|\.)nuanci\.app$|^accounts\.google\./;
let source: Source | null = null;

function clip(value: string | null) {
  const v = value?.trim().toLowerCase().slice(0, 100);
  return v || undefined;
}

export function captureSource(): Source {
  if (source) return source;
  try {
    const saved = localStorage.getItem(SOURCE_KEY);
    if (saved) return (source = JSON.parse(saved) as Source);
  } catch {}
  const params = new URLSearchParams(location.search);
  let referrer: string | undefined;
  try {
    const host = document.referrer ? new URL(document.referrer).hostname : "";
    if (host && host !== location.hostname && !OWN_REFERRER.test(host)) referrer = host.replace(/^www\./, "");
  } catch {}
  const found: Source = { utmSource: clip(params.get("utm_source")), utmMedium: clip(params.get("utm_medium")), utmCampaign: clip(params.get("utm_campaign")), referrer };
  // 출처가 없는 방문은 저장하지 않아서, 다음에 꼬리표 달린 링크로 오면 그때 채널이 잡힌다
  if (!found.utmSource && !found.referrer) return {};
  source = found;
  try {
    localStorage.setItem(SOURCE_KEY, JSON.stringify(found));
  } catch {}
  return found;
}

// 지금 화면이 어느 판인지. 외국인용 한국어판(ko)이면 모든 이벤트에 붙여 원래 판 지표와 나눠 센다. 화면의 LearnProvider가 정한다
let eventLearn: "en" | "ko" = "en";
export function setEventLearn(learn: "en" | "ko") {
  eventLearn = learn;
}

// 이용 이벤트를 보낸다. 로그인 상태는 서버에서 쿠키로 확인한다. 실패해도 화면 진행을 막지 않는다
export function sendEvent(body: Record<string, unknown>) {
  try {
    void fetch("/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // 자동화 도구로 움직이는 브라우저(navigator.webdriver)는 서버가 봇으로 나눠 지표에서 뺀다
      body: JSON.stringify({ ...body, ...(eventLearn === "ko" ? { learn: "ko" } : {}), ...captureSource(), visitorId: visitorId(), automated: navigator.webdriver === true }),
      keepalive: true,
    }).catch(() => {});
  } catch {}
}

export function track(event: TrackEvent) {
  sendEvent(event);
}

// 홈 방문은 장면과 상관없어서 방문자 id만 보낸다
export function trackHome() {
  sendEvent({ type: "home_viewed" });
}

// 화면을 처음 누르거나 스크롤하는 순간 한 번 알린다. 사람이 보고 나간 방문과, 열리기만 하고 아무 반응이 없는 방문(봇·미리보기일 수 있음)을 나눠 보려는 것이다.
// scroll은 코드가 위치를 옮겨도 생겨서 쓰지 않고, 손이 닿아야 생기는 입력(휠·터치·클릭·키)만 본다. 정리 함수를 돌려주어 effect에서 쓴다
const ENGAGE_EVENTS = ["pointerdown", "keydown", "touchstart", "wheel"] as const;
export function watchEngagement(extra: Record<string, unknown> = {}) {
  watchLeave();
  const stop = () => ENGAGE_EVENTS.forEach((t) => window.removeEventListener(t, once, true));
  const once = () => {
    stop();
    sendEvent({ type: "page_engaged", ...extra });
  };
  ENGAGE_EVENTS.forEach((t) => window.addEventListener(t, once, { capture: true, passive: true }));
  return stop;
}

// 페이지를 떠나는 순간(탭을 닫거나 다른 곳으로 가거나 화면이 가려질 때)을 한 번 알린다. 열어 둔 시간(초)을 choiceId 자리에 싣는다.
// 화면을 건드리지 않고 나간 방문이 열자마자 닫은 것인지 읽고 나간 것인지, 판정을 본 뒤 얼마나 머물렀는지를 가르려는 것이다.
// 모바일은 탭을 닫아도 pagehide가 안 올 때가 있어 화면이 가려지는 순간도 같이 본다. 먼저 온 쪽만 보낸다. 장면을 옮겨 다녀도 문서는 그대로라 한 번만 건다
//
// 열어 둔 탭이 다시 살아나는 경우도 가른다. 30분 넘게 가려져 있던 탭을 다시 보거나, 아이폰 사파리처럼 브라우저가 예전 탭을 새로 불러오면
// tab_resumed(가려져 있던 분)를 보낸다. 지표는 그런 날 장면을 열지도 고르지도 않았으면 방문으로 세지 않는다(남이 정한 재방문이 아니라 탭이 깨어난 것이라서).
// 다시 살아난 뒤에 떠나면 그때부터 머문 시간을 한 번 더 보낸다
const LEAVE_MAX_SECONDS = 30 * 60;
const RESUME_AFTER_MS = 30 * 60 * 1000;
const SEEN_KEY = "nuanci.tabSeen";
let leaveWatched = false;
function watchLeave() {
  if (leaveWatched) return;
  leaveWatched = true;
  let sent = false;
  let since = performance.now();
  let hiddenAt = 0;
  const mark = () => {
    try {
      sessionStorage.setItem(SEEN_KEY, String(Date.now()));
    } catch {}
  };
  const resumed = (awayMs: number) => sendEvent({ type: "tab_resumed", choiceId: String(Math.round(awayMs / 60000)) });
  // 탭 저장소(sessionStorage)는 브라우저가 탭을 되살려도 남는다. 마지막으로 본 시각이 30분보다 오래면 되살아난 탭이다
  try {
    const seen = Number(sessionStorage.getItem(SEEN_KEY));
    if (seen && Date.now() - seen > RESUME_AFTER_MS) resumed(Date.now() - seen);
  } catch {}
  mark();
  const send = () => {
    if (sent) return;
    sent = true;
    const seconds = Math.round((performance.now() - since) / 1000);
    // 오래 열어 둔 탭을 다음 날 닫으면 그날 다시 온 사람처럼 기록이 남는다. 머문 시간으로 볼 수 없는 긴 값은 보내지 않는다
    if (seconds <= LEAVE_MAX_SECONDS) sendEvent({ type: "page_left", choiceId: String(seconds) });
  };
  window.addEventListener("pagehide", () => {
    send();
    mark();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      send();
      mark();
      hiddenAt = Date.now();
      return;
    }
    if (hiddenAt && Date.now() - hiddenAt > RESUME_AFTER_MS) {
      resumed(Date.now() - hiddenAt);
      sent = false;
      since = performance.now();
    }
    hiddenAt = 0;
    mark();
  });
}

// 다시 온 사람인지 서버(proxy.ts)가 알 수 있게 남기는 쿠키. 이게 없으면 홈 주소에서 소개 화면 대신 첫 장면을 바로 보여 준다
export const RETURNING_COOKIE = "nuanci_r";

export function markPlayed() {
  try {
    localStorage.setItem(PLAYED_KEY, "1");
  } catch {}
  document.cookie = `${RETURNING_COOKIE}=1; path=/; max-age=31536000; samesite=lax`;
  // layout의 인라인 스크립트는 새로고침할 때만 도니, 로고를 눌러 돌아와도 데모가 숨게 바로 붙인다
  document.documentElement.setAttribute("data-returning", "");
}

// 질문에 한 번이라도 답해 본 사람인지. 처음 온 사람의 첫 질문만 보기를 먼저 두고, 그 뒤로는 직접 말하는 칸을 앞에 두는 데 쓴다
const ANSWERED_KEY = "nuanci.answered";
const answeredListeners = new Set<() => void>();
export function hasAnswered() {
  try {
    return localStorage.getItem(ANSWERED_KEY) === "1";
  } catch {
    return false;
  }
}
export function markAnswered() {
  try {
    if (localStorage.getItem(ANSWERED_KEY) === "1") return;
    localStorage.setItem(ANSWERED_KEY, "1");
  } catch {}
  answeredListeners.forEach((l) => l());
}
export function onAnswered(listener: () => void) {
  answeredListeners.add(listener);
  return () => {
    answeredListeners.delete(listener);
  };
}

export function hasPlayed() {
  try {
    return localStorage.getItem(PLAYED_KEY) === "1";
  } catch {
    return false;
  }
}

// 앱 안에서 장면으로 넘어갈 때는 유입 경로를 주소 대신 세션에 남긴다
export function markEntry(entry: "home" | "next") {
  try {
    sessionStorage.setItem(ENTRY_KEY, entry);
  } catch {}
}

// 공유 링크에 실려 온 친구의 첫 답. 주소창에서 지운 뒤에도 그 장면에 있는 동안은 기억한다
let friend: { path: string; id: string } | null = null;
export function friendPick(): string | null {
  const id = new URLSearchParams(location.search).get(FRIEND_PARAM);
  if (id) friend = { path: location.pathname, id: id.slice(0, 80) };
  return friend?.path === location.pathname ? friend.id : null;
}

// 이번 장면을 답장 링크로 열었는지. takeEntry가 주소에서 읽어 둔다
let replyOpened = false;
export function openedAsReply() {
  return replyOpened;
}

// 장면을 연 경로를 한 번만 읽는다. 공유 링크 표시는 읽은 뒤 주소창에서 지운다
export function takeEntry(): TrackEvent["entry"] {
  friendPick();
  const url = new URL(location.href);
  replyOpened = url.searchParams.has(REPLY_PARAM);
  const code = url.searchParams.get(SHARE_PARAM);
  try {
    if (code && code !== "1") sessionStorage.setItem(VIA_KEY, code.slice(0, 12));
    else sessionStorage.removeItem(VIA_KEY);
  } catch {}
  if (code !== null) {
    url.searchParams.delete(SHARE_PARAM);
    url.searchParams.delete(FRIEND_PARAM);
    url.searchParams.delete(REPLY_PARAM);
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    return "share";
  }
  try {
    const saved = sessionStorage.getItem(ENTRY_KEY);
    sessionStorage.removeItem(ENTRY_KEY);
    if (saved === "home" || saved === "next") return saved;
  } catch {}
  return "direct";
}
