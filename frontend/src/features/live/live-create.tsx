"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { BlockButton } from "@/features/scene/block-ui";
import { MochiAsk } from "@/features/scene/scene-parts";
import { ChoiceTile } from "./choice-tile";
import { createRoom } from "./api";
import { Qr } from "./qr";

// 방 열기 화면. 어떻게 쓰는지는 설명 대신 실제 화면 조각(QR, 고른 칸, 결과 막대)으로 보여 주고, 할 일(방 열기)은 옆 칸에 둔다.
// 방을 열면 진행자 화면으로 가고, 진행자 열쇠는 이 브라우저에만 남는다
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
    <div className="grid grid-cols-1 gap-10 min-[64rem]:grid-cols-[minmax(0,1fr)_360px] min-[64rem]:gap-12">
      <ol className="stagger border-t-2 border-fg">
        <Step n={1} caption="QR을 큰 화면에 띄우면">
          <Qr value="https://nuanci.app/live" className="size-28 border-2 border-fg" />
        </Step>
        <Step n={2} caption="다들 휴대폰으로 들어와 어떻게 들렸는지 고르고">
          <div className="w-full max-w-sm space-y-2.5">
            <ChoiceTile n={1} label="서운하게 들렸어" on={false} state="idle" />
            <ChoiceTile n={2} label="따지듯이 들렸어" on state="received" />
          </div>
        </Step>
        <Step n={3} caption="마감하면 다 같이 결과를 본다">
          <div className="w-full max-w-sm space-y-2">
            {[11, 7, 5].map((n) => (
              <div key={n} className="flex items-center gap-3">
                <span className="block h-3 flex-1 bg-surface">
                  <span className="block h-full bg-fg" style={{ width: `${(n / 11) * 100}%` }} />
                </span>
                <span className="w-10 text-right font-poster text-ui tabular-nums">{n}명</span>
              </div>
            ))}
          </div>
        </Step>
      </ol>
      {/* 좁은 화면에서는 방 열기를 첫 화면 안에 두려고 순서 조각보다 먼저 놓는다 */}
      <aside className="order-first flex flex-col gap-5 min-[64rem]:order-none">
        <MochiAsk>방을 열면 QR이 떠. 모임 화면에 띄워 줘!</MochiAsk>
        <BlockButton primary onClick={open} disabled={busy}>
          {busy ? "여는 중…" : "방 열기"}
        </BlockButton>
        <p role="status" className="min-h-6 text-note text-fg-muted empty:hidden">
          {error}
        </p>
      </aside>
    </div>
  );
}

// 쓰는 순서 한 칸. 왼쪽에 번호와 한 줄, 오른쪽에 그때 보이는 실제 화면 조각을 둔다. 조각은 보여 주기용이라 누를 수 없다
function Step({ n, caption, children }: { n: number; caption: string; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-1 items-center gap-4 border-b border-line py-6 md:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] md:gap-8">
      <p className="flex items-baseline gap-3">
        <span className="font-poster text-display-sm leading-none">{n}</span>
        <span className="text-body font-semibold">{caption}</span>
      </p>
      <div aria-hidden className="pointer-events-none flex md:justify-end">
        {children}
      </div>
    </li>
  );
}
