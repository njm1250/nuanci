"use client";

import { useEffect, useState } from "react";
import { useHeroLook } from "@/features/rewards/hero-look";
import { BlockButton, BlockLink, Panel } from "@/features/scene/block-ui";
import { sendEvent } from "@/features/scene/track";
import { useReducedMotion } from "@/features/scene/use-scene-flow";
import { Stage } from "@/features/stage/stage";
import { closeRoom, getProgress, hostKey, startRoom, type LiveProgress, type LiveRoom } from "./api";
import { LiveResults } from "./live-results";
import { Qr } from "./qr";
import { useBrowserValue, useLiveRoom } from "./use-live-room";

// 진행자 화면. 빔프로젝터에 띄우는 것을 기준으로 크게 그린다.
// 시작 전에는 QR과 코드, 답을 모으는 동안에는 한마디와 "답한 사람 / 들어온 사람"만, 마감하면 결과를 보여 준다. 분포는 마감 전에 보여 주지 않는다
export function LiveHost({ code }: { code: string }) {
  const key = useBrowserValue(() => hostKey(code));
  const origin = useBrowserValue(() => location.origin);
  const address = origin ? { url: `${origin}/live/${code}`, short: `${origin.replace(/^https?:\/\//, "")}/live/${code}` } : null;
  const { room, missing, accept } = useLiveRoom(code);
  const progress = useProgress(code, key, room?.state);
  const [busy, setBusy] = useState(false);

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
      <div className="grid grid-cols-1 items-center gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-14">
        <Qr value={address.url} className="mx-auto w-full max-w-[440px] border-2 border-fg" />
        <div>
          <h1 className="text-title text-fg-muted">휴대폰으로 QR을 찍거나 주소로 들어와</h1>
          <p className="mt-2 break-all font-label text-title">{address.short}</p>
          <p className="mt-6 text-meta text-fg-subtle">방 코드</p>
          <p className="font-poster text-display-xl tracking-widest">{code}</p>
          <p className="mt-6 text-title tabular-nums" role="status">
            {progress?.joined ?? 0}명 들어옴
          </p>
          <BlockButton primary onClick={() => act(startRoom)} disabled={busy} className="mt-6 w-full max-w-sm">
            {busy ? "여는 중…" : "시작"}
          </BlockButton>
        </div>
      </div>
    );
  }

  if (room.state === "OPEN") {
    return <Asking room={room} progress={progress} address={address} busy={busy} onClose={() => act(closeRoom)} />;
  }

  return (
    <>
      <h1 className="sr-only">뉘앙시 라이브 {code} 결과</h1>
      <LiveResults room={room} big />
      <BlockLink href="/live" pair className="mt-10 max-w-sm">
        새 방 열기
      </BlockLink>
    </>
  );
}

function Asking({ room, progress, address, busy, onClose }: { room: LiveRoom; progress: LiveProgress | null; address: { url: string; short: string }; busy: boolean; onClose: () => void }) {
  const look = useHeroLook();
  const reduced = useReducedMotion();
  const { topic } = room;
  return (
    <div className="grid grid-cols-1 gap-8 min-[64rem]:grid-cols-[minmax(0,1fr)_280px]">
      <div className="min-w-0">
        {topic.stage && (
          <div className="relative mb-6 aspect-[16/9] overflow-hidden border-2 border-ink-fixed bg-ink-fixed">
            <Stage
              spec={{ ...topic.stage, hero: look.hero, wear: look.wear, hairColor: look.hairColor }}
              reduced={reduced}
              state={{ partnerMotion: "idle", partnerKey: 1, talkKey: 1, reaction: null, partnerLine: topic.line }}
            />
          </div>
        )}
        <p className="text-title text-fg-muted">{topic.situation}</p>
        <h1 className="mt-2 font-line text-display-lg leading-tight">
          {topic.partnerName}: “{topic.line}”
        </h1>
      </div>
      <div className="flex flex-col gap-6">
        <p className="font-poster text-display-lg tabular-nums" role="status">
          {progress?.answered ?? 0} / {progress?.joined ?? 0}명
        </p>
        <BlockButton primary onClick={onClose} disabled={busy}>
          {busy ? "마감하는 중…" : "마감"}
        </BlockButton>
        {/* 늦게 온 사람도 마감 전이면 답할 수 있게 QR을 작게 남겨 둔다 */}
        <div className="mt-auto flex items-center gap-3">
          <Qr value={address.url} className="size-24 shrink-0 border-2 border-fg" />
          <p className="min-w-0 break-all text-meta text-fg-subtle">{address.short}</p>
        </div>
      </div>
    </div>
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
