import { ANSWER_FACE } from "@/features/scene/block-ui";
import { WaitDots } from "@/features/scene/run-ui";
import { Num } from "@/features/scene/verdict";

export type TileState = "idle" | "sending" | "received";

// 보기 한 칸. 고른 칸은 핑크로 켜지고, 보내는 중인지 접수됐는지를 그 칸 오른쪽에 붙인다. 상태를 칸 밖의 문장으로 따로 두지 않는다
export function ChoiceTile({ n, label, on, state, onPick, reduced = false }: { n: number; label: string; on: boolean; state: TileState; onPick?: () => void; reduced?: boolean }) {
  const face = (
    <span className={`blk ${ANSWER_FACE} px-3 py-2.5 text-ink ${on ? "bg-pink" : "bg-card-raised"}`}>
      <Num n={n} hover={!on} />
      <span className="min-w-0 flex-1 text-body font-semibold leading-snug">{label}</span>
      {on && state === "sending" && (
        <span className="flex shrink-0 items-center gap-1.5 font-label text-meta">
          보내는 중
          <WaitDots reduced={reduced} />
        </span>
      )}
      {on && state === "received" && (
        <span className="flex shrink-0 items-center gap-1 font-label-strong text-meta">
          <Tick />
          접수됨
        </span>
      )}
    </span>
  );
  if (!onPick) return <span className="blk-btn block">{face}</span>;
  return (
    <button type="button" aria-pressed={on} onClick={onPick} className="blk-btn group block w-full text-left">
      {face}
    </button>
  );
}

function Tick() {
  return (
    <svg width="12" height="12" viewBox="0 0 7 7" shapeRendering="crispEdges" aria-hidden className="fill-current">
      <path d="M6 1h1v1h-1v1h-1v1h-1v1h-1v1h-1v-1h-1v-1h-1v-1h1v1h1v1h1v-1h1v-1h1z" />
    </svg>
  );
}
