#!/usr/bin/env node
// 실행 중인 화면을 직접 열어 검증 증거를 남긴다: 화면 크기·방문 상태·밝기 조합마다 스크린샷과 기계 검사 결과(응답, 가로 넘침, main·h1 개수, 글자 대비, 콘솔 오류)
// 사용법: node scripts/verify-ui.mjs [경로 ...] [--site URL] [--full] [--widths 390,1440] [--visits first,returning] [--themes light,dark] [--text 100,200]
//   기본은 390px 첫 방문 밝은 화면 한 조합만. --full이면 세 축 모두 전체
//   --text 200은 브라우저 글자 200%(글자 토큰이 rem이라 html 글자 크기로 흉내 낸다). --full에도 들어가지 않는다
//   축을 따로 고르면 그 축만 넓힌다. 예) 모바일·데스크톱 × 밝은·밤: --widths 390,1440 --themes light,dark
//   경로를 안 주면 주요 화면 전체
//   결과는 .dev/verify/<시각>/ 에 PNG와 report.md로 남고, 검사에 걸리면 종료 코드 1
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(root, "frontend", "package.json"));
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  console.error("playwright가 없다. frontend에서 `npm i -D playwright && npx playwright install chromium` 후 다시 실행한다");
  process.exit(2);
}

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const site = option("--site", "http://localhost:3000").replace(/\/$/, "");
const optionValues = new Set(["--site", "--widths", "--visits", "--themes", "--text"].map((n) => option(n)).filter(Boolean));
const paths = args.filter((a) => !a.startsWith("--") && !optionValues.has(a));
const routes = paths.length ? paths : ["/", "/scenes", "/scenes/1", "/expressions", "/me", "/me/room", "/start", "/test"];

const full = flag("--full");
const axis = (name, all, base) => {
  const v = option(name);
  return v ? v.split(",").map((x) => x.trim()) : full ? all : base;
};
const widths = axis("--widths", ["390", "1440"], ["390"]).map(Number);
const visits = axis("--visits", ["first", "returning"], ["first"]);
const themes = axis("--themes", ["light", "dark"], ["light"]);
const texts = (option("--text") ?? "100").split(",").map(Number);
const bad = [...widths.filter((w) => !(w > 0)), ...visits.filter((v) => !["first", "returning"].includes(v)), ...themes.filter((t) => !["light", "dark"].includes(t)), ...texts.filter((t) => !(t > 0)).map(String)];
if (bad.length) {
  console.error(`모르는 값: ${bad.join(", ")} (widths는 숫자, visits는 first·returning, themes는 light·dark)`);
  process.exit(2);
}

// 다시 온 사람 판단은 layout의 인라인 스크립트가 localStorage로 한다(nuanci.played, nuanci.cleared)
const storageFor = (visit, theme) => ({
  ...(visit === "returning" ? { "nuanci.played": "1", "nuanci.cleared": '["1"]' } : {}),
  ...(theme === "dark" ? { "nuanci.theme": "dark" } : {}),
});

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const outDir = join(root, ".dev", "verify", stamp);
mkdirSync(outDir, { recursive: true });

// 화면에 보이는 글자마다 실제 글자색과 그 뒤 바탕색을 재서 WCAG AA(본문 4.5:1, 큰 글자 3:1)에 못 미치는 곳을 돌려준다.
// 밤 화면에서 카드 규칙이 안 걸려 먹색 글자가 남색 카드에 묻힌 일이 있어서, 체크리스트 대신 기계로 잰다.
// 브라우저 안에서 돌기 때문에 바깥 변수를 쓰지 않는다
function lowContrast() {
  const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  // oklab·color-mix처럼 어떤 색 표기든 캔버스에 칠해 rgba로 읽는다
  const rgba = (css) => {
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = "#000";
    canvas.fillStyle = css;
    canvas.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
    return { r, g, b, a: a / 255 };
  };
  const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  const lum = ({ r, g, b }) => {
    const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  // 뒤에서부터 반투명 바탕을 겹쳐 실제로 보이는 바탕색을 만든다. 가상 요소(::before)로 칠한 머리줄 면도 바탕으로 본다.
  // 바탕을 찾기 전에 무대 캔버스나 그림과 겹치면 뒤 색을 알 수 없어서 null(재지 않음)을 돌려준다
  const backdrop = (el) => {
    const layers = [];
    const box = el.getBoundingClientRect();
    for (let e = el; e; e = e.parentElement) {
      if (e !== el && [...e.querySelectorAll("canvas, img")].some((m) => overlaps(m.getBoundingClientRect(), box))) return null;
      const own = rgba(getComputedStyle(e).backgroundColor);
      const before = rgba(getComputedStyle(e, "::before").backgroundColor);
      if (own.a > 0) layers.push(own);
      if (own.a < 1 && before.a > 0) layers.push(before);
      if (layers.length && layers[layers.length - 1].a >= 1) break;
    }
    return layers.reduceRight((under, top) => over(top, under), { r: 255, g: 255, b: 255, a: 1 });
  };
  const out = [];
  const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const el = node.parentElement;
    const text = node.textContent.trim();
    if (!el || !text || seen.has(el)) continue;
    seen.add(el);
    const cs = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    if (cs.visibility !== "visible" || box.width * box.height < 4) continue;
    let opacity = 1;
    for (let e = el; e; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
    if (opacity < 0.1) continue;
    const back = backdrop(el);
    if (!back) continue;
    const fg = rgba(cs.color);
    const front = over({ ...fg, a: fg.a * opacity }, back);
    const [hi, lo] = [lum(front), lum(back)].sort((a, b) => b - a);
    const ratio = (hi + 0.05) / (lo + 0.05);
    const size = parseFloat(cs.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) out.push(`"${text.slice(0, 20)}" ${ratio.toFixed(2)}:1 (${size}px)`);
  }
  return out;
}

const browser = await chromium.launch();
const rows = [];
const failedRows = [];
let failed = 0;

for (const route of routes) {
  for (const width of widths) {
    for (const visit of visits) {
      for (const theme of themes) {
        for (const text of texts) {
          const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, reducedMotion: "reduce" });
          const storage = storageFor(visit, theme);
          await context.addInitScript((s) => {
            for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
          }, storage);
          const page = await context.newPage();
          const errors = [];
          page.on("pageerror", (e) => errors.push(e.message));
          page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

          const name = `${route.replace(/\W+/g, "_") || "home"}-${width}-${visit}-${theme}${text === 100 ? "" : `-text${text}`}`;
          const problems = [];
          try {
            const res = await page.goto(site + route, { waitUntil: "networkidle", timeout: 30000 });
            if (!res || res.status() >= 400) problems.push(`응답 ${res?.status()}`);
            if (text !== 100) await page.evaluate((t) => (document.documentElement.style.fontSize = `${t}%`), text);
            await page.waitForTimeout(400);
            const m = await page.evaluate(() => ({
              overflow: document.documentElement.scrollWidth - window.innerWidth,
              mains: document.querySelectorAll("main").length,
              h1s: document.querySelectorAll("h1").length,
            }));
            if (m.overflow > 1) problems.push(`가로로 ${m.overflow}px 넘침`);
            if (m.mains !== 1) problems.push(`main ${m.mains}개`);
            if (m.h1s !== 1) problems.push(`h1 ${m.h1s}개`);
            const low = await page.evaluate(lowContrast);
            if (low.length) problems.push(`글자 대비 미달 ${low.length}곳: ${low.slice(0, 3).join(" / ")}`);
            await page.screenshot({ path: join(outDir, `${name}.png`), fullPage: true });
          } catch (e) {
            problems.push(`열기 실패: ${e.message.split("\n")[0]}`);
          }
          if (errors.length) problems.push(`콘솔 오류 ${errors.length}개: ${errors[0].slice(0, 120)}`);
          if (problems.length) failed++;
          (problems.length ? failedRows : []).push(`${route} ${width} ${visit} ${theme} 글자${text}%: ${problems.join("; ")}`);
          rows.push(`| ${route} | ${width} | ${visit === "first" ? "첫 방문" : "재방문"} | ${theme === "light" ? "밝은" : "밤"} | ${text}% | ${problems.join("; ") || "통과"} | ${name}.png |`);
          await context.close();
        }
      }
    }
  }
}
await browser.close();

const report = [
  `# 화면 검증 ${stamp}`,
  "",
  `대상: ${site}, 조합 ${rows.length}개, 걸린 조합 ${failed}개`,
  "",
  "| 경로 | 폭 | 방문 | 밝기 | 글자 | 결과 | 스크린샷 |",
  "|---|---|---|---|---|---|---|",
  ...rows,
  "",
].join("\n");
writeFileSync(join(outDir, "report.md"), report);
// 콘솔에는 요약과 걸린 조합만 찍는다. 전체 표는 report.md에 있다
console.log(`조합 ${rows.length}개 중 걸린 조합 ${failed}개`);
for (const r of failedRows) console.log(`- ${r}`);
console.log(`증거: ${outDir}`);
process.exit(failed ? 1 : 0);
