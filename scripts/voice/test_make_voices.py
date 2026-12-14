#!/usr/bin/env python3
# make-voices.py 묶음 증분 빌드 회귀 테스트. ffmpeg만 있으면 되고 cast.json·API 키·로컬 서버 없이 임시 폴더 안에서만 돈다.
# 실행: python3 scripts/voice/test_make_voices.py
import contextlib, importlib.util, io, json, shutil, subprocess, sys, tempfile, unittest
from pathlib import Path
from unittest import mock

SRC = Path(__file__).with_name("make-voices.py")
A = [("me", "Hi.", None), ("bob", "Yo.", None)]
B = [("me", "Bye.", None)]


@unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg 필요")
class BundleTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        # cast.json 이 옆에 없는 사본을 불러 개인 설정 없이 도는지도 함께 본다
        copy = self.tmp / "repo/scripts/voice/make-voices.py"
        copy.parent.mkdir(parents=True)
        shutil.copy(SRC, copy)
        spec = importlib.util.spec_from_file_location("make_voices", copy)
        mv = self.mv = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mv)
        mv.CACHE, mv.PUBLIC = self.tmp / "cache", self.tmp / "public"
        mv.MASTERS = mv.CACHE / "masters"
        mv.MASTERS.mkdir(parents=True)
        mv.PUBLIC.mkdir()
        self.calls = []
        real = mv.run
        mv.run = lambda *a: (self.calls.append(a), real(*a))
        for (speaker, text, _), freq in zip(A + B, (440, 550, 660)):
            self.record(speaker, text, freq)

    def record(self, speaker, text, freq, secs=0.4):
        path = self.mv.MASTERS / f"{self.mv.key(speaker, text)}.mp3"
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", f"sine=f={freq}:d={secs}", "-ac", "1", str(path)], check=True)

    def build(self, step, rows):
        self.calls.clear()
        return self.mv.build_step("s1", step, rows)

    def encoders(self):
        return [c for c in self.calls if "libopus" in c or "aac" in c]

    def state(self):
        files = sorted(self.mv.PUBLIC.iterdir()) + sorted((self.mv.CACHE / "bundles").iterdir())
        return {f.name: (f.stat().st_mtime_ns, f.read_bytes()) for f in files}

    def test_unchanged_runs_no_ffmpeg_and_touches_nothing(self):
        first = self.build("base", A), self.build("followUp", B)
        before = self.state()
        again = self.build("base", A), self.build("followUp", B)
        self.assertEqual(self.calls, [])
        self.assertEqual(again, first)
        self.assertEqual(self.state(), before)

    def test_re_recorded_line_rebuilds_only_its_bundle(self):
        a1, b1 = self.build("base", A), self.build("followUp", B)
        self.record("bob", "Yo.", 880, secs=0.7)
        a2 = self.build("base", A)
        self.assertEqual(len(self.encoders()), 2)
        self.assertNotEqual((a2["webm"], a2["m4a"]), (a1["webm"], a1["m4a"]))
        self.assertGreater(a2["lines"]["bob|Yo."][1], a1["lines"]["bob|Yo."][1])
        self.assertEqual(self.build("followUp", B), b1)
        self.assertEqual(self.calls, [])

    def test_order_level_gap_version_ffmpeg_changes_new_urls(self):
        base = self.build("base", A)
        keep = contextlib.nullcontext
        cases = {"순서": (A[::-1], keep()),
                 "음량": (A, mock.patch.object(self.mv, "LEVEL", "volume=0.5")),
                 "간격": (A, mock.patch.object(self.mv, "GAP", 0.3)),
                 "버전": (A, mock.patch.object(self.mv, "BUNDLE_VERSION", self.mv.BUNDLE_VERSION + 1)),
                 "ffmpeg": (A, mock.patch.object(self.mv, "ffmpeg_id", lambda: "other"))}
        for name, (rows, patch) in cases.items():
            with self.subTest(name), patch:
                got = self.build("base", rows)
                self.assertEqual(len(self.encoders()), 2)
                self.assertNotEqual(got["webm"], base["webm"])
                self.assertNotEqual(got["m4a"], base["m4a"])
        with mock.patch.object(self.mv, "GAP", 0.3):
            self.assertGreater(self.build("base", A)["lines"]["bob|Yo."][0], base["lines"]["bob|Yo."][0])

    def test_encoder_change_touches_only_that_format(self):
        base = self.build("base", A)
        enc = {**self.mv.ENCODERS, "m4a": ["-c:a", "aac", "-b:a", "64k", "-fflags", "+bitexact"]}
        with mock.patch.object(self.mv, "ENCODERS", enc):
            got = self.build("base", A)
        self.assertEqual(got["webm"], base["webm"])
        self.assertNotEqual(got["m4a"], base["m4a"])
        self.assertEqual([c for c in self.calls if "libopus" in c], [])

    def test_damaged_missing_or_unrecorded_output_rebuilt_at_same_url(self):
        base = self.build("base", A)
        webm, m4a = (self.mv.PUBLIC / Path(base[e]).name for e in ("webm", "m4a"))
        good = webm.read_bytes(), m4a.read_bytes()
        record = self.mv.CACHE / "bundles/s1-base.json"
        damage = {"상한 webm": lambda: webm.write_bytes(good[0][:100]),
                  "없는 m4a": lambda: m4a.unlink(),
                  "깨진 기록": lambda: record.write_text("{"),
                  "기록 없음(새 캐시에서 다시 빌드)": lambda: shutil.rmtree(record.parent)}
        for name, hurt in damage.items():
            with self.subTest(name):
                hurt()
                self.assertEqual(self.build("base", A), base)
                self.assertTrue(self.encoders())
                self.assertEqual((webm.read_bytes(), m4a.read_bytes()), good)

    def test_bad_or_mixed_record_is_rebuilt_not_trusted(self):
        base, other = self.build("base", A), self.build("followUp", B)
        record = self.mv.CACHE / "bundles/s1-base.json"
        good = record.read_text()
        sealed = lambda r: {**r, "check": self.mv.digest({k: v for k, v in r.items() if k != "check"})}
        edit = lambda fn: lambda r: json.dumps(fn(r))
        cases = {"위치표 빈 객체": edit(lambda r: {**r, "spans": {}}),
                 "위치표 null": edit(lambda r: {**r, "spans": None}),
                 "위치표 한 줄 빠짐": edit(lambda r: {**r, "spans": r["spans"][1:]}),
                 "수치만 틀림": edit(lambda r: {**r, "spans": [r["spans"][0], [r["spans"][1][0], r["spans"][1][1] + 9]]}),
                 "체크섬 맞춘 순서 섞임": edit(lambda r: sealed({**r, "spans": r["spans"][::-1]})),
                 "기록 null": lambda r: "null",
                 "기록 배열": lambda r: "[]",
                 "다른 묶음 기록": lambda r: (self.mv.CACHE / "bundles/s1-followUp.json").read_text()}
        for name, hurt in cases.items():
            with self.subTest(name):
                record.write_text(hurt(json.loads(good)))
                self.assertEqual(self.build("base", A), base)
                self.assertTrue(self.calls)
                self.assertEqual(json.loads(record.read_text()), json.loads(good))
        self.assertEqual(self.build("followUp", B), other)

    def test_different_bytes_from_same_recipe_never_reuse_url(self):
        base = self.build("base", A)
        old_webm = self.mv.PUBLIC / Path(base["webm"]).name
        good = old_webm.read_bytes()
        real = self.mv.run
        # ffmpeg -version에 드러나지 않는 인코더 교체: 같은 설정으로 불러도 다른 바이트가 나온다
        swapped = lambda *a: real(*[{"32k": "24k"}.get(x, x) for x in a] if "libopus" in a else a)
        bundles = self.mv.CACHE / "bundles"
        hurts = {"다른 환경(기록 없음)": lambda: shutil.rmtree(bundles),
                 "webm 손상 뒤 다시 만듦": lambda: old_webm.write_bytes(b"\0" * 64)}
        for name, hurt in hurts.items():
            with self.subTest(name):
                shutil.rmtree(bundles)
                old_webm.write_bytes(good)
                self.assertEqual(self.build("base", A), base)
                hurt()
                before = old_webm.read_bytes()
                with mock.patch.object(self.mv, "run", swapped):
                    got = self.build("base", A)
                self.assertNotEqual(got["webm"], base["webm"])
                self.assertEqual(old_webm.read_bytes(), before)  # 옛 주소에 다른 바이트를 쓰지 않는다
                self.assertEqual((got["m4a"], got["lines"]), (base["m4a"], base["lines"]))
                new = self.mv.PUBLIC / Path(got["webm"]).name
                self.assertEqual(self.mv.bundle_name("s1-base", "webm", self.mv.bundle_recipe(A), self.mv.file_hash(new)), new.name)
        shutil.rmtree(bundles)
        old_webm.unlink()
        self.assertEqual(self.build("base", A), base)  # 원래 인코더로 돌아오면 원래 주소·바이트
        self.assertEqual(old_webm.read_bytes(), good)

    def test_main_second_run_rewrites_nothing(self):
        mv = self.mv
        self.record("meBoy", "Hi.", 470)
        self.record("meBoy", "Bye.", 690)
        mv.CAST = {"default": {"elevenlabs": {"voice": "v", "rate": 1.0}}}
        scene = {"partnerName": "Bob", "base": {"partnerLine": "Yo.", "choices": [{"line": "Hi."}]},
                 "followUp": {"choices": [{"line": "Bye."}]}}
        api = {"/scenes": [{"id": "s1"}], "/scenes/s1": scene}
        (mv.PUBLIC / "s1-base-old.webm").write_bytes(b"x")

        def boom(*_):
            raise AssertionError("TTS를 부르면 안 된다")

        with mock.patch.object(mv, "get", api.__getitem__), mock.patch.object(mv, "eleven", boom), \
                mock.patch.object(mv, "gemini_call", boom), mock.patch.object(sys, "argv", ["make-voices.py", "5"]), \
                contextlib.redirect_stdout(io.StringIO()):
            mv.main()
            before = self.state()
            self.calls.clear()
            mv.main()
        self.assertEqual(self.calls, [])
        self.assertEqual(self.state(), before)
        self.assertFalse((mv.CACHE / "manifest.json").exists())
        self.assertEqual(sorted(p.suffix for p in mv.PUBLIC.iterdir()), [".json", ".m4a", ".m4a", ".webm", ".webm"])
        index = json.loads((mv.PUBLIC / "s1.json").read_text())
        self.assertEqual(set(index["base"]["lines"]), {"me|Hi.", "bob|Yo.", "meBoy|Hi."})


if __name__ == "__main__":
    unittest.main()
