import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LiveParticipant } from "@/features/live/live-participant";
import { SiteHeader } from "@/features/site/site-header";

const CODE = /^[a-hjkmnp-z2-9]{6}$/;

async function Room({ params }: { params: PageProps<"/live/[code]">["params"] }) {
  const { code } = await params;
  if (!CODE.test(code)) notFound();
  return <LiveParticipant code={code} />;
}

// 참가자가 QR로 들어오는 방. 휴대폰 한 손 화면 기준
export default function LiveRoomPage({ params }: PageProps<"/live/[code]">) {
  return (
    <div className="flex min-h-dvh flex-col bg-page text-fg break-keep">
      <SiteHeader menu={false} />
      <main className="mx-auto w-full max-w-[480px] px-4 pb-12 pt-5">
        <Suspense fallback={<div aria-hidden className="h-40 animate-pulse bg-surface" />}>
          <Room params={params} />
        </Suspense>
      </main>
    </div>
  );
}
