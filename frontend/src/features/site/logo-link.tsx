import Link from "next/link";

// 로고는 늘 홈으로 간다. 처음 온 사람도 첫 장면을 여는 순간 '해 본 사람'이 되므로, 홈을 누르면 다시 첫 장면이 아니라 진행 상황과 다음 장면이 보인다
// 한국어판 화면은 한국어판 홈으로 간다
export function LogoLink({ className, children, href = "/" }: { className: string; children: React.ReactNode; href?: string }) {
  return (
    <Link href={href} aria-label="nuanci" className={className}>
      {children}
    </Link>
  );
}
