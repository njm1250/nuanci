import { cacheLife, cacheTag } from "next/cache";
import type { BookEntry } from "@/features/collection/pairs";
import type { ReelBeat } from "@/features/landing/reel";
import type { StageSpec } from "@/features/stage/types";
import type { Learn, Scene, SceneCategory, SceneSummary } from "./types";

export const BACKEND = process.env.BACKEND_URL ?? "http://localhost:8080";

// 발행된 장면 파일을 내보내는 CDN 주소(예: https://….cloudfront.net/prod). 비어 있으면 백엔드 API에서 같은 내용을 읽는다
const CONTENT = process.env.CONTENT_URL;

type ContentKind = "manifests" | "scenes" | "views";
function backendUrl(kind: ContentKind | "current", hash: string) {
  return kind === "current" ? `${BACKEND}/api/content/current` : `${BACKEND}/api/content/${kind === "scenes" ? "objects" : kind}/${hash}`;
}

// CDN에 아직 없으면(첫 발행 전, 발행이 늦을 때) 같은 내용을 주는 백엔드에서 읽는다. 주소가 해시라 어느 쪽에서 받아도 내용이 같다
async function fetchContent(kind: ContentKind | "current", hash = ""): Promise<Response> {
  if (CONTENT) {
    const res = await fetch(kind === "current" ? `${CONTENT}/current.json` : `${CONTENT}/${kind}/${hash}.json`).catch(() => null);
    if (res?.ok) return res;
  }
  return fetch(backendUrl(kind, hash));
}

// 관리자가 장면을 저장하거나 공개 상태를 바꾸면 이 태그로 캐시를 바로 비운다
export const SCENES_TAG = "scenes";

// 목차 한 줄. 목록 화면은 장면 본문 없이 이것만으로 그린다
export type CatalogEntry = SceneSummary & { relation: string; place: string; category?: SceneCategory; learn?: Learn; stage?: StageSpec; partnerName?: string; partnerLine?: string; createdAt?: string; hash: string };

// 지금 목차의 해시만 짧게 확인한다. 만료는 길게 둬서, 백엔드가 응답하지 않으면 마지막으로 받은 목차를 계속 쓴다.
// stale은 5분 이상이어야 페이지의 미리 그린 껍데기(App Shell)에 들어가 이동이 바로 된다. 1분이면 홈 등이 "Suspense 밖 데이터"로 막혔다.
// 서버는 30초마다 다시 확인하고, 장면을 발행하면 SCENES_TAG로 바로 비우므로 열려 있던 탭만 최대 5분 늦게 본다
async function currentManifest(): Promise<string> {
  "use cache";
  cacheLife({ stale: 300, revalidate: 30, expire: 60 * 60 * 24 * 30 });
  cacheTag(SCENES_TAG);
  const res = await fetchContent("current");
  if (!res.ok) throw new Error(`장면 목차를 확인하지 못했어요 (${res.status})`);
  return (await res.json()).manifest;
}

// 목차와 장면 본문은 내용 해시로 부르므로 한 번 받으면 바뀌지 않는다. 그래서 무효화 없이 계속 캐시한다
// 화면별로 미리 만든 데이터의 이름. 백엔드 SceneViews와 같다
type ViewName = "book" | "reel";
type Manifest = { scenes: CatalogEntry[]; views: Record<ViewName, string> };

async function manifest(hash: string): Promise<Manifest> {
  "use cache";
  cacheLife("max");
  const res = await fetchContent("manifests", hash);
  if (!res.ok) throw new Error(`장면 목차를 불러오지 못했어요 (${res.status})`);
  return res.json();
}

async function view(hash: string): Promise<unknown> {
  "use cache";
  cacheLife("max");
  const res = await fetchContent("views", hash);
  if (!res.ok) throw new Error(`화면 데이터를 불러오지 못했어요 (${res.status})`);
  return res.json();
}

async function sceneObject(hash: string): Promise<Scene> {
  "use cache";
  cacheLife("max");
  const res = await fetchContent("scenes", hash);
  if (!res.ok) throw new Error(`장면을 불러오지 못했어요 (${res.status})`);
  return res.json();
}

async function allEntries(): Promise<CatalogEntry[]> {
  return (await manifest(await currentManifest())).scenes;
}

// 판 하나의 목차. 홈·목록·다음 장면은 판마다 따로 돌아서, 부르는 쪽이 판을 말하지 않으면 원래 판(en)만 준다.
// 한국어판 장면이 원래 판 홈이나 다음 장면 추천에 섞여 나오지 않게 여기 한 곳에서 거른다
export async function getCatalog(learn: Learn = "en"): Promise<CatalogEntry[]> {
  return (await allEntries()).filter((s) => (s.learn ?? "en") === learn);
}

// 표현 모음과 아지트가 쓰는 장면별 표현 한 쌍. 장면 본문 전체를 받지 않고 발행할 때 만든 결과를 받는다
export async function getBook(): Promise<BookEntry[]> {
  return (await view((await manifest(await currentManifest())).views.book)) as BookEntry[];
}

// 첫 방문자에게 보여 줄 홈 데모
export async function getReel(): Promise<ReelBeat[]> {
  return (await view((await manifest(await currentManifest())).views.reel)) as ReelBeat[];
}

// 장면 주소를 미리 만들 때와 사이트맵은 두 판을 모두 쓴다
export async function getScenes(): Promise<SceneSummary[]> {
  return (await allEntries()).map(({ id, number, title, version, learn }) => ({ id, number, title, version, learn }));
}

// 장면 주소를 미리 만들 번호. 판마다 자기 주소에서만 만든다(/scenes/n, /en/scenes/n).
// Cache Components는 번호가 하나도 없으면 빌드를 멈춘다. 한국어판 장면을 공개하기 전에도 배포가 되도록, 없을 때는 없는 번호(0) 하나를 넘겨 404 페이지로 만든다
export async function getSceneParams(learn: Learn) {
  const params = (await allEntries()).filter((s) => (s.learn ?? "en") === learn).map((s) => ({ number: String(s.number) }));
  return params.length > 0 ? params : [{ number: "0" }];
}

export async function getScene(id: string): Promise<Scene | null> {
  const entry = (await allEntries()).find((s) => s.id === id);
  // 버전은 본문 주소에 넣지 않고 목차에서 붙인다. 내용을 되돌리면 예전 주소를 다시 쓴다
  return entry ? { ...(await sceneObject(entry.hash)), version: entry.version } : null;
}

// 공개 주소는 장면 번호를 쓰고, 내부 id는 콘텐츠와 지표에서만 쓴다
export async function getSceneByNumber(number: string): Promise<Scene | null> {
  const summary = (await getScenes()).find((s) => String(s.number) === number);
  return summary ? getScene(summary.id) : null;
}
