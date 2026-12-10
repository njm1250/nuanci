"use client";

import { useEffect } from "react";
import { SceneThumb, ThumbStudio } from "@/features/landing/scene-thumb";
import { BlockLink, EntryLink } from "@/features/scene/block-ui";
import { useCleared } from "@/features/scene/progress";
import { trackHome, watchEngagement } from "@/features/scene/track";
import { MapPin } from "@/features/site/map-pin";
import { SiteHeader } from "@/features/site/site-header";
import type { StageSpec } from "@/features/stage/types";
import { LangSwitch } from "./lang-switch";
import { scenePath } from "./paths";

export type KoreanShelf = { id: string; number: number; title: string; place: string; stage?: StageSpec; partnerName?: string; partnerLine?: string }[];

// 외국인용 한국어판의 첫 화면. 제목 한 줄, 아직 안 해 본 첫 장면으로 가는 주 버튼 하나, 장면 목록만 둔다.
// 목록 카드는 무대 그림과 상대의 첫마디(한국어)를 그대로 보여 준다. 무엇을 하는 곳인지 설명보다 실제 장면 조각이 먼저 읽힌다
export function KoreanHome({ scenes }: { scenes: KoreanShelf }) {
  const cleared = useCleared();
  useEffect(() => {
    trackHome();
    return watchEngagement();
  }, []);
  const next = scenes.find((s) => !cleared.includes(s.id)) ?? scenes[0];
  return (
    <div className="flex min-h-dvh flex-col bg-page text-fg break-keep">
      <SiteHeader left={<LangSwitch ui="en" />} logoHref="/en" menu={false} />
      <main className="mx-auto w-full max-w-[1080px] px-4 pb-12 pt-5 md:px-8 md:pt-10">
        <h1 className="poster-rise poster-h1 font-poster">How does my Korean sound?</h1>
        <p className="mt-2 text-title font-label text-fg-muted">Say it in a scene. See how a Korean hears it.</p>
        {next ? (
          <>
            {/* 버튼은 기능이 아니라 그 장면에서 할 행동을 말한다(원래 판의 "엄마 말에 답하기"와 같은 규칙) */}
            <BlockLink href={scenePath(next.number, "ko")} entry="home" primary className="mt-6 md:max-w-sm">
              {next.partnerName ? `Reply to ${next.partnerName}` : "Play the first scene"}
            </BlockLink>
            <ul className="mt-8 grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {scenes.map((s) => (
                <li key={s.id}>
                  <EntryLink href={scenePath(s.number, "ko")} entry="home" className="blk-btn block">
                    <span className="blk flex gap-3 bg-card-raised p-2.5 text-ink">
                      <SceneThumb stage={s.stage} className="aspect-[4/3] w-24 shrink-0 border-2 border-line" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-body font-bold leading-snug">{s.title}</span>
                        <span className="mt-0.5 flex items-center gap-1.5 text-meta text-ink-subtle">
                          <MapPin />
                          <span className="truncate">{s.place}</span>
                          {cleared.includes(s.id) && <span className="ml-auto shrink-0 border border-line px-1 font-semibold text-ink-muted">Played</span>}
                        </span>
                        {s.partnerLine && (
                          <span lang="ko" className="mt-1.5 line-clamp-2 block font-line text-ui leading-snug">
                            {s.partnerName && <span lang="en" className="mr-1 font-label text-meta text-ink-subtle">{s.partnerName}</span>}
                            {s.partnerLine}
                          </span>
                        )}
                      </span>
                    </span>
                  </EntryLink>
                </li>
              ))}
            </ul>
            <ThumbStudio />
          </>
        ) : (
          <p className="mt-8 text-body text-fg-muted">The first scenes are on their way.</p>
        )}
      </main>
    </div>
  );
}
