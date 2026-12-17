import { Panel } from "@/features/scene/block-ui";
import type { LiveRoom } from "./api";

// 마감한 뒤 모두가 같이 보는 결과. 비율 대신 사람 수로 쓴다(스무 명 모임에서는 "48%"보다 "11명"이 바로 와닿는다).
// 어느 보기가 맞다고 하지 않고, 보기마다 이럴 때 그렇게 들린다는 설명만 붙인다. big은 빔프로젝터에 띄우는 진행자 화면
export function LiveResults({ room, mine, big = false }: { room: LiveRoom; mine?: string | null; big?: boolean }) {
  const { topic, result } = room;
  if (!result) return null;
  const most = Math.max(1, ...Object.values(result.counts));
  return (
    <section aria-labelledby="live-result" className="animate-rise">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="live-result" className={`font-poster ${big ? "text-display-lg" : "text-display-sm"}`}>
          다들 이렇게 들었어
        </h2>
        <p className={`shrink-0 text-fg-subtle ${big ? "text-title" : "text-meta"}`}>{result.total}명 답함</p>
      </div>
      <ul className={`mt-4 ${big ? "space-y-5" : "space-y-2.5"}`}>
        {topic.choices.map((c) => {
          const n = result.counts[c.id] ?? 0;
          return (
            // 내 답 표시는 이름 칸 아래에 둔다. 숫자 칸에 붙이면 그 줄만 막대가 짧아져 길이를 나란히 비교할 수 없다
            <li key={c.id} className={`grid grid-cols-[minmax(0,6rem)_minmax(0,1fr)_3rem] items-center gap-3 ${big ? "md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_6rem] md:gap-5" : ""}`}>
              <span className="min-w-0">
                <span className={`block truncate font-bold ${big ? "text-display-sm" : "text-ui"}`}>{c.short}</span>
                {mine === c.id && <span className="mt-0.5 inline-block bg-surface-strong px-1.5 py-0.5 font-label text-meta text-fg">내 답</span>}
              </span>
              <span className={`block bg-surface ${big ? "h-10" : "h-5"}`} aria-hidden>
                <span className="block h-full bg-fg transition-[width] duration-slow" style={{ width: `${(n / most) * 100}%` }} />
              </span>
              <span className={`text-right tabular-nums ${big ? "text-display-sm" : "text-ui font-bold"}`}>{n}명</span>
            </li>
          );
        })}
      </ul>
      <div className={`mt-8 grid grid-cols-1 gap-x-8 gap-y-4 ${big ? "md:grid-cols-3" : ""}`}>
        {topic.choices.map((c) => (
          <div key={c.id}>
            <h3 className={`font-bold ${big ? "text-title" : "text-body"}`}>{c.label}</h3>
            <p className={`mt-1 leading-relaxed text-fg-muted ${big ? "text-body" : "text-note"}`}>{c.heard}</p>
          </div>
        ))}
      </div>
      {topic.talk && (
        <Panel className="mt-8">
          <div className={big ? "px-6 py-5" : "px-4 py-3.5"}>
            <p className="text-meta text-ink-subtle">같이 얘기해 볼 것</p>
            <p className={`mt-1 font-bold ${big ? "text-title" : "text-body"}`}>{topic.talk}</p>
          </div>
        </Panel>
      )}
    </section>
  );
}
