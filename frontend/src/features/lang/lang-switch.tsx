import Link from "next/link";
import type { Ui } from "./copy";

// 판 바꾸기. 한국어 화면에는 외국인용 한국어판(영어 화면)으로 가는 "English"를, 영어 화면에는 원래 판으로 가는 "한국어"를 둔다.
// 언어 이름은 그 언어로 적는다. 다른 사이트의 언어 고르기와 같은 약속이라, 한국어를 못 읽는 사람도 자기 언어 이름은 찾는다
export function LangSwitch({ ui }: { ui: Ui }) {
  const toEnglish = ui === "ko";
  return (
    <Link
      href={toEnglish ? "/korean" : "/"}
      lang={toEnglish ? "en" : "ko"}
      aria-label={toEnglish ? "Learn Korean, in English" : "한국어로 영어 배우기"}
      className="flex h-11 items-center truncate font-label text-ui text-fg-muted hover:text-fg"
    >
      {toEnglish ? "English" : "한국어"}
    </Link>
  );
}
