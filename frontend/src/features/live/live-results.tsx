import type { LiveRoom } from "./api";

// 마감한 뒤 모두가 같이 보는 결과. 보기마다 이름·사람 수·막대·"이럴 때 그렇게 들린다"를 한 덩어리로 둔다.
// 비율 대신 사람 수로 쓰고(스무 명 모임에서는 "11명"이 바로 와닿는다), 어느 보기가 맞다고 하지 않는다. big은 빔프로젝터에 띄우는 진행자 화면
export function LiveResults({ room, mine, big = false }: { room: LiveRoom; mine?: string | null; big?: boolean }) {
  const { topic, result } = room;
  if (!result) return null;
  const most = Math.max(1, ...Object.values(result.counts));
  return (
    <section aria-labelledby="live-result">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="live-result" className={`font-poster ${big ? "text-display-lg" : "text-display-sm"}`}>
          다들 이렇게 들었어
        </h2>
        <p className={`shrink-0 text-fg-subtle ${big ? "text-body" : "text-meta"}`}>{result.total}명 답함</p>
      </div>
      <ol className={`stagger mt-4 border-t-2 border-fg ${big ? "md:mt-6" : ""}`}>
        {topic.choices.map((c) => {
          const n = result.counts[c.id] ?? 0;
          return (
            <li key={c.id} className={`border-b border-line ${big ? "py-5" : "py-3.5"}`}>
              <div className="flex items-baseline gap-2.5">
                <h3 className={`min-w-0 flex-1 font-bold ${big ? "text-title" : "text-body"}`}>{c.label}</h3>
                {mine === c.id && <span className="shrink-0 bg-fg px-1.5 py-0.5 font-label-strong text-meta leading-none text-page">내 답</span>}
                <span className={`shrink-0 font-poster tabular-nums ${big ? "text-display-sm" : "text-title"}`}>{n}명</span>
              </div>
              <span aria-hidden className={`mt-2 block bg-surface ${big ? "h-6" : "h-3"}`}>
                <span className="block h-full origin-left animate-fill bg-fg" style={{ width: `${(n / most) * 100}%` }} />
              </span>
              <p className={`mt-2 leading-relaxed text-fg-muted ${big ? "text-body" : "text-note"}`}>{c.heard}</p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
