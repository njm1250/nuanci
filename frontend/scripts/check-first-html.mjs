// 빌드가 끝난 뒤, 미리 그린 화면의 첫 HTML에 본문이 들어 있는지 확인한다.
// 서버가 그리는 도중에 요청마다 달라지는 값을 만나면 Next는 그 영역을 브라우저에 넘기고($RX),
// 그 화면은 JS를 다 받아 실행한 뒤에야 본문이 보인다. 질문 화면에서 모바일 LCP가 6초까지 늘었던 원인이다.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const SERVER = join(".next", "server");
// 미리 그린 HTML이 놓이는 자리는 빌드 방식마다 다르다.
// - 로컬 next build: .next/server/app/<경로>.html
// - 빌드 어댑터가 켜진 빌드(Vercel): .next/server/route-cache/APP_PAGE/<원래 경로의 해시>/$/<경로>.html
//   app 폴더에는 HTML이 하나도 남지 않아서, app만 보던 때는 배포 빌드에서 0개를 검사하고 통과했다
const APP = join(SERVER, "app");
const ROUTE_CACHE = join(SERVER, "route-cache", "APP_PAGE");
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

if (!existsSync(SERVER)) {
  console.error("빌드 결과(.next)가 없어요. next build 뒤에 실행하세요.");
  process.exit(1);
}

// [화면 이름(app 기준 경로, 예: scenes/2.html), 파일]
const slash = (path) => path.split(sep).join("/");
const files = [
  ...(existsSync(APP) ? htmlFiles(APP).map((file) => [slash(relative(APP, file)), file]) : []),
  ...(existsSync(ROUTE_CACHE)
    ? readdirSync(ROUTE_CACHE).flatMap((hash) => {
        const root = join(ROUTE_CACHE, hash, "$");
        return existsSync(root) ? htmlFiles(root).map((file) => [slash(relative(root, file)), file]) : [];
      })
    : []),
];

// 미리 그린 화면이 하나도 없으면 검사가 아무것도 보지 못한 것이다. 빌드 방식이 바뀌어 HTML 자리가 또 옮겨졌을 때 조용히 통과하지 않게 막는다
if (files.length === 0) {
  console.error(
    [
      "첫 HTML 확인: 미리 그린 화면을 하나도 찾지 못했어요. 검사 없이 통과시키지 않습니다.",
      `찾아본 자리: ${slash(APP)}/**/*.html, ${slash(ROUTE_CACHE)}/*/$/**/*.html`,
      "Next나 배포 빌드가 HTML을 다른 자리에 쓰게 바뀌었는지 보고, 이 파일의 자리를 맞추세요.",
    ].join("\n"),
  );
  process.exit(1);
}

const failures = [];
for (const [name, file] of files) {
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
