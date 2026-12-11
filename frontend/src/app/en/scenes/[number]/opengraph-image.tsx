import { getSceneByNumber, getSceneParams } from "@/features/scene/api";
import { CARD_SIZE, homeCard, sceneCard } from "@/features/share/card";

export const size = CARD_SIZE;
export const contentType = "image/png";
export const alt = "nuanci scene preview";

export async function generateStaticParams() {
  return getSceneParams("ko");
}

// 외국인용 한국어판 장면 링크를 공유하면 보이는 카드. 문구는 영어, 상대 대사는 한국어다
export default async function Image({ params }: { params: Promise<{ number: string }> }) {
  const scene = await getSceneByNumber((await params).number);
  if (!scene) return homeCard();
  return sceneCard({ number: scene.number, title: scene.title, partnerName: scene.partnerName, partnerLine: scene.base.partnerLine, intent: scene.base.intent, korean: true });
}
