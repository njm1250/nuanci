import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/features/site/site-header";
import { LangSwitch } from "@/features/lang/lang-switch";
import { StreakChip } from "@/features/streak/streak-chip";
import { SITE_DESCRIPTION, SITE_TITLE, SITE_URL } from "@/features/site/metadata";
import { Panel } from "@/features/scene/block-ui";
import { getCatalog, getReel, getScene } from "@/features/scene/api";
import { CtaBar, HeroAsk, HeroStage, type FirstPick } from "@/features/landing/home-arm";
import { coreChoiceIds, shuffleChoices } from "@/features/scene/choice-order";
import { LandingCta, SceneShelf } from "@/features/landing/landing-progress";
import { SiteFooter } from "@/features/landing/site-footer";
import { FeatureRows } from "@/features/landing/feature-rows";
import { ReturningSync } from "@/features/landing/returning-sync";
import { Suspense } from "react";
import { FEATURES } from "@/features/site/lean";
import { HomeShelf } from "@/features/landing/collection-views";
import { isFeatureSlug } from "@/features/scene/collections";
import { BandLights, Snowfall } from "@/features/season/season-decor";

export const metadata: Metadata = { alternates: { canonical: "/" }, openGraph: { url: SITE_URL, title: SITE_TITLE, description: SITE_DESCRIPTION, siteName: "nuanci", locale: "ko_KR", type: "website" } };

const website = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  "@id": `${SITE_URL}/#website`,
  name: "nuanci",
  url: SITE_URL,
  description: SITE_DESCRIPTION,
  inLanguage: "ko",
};

export default async function Home() {
  const [catalog, beats] = await Promise.all([getCatalog(), getReel()]);
  const shelf = catalog.map(({ id, number, title, relation, place, stage, category, partnerLine, createdAt }) => ({ id, number, title, relation, place, stage, category, partnerLine, createdAt }));
  // 장면이 공개된 특집. 시즌 장식은 이 가운데 기간 중인 특집이 있을 때만 붙는다
  const featured = [...new Set(shelf.map((s) => s.category).filter(isFeatureSlug))];
  // 첫 장면을 아래 기능 소개의 실제 화면 조각으로 쓴다
  const first = catalog[0] ? await getScene(catalog[0].id) : null;
  // 소개 화면에서 미리 고를 때도 장면에 처음 나오는 세 보기와 번호를 맞춘다
  const base = first ? shuffleChoices(first).base : null;
  const core = first && coreChoiceIds(first.base);
  const pick: FirstPick | null =
    first && core && base?.stage
      ? {
          number: first.number,
          context: base.context,
          intent: base.intent,
          partnerLine: base.partnerLine,
          partnerMotion: base.partnerIdle.motion,
          stage: base.stage,
          choices: base.choices.filter((c) => core.has(c.id)).map(({ id, line }) => ({ id, line })),
        }
      : null;
  return (
    // isolate: 특집 기간의 눈(Snowfall)이 페이지 바탕 바로 위, 카드와 글자 아래 층에 깔리게 한다
    <div className="isolate flex min-h-dvh flex-col bg-page text-fg break-keep">
      <Snowfall slugs={featured} />
      {/* 주소를 읽는 쪽은 Suspense 안에 둬야 홈 전체를 미리 만든 페이지로 유지할 수 있다 */}
      <Suspense fallback={null}>
        <ReturningSync />
      </Suspense>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(website).replace(/</g, "\\u003c") }} />
      <SiteHeader
        left={
          // 테스트 입구는 머리줄에 작게 둔다. 첫 화면에서 첫 장면 버튼과 시선을 나눠 갖지 않게 한다.
          // 테스트를 닫아 둔 동안 그 자리에 외국인용 한국어판으로 가는 "English"를 둔다. 잘못 들어온 외국인이 첫 화면에서 바로 찾게 한다
          FEATURES.typetest ? (
            <Link href="/test" className="flex h-11 items-center truncate font-label text-ui text-fg-muted hover:text-fg">
              유형 테스트
            </Link>
          ) : (
            <LangSwitch ui="ko" />
          )
        }
        right={FEATURES.streak && <StreakChip />}
        below={<BandLights slugs={featured} />}
      />
      {/* 머리줄과 푸터 사이 전부가 이 화면의 본문이다. 스크린 리더가 "본문으로 건너뛰기"로 바로 올 수 있게 main 하나로 감싼다 */}
      <main className="flex flex-col">
        <div className="mx-auto w-full max-w-[1360px] px-4 py-4 md:px-8 md:py-7 returning:sr-only">
          <h1 className="poster-home font-poster text-fg">내 영어, 어떻게 들릴까?</h1>
          <p className="mt-1.5 text-body font-label text-fg-muted md:mt-3 md:text-display-sm returning:hidden">상황극 속에서 부딪혀 보는 영어</p>
        </div>
        {FEATURES.episodes ? (
          <div className="mx-auto w-full max-w-[1080px] md:px-8 lg:max-w-[1200px]">
            <SceneShelf scenes={shelf} />
          </div>
        ) : <HomeShelf scenes={shelf} />}

        <section className="bg-ink py-4 md:py-8 returning:hidden">
          <div className="mx-auto grid max-w-[540px] grid-cols-1 items-center gap-4 px-4 md:max-w-[1360px] md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] md:gap-8 md:px-8 lg:gap-12">
            {beats.length > 0 && (
              <Panel>
                <div className="relative aspect-[4/3] max-h-[clamp(12rem,100dvh-30rem,36dvh)] w-full overflow-hidden md:max-h-[max(18rem,100dvh-19rem)]">
                  <HeroStage beats={beats} first={pick} />
                </div>
              </Panel>
            )}
            <div className="min-w-0">
              <HeroAsk first={pick}>
                <p className="poster-scrawl mb-5 hidden origin-left font-scrawl text-display-lg leading-none text-fg md:block">
                  골라 보면 알아요
                </p>
                <p className="text-body leading-relaxed text-fg-muted md:text-title">하고 싶은 말을 영어로 골라 보세요. 상대의 표정과 속마음이 보여요.</p>
              </HeroAsk>
              <CtaBar hasPick={!!pick} className="pt-4 md:pt-6">
                <LandingCta scenes={shelf} />
              </CtaBar>
            </div>
          </div>
        </section>

        {first && <FeatureRows scene={first} />}
      </main>

      <div className="mx-auto mt-auto w-full max-w-[1440px] pt-6 md:px-8 md:pb-10 returning:max-w-[1080px] lg:returning:max-w-[1200px]">
        <SiteFooter />
      </div>
    </div>
  );
}
