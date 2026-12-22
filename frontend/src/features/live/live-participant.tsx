"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { BlockLink, Panel, SpeakerTag } from "@/features/scene/block-ui";
import { MochiAsk } from "@/features/scene/scene-parts";
import { sfx } from "@/features/scene/sfx";
import { sendEvent } from "@/features/scene/track";
import { useReducedMotion } from "@/features/scene/use-scene-flow";
import { ChoiceTile } from "./choice-tile";
import { answer, join, myAnswer, saveSeat, seat, type LiveAnswer, type LiveTopic } from "./api";
import { LiveResults } from "./live-results";
import { useLiveRoom, useResultSound } from "./use-live-room";

type Pending = { choiceId: string; seq: number };

// 참가자 화면. 입장 → (시작 전 기다림) → 한마디와 보기 셋 → 마감 뒤 결과.
// 고르면 바로 보내고, "접수됨"은 서버가 저장했다고 답한 뒤에만 띄운다. 화면은 내가 보낸 값이 아니라 서버가 돌려준 값을 보여 준다
export function LiveParticipant({ code }: { code: string }) {
  const { room, missing } = useLiveRoom(code);
  const [full, setFull] = useState(false);
  const [saved, setSaved] = useState<LiveAnswer | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const mounted = useRef(true);
  const closed = room?.state === "CLOSED";
  useResultSound(room?.state);

  useEffect(() => {
    mounted.current = true;
    let on = true;
    const alive = () => on;
    const s = seat(code);
    void (async () => {
      const state = await join(code, s.key, alive);
      if (state === "full") return setFull(true);
      if (!state || state === "missing") return;
      sendEvent({ type: "live_joined", choiceId: code });
      // 새로고침했으면 서버에 남은 답부터 보여 주고, 다음 번호는 그보다 크게 잡는다
      const mine = await myAnswer(code, s.key, alive);
      if (!on || !mine) return;
      setSaved(mine);
      if (mine.seq > s.seq) saveSeat(code, { ...s, seq: mine.seq });
    })();
    return () => {
      on = false;
      mounted.current = false;
    };
  }, [code]);

  // 마감 때 "보내는 중…"이던 사람만 서버에 남은 답을 다시 확인한다
  useEffect(() => {
    if (!closed || !pending) return;
    let on = true;
    void myAnswer(code, seat(code).key, () => on).then((mine) => {
      if (!on) return;
      if (mine) setSaved(mine);
      setPending(null);
    });
    return () => {
      on = false;
    };
  }, [closed, pending, code]);

  const pick = async (choiceId: string) => {
    if (room?.state !== "OPEN") return;
    const s = seat(code);
    const next = { ...s, seq: s.seq + 1 };
    saveSeat(code, next);
    setPending({ choiceId, seq: next.seq });
    const res = await answer(code, s.key, choiceId, next.seq, () => mounted.current);
    if (!mounted.current) return;
    if (res) {
      setSaved((prev) => (!prev || res.seq >= prev.seq ? { choiceId: res.choiceId, seq: res.seq } : prev));
      if (res.seq === next.seq) sendEvent({ type: "live_answered", choiceId: code });
    }
    // 이 답보다 나중에 고른 게 없으면 보내기를 끝낸다. 마감돼서 저장되지 않았으면 서버가 돌려준 원래 답이 그대로 보인다
    setPending((p) => (p && p.seq <= next.seq ? null : p));
  };

  return (
    <>
      <h1 className="sr-only">뉘앙시 라이브 {code}</h1>
      {missing ? (
        <MochiAsk>없는 방이야. 코드를 다시 봐 줘</MochiAsk>
      ) : full ? (
        <MochiAsk>방이 꽉 찼어. 한 방에 300명까지야</MochiAsk>
      ) : !room ? (
        <div aria-hidden className="h-40 animate-pulse bg-surface" />
      ) : room.state === "WAITING" ? (
        <Waiting code={code} />
      ) : room.state === "OPEN" ? (
        <Question topic={room.topic} chosen={pending?.choiceId ?? saved?.choiceId ?? null} sending={pending !== null} onPick={pick} />
      ) : (
        <>
          <LiveResults room={room} mine={saved?.choiceId} />
          {room.topic.talk && <MochiAsk className="mt-6">{room.topic.talk}</MochiAsk>}
          {/* 다음으로 가는 동작은 아래 고정 자리에 둔다. 결과가 길어져도 밀려 내려가지 않는다 */}
          <footer className="sticky bottom-0 -mx-4 mt-6 border-t border-line bg-page px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
            <BlockLink href="/" primary>
              장면 하러 가기
            </BlockLink>
          </footer>
        </>
      )}
    </>
  );
}

// 시작 전. 방에 제대로 들어왔다는 것만 보여 주고, Mochi가 다음에 무엇이 나오는지 말한다
function Waiting({ code }: { code: string }) {
  return (
    <div className="animate-fade">
      <p className="font-label text-meta text-fg-subtle">{code} 방</p>
      <p className="mt-1 font-poster text-display-sm">들어왔어</p>
      <MochiAsk className="mt-6">진행자가 시작하면 여기에 한마디가 나와</MochiAsk>
      <div aria-hidden className="mt-4 space-y-2.5">
        {[0, 1, 2].map((i) => (
          <span key={i} className="block h-12 border-2 border-dashed border-line" />
        ))}
      </div>
    </div>
  );
}

// 한마디와 보기. 고르는 즉시 보내고, 마감 전까지 몇 번이든 바꿀 수 있다. 숫자 키 1·2·3으로도 고른다.
// 답을 모으는 동안에는 남이 무엇을 골랐는지 보여 주지 않는다(따라 고르지 않게)
function Question({ topic, chosen, sending, onPick }: { topic: LiveTopic; chosen: string | null; sending: boolean; onPick: (id: string) => void }) {
  const reduced = useReducedMotion();
  const keyPick = useEffectEvent((e: KeyboardEvent) => {
    const c = topic.choices[Number(e.key) - 1];
    if (c && !e.metaKey && !e.ctrlKey && !e.altKey) onPick(c.id);
  });
  useEffect(() => {
    window.addEventListener("keydown", keyPick);
    return () => window.removeEventListener("keydown", keyPick);
  }, []);
  return (
    <div className="animate-fade">
      <Panel>
        <div className="px-4 py-3.5">
          <p className="text-meta text-ink-subtle">{topic.situation}</p>
          <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2.5">
            <SpeakerTag>{topic.partnerName}</SpeakerTag>
            <p className="font-line text-say leading-snug">{topic.line}</p>
          </div>
        </div>
      </Panel>
      <MochiAsk prompt className="mt-5">
        <strong id="live-ask" className="block font-poster text-display-sm font-normal leading-tight">
          어떻게 들렸어?
        </strong>
        <span className="mt-0.5 block text-note text-fg-muted">마감 전까지 바꿔도 돼</span>
      </MochiAsk>
      <div role="group" aria-labelledby="live-ask" className="mt-3 space-y-2.5">
        {topic.choices.map((c, i) => (
          <ChoiceTile
            key={c.id}
            n={i + 1}
            label={c.label}
            on={chosen === c.id}
            state={sending ? "sending" : "received"}
            reduced={reduced}
            onPick={() => (sfx.tap(), onPick(c.id))}
          />
        ))}
      </div>
      <p role="status" className="sr-only">
        {sending ? "보내는 중" : chosen ? "접수됨" : ""}
      </p>
    </div>
  );
}
