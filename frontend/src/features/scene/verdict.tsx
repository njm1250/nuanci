import { useCopy, useLearn } from "@/features/lang/lang";
import { introOf } from "@/features/lang/intent";
import { type Choice, type Verdict } from "./types";

// 선택지 번호. 평소에는 테두리만 두고, 지금 고른 줄에만 먹색을 칠해 화면에서 먹색이 한 곳에만 남게 한다
// 고르기 전 보기에서는 손을 올리면 번호 칸이 먹색으로 뒤집히며 살짝 기운다
export function Num({ n, dark = false, hover = false }: { n: number; dark?: boolean; hover?: boolean }) {
  return (
    <span
      className={`grid size-6 shrink-0 place-items-center font-label text-ui transition-transform duration-fast ${dark ? "bg-ink text-fg" : "border-2 border-line text-ink-muted"} ${hover ? "group-hover:-rotate-6 group-hover:border-ink group-hover:bg-ink-fixed group-hover:text-white group-focus-visible:bg-ink-fixed group-focus-visible:text-white" : ""}`}
    >
      {n}
    </span>
  );
}

// 고른 말의 판정. 맞고 틀림은 색과 작은 글자로만 남기고, 도장에는 채점 대신 그 말이 어떻게 들렸는지를 새긴다
export const VERDICTS: Record<Verdict, { label: string; color: string; stamp: string }> = {
  good: { label: "자연스러워요", color: "bg-good", stamp: "참 잘했어요" },
  meh: { label: "상황에 따라 어색해요", color: "bg-warn", stamp: "애매해요" },
  bad: { label: "어색해요", color: "bg-bad", stamp: "다르게 들려요" },
};

// 그 말이 상대에게 어떻게 들렸는지. 보기마다 붙은 태그의 두 번째(들린 느낌)를 쓰고, 없으면 판정 도장 글자를 쓴다
export function heardAs(choice: Choice) {
  return choice.tags[1] ?? choice.tags[0] ?? VERDICTS[choice.verdict].stamp;
}

// 공유 문구에 넣는 "~로 들렸대". 들린 느낌 태그가 "~로 들림"으로 끝나면 그 말을 이어 쓰고, 아니면 태그를 따옴표로 옮긴다
export function heardSaid(choice: Pick<Choice, "tags" | "verdict"> | string) {
  const heard = typeof choice === "string" ? choice : heardAs(choice as Choice);
  return heard.endsWith("들림") ? `${heard.slice(0, -2)}들렸대` : `"${heard}"래`;
}

// 살짝 기운 채로 찍히는 인상 도장. 픽셀 무대에 맞게 부드럽게 커지지 않고 몇 프레임으로 끊어서 쾅 찍힌다
export function VerdictStamp({ choice, pop = false, delay = 60 }: { choice: Choice; pop?: boolean; delay?: number }) {
  const t = useCopy();
  const v = VERDICTS[choice.verdict];
  const label = t.verdicts[choice.verdict].label;
  const heard = choice.tags[1] ?? choice.tags[0] ?? t.verdicts[choice.verdict].stamp;
  return (
    <span
      role="img"
      aria-label={t.heardAria(heard, choice.trap ? `${label} · ${t.traps[choice.trap]}` : label)}
      className={`-rotate-3 inline-block border-2 border-ink px-1.5 py-1 font-label-strong text-meta leading-none text-ink outline-2 outline-offset-1 outline-ink ${v.color} ${pop ? "animate-stamp" : ""}`}
      style={pop ? { animationDelay: `${delay}ms` } : undefined}
    >
      {heard}
    </span>
  );
}

// 세 말을 다 들어 본 뒤의 한 장: 같은 마음이 말마다 어떻게 들렸는지 도장 셋을 나란히 둔다
export function HeardTrio({ intent, choices }: { intent: string; choices: Choice[] }) {
  const t = useCopy();
  const learn = useLearn();
  return (
    <div data-trio className="blk-frame blk-strong mt-3 scroll-mt-3 animate-rise">
      <div className="blk bg-card-raised px-4 py-3.5 text-ink">
        <p className="text-note text-ink-muted">{t.trio(choices.length)}</p>
        <p className="mt-0.5 text-body font-bold leading-snug">{introOf(intent, learn)}</p>
        <ul className="mt-3 space-y-2.5">
          {choices.map((c, i) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="font-line text-say leading-snug">{c.line}</span>
              <span className="inline-block animate-stamp" style={{ animationDelay: `${200 + i * 120}ms` }}>
                <VerdictStamp choice={c} />
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// 실제 대화에서 낼 사고의 크기. 모든 틀린 말이 큰 사고처럼 보이면 말하기가 무서워져서, 그냥 넘어가는 실수와 진짜 오해를 갈라 준다.
// 글자만 둔다. 앞에 붙이던 칸 세 개(오해 가능성 눈금)는 처음 보는 사람이 무엇을 재는지 몰랐다(12/04). 문장이 이미 크기를 말한다
export function StakesNote({ stakes, plain = false }: { stakes: "small" | "big"; plain?: boolean }) {
  const t = useCopy();
  if (plain) return <span className="text-meta text-ink-subtle">· {t.stakes[stakes]}</span>;
  return <span className="block text-meta text-ink-subtle">{t.stakes[stakes]}</span>;
}

// 판정은 들린 뜻 옆에 작은 글자로만 둔다.
export function VerdictNote({ choice }: { choice: Choice }) {
  return <span className="text-meta text-ink-muted">{useCopy().verdicts[choice.verdict].label}</span>;
}
