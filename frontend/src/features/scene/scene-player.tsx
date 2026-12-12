"use client";

import { sourcesLine } from "./where";
import Link from "next/link";
import { LogoLink } from "@/features/site/logo-link";
import { MapPin } from "@/features/site/map-pin";
import { PrStatus } from "./pr-status";
import { useRouter } from "next/navigation";

import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { logoSvg, wordmarkSvg } from "@/features/site/logo";
import { useHeroLook } from "@/features/rewards/hero-look";
import { COLOR_HEX, isUnopened, usePendingRewards, useRewards } from "@/features/rewards/rewards";
import { playStreak, useStreakMoment } from "@/features/streak/streak";
// 장면 화면은 상대 대사가 무대 말풍선에만 있어서 three.js를 이 파일을 읽자마자 받기 시작한다.
// 다만 페이지 묶음에는 넣지 않아서, 받는 동안에도 글자와 선택지는 먼저 그려지고 누를 수 있다
import { preloadStage, Stage } from "@/features/stage/stage";
import type { StageState } from "@/features/stage/pixel-stage";
import { HeroAsk, heroAsked, markHeroAsked } from "@/features/avatar/hero-ask";
import { HeroLookPicker } from "@/features/avatar/hero-look-picker";
import { currentAvatar, setAvatar } from "@/features/avatar/avatar";
import { useAccount } from "@/features/account/account";
import { useBubbleScale } from "@/features/stage/stage-px";
import type { AccessoryId, StageSpec, Worn } from "@/features/stage/types";
import { ANSWER_FACE, BlockButton, BlockLink, Expand, Panel, SwitchTrack } from "./block-ui";
import { coreChoiceIds, shuffleChoices } from "./choice-order";
import { BEAT_AT, MochiCameo, PUNCH_AT, PUNCH_HOLD, PUNCH_SOUND_MS, Subtitle, type EndingStep } from "./ending";
import { ImagineBubble } from "./imagine-bubble";

import { loadVoiceScene, primeAudio, sfx, voiceMs } from "./sfx";
import { toggleKoreanAids, useKoreanAidsOn, useTranslationOn } from "./translation";
import { useCopy, useLearn } from "@/features/lang/lang";
import { introOf } from "@/features/lang/intent";
import { homePath, scenePath } from "@/features/lang/paths";
import { type Beat, type Choice, type Expression, type Scene } from "./types";
import { heardAs, Num, StakesNote, VERDICTS } from "./verdict";
import { IMPACT, SAD } from "@/features/stage/reaction-fx";
import { markCleared, useCleared } from "./progress";
import { upNext, type OrderItem } from "./collections";
import { nextAskOf } from "./next-ask";
import { completeRunScene, recordRunPick, RUN_SIZE, runPosition, useRun } from "./run";
import { RunChip, ShareIcon } from "./run-ui";
import { FRIEND_PARAM, friendPick, markPlayed, openedAsReply, PICK_PARAM, REPLY_PARAM, SHARE_PARAM, takeEntry, track, uuid, visitorId, watchEngagement, type TrackEvent, hasAnswered, markAnswered, onAnswered } from "./track";
import { FreeLineSlot, type FreeLine } from "./free-line";
import { replyMessage, shareMessage, useReducedMotion, useSceneFlow, useShare } from "./use-scene-flow";
import { BoldQuoted, NowLast } from "./emphasis";
import { TrapChip, BURSTS, SoundToggle, MochiAsk, Caret, MIN_PICKS, usePickStats, ResultBody, PickMeta, LineAids } from "./scene-parts";
import { REACT_AFTER, REACT_AFTER_IMAGINE, STREAK_DELAY, AFTER_STREAK, PRIZE_MS, stagePrize, PrizeNote, WrapUp } from "./wrap-up";
import { beatMs, BeatDots, BeatLog, LeadRecap } from "./beat-log";
import { spoken } from "@/features/collection/pairs";
import { recordVoice } from "@/features/progression/voice";
import { FEATURES } from "@/features/site/lean";
import { HeardTrio } from "./verdict";
import type { NextAsk } from "./wrap-up";

preloadStage();

const NO_REWARDS: ReturnType<typeof usePendingRewards> = [];
// 장면을 보는 동안 바뀌지 않는 브라우저 값(주소)을 읽을 때 쓴다
const noSubscribe = () => () => {};
// 장면 끝 다음 버튼 예고 실험. 방문자 id 첫 글자(16진수)가 홀수인 사람에게는 예고 없이 "다음 장면"만 보여 준다.
// 같은 사람은 늘 같은 묶음이고, 서버에 남는 방문자 id의 홀짝으로 두 묶음의 장면 끝 → 다음 장면 비율을 비교한다
const withoutTeaser = () => parseInt(visitorId()[0], 16) % 2 === 1;

// 모바일 무대 높이와, 아래 글 칸이 무대 바닥을 덮는 깊이. 고르는 칸(질문·보기 셋)이 작은 폰에서도 한 화면에 들어오게 화면 높이에서 빼서 정하고,
// 덮는 깊이는 인물 발밑(무대 가운데에서 약 100px 아래)을 넘지 않게 무대 높이의 절반에서 110px을 뺀다
const STAGE_VARS = { "--stage-h": "max(36dvh, min(58dvh, 100dvh - 26rem))", "--stage-tuck": "max(0px, min(29dvh, 50dvh - 13rem) - 110px)" } as React.CSSProperties;
const STAGE_TUCK = "max-md:-mt-[var(--stage-tuck)]";
const STAGE_TUCK_LIFT = "max-md:bottom-[calc(var(--stage-tuck)+0.5rem)]";
// 결과 카드를 보이게 올릴 때 카드 아래에 남기는 틈. 글 칸 아래 끝이 흐려지는 높이(32px)보다 조금 크다
const CARD_CLEAR = 36;
// 얼굴 컷인이 떠 있는 시간
const CUT_IN_MS = 1800;
// 상대의 영어 겉말이 말풍선에 머무는 시간. 영어를 천천히 읽을 수 있게 여유를 두고, 누르면 바로 속마음으로 넘어간다
const SAYS_MS = 2200;
// 같은 상황의 두 번째 보기부터 겉말이 머무는 시간. 이미 흐름을 아는 사람이라 짧게
const SAYS_AGAIN_MS = 1000;
const SAYS_MIN_MS = 1300;
// 이미 본 보기를 다시 누르면 겉말 없이 이만큼 뒤에 바로 속마음이 뜬다. 같은 반응을 다시 기다리게 하지 않는다
// 상대가 반응한 뒤 주인공이 표정으로 받기까지(한 박자). 반응 기호·말풍선이 먼저 읽히고 주인공이 뒤따른다
const HERO_FEEL_AFTER = 700;
const REACT_AGAIN = 350;
// 장면에 들어와 첫 대사가 뜨기 전 무대만 보이는 시간
const INTRO_MS = 400;
// 겉말과 속마음 사이의 쉼. 펀치라인 앞의 한 박자가 웃음을 키운다(약 0.3~0.6초)
// 겉말 말풍선이 그대로 속마음 생각 풍선으로 바뀐다(겉말은 그 안에 작게 남는다). 사이에 비는 순간을 두면 말풍선이 사라졌다 다시 뜨는 것처럼 보였다
const SAYS_BEAT = 0;
// 고른 뒤 컷인이 뜨는 때. 효과음 글자가 터지는 순간(약 0.4초)에 맞춘다
const CUT_IN_AT = 350;
// 컷신 클로즈업이 속마음이 뜬 뒤 머무는 시간, 겉말 없는 반응에서 반응 뒤 머무는 시간
const CLOSE_UP_HOLD = 1300;
const CLOSE_UP_SOLO = 2200;
// 큰 오해에서 구석 얼굴 컷인 대신 배경을 걷은 반응 컷신을 쓴다. 끄면 예전 컷인으로 돌아간다
const REACTION_SHOT = true;
// 다른 말 비교를 무대 위 "다시 감기" 버튼 줄로 한다. 끄면 예전처럼 결과 카드 위 칩 줄(모바일)로 돌아간다
const STAGE_REPLAY = false;
const MOCHI_TUCK_LIFT = "max-md:bottom-[calc(var(--stage-tuck)+2.25rem)]";


// teaser는 다음 장면 예고. 페이지가 서버에서 만들어 넘겨서 브라우저가 다음 장면 본문을 받지 않는다
// nextAsk는 다음 장면 예고. 완료 화면 아래로 밀려 올라와 다음 장면으로 잇는다
// entry는 들어온 경로를 정해 줄 때 쓴다(첫 방문 홈에서 바로 열린 장면은 home)
type PlayerProps = { scene: Scene; order?: OrderItem[]; teaser?: string | null; nextAsk?: NextAsk | null; preview?: boolean; entry?: "home"; packStep?: number };

// Next.js는 떠난 페이지를 숨겨 두기만 해서 상태가 남는다. 링크로 새로 들어오면 처음부터, 뒤로 가기로 돌아오면 하던 곳부터 보여준다
export function ScenePlayer(props: PlayerProps) {
  const { bfcacheId } = useRouter();
  return <SceneRun key={bfcacheId} {...props} />;
}

// 장면 하나를 처음 질문부터 정리까지 진행하는 화면. 검수 미리보기에서는 이벤트를 보내지 않고 함정 유형을 보여준다
// "직접 입력하기" 결과마다 Mochi의 한마디. 무엇이 일어났는지만 말하고 다음 할 일은 칸이 보여 준다
// 통하지 않은 말의 해설을 도장보다 늦게 띄우는 시간. 그 사이 화면에는 상대의 반응과 "다시 말해 볼래?"만 남는다
const WHY_DELAY = 3000;
// 맞힌 사람에게 틀린 말을 집어 물을 때, 말풍선에 그대로 넣는 대사의 최대 길이
const TEASE_MAX = 22;

const FREE_MOCHI: Record<FreeLine["outcome"], (n: number) => string> = {
  pending: () => "어떻게 들렸을까…",
  // 0이면 첫 답 전이라 아직 안 보이는 구경용 보기에 붙은 것
  matched: (n) => (n > 0 ? `그건 ${n}번이랑 거의 같은 말이야!` : "오, 숨어 있던 보기랑 거의 같은 말이야!"),
  reacted: () => "이렇게 들렸대!",
  off_topic: () => "그건 이 상황에서 할 말이 아닌 것 같은데?",
  too_far: () => "음… 그 말은 못 들은 걸로 할게",
  failed: () => "어라, 잘 안 들렸어. 다시 입력해 줄래?",
};

// 판정을 받은 "내 말"을 보기 하나로 만든다. 판정·도장 글·표정·속마음은 서버가 준 것이고, 해설 자리에는
// 그 상황에서 검증된 자연스러운 말을 하나 붙여 다르게 들렸을 때 바로 기댈 말이 있게 한다
const OWN_PREFIX = "own-";
function ownChoice(line: string, r: Omit<FreeLine, "step" | "line">, choices: Choice[], n: number): Choice {
  const natural = choices.find((c) => c.verdict === "good" && !c.id.startsWith(OWN_PREFIX));
  const verdict = r.verdict ?? "meh";
  return {
    id: `${OWN_PREFIX}${n}`,
    line,
    meaning: "",
    verdict,
    reaction: r.thought ?? "",
    tags: ["내 말", r.heard ?? ""],
    why: verdict === "good" || !natural ? "" : `이 상황에서는 '${natural.line}'처럼 말하면 자연스러워요.`,
    detail: "",
    expression: r.expression ?? "neutral",
    motion: verdict === "good" ? "nod" : "tilt",
  };
}

// 내가 한 말이 보기와 같은 표현일 때: 말은 내 것 그대로, 상대 반응·판정·해설은 그 보기 것을 쓴다
function matchedOwn(line: string, same: Choice, n: number): Choice {
  return { ...same, id: `${OWN_PREFIX}${n}`, line, tags: ["내 말", heardAs(same)] };
}

function SceneRun({ scene: original, order = [], teaser: guessTeaser = null, nextAsk: guessAsk = null, preview = false, entry, packStep }: PlayerProps) {
  const scene = useMemo(() => shuffleChoices(original), [original]);
  // 시도 번호는 브라우저에서만 만든다. 서버가 미리 그리는 중에 무작위 값을 만들면 Next가 장면 본문을 통째로 브라우저에 넘겨서,
  // 첫 HTML에 본문이 빠지고 휴대폰은 JS를 다 받은 뒤에야 글자를 그렸다(모바일 LCP 7.8초). 번호는 이벤트에만 쓰고 화면에는 안 나온다
  const [attemptId] = useState(() => (typeof window === "undefined" ? "" : uuid()));
  const t = useCopy();
  const learn = useLearn();
  // 외국인용 한국어판. 장면·정리·다음 장면만 영어 화면으로 잇고, 아직 한국어 화면에만 있는 기능(판 보고서, 직접 입력, 보상, 친구 문제, 모습 고르기)은 감춘다
  const korean = learn === "ko";
  // 개발자 팩은 PR 단계가 진행 표시라서 판으로 묶지 않는다
  const runOn = FEATURES.run && !preview && original.category !== "dev" && !korean;
  const run = useRun();
  const runFresh = run.scenes.length >= RUN_SIZE && !run.scenes.includes(original.id);
  const send = (e: Omit<TrackEvent, "sceneId" | "sceneVersion" | "attemptId">) => {
    if (preview) return;
    // 질문마다 첫 답이 어떤 함정에 걸렸는지 "내 영어 말투"에 모은다
    if (e.type === "choice_selected" && e.step && e.choiceId) {
      markAnswered();
      const situation = e.step === "base" ? scene.base : scene.followUp;
      const picked = situation.choices.find((c) => c.id === e.choiceId);
      recordVoice(scene.id, e.step, picked?.trap);
      if (runOn && picked) recordRunPick(scene.id, e.step, situation.intent, picked);
    }
    if (e.type === "scene_completed") {
      markCleared(scene.id);
      if (runOn) completeRunScene(scene.id);
      void playStreak(scene.id);
    }
    track({ ...e, sceneId: scene.id, sceneVersion: scene.version, attemptId });
  };
  // 다음 장면은 이 브라우저의 기록으로 정한다(collections.upNext). 서버가 미리 받아 둔 장면과 다르면 장면을 끝낸 뒤 그 장면의 예고를 받아 온다
  const cleared = useCleared();
  const next = upNext(order, cleared, scene.id);
  const guessed = next !== null && guessAsk?.number === next.number;
  const [fetched, setFetched] = useState<Awaited<ReturnType<typeof nextAskOf>>>(null);
  const viewedSent = useRef(false);
  useEffect(() => {
    if (preview || viewedSent.current) return;
    viewedSent.current = true;
    markPlayed();
    const taken = takeEntry();
    track({ type: "scene_viewed", sceneId: scene.id, sceneVersion: scene.version, attemptId, entry: taken === "direct" && entry ? entry : taken });
    if (openedAsReply()) track({ type: "reply_viewed", sceneId: scene.id, sceneVersion: scene.version, attemptId, entry: "share" });
  }, [scene.id, scene.version, attemptId, preview, entry]);
  useEffect(() => (preview ? undefined : watchEngagement({ sceneId: scene.id, sceneVersion: scene.version, attemptId })), [scene.id, scene.version, attemptId, preview]);

  useEffect(primeAudio, []);
  // 이 장면의 실제 영어 음성 위치표와 묶음 파일을 받아 둔다. 받으면 한 번 다시 그려서 말풍선 시간을 음성 길이에 맞춘다
  const [, setVoiceReady] = useState(0);
  useEffect(() => loadVoiceScene(original.id, () => setVoiceReady((v) => v + 1)), [original.id]);

  const f = useSceneFlow(scene, send);
  const needAsk = f.done && next !== null && !guessed && fetched?.id !== next.id ? next.id : null;
  useEffect(() => {
    if (!needAsk) return;
    let live = true;
    nextAskOf(needAsk).then((r) => live && setFetched(r), () => {});
    return () => {
      live = false;
    };
  }, [needAsk]);
  const own = next && fetched?.id === next.id ? fetched : null;
  const hideTeaser = useSyncExternalStore(noSubscribe, withoutTeaser, () => false);
  // 예고 문구는 원래 판 말투("다음: 「…」 영어로?")라 한국어판에서는 쓰지 않는다
  const teaser = hideTeaser || korean ? null : guessed ? guessTeaser : (own?.teaser ?? null);
  const nextAsk = guessed ? guessAsk : (own?.nextAsk ?? null);
  const look = useHeroLook();
  // 첫 장면 뒤 모습 고르기. 게임의 캐릭터 고르기처럼 엔딩과 완료 화면 사이에 한 장면으로 둔다.
  // wait(엔딩 컷을 끝까지 보고 '다음!'을 누를 때까지) → ask(무대에 두 모습, 아래에 모습·머리색 칸) → off(완료 화면)
  // 시간으로 띄우면 엔딩 대사를 자르고, 완료 화면을 보던 눈은 무대가 바뀐 걸 몰랐다. 그래서 하단 버튼으로만 넘어간다
  const [heroAsk, setHeroAsk] = useState<"off" | "wait" | "ask">("off");
  const [heroDone, setHeroDone] = useState(false);
  // 모습이나 머리색을 바꿀 때마다 무대의 내가 한 번 통 튀며 웃는다. 고른 결과가 무대에 바로 입혀진 걸 눈으로 따라가게 한다
  const [heroPop, setHeroPop] = useState(0);
  const heroAt = useRef("");
  const account = useAccount();
  const heroKey = () => `${currentAvatar().hero}/${currentAvatar().hairColor ?? "natural"}`;
  // 무대에서 오른쪽(다른 모습)을 누르면 그 모습으로 바꾼다. 고른 모습은 늘 왼쪽 주인공 자리에 선다
  const pickHero = (who: "me" | "partner") => {
    const hero = who === "me" ? look.hero : look.hero === "boy" ? "girl" : "boy";
    sfx.heroHi(hero);
    if (who === "partner") setAvatar({ ...currentAvatar(), hero }, account.status === "member");
    setHeroPop((n) => n + 1);
  };
  const openHero = () => {
    heroAt.current = heroKey();
    sfx.whoosh();
    setHeroAsk("ask");
    send({ type: "hero_shown" });
  };
  const finishHero = () => {
    const now = heroKey();
    markHeroAsked(currentAvatar().hero);
    send({ type: "hero_picked", choiceId: `${now}/${now === heroAt.current ? "kept" : "changed"}` });
    setHeroDone(true);
    setHeroAsk("off");
  };
  // 고르는 동안 무대의 상대 말·소품·반응은 비운다(두 모습만 나란히)
  const maskForAsk = (st: StageState): StageState =>
    heroAsk === "ask" ? { ...st, partnerLine: undefined, partnerSpeaks: undefined, partnerSays: undefined, partnerProp: undefined, reaction: null, meNote: undefined, meLine: undefined } : st;
  const rewards = useRewards();
  // 보상과 연속 기록은 입구를 닫아 둔 동안 완료 화면과 무대에 띄우지 않는다(site/lean.ts)
  const pendingRewards = usePendingRewards(scene.id);
  const granted = FEATURES.rewards && !korean ? pendingRewards : NO_REWARDS;
  const pendingStreak = useStreakMoment(scene.id);
  const streakMoment = FEATURES.streak && !korean ? pendingStreak : null;
  const stats = usePickStats(scene.id, preview);
  const reduced = useReducedMotion();
  const translate = useTranslationOn();
  // 한국어판의 읽기 도움(로마자·영어 뜻)은 기본으로 켜 두고 기기에 기억한다. 원래 판은 장면마다 뜻 스위치로 연다
  const koreanAids = useKoreanAidsOn();
  // 친구가 낸 문제로 들어왔으면 친구의 첫 답을 기억해 둔다. 내가 고르기 전에는 보여 주지 않는다
  // 주소는 브라우저에만 있으므로 서버 그림에서는 없음으로 두고, 브라우저에서 읽은 값으로 바로 이어 그린다
  const friendRaw = useSyncExternalStore(noSubscribe, friendPick, () => null);
  const friendId = friendRaw && scene.base.choices.some((c) => c.id === friendRaw) ? friendRaw : null;
  // 문제를 낼 때는 첫 질문에서 내가 처음 고른 말을 링크에 싣는다. 받은 친구가 고른 뒤에 내 답과 비교해 보게 된다.
  // 친구 문제로 들어온 사람은 같은 링크가 답장이 된다: 내 첫 답을 실어 되돌려 보내고, 처음 보낸 친구가 열면 왕복 한 번이다
  const firstBase = scene.base.choices.find((c) => c.id === f.picked.base);
  const replying = friendId !== null;
  const { state: shareState, share } = useShare(
    `${scenePath(scene.number, learn)}?${SHARE_PARAM}=${rewards?.shareCode ?? 1}${firstBase ? `&${FRIEND_PARAM}=${encodeURIComponent(firstBase.id)}` : ""}${replying ? `&${REPLY_PARAM}=1` : ""}`,
    replying ? replyMessage(scene, firstBase, scene.base.choices.find((c) => c.id === friendId)) : shareMessage(scene, firstBase),
    (from) => send({ type: replying ? "reply_link_copied" : "share_link_copied", choiceId: firstBase?.id, ...(from === "card" ? { step: "base" as const } : {}) }),
  );
  const [showMeaning, setShowMeaning] = useState(false);
  const meaningOn = korean ? koreanAids : showMeaning;
  // 무대 자막과 앞 대화 기록의 번역. 원래 판은 내 정보의 늘 켜기 설정도 따른다
  const subtitlesOn = korean ? koreanAids : translate || showMeaning;
  const [detailKey, setDetailKey] = useState<number | null>(null);
  const detailOpen = detailKey === f.reactionKey;
  const [wrapped, setWrapped] = useState(false);
  const { situation, choice, pickedId, seenIds, phase } = f;
  const pickedIdsAll = [f.picked.base, f.picked.followUp].filter((id): id is string => id !== null);
  const later = phase !== "base";
  // 완료 화면에서는 마지막에 고른 말 대신 자연스러운 말을 다시 들려준다
  const stageChoice = wrapped ? (scene.followUp.choices.find((c) => c.verdict === "good") ?? choice) : choice;
  const stageSituation = later ? scene.followUp : scene.base;

  // 질문 전에 대사(빌드업·이음)가 있으면 무대에서 한 줄씩 흘려보낸 뒤 질문을 띄운다
  const step = later ? "followUp" : "base";
  // 이어지는 장면에서 첫 질문을 틀린 말로 끝냈으면, 이음 대사 앞에 내가 자연스러운 말로 다시 말하는 줄을 넣어 이야기가 모순되지 않게 한다
  const [recover, setRecover] = useState<Beat | null>(null);
  const lead = step === "followUp" && recover ? [recover, ...(situation.lead ?? [])] : (situation.lead ?? []);
  const [leadAt, setLeadAt] = useState({ base: 0, followUp: 0 });
  const leadIdx = leadAt[step];
  // 다른 탭에 가 있는 동안 멈춘 자동 넘김. 돌아와서 화면을 한 번 누르면 다시 흐른다
  const [autoPaused, setAutoPaused] = useState(false);
  const leading = phase !== "transition" && !wrapped && leadIdx < lead.length;
  // 장면에 들어오면 첫 대사 전에 무대만 잠깐 보여 준다. 누가 어디 있는지 눈이 자리 잡은 뒤에 말이 시작된다
  const [introDone, setIntroDone] = useState(reduced);
  useEffect(() => {
    if (introDone) return;
    const t = window.setTimeout(() => setIntroDone(true), INTRO_MS);
    return () => clearTimeout(t);
  }, [introDone]);
  const beat = leading && introDone ? lead[leadIdx] : null;
  // 고르는 동안: 상대가 방금 한 말의 번역(도입 대사에 그 말이 있을 때). 무대의 뜻 보기가 이 번역과 보기의 뜻을 함께 연다
  const askMeaning = (korean && situation.partnerMeaning) || lead.findLast((b) => b.who === "partner" && b.line === situation.partnerLine)?.meaning;
  // 실제 영어 음성(시험판)은 "말한 사람" 이름으로 찾는다. 나는 me, 상대는 장면의 상대 이름
  const partnerVoice = scene.partnerName?.toLowerCase();
  const speakerOf = (who: "partner" | "me" | "mochi") => (who === "me" ? "me" : who === "partner" ? partnerVoice : undefined);
  // 대사 한 줄이 머무는 시간. 음성이 있으면 음성이 끝나고 읽을 틈까지 기다린다
  const beatTime = beat ? Math.max(beatMs(beat), voiceMs(speakerOf(beat.who), beat.line) + 900) : 0;
  const played = phase === "transition" ? [] : lead.slice(0, leading ? leadIdx + 1 : lead.length);
  const leadFlags = played.flatMap((b) => b.flags ?? []).join(",");
  // 소품은 대사가 흐르는 동안 마지막으로 든 것을 계속 들고 있는다
  const heldMe = leading ? played.findLast((b) => b.who === "me" && b.prop)?.prop : undefined;
  const heldPartner = leading ? played.findLast((b) => b.who === "partner" && b.prop)?.prop : undefined;
  // 대사가 끝날 때 끝까지 봤는지(저절로 흐르거나 눌러 넘김) 건너뛰었는지 한 번 남긴다. 대사 도중에 나가는지 보려는 것이다
  const lastBeat = leadIdx + 1 >= lead.length;
  const nextBeat = () => {
    if (!introDone) return setIntroDone(true);
    if (lastBeat) {
      send({ type: "lead_finished", step, choiceId: "watched" });
    }
    setLeadAt((a) => ({ ...a, [step]: a[step] + 1 }));
    // 직접 넘겨도 다음 줄부터는 다시 저절로 넘어간다. 한 번 누른 뒤 멈춰 버리면 멈춤 표시가 없어 고장 난 것처럼 보였다.
    // 천천히 읽는 사람은 넘김 시간 자체를 늘려서 받쳐 준다(beatMs)
    setAutoPaused(false);
  };
  // 데스크톱에서는 "바로 고르기"를 누르면 그 근처에 보기가 올라온다. 버튼을 연달아 눌러 보기가 골라지지 않게, 건너뛴 직후 잠깐은 고르기를 받지 않는다
  const pickAfter = useRef(0);
  const skipLead = () => {
    send({ type: "lead_finished", step, choiceId: "skipped" });
    pickAfter.current = performance.now() + 450;
    setLeadAt((a) => ({ ...a, [step]: lead.length }));
  };
  useEffect(() => {
    if (!beat) return;
    return sfx.blip(beat.line === "……" ? "narration" : beat.who, beat.line, beat.who === "me" ? "me" : beat.who === "partner" ? partnerVoice : undefined);
  }, [beat, partnerVoice]);
  // 다른 탭이나 앱으로 가 있는 동안 대사가 혼자 넘어가면 돌아와서 이야기를 놓친다. 떠나는 순간 자동 넘김을 멈춘다
  useEffect(() => {
    if (!leading) return;
    const onHide = () => document.hidden && setAutoPaused(true);
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [leading]);
  useEffect(() => {
    // 차분한 화면(reduced)에서는 자동으로 넘어가지 않고 사용자가 직접 눌러서 다음 줄을 본다
    if (!beat || autoPaused || reduced) return;
    const t = window.setTimeout(() => {
      if (lastBeat && !preview) track({ type: "lead_finished", sceneId: scene.id, sceneVersion: scene.version, attemptId, step, choiceId: "watched" });
      setLeadAt((a) => ({ ...a, [step]: a[step] + 1 }));
    }, beatTime);
    return () => clearTimeout(t);
  }, [beat, beatTime, autoPaused, reduced, step, lastBeat, preview, scene.id, scene.version, attemptId]);
  // 데스크톱에서는 키보드로도 넘긴다. 버튼에 포커스가 있으면 버튼이 받으니 한 번에 두 줄 넘어가지 않게 비켜 준다
  useEffect(() => {
    if (!leading) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || !["Enter", " ", "ArrowRight"].includes(e.key)) return;
      if (e.target instanceof Element && e.target.closest("button, a, input, textarea")) return;
      e.preventDefault();
      nextBeat();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // 이어지는 장면(time)은 "만약에" 카드 없이 시간 자막만 잠깐 보여주고 바로 넘어간다
  const timeCue = scene.followUp.time;
  const { enterFollowUp } = f;
  useEffect(() => {
    if (phase !== "transition" || !timeCue) return;
    const t = window.setTimeout(enterFollowUp, reduced ? 400 : 1600);
    return () => clearTimeout(t);
  }, [phase, timeCue, reduced, enterFollowUp]);

  // 완료 화면에서 자연스러운 말을 다시 들려준 뒤 엔딩 컷(한 박자 쉬기 → 펀치라인)을 재생한다
  const ending = scene.ending;
  const [endingStep, setEndingStep] = useState<EndingStep>("off");
  const punch = () => {
    setEndingStep("punch");
    sfx.punch();
    // 엔딩 한마디도 음성이 있으면 들려준다(없으면 웅얼거림)
    if (ending) sfx.blip("partner", ending.line, ending.who === "mochi" ? "mochi" : partnerVoice);
  };
  useEffect(() => {
    if (!wrapped || !ending || endingStep === "punch") return;
    const beat = endingStep === "off";
    const t = window.setTimeout(beat ? () => setEndingStep("beat") : punch, reduced ? 0 : beat ? BEAT_AT : PUNCH_AT - BEAT_AT);
    return () => clearTimeout(t);
  }, [wrapped, ending, endingStep, reduced]);
  const endingOn = wrapped && ending !== undefined && endingStep !== "off";
  const partnerEnds = endingOn && ending.who === "partner";
  // 첫 장면(끝낸 장면이 이 장면뿐)이고 한 번도 안 물어봤으면 엔딩 뒤에 모습 고르기를 끼운다. 그동안 완료 화면은 미뤄 둔다
  const firstScene = cleared.length <= 1;
  const wrapShown = wrapped && heroAsk === "off";
  const stageKey = f.reactionKey * 100 + (endingOn ? (endingStep === "beat" ? 10 : 20) : 0) + (beat ? 40 + leadIdx * 2 : 0) + (later ? 1 : 0) + (wrapped ? 5 : 0);
  // 고른 뒤 상대 말풍선을 질문에서 상대 반응으로 바꿔, 판정만이 아니라 "그래서 상대가 뭐래?"까지 무대에서 이어진다.
  // 생각 말풍선(imagine)이 있으면 그게 사라진 뒤에 바꾼다. 같은 자리 근처라 겹치면 둘 다 안 읽힌다
  const [reactedKey, setReactedKey] = useState<number | null>(null);
  // 이미 들어 본 보기를 다시 누른 것인지. 자주 보는 연출일수록 짧게 한다
  const [heard, setHeard] = useState<Record<string, string[]>>({ base: [], followUp: [] });
  const heardIds = heard[step];
  const compareId = heardIds.find((id) => id !== choice?.id);
  const compare = situation.choices.find((c) => c.id === compareId);
  const [repeatView, setRepeatView] = useState(false);
  // 고른 말을 주인공이 소리 내어 말하면(음성이 있을 때) 그 말이 끝난 뒤에 상대가 반응한다
  const meSaysMs = stageChoice && !endingOn && !beat && !wrapped ? voiceMs("me", stageChoice.line) : 0;
  // 상대는 내 말이 다 끝난 뒤(0.15초 쉼) 받는다. 목소리는 한 번에 하나만 나와서, 겹치면 내 말 끝 단어가 잘렸다("Say again"의 again)
  const reactWait = !stageChoice || endingOn || beat || wrapped ? null : reduced ? 0 : Math.max(repeatView ? REACT_AGAIN : stageChoice.imagine ? REACT_AFTER_IMAGINE : REACT_AFTER, meSaysMs ? meSaysMs + 150 : 0);
  const meLine = stageChoice && !endingOn && !beat && !wrapped ? stageChoice.line : null;
  useEffect(() => {
    if (!meLine) return;
    return sfx.say("me", meLine);
  }, [stageKey, meLine]);
  useEffect(() => {
    if (reactWait === null) return;
    const t = window.setTimeout(() => setReactedKey(stageKey), reactWait);
    return () => clearTimeout(t);
  }, [stageKey, reactWait]);
  const partnerReacts = reactWait !== null && reactedKey === stageKey;
  // 결과 카드는 무대에서 상대가 반응하는 순간에 같이 채운다. 그 전에는 고른 말만 보이고 판정 색도 깔지 않는다

  // 겉말이 있는 반응은 상대가 영어로 먼저 말하고(말풍선), 잠시 뒤 속마음(생각 풍선)이 뜬다. 실제로는 속마음을 말해 주지 않는다는 걸 보여 준다
  const [thoughtKey, setThoughtKey] = useState<number | null>(null);
  const hasSays = Boolean(stageChoice?.says) && !repeatView;
  // 겉말이 머무는 시간은 그 영어를 읽는 데 드는 만큼만: 짧은 말은 빨리, 긴 말은 조금 더. 같은 상황의 두 번째 보기부터는 흐름을 아니까 짧게
  const saysLen = stageChoice?.says?.length ?? 0;
  const partnerVoiceMs = voiceMs(partnerVoice, stageChoice?.says);
  const saysMs = Math.max(heardIds.length > 0 ? SAYS_AGAIN_MS : Math.min(SAYS_MS, Math.max(SAYS_MIN_MS, 700 + saysLen * 45)), partnerVoiceMs + 300);
  useEffect(() => {
    if (!partnerReacts || !hasSays) return;
    const t = window.setTimeout(() => setThoughtKey(stageKey), saysMs + SAYS_BEAT);
    return () => clearTimeout(t);
  }, [partnerReacts, hasSays, stageKey, saysMs]);
  const speaking = !reduced && partnerReacts && hasSays && thoughtKey !== stageKey;
  // 판정 카드는 상대가 입을 여는 순간 채운다. 예전엔 겉말이 끝난 뒤였는데, 내 목소리까지 더해져 고른 뒤 3~4초를 빈 카드로 기다렸다(지인 테스트에서 지루해 보임).
  // "맞았나?"의 답을 먼저 주고, 상대의 영어 대답과 속마음은 그 뒤로 이어지는 구경거리가 된다
  // 상상 그림(imagine)이 있는 보기는 상대 반응이 3초 뒤라, 판정은 그와 따로 내 말이 끝날 즈음(늦어도 1.1초)에 띄운다
  // 판정 카드는 소리와 따로 화면에만 뜨니, 내 말 끝나기 0.3초 전에 미리 채워도 목소리를 끊지 않는다
  const revealWait = reactWait === null ? null : Math.min(reactWait, Math.max(repeatView ? REACT_AGAIN : REACT_AFTER, meSaysMs ? meSaysMs - 300 : 0));
  const [revealKey, setRevealKey] = useState<number | null>(null);
  useEffect(() => {
    if (revealWait === null) return;
    const t = window.setTimeout(() => setRevealKey(stageKey), revealWait);
    return () => clearTimeout(t);
  }, [stageKey, revealWait]);
  const cardRevealed = reduced || partnerReacts || (revealWait !== null && revealKey === stageKey);
  useEffect(() => {
    if (!cardRevealed || !choice || wrapped || leading) return;
    const id = choice.id;
    const frame = requestAnimationFrame(() => {
      setHeard((prev) => prev[step].includes(id) ? prev : { ...prev, [step]: [...prev[step], id] });
    });
    return () => cancelAnimationFrame(frame);
  }, [cardRevealed, choice, wrapped, leading, step]);
  // 겉말이 내려간 뒤 속마음이 뜨기 전 한 박자. 이때는 반응 기호만 남아 펀치라인 앞의 쉼이 된다
  const [beatKey, setBeatKey] = useState<number | null>(null);
  useEffect(() => {
    if (!partnerReacts || !hasSays) return;
    const t = window.setTimeout(() => setBeatKey(stageKey), saysMs);
    return () => clearTimeout(t);
  }, [partnerReacts, hasSays, stageKey, saysMs]);
  const pausing = speaking && beatKey === stageKey;
  useEffect(() => {
    if (!speaking || pausing || !stageChoice?.says) return;
    return sfx.blip("partner", stageChoice.says, partnerVoice);
  }, [speaking, pausing, stageChoice?.says, partnerVoice]);
  // 반응을 기다리는 중에 무대를 누르면 남은 순서를 건너뛰고 속마음과 결과를 바로 보여 준다
  const skipReaction = () => {
    setReactedKey(stageKey);
    setBeatKey(stageKey);
    setThoughtKey(stageKey);
  };
  // 정말 큰 오해(stakes === "big")가 터지는 말에만 상대 얼굴 컷인을 띄워 시각 자극이 과해지지 않게 한다. 차분한 화면(reduced)이면 띄우지 않는다
  // 큰 오해 중에서도 갑자기 터지는 반응(충격·기절·분노)에만. 갸웃·민망·슬픔은 한 사람만 당기는 연출이 어울리지 않는다
  const shocked = Boolean(stageChoice && stageChoice.stakes === "big" && IMPACT.has(stageChoice.expression)) && !endingOn && !beat && !wrapped && phase !== "transition" && !reduced && !repeatView;
  const [cutAt, setCutAt] = useState<{ key: number; on: boolean } | null>(null);
  useEffect(() => {
    if (!shocked) return;
    const show = window.setTimeout(() => setCutAt({ key: stageKey, on: true }), CUT_IN_AT);
    const hide = window.setTimeout(() => setCutAt({ key: stageKey, on: false }), CUT_IN_AT + CUT_IN_MS);
    return () => (clearTimeout(show), clearTimeout(hide));
  }, [shocked, stageKey]);
  const cutIn = shocked && cutAt?.key === stageKey && cutAt.on;

  // 팡파르(와 연속 기록 줄)가 끝나고 새 물건 카드가 들어올 때 주인공도 무대에서 그 물건을 받는다. 잠깐 보여준 뒤 엔딩으로 돌아간다
  const prize = stagePrize(granted);
  const [prizeStep, setPrizeStep] = useState<"wait" | "on" | "off">("wait");
  const prizeId = prize?.id;
  // 엔딩 컷이 있으면 펀치라인 '탁'이 끝난 뒤에 연속 기록이 뜬다. 팡파르·연속 기록·펀치 소리가 겹쳐 한 덩어리로 들리지 않게 한 번에 하나씩 울린다
  // 모습 고르기를 마치고 완료 화면이 뜰 때는 엔딩이 이미 끝났으므로 바로 이어 간다
  const streakAt = ending && !reduced && !heroDone ? PUNCH_AT + PUNCH_SOUND_MS : STREAK_DELAY;
  // 엔딩 컷이 있으면 펀치라인을 읽고 난 뒤에 새 물건이 들어온다
  const rewardAt = Math.max(streakAt + (streakMoment ? AFTER_STREAK : 0), ending && !reduced && !heroDone ? PUNCH_AT + PUNCH_HOLD : 0);
  useEffect(() => {
    if (!wrapShown || !prizeId || prizeStep === "off") return;
    const t = window.setTimeout(() => setPrizeStep(prizeStep === "wait" ? "on" : "off"), prizeStep === "wait" ? rewardAt : PRIZE_MS);
    return () => clearTimeout(t);
  }, [wrapShown, prizeId, prizeStep, rewardAt]);
  const prizeOn = wrapShown && prize !== null && prizeStep === "on";
  // 새로 받은 쓰는 아이템은 받는 순간 무대에서 미리 써 본다. 같은 자리(머리·얼굴·목)에 쓰던 것은 잠깐 벗는다
  const tryOn = prizeOn && prize.kind === "wear" && !isUnopened(prize) ? prize : null;
  const shownWear: Worn[] = tryOn
    ? [
        ...look.wear.filter((w) => rewards?.items.find((i) => i.id === w.id)?.slot !== tryOn.slot),
        { id: tryOn.id as AccessoryId, color: tryOn.owned?.color ? COLOR_HEX[tryOn.owned.color] : undefined },
      ]
    : look.wear;

  // 쓰고 있는 아이템 목록은 렌더마다 새로 만들어져서, 내용이 바뀔 때만 무대를 다시 계산하도록 문자열로 비교한다
  const wearKey = JSON.stringify(shownWear);
  const spec = useMemo<StageSpec>(() => {
    const base = stageSituation.stage!;
    // 주인공은 아지트에서 고른 모습으로 나온다. 아이템은 겉모습만 바꾼다
    // 첫 장면 뒤 모습 고르기 중에는 상대 자리에 다른 모습의 주인공을 세워 두 모습을 나란히 보여 준다
    const partner = heroAsk === "ask" ? (look.hero === "boy" ? "meGirl" : "me") : base.partner;
    return { ...base, partner, hero: look.hero, hairColor: look.hairColor, wear: JSON.parse(wearKey), flags: [...(base.flags ?? []), ...(stageChoice?.flags ?? []), ...(leadFlags ? leadFlags.split(",") : [])] };
  }, [stageSituation, stageChoice, look.hero, look.hairColor, wearKey, leadFlags, heroAsk]);

  const scroller = useRef<HTMLElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [phase, wrapped]);
  // 작은 폰에서는 해설 한 장이 글 칸을 채운다. 직접 요청했을 때만 다음 보기에 초점을 옮긴다.
  const showAlternatives = () => {
    const first = scroller.current?.querySelector<HTMLButtonElement>("[data-choice-id] > button");
    first?.focus({ preventScroll: true });
    first?.scrollIntoView({ block: "center", behavior: reduced ? "instant" : "smooth" });
  };
  // 다른 보기를 고를 때는 누른 줄의 위치를 기준으로 맞추고, 직접 스크롤하면 그 위치를 우선한다.
  const choiceAnchor = useRef<{ id: string; top: number } | null>(null);
  useEffect(() => {
    const cancel = () => { choiceAnchor.current = null; };
    window.addEventListener("wheel", cancel, { passive: true });
    window.addEventListener("touchmove", cancel, { passive: true });
    window.addEventListener("keydown", cancel);
    return () => {
      window.removeEventListener("wheel", cancel);
      window.removeEventListener("touchmove", cancel);
      window.removeEventListener("keydown", cancel);
    };
  }, []);
  useLayoutEffect(() => {
    const anchor = choiceAnchor.current;
    choiceAnchor.current = null;
    if (!anchor || !scroller.current) return;
    const el = Array.from(scroller.current.querySelectorAll<HTMLElement>("[data-choice-id]")).find((el) => el.dataset.choiceId === anchor.id);
    if (el) scroller.current.scrollTop += el.getBoundingClientRect().top - anchor.top;
  }, [choice]);

  // X일 때만 무대 칸을 짧게 흔든다. 화면 전체가 아니라 무대만 흔들어서 틀렸다는 신호로만 쓴다
  const stageBox = useRef<HTMLDivElement>(null);
  const shake = () => {
    if (reduced) return;
    stageBox.current?.animate(
      [{ transform: "translateX(0)" }, { transform: "translateX(-3px)" }, { transform: "translateX(3px)" }, { transform: "translateX(-2px)" }, { transform: "translateX(0)" }],
      { duration: 280, delay: 60, easing: "ease-out" },
    );
  };

  // 홈에서 보기를 바로 고르고 들어오면(주소의 pick) 대사 없이 그 답에 대한 반응부터 보여 준다. 홈에서 이미 고른 사람을 다시 기다리게 하지 않는다
  const startFromHomePick = useEffectEvent(() => {
    const id = new URLSearchParams(location.search).get(PICK_PARAM);
    if (!id) return;
    history.replaceState(null, "", location.pathname);
    if (!scene.base.choices.some((c) => c.id === id)) return;
    setLeadAt((a) => ({ ...a, base: 99 }));
    send({ type: "lead_finished", step: "base", choiceId: "home_pick" });
    f.pick(id);
  });
  // 주소는 브라우저에만 있고 장면은 서버에서 먼저 그려지므로, 첫 그림 뒤에 한 번 이어받는 것은 피할 수 없다
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 홈에서 넘어온 답을 마운트 때 한 번만 이어받는다
  useEffect(() => startFromHomePick(), []);

  // 고른 말에 맞춰 소리를 낸다
  // 누르는 순간에는 "톡"만 내고, 판정 소리·흔들림·진동은 상대가 반응해 도장이 찍히는 순간으로 미룬다. 소리가 결과를 먼저 알려 주지 않게 한다.
  // 숫자 키로 빠르게 비교할 때는 되감기 연출을 뺀다
  const [keyPick, setKeyPick] = useState(false);
  const play = (c: Choice, viaKey = false) => {
    if (c.id === choice?.id || performance.now() < pickAfter.current) return;
    sfx.tap();
    // 이미 고른 상태에서 다른 보기로 바꿀 때만 스크롤 자리를 붙잡는다. 첫 선택에서 붙잡으면 상단 칩바·상황 문장이 무대 아래로 반쯤 잘려 올라간다
    if (choice) {
      const el = Array.from(scroller.current?.querySelectorAll<HTMLElement>("[data-choice-id]") ?? []).find((el) => el.dataset.choiceId === c.id);
      choiceAnchor.current = el ? { id: c.id, top: el.getBoundingClientRect().top } : null;
    } else {
      choiceAnchor.current = null;
    }
    setRepeatView(heardIds.includes(c.id));
    setKeyPick(viaKey);
    f.pick(c.id);
  };

  // 메뉴처럼 숫자 키 1·2·3으로도 보기를 고른다. 보기가 보이는 동안(질문과 결과 비교)만 받는다
  const choosing = !leading && !wrapped && phase !== "transition";
  // 보리는 내 말이 끝난 뒤에 반응한다. 겉말이 속마음으로 바뀔 때 업로드가 끝난다.
  const uploadScene = scene.id === "first-upload" && !later && choosing && spec.set === "living" && spec.partner === "bori";
  const listening = uploadScene && !!stageChoice && !partnerReacts && !reduced;
  const uploading = uploadScene && partnerReacts && stageChoice?.verdict === "good";

  // 빌드업 대사가 끝나거나 이어지는 상황으로 넘어가면 상대가 건네는 질문 대사도 길이에 맞춰 말한다
  useEffect(() => {
    if (!choosing || !introDone || choice || (!later && lead.length === 0)) return;
    return sfx.blip("partner", stageSituation.partnerLine, partnerVoice);
  }, [choosing, introDone, choice, later, lead.length, stageSituation.partnerLine, partnerVoice]);
  // 첫 반응이 정착된 뒤에야 추가 보기·비교 칩바·카운터를 열어, 고른 직후 화면이 한꺼번에 튀지 않게 한다
  const settled = Boolean(choice) && (cardRevealed || heardIds.length > 0);
  // 보기가 넷 이상인 상황은 처음엔 원래 있던 세 개로 고르게 하고, 첫 반응 뒤에 나머지를 목록 끝에 붙인다. 고르기 전에 읽을 것은 적게, 구경할 것은 많게
  const origSituation = later ? original.followUp : original.base;
  const coreIds = coreChoiceIds(origSituation);
  // 내 말(own-)은 기본 보기 셋 바로 뒤 네 번째 자리에 둔다
  const core = situation.choices.filter((c) => coreIds.has(c.id) || c.id.startsWith(OWN_PREFIX));
  const extra = situation.choices.filter((c) => !coreIds.has(c.id) && !c.id.startsWith(OWN_PREFIX));
  const shown = settled || preview ? [...core, ...extra] : core;
  // 아직 통하는 말을 못 찾은 상태: 지금 한 말이 통하지 않았고, 이 질문에서 통한 말을 한 번도 못 들었다.
  // 이때 화면이 채점 결과로 읽히면 '한 문제 풀었다'로 끝난다. 오해가 남은 대화로 읽히게 안내·보기·다음 버튼을 바꾼다
  const foundGood = situation.choices.some((c) => c.verdict === "good" && heardIds.includes(c.id));
  const unresolved = settled && Boolean(choice) && !preview && !foundGood;
  // 못 통한 말을 먼저 하고 나서 통하는 말을 찾아낸 순간
  const justResolved = settled && choice?.verdict === "good" && heardIds.length > 1 && heardIds[0] !== choice.id;

  // 상대가 반응해 결과가 채워지는 순간: 판정 소리, X면 무대 흔들림, 틀린 말이면 짧은 진동(지원하는 기기만), 그리고 카드가 다 보이게 맞춘다
  // 상대가 반응하는 순간(효과음 글자가 터지는 때) 표정에 맞춘 리액션 소리를 낸다. 놀라거나 당황한 반응이면 무대도 짧게 흔든다
  // 무대 반응이 바뀔 때(stageKey)만 낸다. 다른 값은 그 순간의 최신 값을 읽기만 하고, 바뀌어도 다시 울리지 않는다
  const reactedSoundAt = useRef<number | null>(null);
  const reactSound = useEffectEvent(() => {
    if (!stageChoice || wrapped || endingOn || beat || phase === "transition" || reactedSoundAt.current === stageKey) return;
    reactedSoundAt.current = stageKey;
    const expression = stageChoice.expression;
    const t = window.setTimeout(() => {
      sfx.react(expression);
      // 흔들림은 때리는 반응에만. 갸웃·민망·슬픔까지 흔들면 모든 오답이 사고처럼 보였다
      if (IMPACT.has(expression)) shake();
    }, reduced ? 0 : CUT_IN_AT);
    return () => clearTimeout(t);
  });
  useEffect(() => listening ? undefined : reactSound(), [stageKey, listening]);
  // 다른 말까지 다 들어 보고 도장이 모두 모인 순간 한 번, 위로 뛰는 소리를 낸다
  const collectedAt = useRef<string | null>(null);
  const justCollected = Boolean(choice && !seenIds.slice(0, -1).includes(choice.id)) && new Set(seenIds).size >= situation.choices.length;
  // 녹음이 없는 대사는 웅얼거림이 끝나고 속마음이 뜰 때까지 기다린다.
  const canCollect = justCollected && partnerReacts && (!speaking || partnerVoiceMs > 0);
  useEffect(() => {
    if (!canCollect || collectedAt.current === phase) return;
    collectedAt.current = phase;
    return sfx.collect(reduced ? 0 : 350);
  }, [canCollect, phase, reduced, stageKey]);
  const revealedAt = useRef<number | null>(null);
  // 카드가 채워지거나 무대 반응이 바뀔 때만 낸다. 다른 값은 최신 값을 읽기만 한다
  const stampCard = useEffectEvent(() => {
    if (!cardRevealed || !stageChoice || wrapped || endingOn || beat || revealedAt.current === stageKey) return;
    revealedAt.current = stageKey;
    // 도장은 어떤 결과든 같은 '쾅'과 짧은 진동(지원하는 기기만). 맞고 틀림을 소리·진동으로 따로 알리지 않는다
    sfx.stamp();
    if (!reduced) navigator.vibrate?.(12);
    // 채워진 카드가 아래 버튼에 가리면 해설 끝까지 보이게 올린다. 카드가 칸보다 길면 카드 머리가 칸 맨 위에 닿는 데까지만 올려서 고른 말이 밀려 나가지 않게 한다
    requestAnimationFrame(() => {
      const box = scroller.current;
      const card = box?.querySelector("[aria-current='true']");
      if (!box || !card) return;
      const boxRect = box.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      const hidden = cardRect.bottom + CARD_CLEAR - boxRect.bottom;
      const room = cardRect.top - boxRect.top - CARD_CLEAR / 2;
      if (hidden > 0 && room > 0) box.scrollBy({ top: Math.min(hidden, room), behavior: reduced ? "auto" : "smooth" });
    });
  });
  useEffect(() => stampCard(), [cardRevealed, stageKey]);
  // 고르기 전, 마우스를 올리거나 키보드로 짚은 보기. 그 말을 무대의 내 생각 풍선에 미리 얹어서 오른쪽 보기와 왼쪽 무대가 한 동작으로 이어지게 한다
  const [tryId, setTryId] = useState<string | null>(null);
  // "직접 입력하기": 지금 상황(base·followUp)에서 열었는지와 말한 결과. 다른 보기를 고르거나 상황이 바뀌면 보이지 않는다
  const stepNow = later ? "followUp" : "base";
  const [freeOpenStep, setFreeOpenStep] = useState<string | null>(null);
  const [free, setFree] = useState<FreeLine | null>(null);
  const [freeKey, setFreeKey] = useState(0);
  const [freeDraft, setFreeDraft] = useState<{ step: "base" | "followUp"; text: string }>({ step: "base", text: "" });
  const fl = !choice && free?.step === stepNow ? free : null;
  const liveDraft = !choice && !fl && freeOpenStep === stepNow && freeDraft.step === stepNow ? freeDraft.text.trim() : "";
  // 보기를 고르는 동안(직접 쓰는 중이나 직접 쓴 말의 반응이 나온 뒤는 빼고)에만 무대에 뜻 보기를 둔다
  const asking = !choice && !fl && !liveDraft && !wrapped && !leading && phase !== "transition" && heroAsk === "off";
  // 내 말이 어떻게 들렸는지 기다리는 동안 칩튠을 깐다. 결과가 오면 끊긴다
  const freePending = fl?.outcome === "pending";
  // 주인공의 받는 표정: 상대가 반응하고 한 박자 뒤 오해의 크기만큼 받는다. 통했으면 기쁨, 어색하거나 작은 오해면 가벼운 민망,
  // 상대가 크게 놀라는 큰 오해(반응 컷신이 나오는 말)면 크게 당황한다. 다음 말로 넘어가면 무표정으로 돌아간다
  const heroFeelVerdict = !endingOn && !beat && !wrapped ? (fl?.outcome === "reacted" ? fl.verdict : partnerReacts ? stageChoice?.verdict : undefined) : undefined;
  const heroFeelKey = fl ? 5000 + freeKey : stageKey;
  const [heroFeltKey, setHeroFeltKey] = useState<number | null>(null);
  useEffect(() => {
    if (!heroFeelVerdict) return;
    const t = window.setTimeout(() => setHeroFeltKey(heroFeelKey), HERO_FEEL_AFTER);
    return () => clearTimeout(t);
  }, [heroFeelKey, heroFeelVerdict]);
  const bigBlunder = !fl && Boolean(stageChoice && stageChoice.stakes === "big" && IMPACT.has(stageChoice.expression));
  const meReaction: Expression | null =
    heroFeelVerdict && heroFeltKey === heroFeelKey ? (heroFeelVerdict === "good" ? "happy" : bigBlunder ? "shocked" : "awkward") : null;
  useEffect(() => (freePending ? sfx.thinking() : undefined), [freePending]);

  // 반응 컷신: 큰 오해가 터지는 말에 상대가 반응하는 순간, 배경을 걷고 상대만 가슴샷으로 집중선 위에 보여 준다.
  // 결과의 웃음(상대 표정·겉말·속마음)이 화면의 주인공이 되게 한다. 속마음이 뜨고 조금 읽은 뒤(겉말이 없으면 반응 뒤 2.2초) 무대로 돌아온다. 무대를 누르면 바로 돌아온다.
  // 이미 들어 본 말을 다시 누를 때, 차분한 화면, 엔딩·대사·전환 중에는 하지 않는다
  const [cutOutKey, setCutOutKey] = useState<number | null>(null);
  // 모든 반응에 띄우면 고를 때마다 팡파르처럼 과했다(12/04). 예전 얼굴 컷인과 같은 기준, 정말 큰 오해가 터지는 말에만 띄우고 그 컷인을 대신한다
  const closeUpOn = REACTION_SHOT && partnerReacts && shocked;
  const thoughtUp = !hasSays || thoughtKey === stageKey;
  useEffect(() => {
    if (!closeUpOn || !thoughtUp) return;
    const t = window.setTimeout(() => setCutOutKey(stageKey), hasSays ? CLOSE_UP_HOLD : CLOSE_UP_SOLO);
    return () => clearTimeout(t);
  }, [closeUpOn, thoughtUp, stageKey, hasSays]);
  const closeUp = closeUpOn && cutOutKey !== stageKey;
  // 컷신이 끝나면 다른 말들을 무대 아래쪽에 "다시 감기" 버튼으로 띄운다. 눈이 머무는 무대에서 바로 다른 말로 다시 재생해 본다
  // 반응이 끝난 뒤(클로즈업을 했으면 무대로 돌아온 뒤)에 띄운다. 상대가 반응하기 전에 뜨면 결과보다 비교가 먼저 보였다
  const reactionDone = partnerReacts && (!closeUpOn || cutOutKey === stageKey);
  const replayOn = settled && Boolean(choice) && reactionDone && !wrapped && !leading && phase !== "transition" && heroAsk === "off";
  // 처음 온 사람의 첫 질문은 보기를 먼저 둔다(계속할지 정하는 순간에 타자부터 요구하지 않는다). 한 번 답해 본 뒤로는 직접 말하는 칸을 보기보다 앞에 둔다
  const answered = useSyncExternalStore(onAnswered, hasAnswered, () => false);
  const freeFirst = answered || cleared.length > 0;
  const openFree = () => {
    if (freeOpenStep === stepNow) return;
    setFreeOpenStep(stepNow);
    send({ type: "free_line_opened", step: stepNow });
  };
  const trying = choosing && !choice ? situation.choices.find((c) => c.id === tryId) : undefined;
  const { ref: stageSize, scale: bubbleScale } = useBubbleScale<HTMLDivElement>();
  useEffect(() => {
    if (!choosing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof Element && e.target.closest("input, textarea, select, dialog")) return;
      if (!preview && !korean && !freeFirst && Number(e.key) === shown.length + 1) {
        e.preventDefault();
        return openFree();
      }
      const c = shown[Number(e.key) - 1];
      if (!c) return;
      e.preventDefault();
      play(c, true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // 비교를 다 본 뒤에 완료 화면으로 넘어가며 팡파르를 울린다. 처음 한 번만 울린다
  const fanfared = useRef(false);
  const wrapUp = () => {
    if (!fanfared.current) {
      sfx.clear();
      // 다음 장면이 있으면 하단 다음 버튼이 뜬다. 예고 실험에서 버튼까지 닿은 사람(분모)을 이 표시로 센다
      send({ type: "wrap_viewed", choiceId: next ? "next" : "last" });
    }
    if (!fanfared.current && firstScene && !preview && !heroAsked() && !korean) setHeroAsk("wait");
    fanfared.current = true;
    setWrapped(true);
  };

  // 새 아이템을 써 보면 주인공이 손뼉을 친다
  const celebrate = wrapShown && granted.some((i) => i.kind === "wear" && look.isWorn(i.id));
  // 새로 얻은 물건을 계속 쓰거나 둔 채로 다음 장면에 가는지 지표로 남긴다
  const keptNew = granted.filter((i) => (i.kind === "wear" ? look.isWorn(i.id) : look.placed.includes(i.id)));
  // 펀치라인이 나오기 전에 다음 장면을 누르면 첫 탭은 엔딩을 바로 보여 주고, 다음 탭에 넘어간다
  const holdForEnding = (e: React.MouseEvent) => {
    if (!wrapped || !ending || endingStep === "punch") return false;
    e.preventDefault();
    punch();
    return true;
  };
  const goNext = (e: React.MouseEvent) => {
    if (holdForEnding(e)) return;
    // 예고 실험: 하단 버튼에서 눌렀는지, 그때 예고가 보였는지 남긴다. 정리 화면의 다음 장면 카드 클릭(card)과 나눠 센다
    send({ type: "next_clicked", choiceId: teaser ? "button_teaser" : "button_plain" });
    keptNew.forEach((i) => send({ type: "reward_equipped", choiceId: i.id }));
  };

  const burst = stageChoice && !endingOn ? BURSTS[stageChoice.expression] : null;
  const stepPicks = stats?.[later ? "followUp" : "base"];
  // 친구의 답은 첫 질문에만 있다
  const friendOn = friendId !== null && !later;
  const isFriend = (c: Choice) => friendOn && c.id === friendId;
  const shareOf = (c: Choice) => (stepPicks && stepPicks.total >= MIN_PICKS ? Math.round(((stepPicks.picks[c.id] ?? 0) / stepPicks.total) * 100) : undefined);
  // 통하는 말을 처음에 골랐고 다른 말은 아직 안 해 본 상태. 웃긴 반응은 틀린 말 쪽에 있는데, 맞힌 사람은 다른 보기를 거의 눌러 보지 않고 끝낸다
  // (2026-11-27 첫 장면 기준 평균 0.7번, 틀린 말을 고른 사람은 2.1번). 그 질문에서 가장 많이 고른 틀린 말 하나를 Mochi가 집어서 묻는다.
  // 고른 비율이 아직 안 모였으면 목록에서 가장 앞에 있는 틀린 말을 집는다
  const tease =
    settled && choice?.verdict === "good" && heardIds.length <= 1 && !fl && !preview
      ? (shown.filter((c) => c.verdict !== "good" && !c.id.startsWith(OWN_PREFIX)).sort((x, y) => (shareOf(y) ?? -1) - (shareOf(x) ?? -1))[0] ?? null)
      : null;

  const continueScene = () => {
    const good = scene.base.choices.find((c) => c.verdict === "good");
    setRecover(timeCue && good && choice?.verdict !== "good" ? { who: "me", line: good.line, roman: good.roman, meaning: t.recover(good.meaning) } : null);
    sfx.whoosh();
    f.startTransition();
  };

  const mobileContext = (
    <p className={`text-note leading-normal text-fg-muted md:hidden ${choice ? "mt-6" : ""}`}>
      <NowLast text={situation.context} />
    </p>
  );

  // 직접 말하는 칸. 한 번 답해 본 사람에게는 보기보다 앞에, 처음 온 사람의 첫 질문에서는 보기 뒤에 둔다
  const freeSlot =
    !choice && !preview && !korean ? (
                      <li className="animate-rise" style={{ animationDelay: `${freeFirst ? 40 : 40 + shown.length * 40}ms` }}>
                        <FreeLineSlot
                          n={shown.length + 1}
                          lead={freeFirst}
                          open={freeFirst || freeOpenStep === stepNow}
                          onOpen={openFree}
                          sceneId={scene.id}
                          sceneVersion={scene.version}
                          step={stepNow}
                          free={fl}
                          numberOf={(id) => {
                            // 보기가 넷 이상이면 첫 답 전에는 앞 셋만 보인다. 안 보이는 보기에 붙어도 그 보기를 고르게 하고 번호는 0으로 둔다
                            const c = situation.choices.find((x) => x.id === id);
                            return c ? { n: shown.findIndex((x) => x.id === id) + 1, line: c.line } : null;
                          }}
                          onSay={(line) => (setFreeDraft({ step: stepNow, text: "" }), setFree({ step: stepNow, line, outcome: "pending" }), setFreeKey((k) => k + 1))}
                          onResult={(r, line) => {
                            setFreeKey((k) => k + 1);
                            // 판정까지 받은 말은 보기 하나로 더해 바로 고른다. 도장·이펙트·비교·다음으로 넘어가기가 다른 보기와 같다
                            if (r.outcome === "reacted") {
                              f.addOwn(ownChoice(line, r, situation.choices, freeKey));
                              setFree(null);
                              return;
                            }
                            // 보기와 같은 표현이면 그 보기로 보내지 않고, 내가 한 말 그대로 두고 그 보기의 반응·판정·해설을 잇는다
                            const same = r.outcome === "matched" ? situation.choices.find((x) => x.id === r.choiceId) : undefined;
                            if (same) {
                              send({ type: "free_line_pick", step: stepNow, choiceId: same.id });
                              f.addOwn(matchedOwn(line, same, freeKey));
                              setFree(null);
                              return;
                            }
                            setFree((x) => (x ? { ...x, ...r } : x));
                          }}
                          onReset={() => (setFreeDraft({ step: stepNow, text: "" }), setFree(null))}
                          onDraftChange={(text) => setFreeDraft({ step: stepNow, text })}
                        />
                      </li>
                    ) : null;

  return (
    <div className="flex min-h-dvh justify-center overflow-x-clip bg-page break-keep [overflow-wrap:anywhere] text-fg">
      {/* 태블릿에서도 무대와 문제를 나란히 둔다. 오른쪽에 고정 폭을 주면 768px에서 무대가 184px까지 줄어든다 */}
      {/* 다음 장면으로 넘어오면 화면이 뚝 바뀌지 않고 아래에서 살짝 올라온다(쇼츠의 다음 영상처럼) */}
      <main style={STAGE_VARS} className="relative flex h-dvh animate-rise w-full max-w-[480px] flex-col bg-page md:grid md:max-w-[1360px] md:grid-cols-2 min-[64rem]:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] md:grid-rows-[auto_minmax(0,1fr)] md:gap-x-10 md:px-5 min-[64rem]:gap-x-16 min-[64rem]:px-8 lg:gap-x-20 lg:px-10">
        {/* 머리줄과 무대는 한 색으로 이어지고, 문제와 해설은 종이 바탕에서 읽는다 */}
        <div className="shrink-0 md:contents">
        <header className="relative isolate flex h-14 shrink-0 items-center gap-2 bg-ink px-4 font-label text-ui text-fg md:col-span-2 md:h-16 md:bg-transparent md:px-0 md:before:absolute md:before:inset-y-0 md:before:left-1/2 md:before:-z-10 md:before:w-screen md:before:-translate-x-1/2 md:before:bg-ink">
          {/* 다른 화면 머리줄과 같은 마크+글자 로고. 누르면 홈으로 간다(LogoLink) */}
          {preview ? (
            <Link href={`/admin/scenes/${scene.id}`} className="-ml-2 flex h-11 shrink-0 items-center gap-1.5 px-2">
              <span className="logo">검수</span>
            </Link>
          ) : (
            <LogoLink href={homePath(learn)} className="-ml-2 flex h-11 shrink-0 items-center gap-1.5 px-2">
              <span aria-hidden className="block h-7 w-[26px] [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: logoSvg() }} />
              {/* 폰에서는 글자 로고를 빼고 마크만 둔다. 뜻 보기 버튼까지 서면 장면 제목이 "유튜브 …"로 잘려 무슨 장면인지 안 보였다 */}
              <span aria-hidden className="block h-[22px] w-[89px] max-md:hidden [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: wordmarkSvg() }} />
            </LogoLink>
          )}
          <h1 className="min-w-0 truncate font-bold text-fg md:sr-only">{scene.title}</h1>
          {/* 개발자 팩은 몇 화인지 대신 PR이 지금 어느 단계인지 보여 준다 */}
          {packStep !== undefined && <PrStatus step={packStep} />}
          {/* 끝이 어디인지 처음부터 보이게, 세 장면 중 몇 번째인지 둔다 */}
          {runOn && <RunChip at={runFresh ? 1 : runPosition(run, scene.id)} />}
          {/* 뜻은 소리와 나란히 머리줄 오른쪽에 스위치로 둔다. 대사가 넘어가도 자리가 그대로라 쫓기지 않고, 한 번 켜면 이 장면 동안 계속 켜져 있다.
              글자 버튼에 색만 채우면 켜진 건지 꺼진 건지 따로 읽어야 해서, 손잡이 위치와 색으로 한눈에 보이는 스위치를 쓴다(내 정보의 스위치와 같은 모양). 이름은 동작이 아니라 켜고 끄는 대상이다 */}
          <div className="ml-auto flex shrink-0 items-center">
            {/* 고른 뒤에도 둔다. 결과 카드의 보기 아래 뜻을 이 스위치가 열고 닫는데, 고르면 스위치가 사라져 켜고 끌 수가 없었다 */}
            {!wrapped && phase !== "transition" && (
              <button type="button" role="switch" aria-checked={meaningOn} onClick={() => (korean ? toggleKoreanAids() : setShowMeaning((v) => !v))} className="flex min-h-11 items-center gap-1.5 px-2 font-label text-ui text-fg">
                {t.meaningSwitch}
                <SwitchTrack on={meaningOn} knob="white" />
              </button>
            )}
            <SoundToggle />
          </div>
        </header>

        {/* 화면이 넓으면 제목, 무대, 상황 설명을 한 컷으로 묶는다. 짧은 창에서는 무대 폭도 같이 줄여 인물이 잘리지 않게 한다. */}
        <div className="relative isolate md:flex md:min-h-0 md:flex-col md:items-center md:justify-center md:[&>*]:max-w-[max(18rem,calc((100dvh-16rem)*1.4))] md:before:absolute md:before:inset-y-0 md:before:-right-5 md:before:-z-10 md:before:w-screen md:before:bg-ink min-[64rem]:before:-right-8 lg:before:-right-10">
          <div className="mb-3 hidden w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-ink text-fg md:flex">
            <span aria-hidden className="font-poster text-display-sm leading-tight lg:text-display">{scene.title}</span>
            <span className="flex items-center gap-1.5 text-ui text-fg-muted"><MapPin />{scene.place}</span>
          </div>
        <div ref={stageBox} onClick={leading ? nextBeat : choice && !wrapped && (!partnerReacts || speaking) ? skipReaction : closeUp ? () => setCutOutKey(stageKey) : undefined} className="w-full shrink-0 bg-ink">
          <Panel>
            {/* 모바일 무대는 세로로 길게 둔다. 카메라 배율은 무대 너비로 정해져서 인물 크기는 그대로고 방이 위아래로 더 보인다.
                무대 아래쪽 바닥은 아래 글 칸이 덮으며 올라온다(STAGE_TUCK). 데스크톱은 4:3 그대로다 */}
            <div ref={stageSize} style={{ "--stage-px": bubbleScale, "--stage-line": `${bubbleScale}px` } as React.CSSProperties} className="relative h-[var(--stage-h)] w-full overflow-hidden md:aspect-square md:h-auto md:max-h-[max(12rem,calc(100dvh-16rem))] min-[64rem]:aspect-[4/3]">
              <Stage
                spec={spec}
                reduced={reduced}
                bubbleScale={bubbleScale}
                state={maskForAsk({
                  meMotion: heroAsk === "ask" && heroPop ? "bounce" : prizeOn ? "bounce" : celebrate ? "clap" : beat?.who === "me" && beat.motion ? beat.motion : (stageChoice?.meMotion ?? stageSituation.meIdle?.motion),
                  meKey: heroAsk === "ask" ? 7000 + heroPop : prizeOn ? stageKey + 1000 : fl ? 5000 + freeKey : stageKey,
                  // 방에 둘 물건과 상자는 선물 상자를 들고 받는다
                  meProp: prizeOn && !tryOn ? "gift" : (heldMe ?? stageChoice?.meProp ?? stageSituation.meIdle?.prop),
                  meNote: prizeOn ? <PrizeNote item={prize} /> : undefined,
                  meNoteKey: prize?.id,
                  partnerProp: heldPartner ?? stageChoice?.partnerProp ?? stageSituation.partnerIdle.prop,
                  upload: uploadScene ? (uploading ? (speaking ? "sending" : "sent") : "waiting") : undefined,
                  partnerMotion: listening ? "idle" : uploadScene && stageChoice?.id === "cheer-up" ? "shrug" : beat
                    ? beat.who === "partner" && beat.motion
                      ? beat.motion
                      : stageSituation.partnerIdle.motion
                    : endingOn
                      ? partnerEnds && endingStep === "punch"
                        ? (ending.motion ?? "idle")
                        : "idle"
                      : liveDraft
                        ? "lean"
                        : (stageChoice?.motion ?? stageSituation.partnerIdle.motion),
                  partnerKey: listening ? -stageKey - 1 : fl ? 5000 + freeKey : stageKey,
                  talkKey: fl ? 5000 + freeKey : stageKey,
                  // "직접 입력하기"로 말했으면 무대에서 내가 그 말을 하고, 상대가 상상한 반응(표정·속마음)으로 받는다
                  reaction: listening ? "neutral" : endingOn ? null : fl?.outcome === "reacted" ? (fl.expression ?? null) : (stageChoice?.expression ?? null),
                  meLine: beat ? (beat.who === "me" && beat.line !== "……" ? beat.line : undefined) : endingOn ? undefined : (fl?.line ?? stageChoice?.line),
                  partnerLine: beat
                    ? beat.who === "partner" && beat.line !== "……"
                      ? beat.line
                      : undefined
                    : endingOn
                      ? partnerEnds
                        ? endingStep === "beat"
                          ? "……"
                          : ending.line
                        : undefined
                      : // 이음 대사가 있는 장면은 전환 중에 다음 질문을 미리 띄우지 않는다. 첫 대사 전 무대만 보이는 동안에도 질문을 띄우지 않는다
                        (phase === "transition" && scene.followUp.lead?.length) || leading
                        ? undefined
                        : stageSituation.partnerLine,
                  partnerSpeaks: speaking && !pausing ? stageChoice?.says : undefined,
                  partnerSays: fl?.outcome === "reacted" ? fl.thought : partnerReacts && !speaking ? stageChoice?.reaction : undefined,
                  meTurn: phase !== "transition" && !choice && !leading && !fl,
                  meThink: spoken(stageSituation.intent),
                  meTry: liveDraft || trying?.line,
                  cutIn: cutIn && !REACTION_SHOT,
                  closeUp: closeUp && stageChoice ? { line: stageChoice.line, name: scene.partnerName || t.partner, mood: stageChoice.expression === "angry" ? "angry" : stageChoice.verdict } : undefined,
                  // 머무는 반응: 슬픔·졸림은 늘, 민망은 큰 오해일 때 그늘선을 내리고, 슬픔·졸림은 무대를 살짝 어둡게 한다
                  gloom: partnerReacts && !endingOn && !beat && !wrapped && !reduced && Boolean(stageChoice && (SAD.has(stageChoice.expression) || (stageChoice.expression === "awkward" && stageChoice.stakes === "big"))),
                  dim: partnerReacts && !endingOn && !beat && !wrapped && !reduced && Boolean(stageChoice && SAD.has(stageChoice.expression)),
                  reacting: (partnerReacts || fl?.outcome === "reacted") && !endingOn && !beat && !wrapped,
                  meReaction: heroAsk === "ask" && heroPop ? "happy" : meReaction,
                })}
                onPick={heroAsk === "ask" ? pickHero : undefined}
              />
              {beat?.who === "mochi" && <MochiCameo step="punch" line={beat.line} className={MOCHI_TUCK_LIFT} />}
              {beat && <BeatDots total={lead.length} at={leadIdx} />}
              {/* 대사가 저절로 넘어가기까지 남은 시간. 데스크톱은 무대 아래 테두리를 따라 채운다(모바일은 하단 버튼 위) */}
              {beat && !reduced && !autoPaused && (
                <span
                  key={`stage-fill-${step}-${leadIdx}`}
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 bottom-0 hidden h-1 origin-left bg-pink md:block"
                  style={{ animation: `fill ${beatTime}ms linear both` }}
                />
              )}
              {/* 대화 기록을 아래에 따로 쌓지 않고, 번역은 무대 위 자막으로 얹는다. 상황 묘사("……")는 번역이 아니라서 늘 보인다 */}
              {beat && (subtitlesOn || beat.line === "……") && beat.who !== "mochi" && <Subtitle key={`sub-${leadIdx}`} text={beat.meaning} narration={beat.line === "……"} className={STAGE_TUCK_LIFT} />}
              {/* 고르는 동안 뜻 보기를 켜 두면, 상대가 방금 한 말의 번역도 같은 자막 자리에 둔다(도입 대사에 그 말이 있을 때) */}
              {asking && askMeaning && subtitlesOn && <Subtitle text={askMeaning} className={STAGE_TUCK_LIFT} />}
              {/* 두 번째 말부터는 무대가 가볍게 한 번 뒤로 감긴 뒤 다른 말로 다시 재생된다 */}
              {seenIds.length > 1 && !keyPick && !wrapped && !reduced && phase !== "transition" && (
                <div key={`rewind-${f.reactionKey}`} aria-hidden className="pointer-events-none absolute inset-0 grid animate-rewind place-items-center bg-ink/25">
                  <svg width="48" height="24" viewBox="0 0 16 8" shapeRendering="crispEdges" className="fill-white">
                    <path d="M7 0h1v8H7V7H6V6H5V5H4V3h1V2h1V1h1zM15 0h1v8h-1V7h-1V6h-1V5h-1V3h1V2h1V1h1z" />
                  </svg>
                </div>
              )}
              {/* 다른 말로 다시 재생: 컷신이 끝나면 무대 아래쪽에 남은 말들을 띄운다. 누르면 무대가 한 번 뒤로 감긴 뒤 그 말로 다시 재생된다.
                  들어 본 말에는 판정 색 칸을 붙인다. 무대를 누르면 반응을 건너뛰는 손길과 섞이지 않게 여기서 멈춘다 */}
              {STAGE_REPLAY && replayOn && choice && (
                <div role="group" aria-label="다른 말로 다시 해 보기" onClick={(e) => e.stopPropagation()} className={`absolute inset-x-0 bottom-3 z-10 animate-fade ${STAGE_TUCK_LIFT}`}>
                  <div className="flex items-center gap-1.5 overflow-x-auto px-2 pb-0.5 [scrollbar-width:none]">
                    <span className="shrink-0 bg-ink px-2 py-1.5 font-label text-meta leading-none text-fg">다른 말이었다면</span>
                    {shown
                      .filter((c) => c.id !== choice.id)
                      .map((c) => {
                        const seen = heardIds.includes(c.id);
                        return (
                          <button
                            key={`replay-${c.id}`}
                            type="button"
                            onClick={() => play(c)}
                            aria-label={`「${c.line}」로 다시 해 보기${seen ? `, ${heardAs(c)}` : ""}`}
                            className="flex min-h-11 max-w-[13rem] shrink-0 items-center gap-2 border-2 border-ink bg-card-raised px-2.5 py-1 text-left text-ink"
                          >
                            <svg aria-hidden width="14" height="7" viewBox="0 0 16 8" shapeRendering="crispEdges" className="shrink-0 fill-current">
                              <path d="M7 0h1v8H7V7H6V6H5V5H4V3h1V2h1V1h1zM15 0h1v8h-1V7h-1V6h-1V5h-1V3h1V2h1V1h1z" />
                            </svg>
                            {/* 색 칸만으로는 처음 보는 사람이 뜻을 몰랐다. 들어 본 말은 어떻게 들렸는지를 글로, 안 해 본 말은 안 해 봤다고 적는다 */}
                            <span className="min-w-0">
                              <span className="block truncate font-line text-ui leading-tight">{c.line}</span>
                              <span className="block truncate text-meta leading-tight text-ink-subtle">{seen ? heardAs(c) : "아직 안 해 봄"}</span>
                            </span>
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}
              {endingOn && ending.who === "mochi" && heroAsk !== "ask" && <MochiCameo step={endingStep} line={ending.line} className={MOCHI_TUCK_LIFT} />}
              {heroAsk === "ask" && <HeroAsk />}
              {/* 펀치라인은 장면의 웃음이라 뜻 보기와 상관없이 늘 자막을 붙인다. 못 알아들으면 끝맛이 사라진다 */}
              {endingOn && endingStep === "punch" && heroAsk !== "ask" && <Subtitle text={ending.meaning} className={STAGE_TUCK_LIFT} />}
              {later && !endingOn && !beat && (
                <p className="pointer-events-none absolute right-2 top-2 animate-fade bg-ink px-2 py-1 font-label text-meta leading-none text-fg">
                  {timeCue ?? (
                    <>
                      <span className="font-bold">{t.whatIf}</span> {scene.followUp.to}
                    </>
                  )}
                </p>
              )}
              {phase === "transition" && !reduced && <div className="pointer-events-none absolute inset-0 animate-wipe bg-ink" />}
              {burst && !reduced && phase !== "transition" && (
                <span
                  key={`burst-${stageKey}`}
                  aria-hidden
                  className={`pointer-events-none absolute right-[7%] top-[9%] animate-burst font-poster text-display-sm leading-none text-outline-white ${burst.bad ? "text-rust" : "text-ink-fixed"}`}
                  style={{ zoom: "var(--stage-px, 1)" }}
                >
                  {burst.text}
                </span>
              )}
              {stageChoice?.imagine && !wrapped && phase !== "transition" && (
                <ImagineBubble key={`imagine-${stageKey}`} icon={stageChoice.imagine.icon} caption={stageChoice.imagine.caption} reduced={reduced} />
              )}
            </div>
          </Panel>
        </div>
          <div className="mt-4 hidden min-h-16 w-full items-center gap-3 bg-ink text-fg md:flex">
            {heroAsk !== "ask" && (
              // 상대 얼굴은 바로 위 무대에 크게 있으니 이름과 상황만 둔다
              <div>
                <p className="mb-1 font-label text-ui text-fg">{scene.partnerName} · {scene.relation}</p>
                <p className="text-body leading-snug text-fg-muted"><NowLast text={stageSituation.context} /></p>
              </div>
            )}
          </div>
        </div>
        </div>

        {/* 답하기 전에는 질문과 보기를 무대 가운데에 맞춘다. 긴 결과와 다음 버튼은 각각 위, 아래에 고정한다. */}
        <div className="contents md:col-start-2 md:row-start-2 md:flex md:min-h-0 md:flex-col">
        {/* 데스크톱에서는 오른쪽 패널만 따로 스크롤된다. 위아래 끝을 흐리게 해서 더 있다는 걸 보여 주고, 스크롤바 자리를 미리 비워 글이 옆으로 밀리지 않게 한다 */}
        <section
          ref={scroller}
          onClick={leading ? nextBeat : undefined}
          className={`scroll-area relative z-10 min-h-0 flex-1 overflow-y-auto overflow-x-hidden border-t-2 border-fg bg-page px-4 pb-8 pt-3 [mask-image:linear-gradient(to_bottom,#000_calc(100%-24px),transparent)] md:flex-initial md:border-t-0 md:bg-transparent md:px-2 md:pt-6 ${!choice && !wrapped && phase !== "transition" ? "md:my-auto" : ""} md:[mask-image:linear-gradient(to_bottom,#000_calc(100%-32px),transparent)] ${STAGE_TUCK}`}
        >
          {phase === "transition" && timeCue ? (
            <p key="time" className="animate-rise pt-6 text-center font-poster text-display-sm text-fg">
              {timeCue}…
            </p>
          ) : phase === "transition" ? (
            <Panel key="transition" className="animate-rise">
              <div className="p-5">
                <p className="font-label text-ui text-rust">{t.whatIf}…</p>
                <p className="mt-1.5 text-say font-semibold leading-snug">{scene.followUp.prompt.replace(/^잠깐,\s*/, "")}</p>
                <p className="mt-3 text-note text-ink-subtle">
                  <s className="decoration-rust decoration-2">{scene.followUp.from}</s> → <span className="text-ink">{scene.followUp.to}</span>
                </p>
              </div>
            </Panel>
          ) : wrapped && heroAsk === "ask" ? (
            <div key="hero" className="animate-rise">
              <HeroLookPicker avatar={look.avatar} member={account.status === "member"} idPrefix="first-hero" onChange={() => setHeroPop((n) => n + 1)} />
              <p className="mt-3 text-meta text-fg-subtle">아지트에서 언제든 바꿀 수 있어</p>
            </div>
          ) : wrapped && heroAsk === "wait" ? null : wrapped ? (
            <WrapUp
              key="wrap"
              scene={scene}
              share={() => share("wrap")}
              shareState={shareState}
              replying={replying}
              onPushShown={() => send({ type: "push_offer_shown" })}
              onPushSubscribed={(hour) => send({ type: "push_subscribed", choiceId: String(hour) })}
              onBack={() => {
                setWrapped(false);
                setEndingStep("off");
              }}
              granted={granted}
              reduced={reduced}
              onRewardShown={(ids) => ids.forEach((id) => send({ type: "reward_shown", choiceId: id }))}
              streak={streakMoment}
              streakAt={streakAt}
              rewardAt={rewardAt}
              pickedIds={pickedIdsAll}
              nextAsk={nextAsk}
              askAt={ending && !reduced && !heroDone ? PUNCH_AT + PUNCH_HOLD : 600}
              onNext={() => send({ type: "next_clicked", choiceId: "card" })}
              runOn={runOn}
              order={order}
              onRunShared={() => send({ type: "share_link_copied", choiceId: "run" })}
            />
          ) : (
            // 고르기 전에는 상황과 질문, 고른 뒤에는 내 말과 결과를 먼저 읽는다.
            <div key={`turn-${phase}`} className={leading ? "min-h-full cursor-pointer" : undefined}>
              {!choice && mobileContext}
              {leading && beat && (
                <div key={leadIdx} className="mt-6 border-t border-line pt-5 md:hidden">
                  <BeatLog beats={[beat]} partnerName={scene.partnerName} translate={subtitlesOn} />
                </div>
              )}
              <div className={leading ? "hidden md:block" : undefined} onClick={leading ? (e) => e.stopPropagation() : undefined}>
                {!choice && (
                  <MochiAsk prompt={!leading && !fl} className="mt-3 md:mt-0">
                    {leading ? t.watchFirst : fl ? (
                      FREE_MOCHI[fl.outcome](fl.choiceId ? shown.findIndex((c) => c.id === fl.choiceId) + 1 : 0)
                    ) : (
                      <>
                        {friendOn && <span className="block text-body">{t.friendQuiz}</span>}
                        <strong className="block font-poster text-display-sm font-normal leading-tight md:text-display lg:text-display-lg max-md:[@media(min-height:48rem)]:text-display">{spoken(situation.intent)}</strong>
                        <span className="mt-0.5 block text-body font-semibold text-fg-muted md:mt-1">{t.askHow}</span>
                      </>
                    )}
                  </MochiAsk>
                )}
                {leading ? (
                  <>
                    {/* 무대 아래에 인물 정보가 있으므로 이 칸에는 지금 하는 말 한 줄과 대화 진행만 남긴다. */}
                    <Panel className="mt-3">
                      <div className="min-h-24 px-4 py-5">
                        {beat && <BeatLog key={leadIdx} beats={[beat]} partnerName={scene.partnerName} translate={subtitlesOn} />}
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t border-line py-1 pl-3.5 pr-2 text-ink">
                        <span role="img" aria-label={t.lineOf(Math.min(leadIdx + 1, lead.length), lead.length)} className="flex items-center gap-1">
                          {lead.map((_, i) => (
                            <span key={i} className={`h-2 w-4 ${i <= leadIdx ? "bg-ink" : "border-2 border-line"}`} />
                          ))}
                        </span>
                        <div className="flex items-center gap-1">
                          <button type="button" onClick={nextBeat} className="flex min-h-11 shrink-0 items-center gap-2 px-1.5 font-label text-ui hover:underline hover:underline-offset-4">
                            {t.nextLine}
                            <kbd className="hidden border-2 border-line px-1 font-label text-meta leading-tight text-ink-subtle md:inline">Space</kbd>
                          </button>
                        </div>
                      </div>
                    </Panel>
                    <BlockButton onClick={skipLead} className="mt-2.5 w-full" faceClassName="py-2.5 text-center font-label text-ui">
                      {t.skipLead}
                    </BlockButton>
                  </>
                ) : (
                  <ul className={`space-y-2.5 ${choice ? "" : "mt-3 md:mt-6"}`}>
                    {freeFirst && freeSlot}
                    {/* 고른 뒤에는 방금 고른 말의 결과 카드를 맨 위에 두고, 나머지 보기는 그 아래에 원래 번호 그대로 둔다. 결과가 위 보기들 아래로 밀려 화면 밖에서 잘렸다 */}
                    {(choice ? [...shown.filter((x) => x.id === choice.id), ...shown.filter((x) => x.id !== choice.id)] : shown).map((c) => {
                      const i = shown.indexOf(c);
                      return (
                      <li
                        key={c.id}
                        data-choice-id={c.id}
                        className={reduced ? undefined : "animate-rise"}
                        // 처음 그릴 때만 올라온다. 고른 뒤에 붙는 나머지 보기도 짧게 차례로 올라온다. 차분한 화면에서는 바로 나타난다
                        style={reduced ? undefined : { animationDelay: `${choice ? (i - core.length) * 50 : 40 + i * 40}ms` }}
                        // 보기가 마우스 밑에서 올라왔을 때 미리 고른 것처럼 보이지 않게, 마우스가 실제로 움직였을 때만 얹는다
                        onPointerMove={(e) => !choice && e.pointerType === "mouse" && tryId !== c.id && setTryId(c.id)}
                        onPointerLeave={() => setTryId((t) => (t === c.id ? null : t))}
                        onFocus={(e) => !choice && e.target.matches(":focus-visible") && setTryId(c.id)}
                        onBlur={() => setTryId((t) => (t === c.id ? null : t))}
                      >
                        {!choice ? (
                          <BlockButton onClick={() => play(c)} className="group w-full text-left" faceClassName={ANSWER_FACE}>
                            <Num n={i + 1} hover />
                            <span className="min-w-0 flex-1">
                              <span className="block font-line text-say leading-snug md:text-display-sm">{c.line}</span>
                              {/* 고르기 전에는 보기의 뜻을 띄우지 않는다. 판단할 문장의 뜻이 곧 답의 힌트라서다. 뜻 스위치는 상대 대사만 연다.
                                  한국어판은 세 보기의 영어 뜻이 모두 하고 싶은 말과 같아서 보기마다 되풀이하지 않는다(Mochi 질문에 한 번 있다).
                                  보기 칸에는 소리를 따라갈 로마자만 붙여, 작은 폰에서도 보기 셋이 한 화면에 들어오게 한다 */}
                              {korean && koreanAids && <LineAids roman={c.roman} />}
                            </span>
                            {preview && (
                              <span className="text-ink-subtle">
                                <TrapChip choice={c} />
                              </span>
                            )}
                          </BlockButton>
                        ) : c.id === choice.id ? (
                          <>
                            <Panel className="blk-strong">
                              <div className="relative overflow-hidden px-3 pt-2.5 md:px-4 md:pb-1 md:pt-4" aria-current="true">
                                {/* 판정 색은 도장이 찍히는 순간 같이 깔린다. 색이 내용보다 먼저 오면 빈 덩어리처럼 보인다 */}
                                {/* 판정 색은 찍히는 순간 한 번 번쩍이고 남지 않는다. 오답 빨강이 옅게 깔리면 누르는 핑크처럼 보였다 */}
                                {cardRevealed && !reduced && (
                                  <span key={`tint-${f.reactionKey}`} aria-hidden className={`pointer-events-none absolute inset-0 animate-tint ${VERDICTS[c.verdict].color}`} />
                                )}
                                <span className="relative block">
                                  <ResultBody choice={c} n={i + 1} mine={c.id === pickedId} active showTrap={preview} showMeaning={meaningOn} revealed verdictKey={f.reactionKey} share={shareOf(c)} meta={false} intent={situation.intent} waiting={!cardRevealed} partnerName={scene.partnerName} reduced={reduced} whyDelay={unresolved && !reduced ? WHY_DELAY : 0} />
                                  {/* 반응이 오기 전에는 고른 말과 점 셋만 둔다. 빈 카드에 '내 선택'·'더 보기'만 먼저 보이면 무엇을 기다리는지 모른다 */}
                                  {cardRevealed && (
                                    <span className="mt-2 block animate-fade border-t border-line md:mt-3">
                                      {/* 더 보기: 상대가 입 밖으로 한 영어와 긴 해설, 고른 비율. 처음 보는 결과에는 도장과 한두 줄 해설만 둔다 */}
                                      {/* 펼칠 때 높이를 짧게 열어, 아래 버튼 줄이 한 번에 툭 밀려 내려가지 않게 한다 */}
                                      <Expand as="span" open={detailOpen}>
                                        <span aria-hidden={!detailOpen} className="block pt-3 text-ui leading-[1.6] text-ink-muted">
                                          {c.says && (
                                            <span className="mb-2 block">
                                              <span className="text-meta text-ink-subtle">{t.partnerSaid}</span>
                                              <span className="font-line text-ink">“{c.says}”</span>
                                            </span>
                                          )}
                                          <BoldQuoted text={c.detail} />
                                          {c.stakes && <span className="mt-2 block"><StakesNote stakes={c.stakes} /></span>}
                                          {(isFriend(c) || (shareOf(c) ?? 0) > 0) && <PickMeta mine={c.id === pickedId} friend={isFriend(c)} share={shareOf(c)} className="mt-2" />}
                                        </span>
                                        {compare && (
                                          <span aria-hidden={!detailOpen} className="mt-3 block border-t border-line pt-3">
                                            <span className="block text-meta text-ink-muted">{t.earlierAnswer}</span>
                                            <span className="mt-1 block font-line text-say leading-snug">{compare.line}</span>
                                            <span className="mt-1 flex items-baseline gap-2 text-ui">
                                              <span className="shrink-0 text-meta text-ink-muted">{t.heard}</span>
                                              {compare.tags[1] ?? compare.tags[0] ?? t.verdicts[compare.verdict].stamp}
                                            </span>
                                          </span>
                                        )}
                                      </Expand>
                                      <span className="flex flex-wrap items-center justify-between gap-x-3">
                                        {/* 결과에는 지금 고른 말의 반응만 남기고, 이전 답은 해설을 펼쳤을 때 글로 비교한다. */}
                                        {c.detail || c.says || compare ? (
                                          <button
                                            type="button"
                                            onClick={() => setDetailKey(detailOpen ? null : f.reactionKey)}
                                            aria-expanded={detailOpen}
                                            className="flex min-h-11 items-center gap-1.5 text-ui font-semibold text-ink hover:underline hover:underline-offset-4"
                                          >
                                            {detailOpen ? t.fold : compare ? t.compare : t.why}
                                            <Caret open={detailOpen} />
                                          </button>
                                        ) : (
                                          <span />
                                        )}
                                        {/* 도장이 찍힌 바로 그 순간이 남에게 보여 주고 싶은 때라, 내 첫 답 카드에 문제 내기를 둔다.
                                            웃긴 사고가 난 오답일 때 보내고 싶은 마음이 가장 크므로 그때만 진한 글자와 공유 표시로 올린다. 정답일 때는 옅게 둔다 */}
                                        {!later && !preview && !korean && c.id === pickedId && (
                                          <button
                                            type="button"
                                            onClick={() => share("card")}
                                            className={`flex min-h-11 animate-fade items-center gap-1.5 hover:underline hover:underline-offset-4 ${c.verdict === "good" ? "text-meta text-ink-muted hover:text-ink" : "font-label text-ui font-semibold text-ink"}`}
                                          >
                                            {shareState === "copied" ? "복사됨" : shareState === "failed" ? "복사 실패" : replying ? "친구에게 답장하기" : "친구에게 문제 내기"}
                                            {c.verdict !== "good" && shareState === "idle" && <ShareIcon />}
                                          </button>
                                        )}
                                      </span>
                                    </span>
                                  )}
                                </span>
                              </div>
                            </Panel>
                            {/* 다시 말하기를 권하는 순간 바로 아래에 다른 보기들이 이어진다. */}
                            <MochiAsk className="mt-6" cheer={reduced ? 0 : heardIds.length} cheerTwice={!reduced && heardIds.length >= situation.choices.length}>
                              {!settled ? (
                                t.waitHow(introOf(situation.intent, learn))
                              ) : friendOn && pickedId === friendId && heardIds.length <= 1 ? (
                                t.sameAsFriend
                              ) : friendOn && friendId && !heardIds.includes(friendId) ? (
                                <>
                                  {t.hearFriend} <span className="tabular-nums text-ink-subtle">{heardIds.length}/{situation.choices.length}</span>
                                </>
                              ) : tease ? (
                                // 긴 대사는 말풍선이 세 줄로 꺾여서 대사 없이 묻는다
                                tease.line.length <= TEASE_MAX ? t.teaseWith(tease.line) : t.teasePlain
                              ) : unresolved ? (
                                // 개수(1/5)는 풀어야 할 양처럼 읽혀서 뺀다. 지금 남은 일은 하나다: 다시 말하기
                                choice?.verdict === "meh" ? t.retryMeh : t.retryBad
                              ) : justResolved ? (
                                t.resolved
                              ) : heardIds.length < situation.choices.length ? (
                                <>
                                  {t.tryOthers} <span className="tabular-nums text-ink-subtle">{heardIds.length}/{situation.choices.length}</span>
                                </>
                              ) : (
                                t.triedAll
                              )}
                            </MochiAsk>
                          </>
                        ) : (
                          <BlockButton onClick={() => play(c)} className="group w-full text-left">
                            <ResultBody choice={c} n={i + 1} mine={c.id === pickedId} active={false} showTrap={preview} showMeaning={meaningOn} revealed={heardIds.includes(c.id)} share={shareOf(c)} friend={isFriend(c)} reduced={reduced} retry={unresolved} />
                          </BlockButton>
                        )}
                      </li>
                      );
                    })}
                    {!freeFirst && freeSlot}
                  </ul>
                )}
              </div>
              {/* 세 말을 다 해 보면 도장을 나란히 모아 준다. 목록이 밀리지 않게 목록 아래에 붙는다 */}
              {choice && heardIds.length >= situation.choices.length && <HeardTrio intent={situation.intent} choices={situation.choices} />}
              {/* 표현 출처는 선택지 카드마다가 아니라 이 상황에 한 번, 목록 아래에 작게 둔다 */}
              {choice && situation.sources && situation.sources.length > 0 && (
                <p className="mt-3 text-meta leading-relaxed text-fg-subtle">{t.sources} {sourcesLine(situation.sources)}</p>
              )}
              {f.done && preview && (
                <div className="blk mt-6 bg-surface px-4 py-3">
                  <p className="font-label text-ui text-fg-subtle">{t.inShort}</p>
                  <p className="mt-0.5 text-note leading-relaxed text-fg">{scene.discovery}</p>
                </div>
              )}
              {choice && mobileContext}
              {/* 짧은 화면에서도 보기가 먼저 보이도록 앞 대화는 목록 아래에서 다시 연다 */}
              {!leading && lead.length > 0 && (
                <LeadRecap beats={lead} partnerName={scene.partnerName} translate={subtitlesOn} />
              )}
            </div>
          )}
        </section>

        {(choice || leading || (phase === "transition" && !timeCue)) && (
          <footer className={`relative shrink-0 border-t border-line bg-page px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 md:col-start-2 md:row-start-3 md:mt-auto md:px-2 md:pb-8 ${leading ? "md:hidden" : ""}`}>
            {/* 대사가 저절로 넘어간다는 걸 알 수 있게 위 테두리를 남은 시간만큼 채운다 */}
            {beat && !reduced && !autoPaused && (
              <span
                key={`fill-${step}-${leadIdx}`}
                aria-hidden
                className="pointer-events-none absolute inset-x-0 -top-[3px] h-[3px] origin-left bg-pink"
                style={{ animation: `fill ${beatTime}ms linear both` }}
              />
            )}
            {leading ? (
              // 모바일 빌드업 하단: 다음 줄(누르면 그때부터 내 속도로)과 바로 고르기
              <div className="flex items-center gap-2">
                <BlockButton onClick={nextBeat} className="flex-1" faceClassName="py-3 text-center text-body font-bold">
                  {t.nextLine}
                </BlockButton>
                <button
                  type="button"
                  onClick={skipLead}
                  className="flex min-h-12 shrink-0 items-center justify-center px-2.5 font-label text-ui text-fg-muted underline underline-offset-4"
                >
                  {t.skipLead}
                </button>
              </div>
            ) : phase === "transition" ? (
              <BlockButton primary onClick={f.enterFollowUp} className="w-full" faceClassName="py-3.5 text-center">
                {t.whatNow}
              </BlockButton>
            ) : f.done && preview ? (
              <BlockLink href={`/admin/scenes/${scene.id}`}>편집 화면으로</BlockLink>
            ) : f.done && !wrapped ? (
              <BlockButton primary onClick={wrapUp} className="w-full" faceClassName="py-3.5 text-center">
                {t.seenIt}
              </BlockButton>
            ) : heroAsk === "wait" ? (
              <BlockButton primary onClick={() => (ending && endingStep !== "punch" ? punch() : openHero())} className="w-full" faceClassName="py-3.5 text-center">
                {t.next}
              </BlockButton>
            ) : heroAsk === "ask" ? (
              <BlockButton primary onClick={finishHero} className="w-full" faceClassName="py-3.5 text-center">
                이게 나야!
              </BlockButton>
            ) : f.done ? (
              next ? (
                <BlockLink href={scenePath(next.number, learn)} entry="next" primary reading onClick={goNext}>
                  {teaser ?? t.nextScene}
                </BlockLink>
              ) : (
                <BlockLink href={homePath(learn)} primary onClick={holdForEnding}>
                  {t.playedAll}
                </BlockLink>
              )
            ) : unresolved ? (
              <div className="flex items-center gap-3">
                <BlockButton onClick={showAlternatives} className="min-w-0 flex-1 md:hidden" faceClassName="py-3 text-center text-body font-bold">
                  {t.chooseAnother}
                </BlockButton>
                <button type="button" onClick={continueScene} className="min-h-11 max-w-[45%] px-2 font-label text-ui text-fg-muted underline underline-offset-4 md:ml-auto">
                  {t.letItGo}
                </button>
              </div>
            ) : (
              <BlockButton primary onClick={continueScene} className="w-full" faceClassName="py-3.5 text-center">
                {timeCue ? t.okNext : t.whatIfChanged}
              </BlockButton>
            )}
          </footer>
        )}
        </div>
      </main>
    </div>
  );
}
