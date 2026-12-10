import type { Metadata } from "next";
import { getSceneParams } from "@/features/scene/api";
import { sceneMetadata, ScenePage } from "@/features/scene/scene-page";

// 외국인용 한국어판 장면 주소
export async function generateStaticParams() {
  return getSceneParams("ko");
}

export async function generateMetadata({ params }: PageProps<"/en/scenes/[number]">): Promise<Metadata> {
  return sceneMetadata((await params).number);
}

export default function Page({ params }: PageProps<"/en/scenes/[number]">) {
  return <ScenePage params={params} learn="ko" />;
}
