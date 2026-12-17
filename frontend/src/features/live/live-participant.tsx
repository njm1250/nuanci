"use client";

import { useEffect, useRef, useState } from "react";
import { BlockLink, Panel, SpeakerTag } from "@/features/scene/block-ui";
import { sendEvent } from "@/features/scene/track";
import { answer, join, myAnswer, saveSeat, seat, type LiveAnswer, type LiveTopic } from "./api";
import { LiveResults } from "./live-results";
import { useLiveRoom } from "./use-live-room";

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
        <Notice title="없는 방" note="코드를 다시 확인해 줘" />
      ) : full ? (
        <Notice title="방이 가득 찼어" note="한 방에 300명까지 들어올 수 있어" />
      ) : !room ? (
        <div aria-hidden className="h-40 animate-pulse bg-surface" />
      ) : room.state === "WAITING" ? (
        <Notice title="곧 시작" note="진행자가 시작하면 여기에 한마디가 나와" />
      ) : room.state === "OPEN" ? (
        <Question topic={room.topic} chosen={pending?.choiceId ?? saved?.choiceId ?? null} sending={pending !== null} received={saved?.choiceId ?? null} onPick={pick} />
      ) : (
        <>
          <LiveResults room={room} mine={saved?.choiceId} />
          <BlockLink href="/" primary className="mt-8">
            장면 하러 가기
          </BlockLink>
        </>
      )}
    </>
  );
}

function Notice({ title, note }: { title: string; note: string }) {
  return (
    <Panel>
      <div role="status" className="px-4 py-6 text-center">
        <p className="font-poster text-display-sm">{title}</p>
        <p className="mt-1.5 text-note text-ink-muted">{note}</p>
      </div>
    </Panel>
  );
}

// 한마디와 보기 셋. 고르는 즉시 보내고, 마감 전까지 몇 번이든 바꿀 수 있다. 답을 모으는 동안에는 남이 무엇을 골랐는지 보여 주지 않는다(따라 고르지 않게)
function Question({ topic, chosen, sending, received, onPick }: { topic: LiveTopic; chosen: string | null; sending: boolean; received: string | null; onPick: (id: string) => void }) {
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
      <h2 id="live-ask" className="mt-6 text-body font-bold">
        어떻게 들렸어?
      </h2>
      <div role="group" aria-labelledby="live-ask" className="mt-2.5 space-y-2.5">
        {topic.choices.map((c) => {
          const on = chosen === c.id;
          return (
            <button key={c.id} type="button" aria-pressed={on} onClick={() => onPick(c.id)} className="blk-btn block w-full text-left">
              <span className={`blk flex min-h-12 items-center gap-3 px-3 py-2.5 text-ink ${on ? "bg-surface-strong" : "bg-card-raised"}`}>
                <span aria-hidden className={`grid size-5 shrink-0 place-items-center border-2 border-ink ${on ? "bg-ink" : ""}`}>
                  {on && <span className="size-2 bg-card" />}
                </span>
                <span className="min-w-0 flex-1 text-body font-semibold">{c.label}</span>
              </span>
            </button>
          );
        })}
      </div>
      <p role="status" className="mt-3 flex min-h-6 items-center justify-end gap-1.5 font-label text-ui text-fg-muted">
        {sending ? (
          "보내는 중…"
        ) : received ? (
          "접수됨 ✓"
        ) : null}
      </p>
    </div>
  );
}
