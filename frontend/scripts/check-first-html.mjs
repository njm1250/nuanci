// 빌드가 끝난 뒤, 미리 그린 화면의 첫 HTML에 본문이 들어 있는지 확인한다.
// 서버가 그리는 도중에 요청마다 달라지는 값을 만나면 Next는 그 영역을 브라우저에 넘기고($RX),
// 그 화면은 JS를 다 받아 실행한 뒤에야 본문이 보인다. 질문 화면에서 모바일 LCP가 6초까지 늘었던 원인이다.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ROOT = join(".next", "server", "app");
// 이미 영역 하나를 브라우저에 넘기고 있는 화면. 더 늘리지 않고, 고치면 여기서 지운다
const ALLOWED = [/^index\.html$/, /^test\/r\/[^/]+\.html$/];
const ALLOWED_MAX = 1;

function htmlFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return htmlFiles(path);
    return entry.name.endsWith(".html") ? [path] : [];
  });
}

if (!existsSync(ROOT)) {
  console.error("빌드 결과(.next)가 없어요. next build 뒤에 실행하세요.");
  process.exit(1);
}

const files = htmlFiles(ROOT);
const failures = [];
for (const file of files) {
  const name = relative(ROOT, file).split(sep).join("/");
  const handedOver = readFileSync(file, "utf8").split("$RX(").length - 1;
  const limit = ALLOWED.some((pattern) => pattern.test(name)) ? ALLOWED_MAX : 0;
  if (handedOver > limit) {
    const route = "/" + name.replace(/(^|\/)index\.html$/, "").replace(/\.html$/, "");
    failures.push(`  ${route} : 브라우저에 넘긴 영역 ${handedOver}곳 (허용 ${limit}곳)`);
  }
}

if (failures.length > 0) {
  console.error(
    [
      "첫 HTML에 본문이 빠진 화면이 있어요. 이 화면은 JS를 다 받은 뒤에야 본문이 보입니다.",
      ...failures,
      "",
      "서버가 미리 그리는 도중에 요청마다 달라지는 값(무작위 값, 현재 시각, 쿠키, 주소)을 읽으면 Next가 그 영역을 통째로 브라우저에 넘깁니다.",
      '- 화면에 나오지 않는 값이면 브라우저에서만 만드세요: useState(() => (typeof window === "undefined" ? "" : 만드는함수()))',
      "- 화면에 나와야 하는 값이면 그 부분만 작은 컴포넌트로 떼어 Suspense로 감싸고, 본문은 서버에서 그려지게 두세요.",
    ].join("\n"),
  );
  process.exit(1);
}

console.log(`첫 HTML 확인: 미리 그린 화면 ${files.length}개 통과`);
