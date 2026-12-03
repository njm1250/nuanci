// 도트 인물의 입 모양 고르기. 0 = 닫힘(숨쉬기 칸 그대로), 1 = 조금, 2 = 벌림.
// 말소리가 나고 있으면 그 소리 크기로, 소리가 없으면(소리를 껐거나 음성이 없는 대사) 글자에서 만든 음절 박자로 여닫는다.
// 예전에는 대사 길이와 상관없이 초당 10번 같은 박자로 여닫아서, 음성이 길면 말하는 중에 입이 닫히고 짧으면 소리가 끝난 뒤에도 움직였다
export type MouthShape = 0 | 1 | 2;

type Beat = { shape: MouthShape; until: number };

const HANGUL = /[가-힣]/;
const PAUSE = /[.,!?…~—:;]/;

// 대사 글자 → 시간순 입 모양 목록. 한글은 글자 하나가 한 음절, 영어는 단어 안의 모음 덩어리 하나가 한 음절이다.
// 음절마다 열었다 닫고, 띄어쓰기에서 짧게, 문장부호에서 길게 다문다. 강세처럼 세 음절에 한 번은 덜 벌린다
export function mouthBeats(line: string): Beat[] {
  const beats: Beat[] = [];
  let t = 0;
  let n = 0;
  const push = (shape: MouthShape, sec: number) => {
    t += sec;
    beats.push({ shape, until: t });
  };
  const syllable = (openSec: number, closeSec: number) => {
    push(n % 3 === 1 ? 1 : 2, openSec);
    push(0, closeSec);
    n++;
  };
  for (const word of line.split(/(\s+)/)) {
    if (!word) continue;
    if (/^\s+$/.test(word)) {
      push(0, 0.06);
      continue;
    }
    for (const part of word.split(/([.,!?…~—:;]+)/)) {
      if (!part) continue;
      if (PAUSE.test(part[0])) {
        push(0, 0.2);
        continue;
      }
      const hangul = [...part].filter((ch) => HANGUL.test(ch)).length;
      if (hangul > 0) {
        for (let i = 0; i < hangul; i++) syllable(0.08, 0.04);
        continue;
      }
      const vowels = part.toLowerCase().match(/[aeiouy]+/g)?.length ?? 0;
      const count = Math.max(/[a-z0-9]/i.test(part) ? 1 : 0, vowels - (/[^aeiou]e$/i.test(part) && vowels > 1 ? 1 : 0));
      for (let i = 0; i < count; i++) syllable(0.1, 0.06);
    }
  }
  return beats;
}

// 시작한 지 t초일 때의 입 모양. 목록이 끝나면 닫는다
export function mouthAt(beats: Beat[], t: number): MouthShape {
  if (t < 0) return 0;
  for (const b of beats) if (t < b.until) return b.shape;
  return 0;
}

// 소리 크기 → 입 모양. 사람마다, 음성마다 소리 크기가 달라서 최근 최고값에 대한 비율로 본다.
// 모양이 화면 한 번 그릴 때마다 바뀌면 깜빡이는 것처럼 보여서, 한 모양을 최소 0.06초는 유지한다
export type MouthMeter = { peak: number; shape: MouthShape; since: number };

export function newMouthMeter(): MouthMeter {
  return { peak: 0.02, shape: 0, since: 0 };
}

export function mouthFromLevel(m: MouthMeter, level: number, now: number): MouthShape {
  m.peak = Math.max(level, m.peak * 0.985, 0.02);
  const r = level / m.peak;
  const target: MouthShape = level < 0.006 ? 0 : r > 0.5 ? 2 : r > 0.18 ? 1 : 0;
  if (target !== m.shape && now - m.since >= 0.06) {
    m.shape = target;
    m.since = now;
  }
  return m.shape;
}
