import type { Metadata } from "next";

// 모임 안에서만 쓰는 방이라 검색에 올리지 않는다
export const metadata: Metadata = { title: "라이브 · nuanci", robots: { index: false, follow: false } };

export default function LiveLayout({ children }: { children: React.ReactNode }) {
  return children;
}
