"use client";

import { useSyncExternalStore } from "react";
import type { Expression } from "./types";
import { currentAvatar } from "@/features/avatar/avatar";

// 악기 소리는 실제 악기 녹음 사운드폰트(GeneralUser GS, 상업 이용 자유)로 연주해 scripts/sfx/make.py로 다듬은 /sfx/*.mp3, 말소리는 포만트 성대 음절이다. 이 에셋을 Web Audio 버퍼로 재생해
// 오실레이터 특유의 기계적 '띠링' 없이 자연스러운 나무·악기 촉감과 동물의숲식 말소리를 낸다
const KEY = "nuanci.sound";
const listeners = new Set<() => void>();

type DecodedClip = {
  buffer: AudioBuffer;
  onset: number;
};

type SfxName =
  | "tap"
  | "hero-girl"
  | "hero-boy"
  | "good"
  | "good-sparkle"
  | "meh"
  | "meh-puzzled"
  | "bad"
  | "bad-dizzy"
  | "bad-shocked"
  | "flip"
  | "equip"
  | "place"
  | "whoosh"
  | "box-shake"
  | "box-open"
  | "punch"
  | "streak"
  | "reward"
  | "clear-1"
  | "clear-2"
  | "clear-3"
  | "poke-partner"
  | "poke-me"
  | "voice-partner"
  | "voice-me"
  | "voice-mochi"
  | "stamp"
  | "react-shocked"
  | "react-puzzled"
  | "react-dizzy"
  | "react-awkward"
  | "react-neutral"
  | "react-happy"
  | "react-delighted"
  | "react-love"
  | "react-angry"
  | "react-crying"
  | "react-sleepy"
  | "react-stuffed";

// 장면에서 바로 나는 소리(누름, 상대 표정 리액션, 도장)를 먼저 받아 둔다. 정답·오답 소리는 장면에서 쓰지 않아 뒤로 미룬다
const CORE_PREFETCH: SfxName[] = [
  "tap",
  "stamp",
  "react-shocked",
  "react-puzzled",
  "react-dizzy",
  "react-awkward",
  "react-neutral",
  "react-happy",
  "react-delighted",
  "react-love",
  "react-angry",
  "react-crying",
  "react-sleepy",
  "react-stuffed",
  "whoosh",
  "flip",
  "voice-partner",
  "voice-me",
  "voice-mochi",
];

const ALL_CLIPS: SfxName[] = [
  ...CORE_PREFETCH,
  "good",
  "good-sparkle",
  "meh",
  "meh-puzzled",
  "bad",
  "bad-dizzy",
  "bad-shocked",
  "equip",
  "place",
  "box-shake",
  "box-open",
  "punch",
  "streak",
  "reward",
  "clear-1",
  "clear-2",
  "clear-3",
  "poke-partner",
  "poke-me",
];

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const rawCache = new Map<SfxName, Promise<ArrayBuffer | null>>();
const clipCache = new Map<SfxName, Promise<DecodedClip | null>>();
const readyClips = new Map<SfxName, DecodedClip>();
let activeVoice: { onEnd?: () => void } | null = null;
let activeSpeechStop: (() => void) | null = null;
// 말소리(음성·웅얼거림)만 따로 거쳐 가는 소리 크기 측정기. 무대 인물이 이 크기로 입을 여닫는다
let meter: AnalyserNode | null = null;
let meterBuf: Float32Array<ArrayBuffer> | null = null;
let talker: "me" | "partner" | null = null;

function enabledSnapshot() {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function useSoundEnabled() {
  return useSyncExternalStore(
    (on) => {
      listeners.add(on);
      return () => listeners.delete(on);
    },
    enabledSnapshot,
    () => true,
  );
}

export function toggleSound() {
  const nextOn = !enabledSnapshot();
  try {
    localStorage.setItem(KEY, nextOn ? "on" : "off");
  } catch {}
  if (!nextOn) stopSpeech();
  listeners.forEach((l) => l());
  if (nextOn) sfx.soundOn();
}

export function stopSpeech() {
  activeSpeechStop?.();
  activeSpeechStop = null;
}

// MP3 인코더 앞부분 무음 패딩을 건너뛰도록 실제 소리 시작 지점을 찾는다
function detectOnset(buf: AudioBuffer) {
  const len = Math.min(buf.length, Math.floor(buf.sampleRate * 0.08));
  for (let i = 0; i < len; i++) {
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      if (Math.abs(buf.getChannelData(ch)[i]) > 0.0025) {
        return Math.max(0, (i - 8) / buf.sampleRate);
      }
    }
  }
  return 0;
}

// 소리는 사용자가 화면을 한 번 누르기 전에는 낼 수 없다(브라우저 자동 재생 정책). 그래서 효과음·음성 파일은 첫 화면에 필요한
// 글꼴·코드와 같은 순간에 받지 않고, 페이지가 다 뜬 뒤 낮은 우선순위로 받는다. 첫 방문 장면은 이 파일들이 약 530KB다
const LOW: RequestInit = { priority: "low" };
function afterLoad(run: () => void) {
  if (document.readyState === "complete") run();
  else window.addEventListener("load", run, { once: true });
}

function fetchRaw(name: SfxName): Promise<ArrayBuffer | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  let p = rawCache.get(name);
  if (!p) {
    p = fetch(`/sfx/${name}.mp3`, LOW)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .catch(() => null);
    rawCache.set(name, p);
  }
  return p;
}

function createAudio() {
  if (ctx || !enabledSnapshot() || typeof window === "undefined") return;
  ctx = new AudioContext();
  master = ctx.createGain();
  master.gain.value = 0.85;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -4;
  limiter.knee.value = 8;
  limiter.ratio.value = 6;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.06;
  master.connect(limiter).connect(ctx.destination);
  meter = ctx.createAnalyser();
  meter.fftSize = 512;
  meterBuf = new Float32Array(meter.fftSize);
  meter.connect(master);
}

// 지금 그 사람의 말소리 크기(0~1). 그 사람 말소리가 걸려 있지 않으면(소리를 껐거나 음성이 없는 대사) -1이라, 무대는 글자 박자로 입을 움직인다
export function speechLevel(who: "me" | "partner"): number {
  if (talker !== who || !meter || !meterBuf) return -1;
  meter.getFloatTimeDomainData(meterBuf);
  let sum = 0;
  for (let i = 0; i < meterBuf.length; i++) sum += meterBuf[i] * meterBuf[i];
  return Math.sqrt(sum / meterBuf.length);
}

function audio() {
  if (!enabledSnapshot() || typeof window === "undefined") return null;
  createAudio();
  if (ctx && ctx.state === "suspended") void ctx.resume();
  return ctx;
}

function loadClip(c: AudioContext, name: SfxName): Promise<DecodedClip | null> {
  const cached = readyClips.get(name);
  if (cached) return Promise.resolve(cached);
  let p = clipCache.get(name);
  if (!p) {
    p = fetchRaw(name)
      .then(async (raw) => {
        if (!raw) return null;
        const decoded = await c.decodeAudioData(raw.slice(0));
        const clip = { buffer: decoded, onset: detectOnset(decoded) };
        readyClips.set(name, clip);
        return clip;
      })
      .catch(() => null);
    clipCache.set(name, p);
  }
  return p;
}

function warmUpAll() {
  createAudio();
  if (ctx && ctx.state === "suspended") void ctx.resume();
  if (!ctx) return;
  for (const name of ALL_CLIPS) void loadClip(ctx, name);
}

// 페이지가 다 뜬 뒤 작은 오디오 파일을 미리 받아 두고, 첫 사용자 입력 순간 AudioContext를 열어 바로 디코딩한다
export function primeAudio() {
  if (enabledSnapshot()) {
    afterLoad(() => {
      for (const name of CORE_PREFETCH) void fetchRaw(name);
    });
  }
  window.addEventListener("pointerdown", warmUpAll, { once: true, capture: true });
  window.addEventListener("keydown", warmUpAll, { once: true, capture: true });
  return () => {
    window.removeEventListener("pointerdown", warmUpAll, { capture: true });
    window.removeEventListener("keydown", warmUpAll, { capture: true });
  };
}

function playClip(
  name: SfxName,
  { at = 0, vol = 0.85, rate = 1 }: { at?: number; vol?: number; rate?: number } = {},
) {
  const c = audio();
  if (!c || !master) return;
  const out = master;

  const trigger = (clip: DecodedClip, delayOffset = 0) => {
    const t = c.currentTime + Math.max(0, at - delayOffset);
    const src = c.createBufferSource();
    src.buffer = clip.buffer;
    src.playbackRate.value = rate;
    const gain = c.createGain();
    gain.gain.value = vol;
    src.connect(gain).connect(out);
    src.start(t, clip.onset);
  };

  const ready = readyClips.get(name);
  if (ready) {
    trigger(ready);
    return;
  }
  let cancelled = false;
  const requestedAt = performance.now();
  void loadClip(c, name).then((clip) => {
    if (cancelled || !clip || !enabledSnapshot()) return;
    const elapsed = (performance.now() - requestedAt) / 1000;
    if (elapsed > 0.6 && at === 0) return;
    trigger(clip, elapsed);
  });
  return () => { cancelled = true; };
}

const VOICE_SLOTS = 6;
const VOICE_SLOT_SEC = 0.12;
const VOICE_PLAY_DUR = 0.072;

// 영어·한국어 문장의 실제 음절·띄어쓰기·쉼표·문장 부호(?·!)를 읽어 동물의숲식 말소리 타임라인을 만든다
function tokenizeSpeech(line: string, stepSec: number) {
  const clean = line.trim();
  const steps: { at: number; accent: number; slot: number }[] = [];
  let cursor = 0;
  let i = 0;

  while (i < clean.length && steps.length < 22) {
    const ch = clean[i];
    if (ch === " ") {
      cursor += 0.024;
      i++;
      continue;
    }
    if (ch === "," || ch === "…" || ch === ";") {
      cursor += 0.055;
      i++;
      continue;
    }
    if (/[가-힣]/.test(ch)) {
      steps.push({ at: cursor, accent: 1, slot: ch.charCodeAt(0) % VOICE_SLOTS });
      cursor += stepSec;
      i++;
      continue;
    }
    if (/[aeiouyAEIOUY]/.test(ch)) {
      let end = i + 1;
      while (end < clean.length && /[aeiouyAEIOUY]/.test(clean[end])) end++;
      const wordEnd = end >= clean.length || !/[a-zA-Z]/.test(clean[end]);
      const silentE = wordEnd && end - i === 1 && (ch === "e" || ch === "E") && steps.length > 0 && clean[i - 1] !== " ";
      if (!silentE) {
        steps.push({ at: cursor, accent: 1, slot: ch.toLowerCase().charCodeAt(0) % VOICE_SLOTS });
        cursor += stepSec;
      }
      i = end;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      steps.push({ at: cursor, accent: 1.04, slot: i % VOICE_SLOTS });
      cursor += stepSec;
    }
    i++;
  }

  if (steps.length === 0 && clean.length > 0) {
    steps.push({ at: 0, accent: 1, slot: 0 }, { at: stepSec, accent: 0.95, slot: 1 });
  } else if (steps.length === 1 && clean.length > 1) {
    steps.push({ at: stepSec * 0.85, accent: 0.92, slot: (steps[0].slot + 1) % VOICE_SLOTS });
  }
  return steps;
}

const VOICE_CLIP: Record<"partner" | "me" | "mochi", { clip: SfxName; step: number; vol: number }> = {
  partner: { clip: "voice-partner", step: 0.064, vol: 0.52 },
  me: { clip: "voice-me", step: 0.06, vol: 0.5 },
  mochi: { clip: "voice-mochi", step: 0.068, vol: 0.54 },
};

// 실제 영어 음성. 장면마다 /voice/<장면id>.json에 단계(base·followUp)별 묶음 파일 주소와 "말한 사람|문장"별 위치(시작·길이 ms)가 있다.
// 묶음은 Opus(webm)를 쓰고, 재생 못 하는 옛 Safari는 AAC(m4a)를 쓴다. 장면에 들어오면 받아 두고 첫 터치 때 해석한다.
// 위치표가 없거나 그 줄이 없으면 지금처럼 웅얼거림으로 남는다.
// 음성 파일은 git에 넣지 않고 CDN(S3 + CloudFront)에 둔다. 주소가 비어 있으면 로컬 개발용 public/voice 를 쓴다
const VOICE_BASE = process.env.NEXT_PUBLIC_VOICE_BASE ?? "";
type VoiceStep = { webm: string; m4a: string; lines: Record<string, [number, number]> };
type VoiceEntry = { file: string; at: number; ms: number };
let voiceIndex: Map<string, VoiceEntry> = new Map();
let voiceScene: string | null = null;
const voiceRaw = new Map<string, Promise<ArrayBuffer | null>>();
const voiceBuffers = new Map<string, Promise<AudioBuffer | null>>();

function voiceFormat(): "webm" | "m4a" {
  if (typeof document === "undefined") return "m4a";
  return document.createElement("audio").canPlayType('audio/webm; codecs="opus"') ? "webm" : "m4a";
}

function fetchVoiceRaw(file: string) {
  let p = voiceRaw.get(file);
  if (!p) {
    p = fetch(VOICE_BASE + file, LOW)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .catch(() => null);
    voiceRaw.set(file, p);
  }
  return p;
}

// 장면에 들어올 때 부른다. 위치표를 읽고 두 단계 묶음 파일을 미리 받아 둔다(해석은 소리를 낼 수 있게 된 뒤)
export function loadVoiceScene(sceneId: string, onReady?: () => void) {
  if (typeof window === "undefined" || voiceScene === sceneId) return;
  voiceScene = sceneId;
  // 지난 장면의 음성은 놓아준다. 해석한 버퍼는 첫 장면 두 파일만 13MB쯤이라 장면을 이어 할수록 쌓인다.
  // 재생 중인 소리는 끝날 때까지 버퍼를 쥐고 있고, 그 장면으로 돌아오면 HTTP 캐시에서 다시 읽는다
  voiceRaw.clear();
  voiceBuffers.clear();
  const fmt = voiceFormat();
  void fetch(`${VOICE_BASE}/voice/${sceneId}.json`)
    .then((r) => (r.ok ? r.json() : null))
    .then((idx: Record<string, VoiceStep> | null) => {
      if (voiceScene !== sceneId) return;
      const next = new Map<string, VoiceEntry>();
      for (const step of Object.values(idx ?? {})) {
        const file = step[fmt];
        if (enabledSnapshot()) afterLoad(() => void fetchVoiceRaw(file));
        for (const [k, [at, ms]] of Object.entries(step.lines)) next.set(k, { file, at, ms });
      }
      voiceIndex = next;
      onReady?.();
    })
    .catch(() => {
      if (voiceScene === sceneId) voiceIndex = new Map();
    });
}

// 주인공 대사는 고른 모습에 맞춰 짧은 머리면 meBoy 목소리로. 그 줄이 아직 없으면 기본 주인공 목소리로 나온다
function voiceOf(speaker: string | undefined, line: string) {
  if (!speaker) return null;
  if (speaker === "me" && currentAvatar().hero === "boy") {
    const boy = voiceIndex.get(`meBoy|${line}`);
    if (boy) return boy;
  }
  return voiceIndex.get(`${speaker}|${line}`) ?? null;
}

// 음성이 있는 대사의 길이(ms). 말풍선이 음성보다 먼저 내려가지 않게 머무는 시간을 맞출 때 쓴다. 소리를 끄면 0
export function voiceMs(speaker: string | undefined, line: string | undefined) {
  if (!line || !enabledSnapshot()) return 0;
  return voiceOf(speaker, line)?.ms ?? 0;
}

function voiceBuffer(c: AudioContext, file: string) {
  let p = voiceBuffers.get(file);
  if (!p) {
    p = fetchVoiceRaw(file)
      .then((raw) => (raw ? c.decodeAudioData(raw.slice(0)) : null))
      .catch(() => null);
    voiceBuffers.set(file, p);
  }
  return p;
}

// 음성 앞뒤가 툭 시작하고 툭 끊기지 않게: 시작은 짧게 키우고, 넘겨서 끊을 때는 잠깐 줄인 뒤 멈춘다
const VOICE_FADE_IN = 0.03;
const VOICE_FADE_OUT = 0.12;

function playVoice(c: AudioContext, v: VoiceEntry, who: "me" | "partner"): () => void {
  let stopped = false;
  talker = who;
  const voice: NonNullable<typeof activeVoice> = {};
  activeVoice = voice;
  const finish = () => {
    if (activeVoice !== voice) return;
    activeVoice = null;
    voice.onEnd?.();
  };
  let src: AudioBufferSourceNode | null = null;
  let gain: GainNode | null = null;
  const cancel = () => {
    if (stopped) return;
    stopped = true;
    if (activeVoice === voice) activeVoice = null;
    if (src && gain) {
      const now = c.currentTime;
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + VOICE_FADE_OUT);
        src.stop(now + VOICE_FADE_OUT + 0.02);
      } catch {}
    }
    if (activeSpeechStop === cancel) activeSpeechStop = null;
    if (talker === who) talker = null;
  };
  activeSpeechStop = cancel;
  const p = voiceBuffer(c, v.file);
  const requestedAt = performance.now();
  void p.then((buf) => {
    // 받아 오는 사이 다음 대사로 넘어갔거나 너무 늦었으면 틀지 않는다
    if (!buf || stopped || !master || !enabledSnapshot() || performance.now() - requestedAt > 1500) {
      if (!stopped && talker === who) talker = null;
      finish();
      return;
    }
    src = c.createBufferSource();
    src.buffer = buf;
    gain = c.createGain();
    const now = c.currentTime;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(1, now + VOICE_FADE_IN);
    src.connect(gain).connect(meter ?? master);
    src.onended = () => {
      if (stopped) return;
      finish();
      if (activeSpeechStop === cancel) activeSpeechStop = null;
      if (talker === who) talker = null;
      stopped = true;
    };
    src.start(now, v.at / 1000, v.ms / 1000);
  });
  return cancel;
}

// 내가 고른 말처럼 원래 소리가 없던 자리: 음성이 있을 때만 말하고, 없으면 아무 소리도 내지 않는다
function say(speaker: string | undefined, line: string): () => void {
  const v = voiceOf(speaker, line);
  const c = v ? audio() : null;
  if (!v || !c) return () => {};
  stopSpeech();
  return playVoice(c, v, "me");
}

// 대사가 뜨면 문장 길이만큼 성대 음절 버퍼를 억양에 맞춰 재생하고, 다음 대사로 넘기면 즉시 끊는 정리 함수를 돌려준다.
// 그 대사의 실제 음성이 있으면 웅얼거림 대신 음성을 튼다
function blip(kind: "partner" | "me" | "mochi" | "narration", line = "", speaker?: string): () => void {
  stopSpeech();
  talker = null;
  const v = kind === "me" || kind === "partner" ? voiceOf(speaker, line) : null;
  if (v) {
    const vc = audio();
    return vc ? playVoice(vc, v, kind as "me" | "partner") : () => {};
  }
  if (kind === "narration" || line === "……") {
    playClip("tap", { vol: 0.16, rate: 0.78 });
    return () => {};
  }
  const c = audio();
  if (!c || !master) return () => {};

  const profile = VOICE_CLIP[kind];
  const trimmed = line.trim();
  const isQuestion = trimmed.endsWith("?");
  const isExclaim = trimmed.endsWith("!");
  const stepSec = isExclaim ? profile.step * 0.88 : profile.step;
  const tokens = tokenizeSpeech(trimmed || "...", stepSec);

  const speechBus = c.createGain();
  speechBus.gain.value = 1;
  const who = kind === "me" || kind === "partner" ? kind : null;
  talker = who;
  speechBus.connect(who && meter ? meter : master);
  const sources: AudioBufferSourceNode[] = [];

  let stopped = false;
  const cancel = () => {
    if (stopped) return;
    stopped = true;
    const now = c.currentTime;
    try {
      speechBus.gain.cancelScheduledValues(now);
      speechBus.gain.setValueAtTime(Math.max(0.0001, speechBus.gain.value), now);
      speechBus.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
    } catch {}
    for (const s of sources) {
      try {
        s.stop(now + 0.03);
      } catch {}
    }
    if (activeSpeechStop === cancel) activeSpeechStop = null;
  };
  activeSpeechStop = cancel;

  const schedule = (clip: DecodedClip) => {
    if (stopped) return;
    const total = tokens.length;
    const now = c.currentTime;
    tokens.forEach((tok, idx) => {
      const progress = total <= 1 ? 1 : idx / (total - 1);
      const last = idx === total - 1;
      const arc = Math.sin(progress * Math.PI) * 0.06;
      const questionLift = last && isQuestion ? 0.16 : idx === total - 2 && isQuestion ? 0.07 : 0;
      const exclaimLift = last && isExclaim ? 0.08 : 0;
      const endDip = last && !isQuestion && !isExclaim ? -0.05 : 0;
      const jitterRate = (Math.random() * 2 - 1) * 0.035;
      const rate = Math.max(0.75, Math.min(1.4, 1 + arc + questionLift + exclaimLift + endDip + jitterRate));

      const src = c.createBufferSource();
      src.buffer = clip.buffer;
      src.playbackRate.value = rate;

      const startAt = now + tok.at;
      const g = c.createGain();
      const syllGain = profile.vol * tok.accent * (last && (isQuestion || isExclaim) ? 1.12 : 1);
      g.gain.setValueAtTime(syllGain, startAt);
      g.gain.setValueAtTime(syllGain, startAt + VOICE_PLAY_DUR - 0.01);
      g.gain.linearRampToValueAtTime(0.0001, startAt + VOICE_PLAY_DUR);
      src.connect(g).connect(speechBus);

      const offset = clip.onset + tok.slot * VOICE_SLOT_SEC;
      src.start(startAt, offset, VOICE_PLAY_DUR);
      sources.push(src);
    });
  };

  const ready = readyClips.get(profile.clip);
  if (ready) {
    schedule(ready);
  } else {
    void loadClip(c, profile.clip).then((clip) => {
      if (clip && !stopped && enabledSnapshot()) schedule(clip);
    });
  }

  return cancel;
}

// "내 말"이 어떻게 들렸는지 기다리는 동안 도는 짧은 칩튠. 도-레-미-파-솔-레-미-파를 되풀이한다(게임에서 무언가 만드는 동안 흐르는 그 느낌).
// 음표마다 아주 짧은 사각파 + 빠른 감쇠로 작게 깔고, 멈추면 바로 끊는다. 소리를 꺼 두었으면 아무것도 하지 않는다
const THINK_DEGREES = [1, 2, 3, 4, 5, 2, 3, 4];
const THINK_HZ: Record<number, number> = { 1: 523.25, 2: 587.33, 3: 659.25, 4: 698.46, 5: 783.99 };
const THINK_STEP = 0.13;
function thinking(): () => void {
  const c = audio();
  if (!c || !master) return () => {};
  const out = c.createGain();
  // 배경으로만 깔리게 다른 효과음보다 한참 작게
  out.gain.value = 0.035;
  out.connect(master);
  let next = c.currentTime + 0.05;
  let i = 0;
  const schedule = () => {
    while (next < c.currentTime + 0.3) {
      const osc = c.createOscillator();
      const env = c.createGain();
      osc.type = "square";
      osc.frequency.value = THINK_HZ[THINK_DEGREES[i % THINK_DEGREES.length]];
      env.gain.setValueAtTime(0.0001, next);
      env.gain.exponentialRampToValueAtTime(1, next + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, next + THINK_STEP * 0.9);
      osc.connect(env).connect(out);
      osc.start(next);
      osc.stop(next + THINK_STEP);
      next += THINK_STEP;
      i++;
    }
  };
  schedule();
  const timer = window.setInterval(schedule, 100);
  return () => {
    window.clearInterval(timer);
    out.gain.setTargetAtTime(0, c.currentTime, 0.02);
    window.setTimeout(() => out.disconnect(), 200);
  };
}

const CLEAR_CLIPS: SfxName[] = ["clear-1", "clear-2", "clear-3"];

// 음성은 다운로드 시간만큼 늦게 시작할 수 있으므로 실제 재생이 끝난 뒤에 수집음을 낸다.
function collect(delay: number) {
  const voice = activeVoice;
  let timer: number | undefined;
  let cancelLoad: (() => void) | undefined;
  const schedule = () => {
    timer = window.setTimeout(() => {
      cancelLoad = playClip("good", { vol: 0.68 });
    }, voice ? 90 : delay);
  };
  if (voice) voice.onEnd = schedule;
  else schedule();
  return () => {
    if (voice) voice.onEnd = undefined;
    window.clearTimeout(timer);
    cancelLoad?.();
  };
}

export const sfx = {
  // 상대 표정에 맞춘 만화식 리액션(띠용·귀뚜라미·뾰롱 등). 맞고 틀림이 아니라 상대가 어떻게 들었는지를 소리로 낸다
  react: (expression: Expression) => playClip(`react-${expression}` as SfxName, { vol: expression === "delighted" ? 0.29 : 0.6, rate: 0.98 + Math.random() * 0.04 }),

  // 결과 도장이 찍히는 '쾅'. 어떤 결과든 같은 소리라 채점처럼 들리지 않는다
  stamp: () => playClip("stamp", { vol: 0.29 }),

  // 다른 말까지 다 들어 보고 도장이 모두 모인 순간. 채점이 아니라 다 모은 성취라 위로 뛰는 정답음을 여기 쓴다
  collect,

  // O: 로즈우드 마림바 + 우쿨렐레 3화음 롤
  good: (expression?: Expression) => {
    const clip: SfxName = expression === "delighted" || expression === "love" ? "good-sparkle" : "good";
    playClip(clip, { vol: 0.9, rate: 0.99 + Math.random() * 0.02 });
  },

  // △: 부드러운 로즈우드 2타 ("으음…")
  meh: (expression?: Expression) => {
    playClip(expression === "puzzled" ? "meh-puzzled" : "meh", { vol: 0.85, rate: 0.99 + Math.random() * 0.02 });
  },

  // X: 펠트 우드·손북 하강 2타 ("어이쿠")
  bad: (expression?: Expression) => {
    const clip: SfxName =
      expression === "dizzy" || expression === "sleepy"
        ? "bad-dizzy"
        : expression === "shocked" || expression === "angry"
          ? "bad-shocked"
          : "bad";
    playClip(clip, { vol: 0.88, rate: 0.99 + Math.random() * 0.02 });
  },

  // 클릭: 짧고 명쾌한 나무 블록 탭(연타 시 미세 피치 변화)
  tap: () => playClip("tap", { vol: 0.45, rate: 0.96 + Math.random() * 0.08 }),
  // 주인공 모습을 고를 때 그 목소리로 "Hi! That's me!"를 짧게 들려준다
  heroHi: (hero: "girl" | "boy") => playClip(hero === "boy" ? "hero-boy" : "hero-girl", { vol: 0.9 }),

  // 캐릭터나 Mochi를 직접 찌를 때의 짧은 입소리 대답
  poke: (who: "me" | "partner") => {
    playClip(who === "partner" ? "poke-partner" : "poke-me", { vol: 0.39, rate: 0.97 + Math.random() * 0.06 });
  },

  // 복습 카드 펼치기·아지트 착용/배치·장면 전환
  flip: () => playClip("flip", { vol: 0.48, rate: 0.97 + Math.random() * 0.06 }),
  equip: () => playClip("equip", { vol: 0.55, rate: 0.97 + Math.random() * 0.06 }),
  place: () => playClip("place", { vol: 0.65, rate: 0.97 + Math.random() * 0.06 }),
  whoosh: () => playClip("whoosh", { vol: 0.58 }),

  blip,
  say,

  reward: (at = 0) => playClip("reward", { at, vol: 0.88 }),
  streak: (at = 0) => playClip("streak", { at, vol: 0.85 }),
  punch: () => playClip("punch", { vol: 0.78 }),
  boxShake: () => playClip("box-shake", { vol: 0.72 }),
  boxOpen: () => {
    playClip("box-open", { vol: 0.74 });
    playClip("reward", { at: 0.23, vol: 0.76 });
  },

  clear: () => {
    const clip = CLEAR_CLIPS[Math.floor(Math.random() * CLEAR_CLIPS.length)];
    playClip(clip, { at: 0.2, vol: 0.88 });
  },

  soundOn: () => playClip("tap", { vol: 0.45, rate: 1.15 }),
  thinking,
};
