"use client";

import { useEffect, useRef, useState } from "react";
import type { StageState } from "./pixel-stage";

// 메시지로 주고받는 장면(stage.flags에 "chat")의 무대. 방 대신 핸드폰 화면이 뜨고, 대사가 나올 때마다 채팅이 한 줄씩 쌓인다.
// 무대 상태(StageState)는 지금 하는 말 한 줄만 주므로, 지나간 줄은 여기서 모아 둔다. key(상황)가 바뀌면 새 대화로 비운다
type Msg = { who: "me" | "partner"; text: string; id: number };

// 내 말풍선은 한국 메신저처럼 노란색. 무대 그림 안이라 hex를 쓴다(design_system 예외: stage/)
const ME_BUBBLE = "#ffe14d";
const SCREEN = "#bcd0ea";
const BEZEL = "#1b1f2e";

const skip = (text: string | undefined) => !text || text === "……";

export function ChatStage({ state, name, chatKey, reduced }: { state?: StageState; name: string; chatKey: string; reduced?: boolean }) {
  const [log, setLog] = useState<{ key: string; msgs: Msg[] }>({ key: chatKey, msgs: [] });
  const msgs = log.key === chatKey ? log.msgs : [];
  const seq = useRef(0);

  const meText = state?.meLine;
  // 채팅에는 입 밖으로 한 말(보낸 메시지)만 쌓는다. 속마음(partnerSays)은 채팅이 아니라 화면 위 생각 칸으로 띄운다
  const partnerText = state?.partnerSpeaks ?? (state?.partnerSays ? undefined : state?.partnerLine);
  const thought = state?.partnerSays && state.partnerSays !== state.partnerSpeaks ? state.partnerSays : undefined;
  // 같은 말이 다시 들어오면(다시 그리기) 쌓지 않는다. 상대 말은 내 말 뒤에 오도록 내 말을 먼저 넣는다
  useEffect(() => {
    const add: Omit<Msg, "id">[] = [];
    if (!skip(meText)) add.push({ who: "me", text: meText! });
    if (!skip(partnerText)) add.push({ who: "partner", text: partnerText! });
    if (add.length === 0) return;
    setLog((prev) => {
      const cur = prev.key === chatKey ? prev.msgs : [];
      const next = [...cur];
      for (const m of add) {
        if (next.some((x) => x.who === m.who && x.text === m.text)) continue;
        next.push({ ...m, id: ++seq.current });
      }
      return next.length === cur.length && prev.key === chatKey ? prev : { key: chatKey, msgs: next };
    });
  }, [meText, partnerText, chatKey]);

  // 고를 차례에는 입력칸에 하고 싶은 말(또는 짚은 보기)을 띄워, 지금 무엇을 보낼지 고르는 중이라는 걸 보여 준다
  const draft = state?.meTurn ? (state.meTry ?? state.meThink) : undefined;
  const pop = reduced ? "" : "animate-pop";

  return (
    <div className="absolute inset-0 flex items-stretch justify-center px-[12%] pt-3 max-md:pb-[var(--stage-tuck)] md:px-[24%]">
      <div className="flex w-full max-w-80 flex-col border-[6px] max-md:mb-2" style={{ borderColor: BEZEL, background: SCREEN }}>
        <div className="flex items-center gap-2 px-3 py-2 font-stage text-stage font-bold text-ink-fixed" style={{ background: "#ffffff" }}>
          <span aria-hidden className="size-2" style={{ background: "#5be38a" }} />
          <span className="truncate">{name}</span>
        </div>
        <ol className="flex min-h-0 flex-1 flex-col justify-end gap-1.5 overflow-hidden px-2.5 py-2 font-stage text-stage leading-snug text-ink-fixed" aria-live="polite">
          {msgs.map((m) => (
            <li key={m.id} className={`flex ${m.who === "me" ? "justify-end" : "justify-start"} ${pop}`}>
              <span className="max-w-[82%] px-2 py-1" style={{ background: m.who === "me" ? ME_BUBBLE : "#ffffff" }}>
                {m.text}
              </span>
            </li>
          ))}
          {state?.meTurn && !draft && (
            <li className="flex justify-end">
              <span className="px-2 py-1 text-ink-muted" style={{ background: "#ffffff" }} aria-label="typing">…</span>
            </li>
          )}
        </ol>
        {thought && (
          <p key={thought} className={`mx-2 mb-1.5 border-2 border-dashed px-2 py-1 font-stage text-stage leading-snug text-ink-fixed ${reduced ? "" : "animate-think"}`} style={{ borderColor: BEZEL, background: "#ffffff" }}>
            <span className="text-ink-muted">{name}: </span>
            {thought}
          </p>
        )}
        <div className="flex items-center gap-2 px-2 py-1.5" style={{ background: "#ffffff" }}>
          <span className="min-w-0 flex-1 truncate font-stage text-stage text-ink-muted">{draft ?? ""}</span>
          <span aria-hidden className="px-1.5 font-stage text-stage font-bold text-ink-fixed" style={{ background: ME_BUBBLE }}>
            ↑
          </span>
        </div>
      </div>
    </div>
  );
}
