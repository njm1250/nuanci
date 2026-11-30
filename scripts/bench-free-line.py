#!/usr/bin/env python3
# "내 말로 해 보기" 처리 순서 비교: 같은 입력을 여러 처리 순서(sequential, parallel, …)에 넣어 대기 시간·판별 품질·토큰·비용을 같이 잰다.
# 서버의 관리자 평가 경로(POST /api/admin/eval/free-line)가 서비스와 같은 코드(FreeLineFlow)를 지나며 잰 시간을 돌려준다.
#
# 입력: 확인 세트(holdout1·2, 라벨 있음)와 운영 직접 입력(prod, 라벨 없음 → sequential 결과와의 일치로 본다).
#   운영 입력은 --refresh-prod로 운영 DB(읽기 전용 조회)에서 받아 scripts/eval/ 아래에 둔다(공개 저장소에 올라가지 않는 자리).
#   지금 장면의 보기 id와 라벨이 맞지 않는 장면(장면이 고쳐진 경우)은 자동으로 빼고 보고한다.
#
# 유료 호출 막기: NUANCI_PAID_API_OK=1이어야 부르고, 백엔드 키의 지문이 .env.production(운영) 키와 같으면 멈춘다
#   (승인받은 경우만 NUANCI_ALLOW_PROD_KEY=1, --max-calls 1500 이하로 풀린다).
#   부르기 전에 예상 호출 수와 비용을 먼저 보여 준다. --plan만 주면 보여 주고 끝낸다.
#
# 사용:
#   python3 scripts/bench-free-line.py --plan
#   NUANCI_PAID_API_OK=1 python3 scripts/bench-free-line.py --variants sequential,parallel --runs 3 --out docs/experiments/2026-11-30/free-line-latency/raw
#   python3 scripts/bench-free-line.py --summarize 결과.json [다른 결과.json …]   # 이미 받은 결과를 다시 요약(호출 없음)
import argparse, collections, concurrent.futures as cf, datetime, hashlib, json, os, pathlib, random, statistics, subprocess, sys, time, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
EVAL = ROOT / "scripts" / "eval"
SETS = {"holdout1": EVAL / "free-line-holdout.json", "holdout2": EVAL / "free-line-holdout-2.json", "prod": EVAL / "free-line-prod-inputs.json"}

# 백만 토큰당 달러(2026-11-30 ai.google.dev/gemini-api/docs/pricing, 유료 등급). 출력 단가에 생각 토큰이 들어간다
PRICE = {"gemini-3.1-flash-lite": (0.25, 1.50), "gemini-3.5-flash": (1.50, 9.00)}
# 예상 비용을 낼 때 쓰는 호출당 토큰(운영 ai_call 11/19~11/30 평균). 반응 호출의 생각 토큰은 기록이 없어 --assume-thought로 가정한다
EST = {"match": (375, 12, 0), "react": (817, 51, None)}


def http(method, url, body=None, token=None, timeout=120):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, json.dumps(body).encode() if body is not None else None, headers, method=method)
    return json.load(urllib.request.urlopen(req, timeout=timeout))


def prod_key_fingerprint():
    f = ROOT / ".env.production"
    if not f.exists():
        return None
    for line in f.read_text().splitlines():
        if line.startswith("NUANCI_GEMINI_API_KEY="):
            return hashlib.sha256(line.split("=", 1)[1].strip().strip('"').encode()).hexdigest()[:8]
    return None


def refresh_prod(admin_query):
    """운영 missing_intent에서 직접 입력 문장을 받아 둔다. 같은 장면·단계·문장은 한 번만."""
    sql = "select scene_id, step, text, outcome, created_at from missing_intent order by created_at"
    out = subprocess.run([sys.executable, admin_query, "-"], input=sql, capture_output=True, text=True, check=True).stdout
    rows = json.loads(out)["rows"]
    seen, cases = set(), []
    for sid, step, text, outcome, at in rows:
        if (sid, step, text) in seen:
            continue
        seen.add((sid, step, text))
        cases.append({"sceneId": sid, "step": step, "text": text, "label": None, "prodOutcome": outcome, "at": at})
    SETS["prod"].write_text(json.dumps(cases, ensure_ascii=False, indent=1))
    print(f"운영 입력 {len(cases)}개 → {SETS['prod']}")


def scene_choices(api, token):
    ids = {}
    for s in http("GET", f"{api}/api/admin/scenes", token=token):
        if s.get("status") != "published":
            continue
        d = http("GET", f"{api}/api/admin/scenes/{s['id']}", token=token)
        body = d.get("content") or d.get("body") or d
        body = json.loads(body) if isinstance(body, str) else body
        ids[s["id"]] = {st: [c["id"] for c in body.get(st, {}).get("choices", [])] for st in ("base", "followUp")}
    return ids


def load_cases(sets, choices):
    cases, dropped = [], collections.Counter()
    for name in sets:
        rows = json.load(open(SETS[name]))
        bad_scenes = {c["sceneId"] for c in rows if c["sceneId"] not in choices or (c.get("label") not in (None, "none") and c["label"] not in choices[c["sceneId"]].get(c.get("step", "base"), []))}
        for c in rows:
            if c["sceneId"] in bad_scenes:
                dropped[f"{name}:{c['sceneId']}"] += 1
                continue
            cases.append({**c, "set": name, "step": c.get("step", "base")})
    return cases, dropped


def judge(case, r):
    """ADR 0030과 같은 분류. 라벨 없는 운영 입력은 None."""
    label = case.get("label")
    if label is None:
        return None
    got_id = r.get("matchedChoiceId")
    if label != "none":
        if got_id == label:
            return "match_ok"
        return "match_wrong" if got_id else "match_missed"
    if got_id:
        return "false_match"
    want = case["verdict"]
    if want in ("off_topic", "too_far"):
        return "filter_ok" if r["outcome"] == want else "filter_wrong"
    if r["outcome"] != "reacted":
        return "react_missing"
    return "verdict_ok" if r.get("verdict") == want else "verdict_wrong"


def cost(calls):
    usd = 0.0
    for c in calls:
        pin, pout = PRICE.get(c["model"], (0, 0))
        usd += (c["inputTokens"] * pin + (c["outputTokens"] + c["thoughtTokens"]) * pout) / 1e6
    return usd


def first_visible(r):
    """화면이 첫 반응을 그릴 수 있게 되는 서버 시각(ms).
    스트리밍이 아니면 결과가 다 나온 때. 스트리밍이면 매칭이 끝났고(붙지 않음) 반응의 화면 단위 하나가 끝난 때:
    도장(verdict+heard_as) 또는 무대(expression+thought) 중 먼저 끝난 쪽."""
    t = r["timing"]
    m = t["marks"]
    if r["outcome"] != "reacted" or "thought" not in m:
        return t["totalMs"]
    stamp = max(m.get("verdict", 1e9), m.get("heard_as", 1e9))
    stage = max(m.get("expression", 1e9), m.get("thought", 1e9))
    return int(max(m.get("match", 0), min(stamp, stage)))


def pct(xs, p):
    xs = sorted(xs)
    if not xs:
        return None
    k = (len(xs) - 1) * p
    lo, hi = int(k), min(int(k) + 1, len(xs) - 1)
    return xs[lo] + (xs[hi] - xs[lo]) * (k - lo)


def plan_cost(cases, variants, runs, assume_thought):
    n_label_none = sum(c.get("label") in ("none", None) for c in cases)
    calls, usd = 0, 0.0
    mi, mo, _ = EST["match"]
    ri, ro, _ = EST["react"]
    pm, pr = PRICE["gemini-3.1-flash-lite"], PRICE["gemini-3.5-flash"]
    per_match = (mi * pm[0] + mo * pm[1]) / 1e6
    per_react = (ri * pr[0] + (ro + assume_thought) * pr[1]) / 1e6
    for v in variants:
        reacts = len(cases) if v.startswith("parallel") else n_label_none
        calls += runs * (len(cases) + reacts)
        usd += runs * (len(cases) * per_match + reacts * per_react)
    return calls, usd, per_match, per_react


def summarize(rows, variants=None):
    variants = variants or list(dict.fromkeys(r["variant"] for r in rows))
    base_by_case = collections.defaultdict(list)
    for r in rows:
        if r["variant"] == "sequential" and "error" not in r:
            base_by_case[r["key"]].append(r)
    out = {}
    for v in variants:
        vr = [r for r in rows if r["variant"] == v and "error" not in r]
        errs = sum(1 for r in rows if r["variant"] == v and "error" in r)
        if not vr:
            continue
        runs = sorted({r["run"] for r in vr})
        tot = [r["timing"]["totalMs"] for r in vr]
        fv = [first_visible(r) for r in vr]
        wall = [r["wallMs"] for r in vr]
        reacted = [r["timing"]["totalMs"] for r in vr if r["outcome"] == "reacted"]
        fv_reacted = [first_visible(r) for r in vr if r["outcome"] == "reacted"]
        s = {
            "n": len(vr), "errors": errs, "runs": len(runs),
            "total_p50": pct(tot, .5), "total_p95": pct(tot, .95),
            "first_visible_p50": pct(fv, .5), "first_visible_p95": pct(fv, .95),
            "reacted_total_p50": pct(reacted, .5), "reacted_total_p95": pct(reacted, .95),
            "reacted_first_visible_p50": pct(fv_reacted, .5), "reacted_first_visible_p95": pct(fv_reacted, .95),
            "client_wall_p50": pct(wall, .5), "client_wall_p95": pct(wall, .95),
        }
        # 품질: ADR 0030과 같은 칸을 실행마다 세서 평균. 세트별로 분모를 같이 둔다
        for setname in sorted({r["set"] for r in vr if r["judge"]}):
            per_run = [collections.Counter(r["judge"] for r in vr if r["set"] == setname and r["run"] == run) for run in runs]
            cases = {r["key"]: r for r in vr if r["set"] == setname}.values()
            n_opt = sum(c["label"] != "none" for c in cases)
            n_none = len(cases) - n_opt
            n_verdict = sum(c["label"] == "none" and c["verdict"] in ("good", "meh", "bad") for c in cases)
            avg = lambda k: sum(c[k] for c in per_run) / len(per_run)
            s[f"quality_{setname}"] = {
                "match_ok": f"{avg('match_ok'):.1f}/{n_opt}", "match_wrong": f"{avg('match_wrong'):.1f}/{n_opt}",
                "false_match": f"{avg('false_match'):.1f}/{n_none}", "verdict_ok": f"{avg('verdict_ok'):.1f}/{n_verdict}",
                "filter_ok": f"{avg('filter_ok'):.1f}/{n_none - n_verdict}", "react_missing": f"{avg('react_missing'):.1f}",
            }
        # 운영 입력(라벨 없음): 같은 입력의 sequential 결과(실행들 중 가장 흔한 결말·판정)와 맞는 비율
        prod = [r for r in vr if r["set"] == "prod"]
        if prod and base_by_case:
            agree_o = agree_v = n_v = 0
            for r in prod:
                b = base_by_case.get(r["key"])
                if not b:
                    continue
                bo = collections.Counter(x["outcome"] for x in b).most_common(1)[0][0]
                agree_o += r["outcome"] == bo
                bv = [x.get("verdict") for x in b if x["outcome"] == "reacted"]
                if r["outcome"] == "reacted" and bv:
                    n_v += 1
                    agree_v += r.get("verdict") == collections.Counter(bv).most_common(1)[0][0]
            s["prod_agree_outcome"] = f"{agree_o}/{len(prod)}"
            s["prod_agree_verdict"] = f"{agree_v}/{n_v}"
        calls = [c for r in vr for c in r["timing"]["calls"]]
        react_calls = [c for c in calls if "react" in c["feature"]]
        s["calls_per_input"] = len(calls) / len(vr)
        s["react_calls_per_input"] = len(react_calls) / len(vr)
        s["tokens_per_input"] = {k: sum(c[k] for c in calls) / len(vr) for k in ("inputTokens", "outputTokens", "thoughtTokens")}
        s["react_thought_tokens_p50"] = pct([c["thoughtTokens"] for c in react_calls], .5)
        s["usd_per_input"] = sum(cost(r["timing"]["calls"]) for r in vr) / len(vr)
        s["outcomes"] = dict(collections.Counter(r["outcome"] for r in vr))
        s["retries"] = sum(c["attempts"] - 1 for c in calls)
        out[v] = s
    return out


def print_summary(summary):
    for v, s in summary.items():
        print(f"[{v}] 입력×실행 {s['n']}개, 실패 {s['errors']}")
        print(f"  전체 대기(서버)      p50 {s['total_p50']:.0f}ms  p95 {s['total_p95']:.0f}ms   (반응까지 간 것만 p50 {s['reacted_total_p50'] or 0:.0f} p95 {s['reacted_total_p95'] or 0:.0f})")
        print(f"  첫 반응 표시 가능    p50 {s['first_visible_p50']:.0f}ms  p95 {s['first_visible_p95']:.0f}ms   (반응까지 간 것만 p50 {s['reacted_first_visible_p50'] or 0:.0f} p95 {s['reacted_first_visible_p95'] or 0:.0f})")
        print(f"  클라이언트 왕복      p50 {s['client_wall_p50']:.0f}ms  p95 {s['client_wall_p95']:.0f}ms")
        for k in [k for k in s if k.startswith("quality_")]:
            print(f"  품질 {k[8:]:9} {s[k]}")
        if "prod_agree_outcome" in s:
            print(f"  운영 입력 sequential과 일치: 결말 {s['prod_agree_outcome']}, 판정 {s['prod_agree_verdict']}")
        t = s["tokens_per_input"]
        print(f"  입력당 호출 {s['calls_per_input']:.2f}(반응 {s['react_calls_per_input']:.2f}), 토큰 입력 {t['inputTokens']:.0f}/출력 {t['outputTokens']:.0f}/생각 {t['thoughtTokens']:.0f}, 반응 생각 토큰 p50 {s['react_thought_tokens_p50']}, 비용 ${s['usd_per_input']:.5f}/입력, 재시도 {s['retries']}")
        print(f"  결말 {s['outcomes']}\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--api", default="http://localhost:8080")
    ap.add_argument("--variants", default="sequential,parallel,parallel-stream,parallel-think-low")
    ap.add_argument("--sets", default="holdout1,holdout2,prod")
    ap.add_argument("--runs", type=int, default=3)
    ap.add_argument("--limit", type=int, default=0, help="세트마다 앞에서 N개만(먼저 하나 해 보고 확인할 때)")
    ap.add_argument("--concurrency", type=int, default=2)
    ap.add_argument("--assume-thought", type=int, default=600, help="예상 비용용 반응 호출 생각 토큰 가정")
    ap.add_argument("--max-calls", type=int, default=6000, help="예상 호출 수가 이보다 많으면 멈춘다")
    ap.add_argument("--plan", action="store_true", help="입력·예상 호출 수·비용만 보여 주고 끝낸다")
    ap.add_argument("--refresh-prod", action="store_true")
    ap.add_argument("--admin-query", default=str(ROOT / "scripts" / "admin-query.py"), help="운영 읽기 전용 조회 스크립트(로컬 전용 파일)")
    ap.add_argument("--offline", action="store_true", help="키 없는 백엔드로 배관만 확인(호출 없음, 결말은 unavailable)")
    ap.add_argument("--out", default=str(ROOT / "docs" / "experiments" / datetime.date.today().isoformat() / "free-line-latency" / "raw"))
    ap.add_argument("--tag", default="")
    ap.add_argument("--summarize", nargs="*")
    a = ap.parse_args()

    if a.summarize:
        rows = [r for f in a.summarize for r in json.load(open(f))["rows"]]
        print_summary(summarize(rows))
        return
    if a.refresh_prod:
        refresh_prod(a.admin_query)

    token = http("POST", f"{a.api}/api/admin/login", {"id": os.environ.get("NUANCI_ADMIN_ID", "admin"), "password": os.environ.get("NUANCI_ADMIN_PASSWORD", "admin")})["token"]
    cases, dropped = load_cases(a.sets.split(","), scene_choices(a.api, token))
    if a.limit:
        cases = [c for s in a.sets.split(",") for c in [c for c in cases if c["set"] == s][: a.limit]]
    variants = a.variants.split(",")
    calls, usd, per_match, per_react = plan_cost(cases, variants, a.runs, a.assume_thought)
    print(f"입력 {len(cases)}개 ({dict(collections.Counter(c['set'] for c in cases))}), 뺀 입력 {dict(dropped) or '없음'}")
    print(f"처리 순서 {variants} × {a.runs}회 → 예상 호출 {calls}번, 예상 비용 ${usd:.2f} (매칭 ${per_match:.5f}/번, 반응 ${per_react:.5f}/번, 반응 생각 토큰 {a.assume_thought} 가정)")
    if a.plan:
        return

    fp = http("GET", f"{a.api}/api/admin/eval/free-line/key", token=token)["fingerprint"]
    if not a.offline:
        if os.environ.get("NUANCI_PAID_API_OK") != "1":
            sys.exit("유료 Gemini 호출이라 NUANCI_PAID_API_OK=1일 때만 부른다. --plan으로 예상 호출 수와 비용을 먼저 확인하고 승인받은 뒤 켠다")
        if not fp:
            sys.exit("백엔드에 Gemini 키가 없다. 실험용 키로 백엔드를 띄운다(NUANCI_GEMINI_API_KEY)")
        if fp == prod_key_fingerprint():
            # 운영 키는 서비스와 지출 상한을 같이 쓴다. 승인받은 경우에만, 호출 상한을 작게 두고 켠다
            if os.environ.get("NUANCI_ALLOW_PROD_KEY") != "1":
                sys.exit("백엔드가 운영 키로 떠 있다. 운영 키는 서비스와 지출 상한을 같이 쓰므로 실험하지 않는다. 승인받았으면 NUANCI_ALLOW_PROD_KEY=1과 작은 --max-calls로 켠다")
            if a.max_calls > 1500:
                sys.exit("운영 키로 부를 때는 --max-calls를 1500 이하로 준다")
            print("주의: 운영 키로 부른다(NUANCI_ALLOW_PROD_KEY=1)", file=sys.stderr)
        if calls > a.max_calls:
            sys.exit(f"예상 호출 {calls}번이 --max-calls {a.max_calls}보다 많다")

    # 실행마다 입력 순서를 섞고, 한 입력 안에서 처리 순서끼리의 순서도 섞는다. 시간대에 따른 API 흔들림이 한 처리 순서에 몰리지 않게 한다
    rng = random.Random(20261130)
    jobs = []
    for run in range(a.runs):
        order = list(range(len(cases)))
        rng.shuffle(order)
        for i in order:
            vs = variants[:]
            rng.shuffle(vs)
            jobs += [(run, i, v) for v in vs]

    def one(job):
        run, i, v = job
        c = cases[i]
        key = f"{c['set']}|{c['sceneId']}|{c['step']}|{c['text']}"
        t0 = time.perf_counter()
        try:
            r = http("POST", f"{a.api}/api/admin/eval/free-line", {"sceneId": c["sceneId"], "step": c["step"], "text": c["text"], "variant": v}, token)
        except Exception as e:  # 한 건 실패로 전체를 멈추지 않는다. 실패는 따로 센다
            return {"variant": v, "run": run, "key": key, "set": c["set"], "error": str(e)}
        wall = int((time.perf_counter() - t0) * 1000)
        return {"variant": v, "run": run, "key": key, **c, **r, "wallMs": wall, "judge": judge(c, r)}

    rows = []
    started = datetime.datetime.now()
    with cf.ThreadPoolExecutor(a.concurrency) as ex:
        for n, row in enumerate(ex.map(one, jobs), 1):
            rows.append(row)
            if any(x.get("outcome") == "over_budget" for x in [row]) or any(c.get("outcome") in ("over_budget", "rate_limited") for c in row.get("timing", {}).get("calls", [])):
                print("예산 상한이나 호출량 제한에 걸렸다. 결과가 왜곡되므로 멈춘다", file=sys.stderr)
                ex.shutdown(cancel_futures=True)
                break
            if n % 50 == 0:
                print(f"  {n}/{len(jobs)}", file=sys.stderr)

    summary = summarize(rows, variants)
    print_summary(summary)
    outdir = pathlib.Path(a.out)
    outdir.mkdir(parents=True, exist_ok=True)
    stamp = started.strftime("%Y%m%d-%H%M")
    path = outdir / f"bench-{stamp}{('-' + a.tag) if a.tag else ''}.json"
    meta = {"started": started.isoformat(), "api": a.api, "keyFingerprint": fp, "variants": variants, "runs": a.runs, "sets": a.sets, "dropped": dict(dropped), "concurrency": a.concurrency, "price": PRICE}
    path.write_text(json.dumps({"meta": meta, "summary": summary, "rows": rows}, ensure_ascii=False, indent=1))
    print(f"원본: {path}")


if __name__ == "__main__":
    main()
