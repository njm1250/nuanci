import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { Suspense } from "react";
import { scenePath } from "@/features/lang/paths";
import { SITE_URL } from "@/features/site/metadata";
import { getSceneByNumber } from "./api";
import { SceneRoute } from "./scene-route";
import type { Learn, Scene } from "./types";

// 장면 주소 두 곳(/scenes/n, /en/scenes/n)이 같이 쓰는 페이지 부품
export async function sceneMetadata(number: string): Promise<Metadata> {
  const scene = await getSceneByNumber(number);
  if (!scene) return { title: "nuanci" };
  const korean = scene.learn === "ko";
  const description = korean ? `How would you say “${scene.base.intent}” in Korean? See how a Korean hears it.` : `너라면 영어로 뭐라고 할래? ${scene.base.intent}`;
  const url = scenePath(scene.number, scene.learn);
  return { title: `${scene.title} · nuanci`, description, alternates: { canonical: url }, openGraph: { url, title: `${scene.title} · nuanci`, description, ...(korean ? { locale: "en_US" } : {}) } };
}

// 검색 엔진이 이 주소를 상호작용 학습 자료로 알아보게 한다. 정답 표현은 장면 안에서만 알 수 있게 넣지 않는다
function sceneLd(scene: Scene) {
  const korean = scene.learn === "ko";
  const url = `${SITE_URL}${scenePath(scene.number, scene.learn)}`;
  return [
    {
      "@context": "https://schema.org",
      "@type": "LearningResource",
      name: scene.title,
      description: `${scene.base.context} ${scene.base.intent}`,
      url,
      inLanguage: korean ? ["en", "ko"] : ["ko", "en"],
      learningResourceType: "interactive dialogue",
      educationalUse: "practice",
      isAccessibleForFree: true,
      about: { "@type": "Thing", name: korean ? "Korean conversation nuance" : "영어 회화 뉘앙스" },
      provider: { "@type": "Organization", name: "nuanci", url: SITE_URL },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "nuanci", item: korean ? `${SITE_URL}/en` : SITE_URL },
        korean ? null : { "@type": "ListItem", position: 2, name: "전체 장면", item: `${SITE_URL}/scenes` },
        { "@type": "ListItem", position: korean ? 2 : 3, name: scene.title, item: url },
      ].filter(Boolean),
    },
  ];
}

async function SceneByNumber({ params, learn }: { params: Promise<{ number: string }>; learn: Learn }) {
  const { number } = await params;
  const scene = await getSceneByNumber(number);
  if (!scene) notFound();
  // 다른 판의 주소로 들어오면 그 장면의 판 주소로 보낸다(한국어판 장면은 /en/scenes/n)
  if ((scene.learn ?? "en") !== learn) permanentRedirect(scenePath(scene.number, scene.learn));
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(sceneLd(scene)).replace(/</g, "\\u003c") }} />
      <SceneRoute scene={scene} />
    </>
  );
}

export function ScenePage({ params, learn }: { params: Promise<{ number: string }>; learn: Learn }) {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-surface" />}>
      <SceneByNumber params={params} learn={learn} />
    </Suspense>
  );
}
