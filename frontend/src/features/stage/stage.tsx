"use client";

import dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import { ChatStage } from "./chat-stage";
import { C } from "./palette";
import type { PixelStage as PixelStageType } from "./pixel-stage";
import { SET_WALLS } from "./walls";

// three.js(약 250KB)는 첫 화면 묶음에서 빼서 글자와 버튼을 먼저 그리고 누를 수 있게 한다. 무대는 받는 대로 그 위에 덮는다
const load = () => import("./pixel-stage").then((m) => m.PixelStage);
const PixelStage = dynamic(load, {
  ssr: false,
  loading: () => <div aria-hidden className="absolute inset-0 animate-pulse bg-white/10" />,
});

// 무대가 화면의 중심인 장면 화면에서 모듈을 읽자마자 불러, 그리기 전부터 three.js를 받기 시작한다
export function preloadStage() {
  if (typeof window !== "undefined") void load();
}

// 무대를 불러오는 동안 같은 세트의 벽과 바닥만 있는 빈 무대를 스켈레톤처럼 보여주고, 다 불러오면 그 위에 덮는다
// chat을 주고 장면 무대에 "chat" 표시가 있으면 방 대신 핸드폰 채팅 화면을 그린다(메시지로 주고받는 장면)
export function Stage({ chat, ...props }: ComponentProps<typeof PixelStageType> & { chat?: { key: string; name: string } }) {
  const wall = SET_WALLS[props.spec.set][props.spec.time];
  if (chat && props.spec.flags?.includes("chat")) {
    return (
      <div className="absolute inset-0" style={{ background: wall }}>
        <ChatStage state={props.state} name={chat.name} chatKey={chat.key} reduced={props.reduced} />
      </div>
    );
  }
  return (
    <div className="absolute inset-0" style={{ background: wall }}>
      <div className="absolute inset-x-0 bottom-0 h-[18%]" style={{ background: C.floor }} />
      {/* 무대를 받는 동안에도 상대 말과 내 속마음은 읽혀야 고를 수 있다. 다 받으면 무대가 벽색으로 이 위를 덮는다 */}
      {props.state && (
        <div className="absolute inset-x-2 top-2 flex items-start justify-between gap-2 font-stage text-stage leading-snug text-ink-fixed">
          {props.state.meTurn && props.state.meThink ? <span className="max-w-[48%] bg-white px-2 py-1">{props.state.meThink}</span> : <span />}
          {(props.state.partnerSpeaks ?? props.state.partnerSays ?? props.state.partnerLine) && (
            <span className="max-w-[48%] bg-white px-2 py-1">{props.state.partnerSpeaks ?? props.state.partnerSays ?? props.state.partnerLine}</span>
          )}
        </div>
      )}
      <PixelStage {...props} />
    </div>
  );
}
