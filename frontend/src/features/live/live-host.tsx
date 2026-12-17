"use client";

import { useEffect, useState } from "react";
import { useHeroLook } from "@/features/rewards/hero-look";
import { BlockButton, BlockLink, Panel, SpeakerTag } from "@/features/scene/block-ui";
import { MochiAsk } from "@/features/scene/scene-parts";
import { sendEvent } from "@/features/scene/track";
import { useReducedMotion } from "@/features/scene/use-scene-flow";
import { Stage } from "@/features/stage/stage";
import { closeRoom, getProgress, hostKey, startRoom, type LiveProgress, type LiveRoom } from "./api";
import { LiveResults } from "./live-results";
import { Qr } from "./qr";
import { useBrowserValue, useLiveRoom, useResultSound } from "./use-live-room";

// 진행자 화면. 빔프로젝터에 띄우는 것을 기준으로 크게 그린다.
// 시작 전에는 QR과 코드, 답을 모으는 동안에는 한마디와 "답한 사람 / 들어온 사람"만, 마감하면 결과를 보여 준다. 분포는 마감 전에 보여 주지 않는다
export function LiveHost({ code }: { code: string }) {
  const key = useBrowserValue(() => hostKey(code));
  const origin = useBrowserValue(() => location.origin);
  const address = origin ? { url: `${origin}/live/${code}`, short: `${origin.replace(/^https?:\/\//, "")}/live/${code}` } : null;
  const { room, missing, accept } = useLiveRoom(code);
  const progress = useProgress(code, key, room?.state);
  const [busy, setBusy] = useState(false);
  useResultSound(room?.state);

  if (key === undefined || !address) return <div aria-hidden className="h-64 animate-pulse bg-surface" />;
  if (missing || key === null) {
    return (
      <Panel>
        <div className="px-6 py-8 text-center">
          <h1 className="font-poster text-display-sm">{missing ? "없는 방" : "진행자 화면은 방을 연 브라우저에서만 열려"}</h1>
          <BlockLink href="/live" pair className="mx-auto mt-6 max-w-xs">
            새 방 열기
          </BlockLink>
        </div>
      </Panel>
    );
  }
  if (!room) return <div aria-hidden className="h-64 animate-pulse bg-surface" />;

  const act = async (call: typeof startRoom) => {
    setBusy(true);
    const next = await call(code, key, () => true);
    setBusy(false);
    if (next) accept(next);
    if (next?.state === "CLOSED") sendEvent({ type: "live_closed", choiceId: code });
  };

  if (room.state === "WAITING") {
    return (
      <Columns
        main={
          <div className="grid grid-cols-1 items-start gap-8 md:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] md:gap-12">
            <Qr value={address.url} className="w-full border-2 border-fg" />
            <div className="min-w-0">
              <h1 className="sr-only">뉘앙시 라이브 {code} 입장</h1>
              <MochiAsk>휴대폰 카메라로 QR을 찍어 줘!</MochiAsk>
              {/* 주소와 방 코드는 한 덩어리다. 코드를 따로 이름 붙이지 않고 주소 끝을 크게 키운다 */}
              <p className="mt-6 break-all font-label text-title text-fg-muted">{address.short.slice(0, -code.length)}</p>
              <p className="font-poster text-display-xl leading-none tracking-widest">{code}</p>
            </div>
          </div>
        }
        side={
          <>
            <p role="status" className="flex items-baseline gap-2">
              <span className="font-poster text-display-lg tabular-nums">{progress?.joined ?? 0}</span>
              <span className="text-title text-fg-muted">명 들어옴</span>
            </p>
            <BlockButton primary onClick={() => act(startRoom)} disabled={busy}>
              {busy ? "여는 중…" : "시작"}
            </BlockButton>
          </>
        }
      />
    );
  }

  if (room.state === "OPEN") {
    return <Asking room={room} progress={progress} address={address} busy={busy} onClose={() => act(closeRoom)} />;
  }

  return (
    <Columns
      main={
        <>
          <h1 className="sr-only">뉘앙시 라이브 {code} 결과</h1>
          <LiveResults room={room} big />
        </>
      }
      side={
        <>
          {room.topic.talk && <MochiAsk>{room.topic.talk}</MochiAsk>}
          <BlockLink href="/live" pair>
            새 방 열기
          </BlockLink>
        </>
      }
    />
  );
}

// 넓은 화면은 할 일(QR, 한마디, 결과)을 넓은 칸에, 상태와 버튼을 360px 옆 칸에 둔다. 좁은 화면은 한 줄로 쌓는다
function Columns({ main, side }: { main: React.ReactNode; side: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-8 min-[64rem]:grid-cols-[minmax(0,1fr)_360px] min-[64rem]:gap-12">
      <div className="min-w-0">{main}</div>
      <aside className="flex flex-col gap-5">{side}</aside>
    </div>
  );
}

// 답을 모으는 동안. 무대와 한마디를 크게 두고, 옆 칸에는 몇 명이 답했는지(진행 막대)와 마감 버튼만 둔다.
// 한마디는 뒷자리에서도 읽히게 무대 아래 큰 글씨 한 곳에만 쓴다. 무대 말풍선에 또 띄우면 같은 말이 두 번 보인다
function Asking({ room, progress, address, busy, onClose }: { room: LiveRoom; progress: LiveProgress | null; address: { url: string; short: string }; busy: boolean; onClose: () => void }) {
  const look = useHeroLook();
  const reduced = useReducedMotion();
  const { topic } = room;
  const joined = progress?.joined ?? 0;
  const answered = progress?.answered ?? 0;
  return (
    <Columns
      main={
        <>
          {topic.stage && (
            <div className="relative mb-6 aspect-[16/9] overflow-hidden border-2 border-ink-fixed bg-ink-fixed">
              <Stage spec={{ ...topic.stage, hero: look.hero, wear: look.wear, hairColor: look.hairColor }} reduced={reduced} state={{ partnerMotion: "idle", partnerKey: 1, talkKey: 1, reaction: null }} />
            </div>
          )}
          <p className="text-title text-fg-muted">{topic.situation}</p>
          <div className="mt-3 flex items-center gap-3">
            <SpeakerTag>{topic.partnerName}</SpeakerTag>
            <h1 className="min-w-0 font-line text-display-lg leading-tight">{topic.line}</h1>
          </div>
        </>
      }
      side={
        <>
          <MochiAsk>어떻게 들렸는지 골라 줘!</MochiAsk>
          <div>
            <p role="status" className="flex items-baseline justify-between gap-2">
              <span className="text-title text-fg-muted">답함</span>
              <span className="font-poster text-display-lg tabular-nums">
                {answered} / {joined}명
              </span>
            </p>
            <div role="progressbar" aria-label="답한 사람" aria-valuenow={answered} aria-valuemax={Math.max(joined, 1)} className="mt-2 h-4 border-2 border-fg bg-page">
              <span className="block h-full bg-pink transition-[width] duration-base" style={{ width: `${joined ? (answered / joined) * 100 : 0}%` }} />
            </div>
          </div>
          <BlockButton primary onClick={onClose} disabled={busy}>
            {busy ? "마감하는 중…" : "마감"}
          </BlockButton>
          {/* 늦게 온 사람도 마감 전이면 답할 수 있게 QR을 작게 남겨 둔다 */}
          <div className="mt-auto flex items-center gap-3 border-t border-line pt-5">
            <Qr value={address.url} className="size-24 shrink-0 border-2 border-fg" />
            <p className="min-w-0 break-all text-meta text-fg-subtle">{address.short}</p>
          </div>
        </>
      }
    />
  );
}

// 마감 전까지 1초마다 들어온 사람과 답한 사람 수를 묻는다
function useProgress(code: string, key: string | null | undefined, state: LiveRoom["state"] | undefined) {
  const [progress, setProgress] = useState<LiveProgress | null>(null);
  useEffect(() => {
    if (!key || state === "CLOSED") return;
    let on = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const got = await getProgress(code, key);
      if (!on) return;
      if (got) setProgress(got);
      timer = setTimeout(tick, 1000);
    };
    void tick();
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [code, key, state]);
  return progress;
}
