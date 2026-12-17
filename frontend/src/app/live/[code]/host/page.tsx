import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LiveHost } from "@/features/live/live-host";

const CODE = /^[a-hjkmnp-z2-9]{6}$/;

async function Host({ params }: { params: PageProps<"/live/[code]/host">["params"] }) {
  const { code } = await params;
  if (!CODE.test(code)) notFound();
  return <LiveHost code={code} />;
}

// 진행자 화면. 빔프로젝터에 비치므로 머리줄 없이 화면을 넓게 쓴다
export default function LiveHostPage({ params }: PageProps<"/live/[code]/host">) {
  return (
    <div className="min-h-dvh bg-page text-fg break-keep">
      <main className="mx-auto w-full max-w-[1400px] px-6 py-8 md:px-12 md:py-12">
        <Suspense fallback={<div aria-hidden className="h-64 animate-pulse bg-surface" />}>
          <Host params={params} />
        </Suspense>
      </main>
    </div>
  );
}
