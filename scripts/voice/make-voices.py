#!/usr/bin/env python3
# 장면 영어 대사 음성을 두 층으로 만든다.
#  1) 원본: 대사 한 줄 = mp3 하나(~/.cache/nuanci-voice/masters, git 밖). "말한 사람|문장" 해시로 이름을 짓고, 목소리·모델·설정이
#     바뀌었거나 없는 줄만 ElevenLabs를 부른다. 원본이 진짜 소스라 TTS 비용은 바뀐 줄에만 든다.
#  2) 배포: 장면 단계(base·followUp)마다 대사를 한 파일로 이어 붙인 묶음(Opus webm + 옛 Safari용 AAC m4a)과 줄별 위치표
#     (frontend/public/voice/<장면id>.json, git 밖). 묶음 파일 이름에 입력(원본 내용·순서·음량·간격·인코더)과 실제 결과 바이트의 해시를 넣어
#     1년 캐시해도 고치면 새 주소가 되고, 그대로면 다시 돌려도 같은 주소·같은 파일을 쓴다(인코딩 0회). 무엇으로 만들었는지는 ~/.cache/nuanci-voice/bundles 에 둔다.
#     --upload 를 붙이면 S3(VOICE_BUCKET, 기본 nuanci-voice-190936935569)에 올린다. 운영은 CloudFront로 거기서 읽는다(NEXT_PUBLIC_VOICE_BASE).
#     위치표(.json)는 이름이 그대로라 5분 캐시, 묶음은 1년 캐시. 옛 묶음은 지우지 않는다(이미 받아 간 위치표가 가리킬 수 있다)
# 사용: python3 scripts/voice/make-voices.py 장면수 [--provider=gemini] [--upload]   (로컬 프런트 :3000 의 /api/scenes 를 읽는다. 키: .env.local ELEVENLABS_API_KEY, .env.production NUANCI_GEMINI_API_KEY)
import base64, functools, hashlib, json, os, re, subprocess, sys, tempfile, time, urllib.error, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CACHE = Path.home() / ".cache/nuanci-voice"
MASTERS = CACHE / "masters"
PUBLIC = ROOT / "frontend/public/voice"
API = "http://localhost:3000/api"
MODEL = "eleven_v3"
SETTINGS = {"stability": 0.3}
# 캐릭터별 목소리는 cast.json. elevenlabs가 1순위이고, 결제·한도·키 문제로 막히면 gemini로 만든다(--provider gemini로 강제할 수도 있다)
CAST_PATH = Path(__file__).parent / "cast.json"
CAST = json.loads(CAST_PATH.read_text()) if CAST_PATH.exists() else {}
# Gemini TTS는 모델마다 하루 요청 한도(Tier 1에서 100회)가 따로 있다. 하루 한도에 걸리면 다음 모델로 넘어간다
GEMINI_TTS_MODELS = ["gemini-3.8-flash-tts", "gemini-3.1-flash-tts-preview", "gemini-2.5-flash-preview-tts", "gemini-3.8-flash-lite-tts", "gemini-2.5-pro-preview-tts"]
gemini_model = 0
FORCED = next((a.split("=", 1)[1] for a in sys.argv if a.startswith("--provider=")), None)
eleven_down = FORCED == "gemini"


def cast_of(speaker: str) -> dict:
    if not CAST:
        raise SystemExit(f"{CAST_PATH} 없음. cast.example.json 을 보고 만든다")
    return CAST.get(speaker) or CAST["default"]


# 상대 표정 → 겉말 연기 태그. 속마음과 달리 겉으로 무엇을 말하는지가 웃음이라 표정 그대로 연기시킨다
TAG = {"shocked": "shocked", "puzzled": "confused", "dizzy": "dazed", "awkward": "awkward", "happy": "happy", "delighted": "excited",
       "love": "touched", "angry": "annoyed", "crying": "sad", "sleepy": "sleepy", "stuffed": "full"}
# 앞뒤 무음은 다듬고, 끝은 0.12초에 걸쳐 줄이고, 앞에 0.05초 숨 쉴 틈을 둔다. 툭 시작하고 툭 끊기는 느낌을 없앤다
EDGES = ("silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.02,areverse,"
         "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.05,afade=t=in:d=0.12,areverse,"
         "afade=t=in:d=0.025,adelay=50")
GAP = 0.15  # 묶음 안 줄 사이 무음(초). 재생은 줄 단위로 잘라 쓰므로 들리지 않고, 경계에서 다음 줄이 새지 않게 띄운다


def run(*args):
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", *args], check=True)


def duration(path: Path) -> float:
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                                capture_output=True, text=True).stdout)


def key(speaker: str, text: str) -> str:
    return hashlib.sha256(f"{speaker}|{text}".encode()).hexdigest()[:16]


def put(path: Path, data: bytes):
    """쓰다 끊겨도 반쪽 파일이 남지 않게 옆 임시 파일에 쓰고 바꿔 끼운다. 임시 이름은 매번 달라 동시에 돌려도 겹치지 않는다"""
    fd, part = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".part")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        os.chmod(part, 0o644)
        os.replace(part, path)
    except BaseException:
        Path(part).unlink(missing_ok=True)
        raise


def put_if_changed(path: Path, text: str) -> bool:
    data = text.encode()
    if path.exists() and path.read_bytes() == data:
        return False
    put(path, data)
    return True


def get(path):
    return json.load(urllib.request.urlopen(f"{API}{path}"))


def env(path: Path, key: str) -> str | None:
    if not path.exists():
        return None
    for l in path.read_text().splitlines():
        if l.startswith(key + "="):
            return l.split("=", 1)[1].strip().strip("\"'")
    return None


def eleven(voice: str, text: str) -> bytes:
    k = env(ROOT / ".env.local", "ELEVENLABS_API_KEY")
    if not k:
        raise PermissionError("ELEVENLABS_API_KEY 없음")
    body = json.dumps({"text": text, "model_id": MODEL, "voice_settings": SETTINGS}).encode()
    req = urllib.request.Request(f"https://api.elevenlabs.io/v1/text-to-speech/{voice}?output_format=mp3_44100_128", body,
                                 {"xi-api-key": k, "Content-Type": "application/json"})
    return urllib.request.urlopen(req, timeout=120).read()


class DailyQuota(Exception):
    pass


def gemini_call(model: str, body: dict) -> dict:
    k = env(ROOT / ".env.production", "NUANCI_GEMINI_API_KEY")
    req = urllib.request.Request(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent", json.dumps(body).encode(),
                                 {"x-goog-api-key": k, "Content-Type": "application/json"})
    for attempt in range(4):
        try:
            return json.load(urllib.request.urlopen(req, timeout=120))
        except urllib.error.HTTPError as e:
            if e.code != 429:
                raise
            if "per_day" in e.read().decode(errors="ignore"):
                raise DailyQuota(model)
            if attempt == 3:
                raise
            time.sleep(20)  # 분당 한도
    raise RuntimeError("unreachable")


def gemini_tts(body: dict) -> dict:
    global gemini_model
    while gemini_model < len(GEMINI_TTS_MODELS):
        try:
            return gemini_call(GEMINI_TTS_MODELS[gemini_model], body)
        except DailyQuota as q:
            print(f"  {q} 하루 한도 → 다음 모델")
            gemini_model += 1
        except urllib.error.HTTPError as e:
            if e.code in (400, 404):  # 이 키로 못 쓰는 모델
                gemini_model += 1
                continue
            raise
    raise DailyQuota("모든 Gemini TTS 모델의 하루 한도")


# 감탄사는 받아 적기에서 빠지거나 바뀌기 쉬워(Ha!, Uh…) 비교에서 뺀다
FILLERS = {"ha", "haha", "ah", "aw", "aww", "uh", "um", "umm", "oh", "ooh", "hmm", "huh", "wow", "whoa", "hey", "eh", "oops", "yay", "ugh", "phew"}


def words(t: str) -> list[str]:
    return [w for w in re.sub(r"[^a-z0-9' ]", " ", t.lower().replace("’", "'")).split() if w not in FILLERS]


def same_words(a: str, b: str) -> float:
    import difflib
    return difflib.SequenceMatcher(None, words(a), words(b)).ratio()


def gemini(cfg: dict, text: str, tag) -> bytes:
    """Gemini TTS. 연기 지시는 DIRECTOR'S NOTES로 떼어 넘긴다(한 줄에 섞으면 지시문까지 읽었다).
    가끔 대본에 없는 말(Um, Woo!)을 덧붙여서, 받아 적어 대본과 단어가 같을 때만 쓴다"""
    notes = f"Character: {cfg['style']}. Style: {tag or 'natural'}, casual and unpolished, not a voice actor."
    if cfg.get("accent"):
        notes += f" Accent: {cfg['accent']}."
    prompt = f"## DIRECTOR'S NOTES\n{notes}\n\n## TRANSCRIPT\n{text}"
    check = env(ROOT / ".env.production", "NUANCI_GEMINI_MODEL")
    best = (0.0, b"")
    for _ in range(3):
        time.sleep(7)
        d = gemini_tts({"contents": [{"parts": [{"text": prompt}]}],
                                     "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": cfg["voice"]}}}}})
        inline = d["candidates"][0]["content"]["parts"][0]["inlineData"]
        audio = base64.b64decode(inline["data"])
        # 모델에 따라 WAV 대신 날것의 PCM(audio/L16;rate=24000)을 준다. 받아 적기와 ffmpeg가 읽게 WAV로 감싼다
        if "wav" not in inline.get("mimeType", ""):
            import io, wave
            rate = int((re.search(r"rate=(\d+)", inline.get("mimeType", "")) or [None, "24000"])[1])
            buf = io.BytesIO()
            with wave.open(buf, "wb") as w:
                w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate); w.writeframes(audio)
            audio = buf.getvalue()
        heard = gemini_call(check, {"contents": [{"parts": [{"inlineData": {"mimeType": "audio/wav", "data": base64.b64encode(audio).decode()}},
                                                            {"text": "Transcribe exactly every word spoken. Output only the transcript."}]}]})
        said = heard["candidates"][0]["content"]["parts"][0]["text"]
        score = same_words(said, text)
        # 받아 적기 자체도 틀릴 수 있어(fact → facts) 단어가 거의 같으면 통과. 덧붙인 말(Um, Woo!)이 끼면 점수가 떨어진다
        if score >= 0.9:
            return audio
        best = max(best, (score, audio))
        print(f"  다시 생성(대본과 다름 {score:.2f}): {said.strip()!r}")
    if best[0] >= 0.75:
        return best[1]
    raise ValueError(f"Gemini가 대본대로 읽지 않음: {text}")


def lines_of(scene: dict) -> dict:
    """장면 단계별로 (말한 사람, 문장, 연기 태그)를 화면에 나오는 순서대로"""
    partner = (scene.get("partnerName") or "").lower()
    out = {}
    for st in ("base", "followUp"):
        x, rows = scene[st], []
        for b in x.get("lead") or []:
            if b["line"] != "……" and b["who"] in ("me", "partner"):
                # 춤추며 하는 대사는 노래로 부른다(징글벨처럼 가사를 부르는 줄)
                rows.append(("me" if b["who"] == "me" else partner, b["line"], "sings" if b.get("motion") == "dance" else None))
        if x.get("partnerLine"):
            rows.append((partner, x["partnerLine"], None))
        for c in x["choices"]:
            rows.append(("me", c["line"], None))
            if c.get("says"):
                rows.append((partner, c["says"], TAG.get(c.get("expression", ""))))
        seen, uniq = set(), []
        for r in rows:  # 같은 줄이 두 번 나오면 한 번만
            if (r[0], r[1]) not in seen:
                seen.add((r[0], r[1]))
                uniq.append(r)
        # 주인공 대사는 짧은 머리 주인공(meBoy) 목소리로도 만든다. 화면은 고른 모습에 맞춰 둘 중 하나를 튼다
        out[st] = uniq + [("meBoy", t, g) for w, t, g in uniq if w == "me"]
    # 엔딩 한마디는 마지막 단계 묶음에 넣는다
    e = scene.get("ending")
    if e and e.get("line") and e["who"] in ("partner", "mochi"):
        out["followUp"].append(("mochi" if e["who"] == "mochi" else partner, e["line"], "sings" if e.get("motion") == "dance" else None))
    return out


def ensure_master(manifest: dict, speaker: str, text: str, tag) -> int:
    global eleven_down
    h = key(speaker, text)
    cfg = cast_of(speaker)
    path = MASTERS / f"{h}.mp3"
    old = manifest.get(h, {})
    # 이미 만든 줄은 그때의 공급자·목소리·배율이 지금 설정과 같으면 그대로 쓴다. gemini로 만든 줄은 elevenlabs가 되살아나도 그대로 둔다
    if path.exists():
        prov = old.get("provider", "elevenlabs")
        now = cfg.get(prov) or {}
        if now and old.get("voice", now.get("voice")) == now.get("voice") and old.get("rate", now.get("rate")) == now.get("rate") and old.get("tag", tag) == tag:
            return 0
    # elevenlabs 목소리가 없는 캐릭터도 --provider=gemini 없이는 Gemini로 만들지 않는다(지출 상한 사고 뒤)
    order = ["gemini"] if FORCED == "gemini" else ["elevenlabs"]
    for prov in order:
        c = cfg.get(prov)
        if not c:
            continue
        try:
            if prov == "elevenlabs":
                raw, ext, sent = eleven(c["voice"], f"[{tag}] {text}" if tag else text), "mp3", len(text) + (len(tag) + 3 if tag else 0)
            else:
                raw, ext, sent = gemini(c, text, tag), "wav", 0
        except (urllib.error.HTTPError, PermissionError) as e:
            if prov == "elevenlabs":
                # Gemini TTS로 저절로 넘어가지 않는다. 11/22 Gemini TTS로 대사 수백 줄을 만들다 운영과 같은 프로젝트의 월 지출 상한을 다 써서
                # "내 말로 해 보기"까지 막혔다. Gemini로 만들려면 --provider=gemini 를 직접 붙인다
                if FORCED != "gemini":
                    raise SystemExit(f"ElevenLabs 막힘({getattr(e, 'code', e)}). 크레딧·키를 확인한다. Gemini로 만들려면 --provider=gemini")
                eleven_down = True
                continue
            raise
        with tempfile.NamedTemporaryFile(suffix="." + ext) as f, tempfile.NamedTemporaryFile(suffix=".wav") as w:
            f.write(raw)
            f.flush()
            rate = c["rate"]
            run("-i", f.name, "-af", f"aresample=44100,asetrate=44100*{rate},aresample=44100,atempo={1 / rate:.4f},{EDGES}", "-ac", "1", w.name)
            run("-i", w.name, "-b:a", "64k", str(path))
        manifest[h] = {"speaker": speaker, "text": text, "provider": prov, "voice": c["voice"], "rate": rate, "tag": tag}
        return sent
    raise RuntimeError(f"목소리 설정 없음: {speaker}")


# 줄마다 음량을 고르게 맞추고, 소리치는 줄이 갑자기 튀거나 찢어지지 않게 누른다(원본은 그대로라 TTS를 다시 부르지 않는다).
# 원본의 약 6%가 0dB까지 차 있어, 압축 인코딩(Opus) 뒤 지직거리거나 날카롭게 튀었다
LEVEL = ("acompressor=threshold=-20dB:ratio=3:attack=5:release=120:makeup=1,"
         "deesser=i=0.4,"
         "loudnorm=I=-19:TP=-3:LRA=9,"
         "alimiter=limit=0.7:attack=2:release=60:level=false")


# 묶음 만드는 방식(이어 붙이기·위치 계산)을 바꾸면 올린다. 올리면 모든 묶음을 새 주소로 다시 만든다
BUNDLE_VERSION = 1
RATE = 48000
# bitexact: 같은 소리를 다시 인코딩해도 같은 바이트가 나오게 한다(WebM은 이것 없이 매번 무작위 ID가 들어간다)
ENCODERS = {"webm": ["-c:a", "libopus", "-b:a", "32k", "-application", "voip", "-fflags", "+bitexact"],
            "m4a": ["-c:a", "aac", "-b:a", "48k", "-fflags", "+bitexact"]}


def digest(x) -> str:
    return hashlib.sha256(json.dumps(x, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def file_hash(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


@functools.cache
def ffmpeg_id() -> str:
    """ffmpeg를 올리면 인코더 결과가 달라질 수 있어 판 정보 전체를 입력에 넣는다"""
    return digest(subprocess.run(["ffmpeg", "-version"], capture_output=True, text=True, check=True).stdout)


def bundle_recipe(rows: list) -> str:
    """묶음 소리(PCM)와 위치표를 정하는 입력 전체의 해시: 원본 내용·순서·음량·간격·샘플레이트·만드는 방식·ffmpeg 판"""
    src = [[speaker, text, file_hash(MASTERS / f"{key(speaker, text)}.mp3")] for speaker, text, _ in rows]
    return digest({"v": BUNDLE_VERSION, "ffmpeg": ffmpeg_id(), "level": LEVEL, "gap": GAP, "rate": RATE, "rows": src})


def bundle_name(bundle: str, ext: str, recipe: str, out_hash: str) -> str:
    """입력·인코더 설정·실제 결과 바이트를 함께 해시한 이름. 결과 바이트가 하나라도 다르면 주소도 달라져,
    1년 캐시된 주소에 다른 바이트가 들어가지 않는다(ffmpeg -version에 안 드러나는 인코더 교체, 다른 환경)"""
    return f"{bundle}-{digest([recipe, ext, ENCODERS[ext], out_hash])[:12]}.{ext}"


def mix(tmp: Path, rows: list) -> tuple[Path, list]:
    """원본들을 음량을 맞춰 한 WAV로 잇고, 줄마다 [시작, 길이](ms)를 줄 순서대로 돌려준다"""
    run("-f", "lavfi", "-t", str(GAP), "-i", f"anullsrc=r={RATE}:cl=mono", "-c:a", "pcm_s16le", str(tmp / "gap.wav"))
    parts, spans, at = [], [], 0.0
    for i, (speaker, text, _) in enumerate(rows):
        wav = tmp / f"{i}.wav"
        run("-i", str(MASTERS / f"{key(speaker, text)}.mp3"), "-af", LEVEL, "-ar", str(RATE), "-ac", "1", "-c:a", "pcm_s16le", str(wav))
        d = duration(wav)
        spans.append([round(at * 1000), round(d * 1000)])
        parts += [wav, tmp / "gap.wav"]
        at += d + GAP
    (tmp / "list.txt").write_text("".join(f"file '{p}'\n" for p in parts))
    run("-f", "concat", "-safe", "0", "-i", str(tmp / "list.txt"), "-c:a", "pcm_s16le", str(tmp / "all.wav"))
    return tmp / "all.wav", spans


def spans_ok(spans, n: int) -> bool:
    """줄 수만큼 [시작, 길이] 정수 쌍이 있고, 첫 줄이 0에서 시작해 줄마다 앞 줄 끝 + 간격에 붙어 있는가(반올림 오차 2ms)"""
    if not isinstance(spans, list) or len(spans) != n:
        return False
    at = 0
    for x in spans:
        if not (isinstance(x, list) and len(x) == 2 and all(type(v) is int and v >= 0 for v in x) and abs(x[0] - at) <= 2):
            return False
        at = x[0] + x[1] + round(GAP * 1000)
    return True


def load_record(path: Path, bundle: str, recipe: str, n: int) -> dict | None:
    """지난 빌드 기록. 깨졌거나, 손으로 고쳐 체크섬이 안 맞거나, 다른 묶음·다른 입력의 기록이거나, 위치표가 어긋나면 버린다"""
    try:
        r = json.loads(path.read_text())
    except (OSError, ValueError):
        return None
    if not isinstance(r, dict) or r.get("check") != digest({k: v for k, v in r.items() if k != "check"}):
        return None
    if r.get("bundle") != bundle or r.get("recipe") != recipe or not isinstance(r.get("pcm"), str) \
            or not spans_ok(r.get("spans"), n) or not isinstance(r.get("files"), dict):
        return None
    return r


def build_step(scene_id: str, step: str, rows: list) -> dict:
    """한 단계의 원본들을 한 묶음(포맷별 파일)으로 잇고, 줄별 시작·길이(ms)를 돌려준다.
    기록이 온전하고 입력이 그대로이며 지난 파일이 해시까지 맞으면 인코딩 없이 그대로 쓴다. 빠지거나 상한 포맷만 다시 만들고,
    다시 이은 소리가 지난번과 다르면 남은 포맷도 다시 만든다"""
    bundle, recipe = f"{scene_id}-{step}", bundle_recipe(rows)
    record_path = CACHE / "bundles" / f"{bundle}.json"
    record = load_record(record_path, bundle, recipe, len(rows))
    outs = {}
    for ext in ENCODERS if record else ():
        f = record["files"].get(ext)
        if isinstance(f, dict) and f.get("enc") == digest(ENCODERS[ext]) and isinstance(f.get("sha256"), str):
            path = PUBLIC / bundle_name(bundle, ext, recipe, f["sha256"])
            if path.exists() and file_hash(path) == f["sha256"]:
                outs[ext] = f["sha256"]
    spans, pcm = (record["spans"], record["pcm"]) if record else (None, None)
    if len(outs) < len(ENCODERS):
        with tempfile.TemporaryDirectory() as tmp:
            all_wav, spans = mix(Path(tmp), rows)
            if (now := file_hash(all_wav)) != pcm:
                outs, pcm = {}, now
            for ext in [e for e in ENCODERS if e not in outs]:
                out = Path(tmp) / f"a.{ext}"
                run("-i", str(all_wav), *ENCODERS[ext], str(out))
                data = out.read_bytes()
                outs[ext] = hashlib.sha256(data).hexdigest()
                path = PUBLIC / bundle_name(bundle, ext, recipe, outs[ext])
                if not (path.exists() and file_hash(path) == outs[ext]):
                    put(path, data)
        record = {"bundle": bundle, "recipe": recipe, "pcm": pcm, "spans": spans,
                  "files": {ext: {"enc": digest(args), "sha256": outs[ext]} for ext, args in ENCODERS.items()}}
        record["check"] = digest(record)
        record_path.parent.mkdir(parents=True, exist_ok=True)
        put_if_changed(record_path, json.dumps(record, ensure_ascii=False, indent=1))
    return {**{ext: f"/voice/{bundle_name(bundle, ext, recipe, h)}" for ext, h in outs.items()},
            "lines": {f"{speaker}|{text}": span for (speaker, text, _), span in zip(rows, spans)}}


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    n = int(args[0]) if args else 10
    MASTERS.mkdir(parents=True, exist_ok=True)
    PUBLIC.mkdir(parents=True, exist_ok=True)
    manifest_path = CACHE / "manifest.json"
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
    spent, keep = 0, set()
    global quota_hit
    quota_hit = False
    for s in get("/scenes")[:n]:
        scene = get(f"/scenes/{s['id']}")
        index = {}
        for step, rows in lines_of(scene).items():
            made = []
            for speaker, text, tag in rows:
                before = manifest.get(key(speaker, text))
                # --no-new-boy: 짧은 머리 주인공 목소리는 이미 만든 줄만 쓰고 새로 만들지 않는다(한 장면 먼저 들어 본 뒤 나머지를 만들 때까지)
                if speaker == "meBoy" and "--no-new-boy" in sys.argv and not (MASTERS / f"{key(speaker, text)}.mp3").exists():
                    continue
                try:
                    spent += ensure_master(manifest, speaker, text, tag)
                    made.append((speaker, text, tag))
                except ValueError as e:
                    # 이 줄만 음성 없이 둔다(화면은 웅얼거림으로 남는다)
                    print(f"  건너뜀: {e}")
                except DailyQuota as e:
                    print(f"  멈춤: {e}. 내일 같은 명령으로 이어서 만든다(이미 만든 줄은 건너뜀)")
                    quota_hit = True
                    break
                if manifest.get(key(speaker, text)) != before:
                    put(manifest_path, json.dumps(manifest, ensure_ascii=False, indent=1).encode())
            if made:
                index[step] = build_step(s["id"], step, made)
                keep.update(Path(index[step][ext]).name for ext in ("webm", "m4a"))
        if index:
            put_if_changed(PUBLIC / f"{s['id']}.json", json.dumps(index, ensure_ascii=False, separators=(",", ":")))
            keep.add(f"{s['id']}.json")
    # 이번에 만든 묶음과 위치표만 남긴다. 옛 묶음은 주소가 달라 지워도 이미 받아 간 쪽은 그대로 동작한다
    for f in PUBLIC.iterdir():
        if f.name not in keep:
            f.unlink()
    size = sum(f.stat().st_size for f in PUBLIC.iterdir())
    print(f"TTS로 보낸 글자 {spent}자, 배포 파일 {len(keep)}개 {size // 1024}KB")
    if "--upload" in sys.argv:
        upload()


def upload():
    dest = f"s3://{os.environ.get('VOICE_BUCKET', 'nuanci-voice-190936935569')}/voice/"
    common = ["aws", "s3", "sync", str(PUBLIC), dest, "--only-show-errors"]
    subprocess.run(common + ["--exclude", "*.json", "--cache-control", "public, max-age=31536000, immutable"], check=True)
    subprocess.run(common + ["--exclude", "*", "--include", "*.json", "--content-type", "application/json",
                             "--cache-control", "public, max-age=300"], check=True)
    print(f"올림: {dest}")


if __name__ == "__main__":
    main()
