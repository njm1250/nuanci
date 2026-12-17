"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { BlockButton } from "@/features/scene/block-ui";
import { createRoom } from "./api";

// 방을 열고 진행자 화면으로 간다. 진행자 열쇠는 이 브라우저에만 남는다
export function LiveCreate() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    setBusy(true);
    setError(null);
    const room = await createRoom();
    if (room && room !== "no-topic") return router.push(`/live/${room.code}/host`);
    setBusy(false);
    setError(room === "no-topic" ? "지금 열 수 있는 주제가 없어" : "방을 못 열었어. 다시 눌러 줘");
  };
  return (
    <div className="max-w-md">
      <ol className="space-y-2.5 text-body">
        <li>1. 방을 열고 QR을 화면에 띄운다</li>
        <li>2. 다들 휴대폰으로 들어와 영어 한마디가 어떻게 들렸는지 고른다</li>
        <li>3. 마감하면 같이 결과를 보고 얘기한다</li>
      </ol>
      <BlockButton primary onClick={open} disabled={busy} className="mt-8 w-full">
        {busy ? "여는 중…" : "방 열기"}
      </BlockButton>
      <p role="status" className="mt-3 min-h-6 text-note text-fg-muted">
        {error}
      </p>
    </div>
  );
}
