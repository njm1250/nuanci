import type { Metadata } from "next";
import { LearnProvider } from "@/features/lang/lang";
import { KoreanHome } from "@/features/lang/korean-home";
import { getCatalog } from "@/features/scene/api";

const TITLE = "How does my Korean sound? · nuanci";
const DESCRIPTION = "Little comedy scenes for Korean learners. Pick what to say, then see how a Korean hears it.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/korean" },
  openGraph: { url: "/korean", title: TITLE, description: DESCRIPTION, locale: "en_US", type: "website" },
};

// 외국인용 한국어판의 홈. 한국어판 장면만 싣는다
export default async function KoreanPage() {
  const scenes = (await getCatalog("ko")).map(({ id, number, title, place, stage, partnerName, partnerLine }) => ({ id, number, title, place, stage, partnerName, partnerLine }));
  return (
    <LearnProvider learn="ko">
      <div lang="en" className="contents">
        <KoreanHome scenes={scenes} />
      </div>
    </LearnProvider>
  );
}
