import type { Metadata } from "next";
import { getSceneParams } from "@/features/scene/api";
import { sceneMetadata, ScenePage } from "@/features/scene/scene-page";

export async function generateStaticParams() {
  return getSceneParams("en");
}

export async function generateMetadata({ params }: PageProps<"/scenes/[number]">): Promise<Metadata> {
  return sceneMetadata((await params).number);
}

export default function Page({ params }: PageProps<"/scenes/[number]">) {
  return <ScenePage params={params} learn="en" />;
}
