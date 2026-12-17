import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LiveHost } from "@/features/live/live-host";
import { SiteHeader } from "@/features/site/site-header";

const CODE = /^[a-hjkmnp-z2-9]{6}$/;

async function Host({ params }: { params: PageProps<"/live/[code]/host">["params"] }) {
  const { code } = await params;
  if (!CODE.test(code)) notFound();
  return <LiveHost code={code} />;
}

// 진행자 화면. 빔프로젝터에 비치므로 메뉴는 빼고 로고만 남겨 화면을 넓게 쓴다
export default function LiveHostPage({ params }: PageProps<"/live/[code]/host">) {
  return (
    <div className="flex min-h-dvh flex-col bg-page text-fg break-keep">
      <SiteHeader menu={false} />
      <main className="mx-auto w-full max-w-[1400px] px-6 py-8 md:px-12 md:py-10">
        <Suspense fallback={<div aria-hidden className="h-64 animate-pulse bg-surface" />}>
          <Host params={params} />
        </Suspense>
      </main>
    </div>
  );
}
