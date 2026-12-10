import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getAdminScene } from "@/features/admin/api";
import { LearnProvider } from "@/features/lang/lang";
import { ScenePlayer } from "@/features/scene/scene-player";

export const metadata: Metadata = { title: "미리보기 · nuanci" };

async function Preview({ params }: { params: PageProps<"/admin/preview/[id]">["params"] }) {
  const { id } = await params;
  const scene = await getAdminScene(id);
  if (!scene) notFound();
  // 한국어판 장면은 실제 화면처럼 영어 문구로 미리 본다
  return (
    <LearnProvider learn={scene.learn ?? "en"}>
      <ScenePlayer key={scene.id} scene={scene} preview />
    </LearnProvider>
  );
}

export default function PreviewPage({ params }: PageProps<"/admin/preview/[id]">) {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-surface" />}>
      <Preview params={params} />
    </Suspense>
  );
}
