import { permanentRedirect } from "next/navigation";

// 홍보에 쓰기 쉬운 주소. 외국인용 한국어판 홈(/en)으로 보낸다
export default function KoreanAlias() {
  permanentRedirect("/en");
}
