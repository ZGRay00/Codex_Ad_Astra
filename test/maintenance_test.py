"""Run with py -3 -I -B test/maintenance_test.py (synthetic data, no client)."""
import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import warnings
import zipfile

HERE = Path(__file__).absolute().parents[1]
spec = importlib.util.spec_from_file_location("maintenance", HERE / "prism_maintenance.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
NAMES = set(m.BASE)
R13_NAMES = set(m.R13)
V100_NAMES = set(m.V100)
TARGET_NAMES = NAMES | m.REQUIRED
V100_PIN = "9542ba6a6bb200460e1871597f3f2cdd33b8605ab3a00bd281a5997a02239d4a"
V100_RECEIPTS = {"v1.0.0": None, **{
    f"v1.0.0-{origin}": f"v1.0.0:{origin}:{V100_PIN}".encode("ascii")
    for origin in ("R9", "R13", "R13-legacy")
}}
V101_PIN = "240ba5a64e0639b4bb5f5dfcc448de3ec145d13113451a256af8f8b639ce1041"
V101_RECEIPTS = {"v1.0.1": None, **{
    f"v1.0.1-{origin}": f"v1.0.1:{origin}:{V101_PIN}".encode("ascii")
    for origin in ("R9", "R13", "R13-legacy", *V100_RECEIPTS)
}}
V102_FULL = "f6277a7513a97e13862136502daae4f3014cab91600e8225e7bc71a5279a4e93"
V102_DELTA = "413c74330accb7187242054d58a0f927c501506de037e2cd0c586b17123ce6e2"
V102_RECEIPTS = {"v1.0.2": None, **{
    f"v1.0.2-{origin}": f"v1.0.2:{origin}:{V102_FULL}".encode("ascii")
    for origin in ("R9", "R13", "R13-legacy", *V100_RECEIPTS, *V101_RECEIPTS)
}, **{
    f"v1.0.2-d-{origin}": f"v1.0.2:{origin}:{V102_DELTA}".encode("ascii") for origin in V101_RECEIPTS
}}
V103_FULL = "29f9e2252a196b93cc8ce7042aaffb45fe1b8b4caf3e2008c429e9228ef61fc1"
V103_DELTA1 = "dff60c8802b497f1a93a67277daeb082345b05a8103c11dcfdb9a67da6583e5c"
V103_DELTA2 = "85d922b65e7c36e3402bcc49a8df1df735d8c4f8e495c5b880a405aa9644b1fe"
V103_RECEIPTS = {"v1.0.3": None, **{
    f"v1.0.3-{origin}": f"v1.0.3:{origin}:{V103_FULL}".encode("ascii")
    for origin in ("R9", "R13", "R13-legacy", *V100_RECEIPTS, *V101_RECEIPTS, *V102_RECEIPTS)
}, **{
    f"v1.0.3-d-{origin}": f"v1.0.3:{origin}:{pin}".encode("ascii")
    for receipts, pin in ((V101_RECEIPTS, V103_DELTA1), (V102_RECEIPTS, V103_DELTA2)) for origin in receipts
}}
V104_FULL = "1fba1401d26ed6a3ec8a08c90cf66f757549318e36e5cc221c37d669c25d7aaf"
V104_DELTA1 = "10ce85e239735303e316418a0dc9dcbfa6f20d1950a79d058a3cbb4e18641361"
V104_DELTA2 = "416f5b9da431b02cce24605bf8a948629c0ef88c7e3ce3e3673cafaa51114f7b"
V104_DELTA3 = "35ac8c0f523cdd0228f9ef8f7eee34b6d59bae350b6610bbb291a81b0a39bd4a"
V104_RECEIPTS = {"v1.0.4": None, **{
    f"4f-{origin}": f"v1.0.4:{origin}:{V104_FULL}".encode("ascii")
    for origin in ("R9", "R13", "R13-legacy", *V100_RECEIPTS, *V101_RECEIPTS, *V102_RECEIPTS, *V103_RECEIPTS)
}, **{
    f"4d-{origin}": f"v1.0.4:{origin}:{pin}".encode("ascii")
    for receipts, pin in ((V101_RECEIPTS, V104_DELTA1), (V102_RECEIPTS, V104_DELTA2), (V103_RECEIPTS, V104_DELTA3)) for origin in receipts
}}
V105_FULL = "af3b5bb26d67d89137068ec34fbbf724886df2a4f982e9143d29bb9996b113e2"
V105_DELTA1 = "42ed33bcbea154a1e3d573d460d48c2b92a180ba57dea6a74f689da8ccf49f80"
V105_DELTA2 = "aa09acd51f73d8cd54008c501fb817bfc81845bd35dad209d142a992776299f1"
V105_DELTA3 = "c7213c6413f434219771fa8e3b5f339d9b2078d3d75bfbbb0defabd5e6ebaf85"
V105_DELTA4 = "491a8219bd43e1b4f999d60cf7554087cdd8604bb463d7cc08819a229531a6b2"
V105_RECEIPTS = {"v1.0.5": None, **{
    f"5f{origin}": f"v1.0.5:{origin}:{V105_FULL}".encode("ascii")
    for origin in ("R9", "R13", "R13-legacy", *V100_RECEIPTS, *V101_RECEIPTS, *V102_RECEIPTS, *V103_RECEIPTS, *V104_RECEIPTS)
}, **{
    f"5d{origin}": f"v1.0.5:{origin}:{pin}".encode("ascii")
    for receipts, pin in ((V101_RECEIPTS, V105_DELTA1), (V102_RECEIPTS, V105_DELTA2),
                          (V103_RECEIPTS, V105_DELTA3), (V104_RECEIPTS, V105_DELTA4)) for origin in receipts
}}
ADDITIONS = {"src/daemon/releases.cjs", "test/releases.test.mjs"}
AUTO_SOURCE = {
    "Install-Prism.cmd", "Uninstall-Prism.cmd", "Prism-Auto.cmd", "PrismResident.cs",
    "bin/auto.cjs", "bin/resident.cjs", "test/resident.test.mjs", "test/auto.test.mjs",
}
AUTO_MARKERS = (".prism-auto.enabled", ".prism-auto.lock")


def populate(root, files):
    for name, data in files.items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)


def synthetic_release():
    files = {name: b"synthetic v1.0.6/" + name.encode() for name in TARGET_NAMES}
    for name in files:
        if name.endswith((".js", ".cjs", ".mjs")):
            files[name] = b"throw new Error('must not run'); // " + name.encode()
        elif name.endswith(".py"):
            files[name] = b"raise RuntimeError('must not run')\n"
        elif name.endswith(".png"):
            files[name] = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
        elif name.endswith(".json"):
            files[name] = b"{}"
    files["package.json"] = m.canonical({"name": "codex-prism-astra", "version": "1.0.6"})
    files["src/runtime/fonts/provenance.json"] = m.canonical([
        {"file": Path(k).name, "sha256": m.digest(v)} for k, v in sorted(files.items()) if k.endswith(".woff2")])
    return files


class PublicBaseline(unittest.TestCase):
    def test_original_source_and_update_pins(self):
        self.assertEqual(m.V100_ZIP, "dfecbd70cdabd31756c63fb664090ef21da2d39ba42bef0c657dd19f96e9e207")
        self.assertEqual(m.V100_UPDATE, V100_PIN)
        self.assertEqual(len(V100_NAMES), 134)
        self.assertEqual(V100_NAMES, set(m.V101))
        self.assertEqual(V100_NAMES | ADDITIONS, TARGET_NAMES)
        self.assertEqual(m.V101_ZIP, "1057feaf7b8a031deea82a6d7597d34e39b382dad879b694991740e302de02d9")
        self.assertEqual(m.V101_UPDATE, V101_PIN)
        self.assertEqual(m.digest(m.canonical(m.V101)),
                         "abf237b6d323db47a2c5780098db1e910e853cbfce8a6b51b9aae344733418ec")
        # Fingerprint independently taken from the public source / v2 payload, not the test fixtures.
        self.assertEqual(m.digest(m.canonical(m.V100)),
                         "1ba6ca3eacc33ecdf79d8199f1dd510c7ae665f7d3539a62faf4b0fd07651896")
        origins = m.origins()
        self.assertEqual(set(origins), {"R9", "R13", "R13-legacy"} | V100_RECEIPTS.keys() | V101_RECEIPTS.keys()
                         | V102_RECEIPTS.keys() | V103_RECEIPTS.keys() | V104_RECEIPTS.keys() | V105_RECEIPTS.keys())
        self.assertEqual(m.V105_ZIP, "da01948dd9974bce7761cb7b9f1fec712dd355ad68d5ad3a34bda279e4858a7b")
        self.assertEqual(set(m.V105), TARGET_NAMES)
        self.assertEqual(m.digest(m.canonical(m.V105)), "5b2aac79c642eca56b2026202d88c64875635cb43c64c3e3d823394bab221dd4")
        for origin, receipt in V105_RECEIPTS.items():
            self.assertEqual(origins[origin], ("v1.0.5", m.V105, receipt))
            self.assertLessEqual(len(b"rollback:" + m.install_tag(origin, "a" * 64)), 128)
        self.assertEqual(m.V104_ZIP, "d7f529ca74d83a091e1054ab2a97e8a1a69214602692e0ad4b21f3e9c63f2494")
        self.assertEqual(m.digest(m.canonical(m.V104)), "1d15b817caef3af6f2ecfcb7f37f23465c480355042f709ca60c1fe52c4d6705")
        for origin, receipt in V104_RECEIPTS.items():
            self.assertEqual(m.origins()[origin], ("v1.0.4", m.V104, receipt))
            self.assertLessEqual(len(b"rollback:" + m.install_tag(origin, "a" * 64)), 128)
        self.assertEqual(m.V103_ZIP, "7199cacbb6ded521f9a51918cbe284dfb85f7a8fa6ff4f0c25fb577ede3ec960")
        self.assertEqual(m.digest(m.canonical(m.V103)), "b8dc8f9f6c4aa8f5b749bbf1fb56b37f6cd63c2a38421a64a8cc0107db798f39")
        for origin, receipt in V103_RECEIPTS.items():
            self.assertEqual(m.origins()[origin], ("v1.0.3", m.V103, receipt))
            self.assertLessEqual(len(b"rollback:" + m.install_tag(origin, "a" * 64)), 128)
        self.assertEqual(m.V102_ZIP, "3d63efe3865bcbffa91a61c88274893374989205cb5b025a4887102252db9415")
        self.assertEqual((m.V102_UPDATE, m.V102_DELTA), (V102_FULL, V102_DELTA))
        self.assertEqual(m.digest(m.canonical(m.V102)), "4b819fb428c45ff21f65549898a0bee6c92bdce91f683924b6dbf7fb94451674")
        for origin, receipt in V102_RECEIPTS.items():
            self.assertEqual(m.origins()[origin], ("v1.0.2", m.V102, receipt))
            self.assertLessEqual(len(b"rollback:" + m.install_tag(origin, "a" * 64)), 128)
        for origin, receipt in V101_RECEIPTS.items():
            self.assertEqual(m.origins()[origin], ("v1.0.1", m.V101, receipt))
            self.assertLessEqual(len(b"rollback:" + m.install_tag(origin, "a" * 64)), 128)
        for origin, receipt in V100_RECEIPTS.items():
            self.assertEqual(m.origins()[origin], ("v1.0.0", m.V100, receipt))
            self.assertLessEqual(len(b"rollback:" + m.install_tag(origin, "a" * 64)), 128)


class Maintenance(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix="维护 测试 ! & ")
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.root = self.tmp / "孤星 R9"
        self.package = self.tmp / "更新 包.zip"
        self.old = {name: b"synthetic R9/" + name.encode() for name in NAMES}
        self.public = {name: b"synthetic public R13/" + name.encode() for name in R13_NAMES}
        self.new = synthetic_release()
        self.new["LICENSE"] = self.old["LICENSE"]
        self.v101 = {k: self.new[k] for k in V100_NAMES} | {
            "package.json": m.canonical({"name": "codex-prism-astra", "version": "1.0.1"}),
            "README.md": b"previous docs", "prism_maintenance.py": b"# previous maintenance tool",
        }
        self.v102 = self.new | {
            "package.json": m.canonical({"name": "codex-prism-astra", "version": "1.0.2"}),
            "README.md": b"v102 docs", "src/runtime/astra-skin.css": b"/* v102 */",
        }
        self.v103 = self.new | {
            "package.json": m.canonical({"name": "codex-prism-astra", "version": "1.0.3"}),
            "README.md": b"v103 docs",
        }
        self.v104 = self.new | {
            "package.json": m.canonical({"name": "codex-prism-astra", "version": "1.0.4"}),
            "README.md": b"v104 docs",
        }
        self.v105 = self.new | {
            "package.json": m.canonical({"name": "codex-prism-astra", "version": "1.0.5"}),
            "README.md": b"v105 docs",
        }
        self.v100 = self.v101 | {
            "package.json": m.canonical({"name": "codex-prism-astra", "version": "1.0.0"}),
            "README.md": b"old docs", "prism_maintenance.py": b"# original maintenance tool",
            "src/runtime/astra-studio.js": b"// old runtime",
        }
        self.user = {"config.json": b"private", "src/config.json": b"user", "Codex Prism.exe": b"tray",
                     ".git/HEAD": b"private", "src/runtime/custom.js": b"user", "mine.ico": b"icon",
                     "PrismResident.exe": b"unmanaged binary", "bin/custom.cjs": b"local",
                     ".gitignore": b"user git", ".gitattributes": b"custom", "private-proxy.json": b"private"}
        populate(self.root, self.old | self.user)
        for attr, images in (("BASE", self.old), ("R13", self.public), ("V100", self.v100), ("V101", self.v101),
                             ("V102", self.v102), ("V103", self.v103), ("V104", self.v104), ("V105", self.v105)):
            baseline = patch.object(m, attr, m.hashes(images))
            baseline.start()
            self.addCleanup(baseline.stop)
        self.changes = {k: v for k, v in self.new.items() if self.v101.get(k) != v}
        self.delta = m.archive(self.changes, "delta")
        self.raw = m.archive(self.new)
        self.package.write_bytes(self.raw)
        self.pin = m.digest(self.raw)
        capture = contextlib.redirect_stdout(io.StringIO())
        capture.__enter__()
        self.addCleanup(capture.__exit__, None, None, None)

    def run_op(self, action):
        return m.maintain(action, self.root, self.package, self.pin)

    def state(self, expected, prior=None):
        self.assertEqual(m.snapshot(self.root, self.new.keys() | self.user.keys()), expected | self.user)
        self.assertFalse((self.root / m.LOCK).exists())
        self.assertFalse((self.root / m.PENDING).exists())
        self.assertFalse(list(self.root.rglob(".prism-tmp-*")))
        if expected == self.new:
            self.assertTrue((self.root / m.INSTALLED).exists())
        else:
            self.assertEqual(m.read_file(self.root / m.INSTALLED, 128, missing=True), prior)

    def test_roundtrip_and_noops(self):
        self.assertEqual(len(NAMES), 74)
        self.assertEqual(len(R13_NAMES), 112)
        self.assertTrue(NAMES < R13_NAMES < TARGET_NAMES)
        self.assertTrue(AUTO_SOURCE <= m.REQUIRED)
        self.assertTrue({"Check-Prism.cmd", "R10.md", "Prism-Manager.cmd", "src/runtime/astra-fleet.js"} <= m.REQUIRED)
        self.assertEqual(m.MAX_ENTRIES, 144)
        self.assertLessEqual(len(self.new) + 1, m.MAX_ENTRIES)
        m.maintain("backup", self.root)
        self.assertIn("已更新至 v1.0.6", self.run_op("update"))
        self.state(self.new)
        self.assertIn("无需", self.run_op("update"))
        self.user["config.json"] = b"also preserve post-update edits"
        populate(self.root, self.user)
        self.run_op("backup")
        self.run_op("rollback")
        self.state(self.old)
        self.assertIn("无需", self.run_op("rollback"))
        self.assertIn("没有", self.run_op("recover"))
        backups = list(self.root.glob("Prism-backup-*.zip"))
        self.assertEqual(len(backups), 2)
        for path in backups:
            old = "R9" in path.name
            files = self.old if old else self.new
            self.assertEqual(m.unpack(path.read_bytes(), "backup-R9" if old else "backup-v1.0.6", m.hashes(files)), files)
        self.run_op("update")
        self.state(self.new)

    def test_public_r13_roundtrip_with_and_without_legacy_receipt(self):
        populate(self.root, self.public)
        legacy_backup = self.root / "Prism-backup-R9-legacy.zip"
        legacy_backup.write_bytes(b"leave alone")
        self.assertIn("R13", self.run_op("preflight"))
        self.assertFalse(list(self.root.glob("Prism-backup-*-v8-*.zip")))
        self.assertIn("R13", m.maintain("backup", self.root))
        for legacy in (False, True):
            if legacy:
                (self.root / m.INSTALLED).write_bytes(m.LEGACY_RECEIPT)
            self.state(self.public, m.LEGACY_RECEIPT if legacy else None)
            self.assertIn("原 R13", self.run_op("update"))
            self.state(self.new)
            origin = "R13-legacy" if legacy else "R13"
            self.assertEqual((self.root / m.INSTALLED).read_bytes(), m.install_tag(origin, self.pin))
            self.assertIn("R13", self.run_op("rollback"))
            self.state(self.public, m.LEGACY_RECEIPT if legacy else None)
        self.assertEqual(legacy_backup.read_bytes(), b"leave alone")
        self.assertEqual(len(list(self.root.glob("Prism-backup-*-v8-*.zip"))), 2)

    def test_v100_all_receipts_roundtrip_and_old_backups_preserved(self):
        populate(self.root, self.v100)
        old_backups = {f"Prism-backup-{ver}-v2-{m.digest(m.canonical(table))}.zip": b"old " + ver.encode()
                       for ver, table in (("R9", m.BASE), ("R13", m.R13), ("v1.0.0", m.V100))}
        populate(self.root, old_backups)
        receipt = self.root / m.INSTALLED
        for origin, prior in V100_RECEIPTS.items():
            with self.subTest(origin=origin):
                if prior is not None:
                    receipt.write_bytes(prior)
                self.assertIn("v1.0.0 → v1.0.6", self.run_op("preflight"))
                self.state(self.v100, prior)
                self.assertIn("v1.0.0", m.maintain("backup", self.root))
                self.assertIn("已更新至 v1.0.6（原 v1.0.0", self.run_op("update"))
                self.assertEqual(receipt.read_bytes(), f"v1.0.6:{origin}:{self.pin}".encode("ascii"))
                self.assertIn("无需更新", self.run_op("update"))
                self.assertIn("v1.0.6", self.run_op("backup"))
                self.state(self.new)
                self.assertIn("已回滚至 v1.0.0", self.run_op("rollback"))
                self.assertIn("无需回滚", self.run_op("rollback"))
                self.state(self.v100, prior)
                self.assertEqual(m.snapshot(self.root, old_backups), old_backups)
        self.assertEqual(len(list(self.root.glob("Prism-backup-*-v8-*.zip"))), 2)
        self.assertEqual(m.backup(self.root, "v1.0.0", m.V100), self.v100)
        self.assertEqual(m.backup(self.root, "v1.0.6", m.hashes(self.new)), self.new)

    def use_delta(self):
        self.package.write_bytes(self.delta)
        self.pin = m.digest(self.delta)

    def test_v101_roundtrip_full_then_delta_all_receipts(self):
        populate(self.root, self.v101)
        old = self.root / f"Prism-backup-v1.0.1-v3-{m.digest(m.canonical(m.V101))}.zip"
        old.write_bytes(b"old format, leave alone")
        self.assertIn("v1.0.1", m.maintain("backup", self.root))
        self.run_op("update")
        self.state(self.new)
        self.run_op("rollback")
        self.state(self.v101)
        self.use_delta()
        full = self.tmp / "full.zip"
        full.write_bytes(self.raw)
        for origin, prior in V101_RECEIPTS.items():
            with self.subTest(origin=origin):
                if prior:
                    (self.root / m.INSTALLED).write_bytes(prior)
                self.assertIn("预检通过", self.run_op("preflight"))
                self.assertIn("原 v1.0.1", self.run_op("update"))
                self.assertEqual((self.root / m.INSTALLED).read_bytes(), m.install_tag(origin, self.pin))
                self.state(self.new)
                self.assertIn("无需更新", self.run_op("update"))
                self.assertIn("v1.0.6", self.run_op("backup"))
                with self.assertRaises(m.Refused):
                    m.maintain("rollback", self.root, full, m.digest(self.raw))
                self.assertIn("回滚至 v1.0.1", self.run_op("rollback"))
                self.state(self.v101, prior)
        self.assertEqual(old.read_bytes(), b"old format, leave alone")
        self.assertEqual(m.backup(self.root, "v1.0.1", m.V101), self.v101)
        self.assertEqual(m.backup(self.root, "v1.0.6", m.hashes(self.new)), self.new)

    def test_delta_refuses_wrong_origin_drift_conflicts_and_wrong_receipt(self):
        self.use_delta()
        for before in (self.old, self.public, self.v100):
            populate(self.root, before)
            with self.assertRaises(m.Refused):
                self.run_op("update")
            self.state(before)
        populate(self.root, self.v101)
        for name, data in (("LICENSE", b"drift"), ("README.md", b"drift"),
                           (m.INSTALLED, f"v1.0.1:R9:{V100_PIN}".encode()),
                           *((name, self.new[name]) for name in ADDITIONS)):
            path = self.root / name
            path.write_bytes(data)
            for op in ("preflight", "update", "backup", "rollback"):
                with self.assertRaises(m.Refused):
                    self.run_op(op)
            self.assertEqual(path.read_bytes(), data)
            if name in self.v101:
                path.write_bytes(self.v101[name])
            else:
                path.unlink()
        self.assertFalse(list(self.root.glob("Prism-backup-*.zip")))
        self.state(self.v101)
        with patch.object(m, "__file__", str(self.root / "prism_maintenance.py")), self.assertRaisesRegex(m.Refused, "目录外"):
            self.run_op("preflight")

    def test_v102_delta_and_full_receipts(self):
        populate(self.root, self.v102)
        self.use_delta()
        with self.assertRaises(m.Refused):
            self.run_op("preflight")
        delta = m.archive({k: v for k, v in self.new.items() if self.v102[k] != v}, "delta102")
        self.assertEqual(m.read_archive(delta)[1], "v1.0.2")
        for origin in ("v1.0.2", "v1.0.2-R9", "v1.0.2-v1.0.1", "v1.0.2-d-v1.0.1-v1.0.0-R13-legacy"):
            prior = V102_RECEIPTS[origin]
            if prior:
                (self.root / m.INSTALLED).write_bytes(prior)
            for raw in (self.raw, delta):
                self.package.write_bytes(raw)
                self.pin = m.digest(raw)
                self.assertIn("预检通过", self.run_op("preflight"))
                self.assertIn("原 v1.0.2", self.run_op("update"))
                self.assertEqual((self.root / m.INSTALLED).read_bytes(), m.install_tag(origin, self.pin))
                self.state(self.new)
                self.assertIn("回滚至 v1.0.2", self.run_op("rollback"))
                self.state(self.v102, prior)
        (self.root / m.INSTALLED).write_bytes(f"v1.0.2:R9:{V102_DELTA}".encode())
        with self.assertRaises(m.Refused):
            self.run_op("preflight")

    def test_v103_delta_and_full_receipts(self):
        populate(self.root, self.v103)
        delta = m.archive({k: v for k, v in self.new.items() if self.v103[k] != v}, "delta103")
        self.assertEqual(m.read_archive(delta)[1], "v1.0.3")
        for origin in ("v1.0.3", "v1.0.3-R9", "v1.0.3-d-v1.0.1", "v1.0.3-d-v1.0.2-d-v1.0.1-v1.0.0-R13-legacy"):
            prior = V103_RECEIPTS[origin]
            if prior:
                (self.root / m.INSTALLED).write_bytes(prior)
            for raw in (delta, self.raw):
                self.package.write_bytes(raw)
                self.pin = m.digest(raw)
                self.assertIn("预检通过", self.run_op("preflight"))
                self.assertIn("原 v1.0.3", self.run_op("update"))
                self.state(self.new)
                self.assertIn("回滚至 v1.0.3", self.run_op("rollback"))
                self.state(self.v103, prior)
        (self.root / m.INSTALLED).write_bytes(f"v1.0.3:v1.0.2:{V103_DELTA1}".encode())
        with self.assertRaises(m.Refused):
            self.run_op("preflight")

    def test_v104_delta_and_full_receipts(self):
        populate(self.root, self.v104)
        delta = m.archive({k: v for k, v in self.new.items() if self.v104[k] != v}, "delta104")
        self.assertEqual(m.read_archive(delta)[1], "v1.0.4")
        for origin in ("v1.0.4", "4f-R9", "4d-v1.0.1", "4d-v1.0.3-d-v1.0.2-d-v1.0.1-v1.0.0-R13-legacy"):
            prior = V104_RECEIPTS[origin]
            if prior:
                (self.root / m.INSTALLED).write_bytes(prior)
            for raw in (delta, self.raw):
                self.package.write_bytes(raw)
                self.pin = m.digest(raw)
                self.assertIn("预检通过", self.run_op("preflight"))
                self.assertIn("原 v1.0.4", self.run_op("update"))
                self.state(self.new)
                self.assertIn("回滚至 v1.0.4", self.run_op("rollback"))
                self.state(self.v104, prior)
        (self.root / m.INSTALLED).write_bytes(f"v1.0.4:v1.0.2:{V104_DELTA1}".encode())
        with self.assertRaises(m.Refused):
            self.run_op("preflight")

    def test_v105_delta_and_full_receipts(self):
        populate(self.root, self.v105)
        old = self.root / f"Prism-backup-v1.0.5-v7-{m.digest(m.canonical(m.V105))}.zip"
        old.write_bytes(b"old format, leave alone")
        delta = m.archive({k: v for k, v in self.new.items() if self.v105[k] != v}, "delta105")
        self.assertEqual(m.read_archive(delta)[1], "v1.0.5")
        for origin in ("v1.0.5", "5fR9", "5dv1.0.1", "5d4d-v1.0.3-d-v1.0.2-d-v1.0.1-v1.0.0-R13-legacy"):
            prior = V105_RECEIPTS[origin]
            if prior:
                (self.root / m.INSTALLED).write_bytes(prior)
            for raw in (delta, self.raw):
                self.package.write_bytes(raw)
                self.pin = m.digest(raw)
                self.assertIn("v1.0.5 → v1.0.6 预检通过", self.run_op("preflight"))
                self.assertIn("原 v1.0.5", self.run_op("update"))
                self.assertEqual((self.root / m.INSTALLED).read_bytes(), m.install_tag(origin, self.pin))
                self.state(self.new)
                self.assertIn("回滚至 v1.0.5", self.run_op("rollback"))
                self.state(self.v105, prior)
        self.assertEqual(old.read_bytes(), b"old format, leave alone")
        (self.root / m.INSTALLED).write_bytes(f"v1.0.5:v1.0.4:{V105_DELTA3}".encode())
        with self.assertRaisesRegex(m.Refused, "凭据"):
            self.run_op("preflight")

    def test_v105_longest_rollback_journal_recovery(self):
        origin = "5d4d-v1.0.3-d-v1.0.2-d-v1.0.1-v1.0.0-R13-legacy"
        prior = V105_RECEIPTS[origin]
        populate(self.root, self.v105 | {m.INSTALLED: prior})
        self.run_op("update")
        with patch.object(m, "remove_exact", side_effect=OSError("blocked journal removal")), \
                self.assertRaisesRegex(m.Refused, "recover"):
            self.run_op("rollback")
        record = b"rollback:" + m.install_tag(origin, self.pin)
        self.assertEqual(len(record), 128)
        self.assertEqual((self.root / m.PENDING).read_bytes(), record)
        self.run_op("recover")
        self.state(self.new)
        self.run_op("rollback")
        self.state(self.v105, prior)

    def test_delta_both_directions_interrupted(self):
        self.use_delta()
        origin = "v1.0.1-v1.0.0-R13-legacy"
        prior = V101_RECEIPTS[origin]
        populate(self.root, self.v101 | {m.INSTALLED: prior})
        real = m.publish
        for op, before in (("update", self.v101), ("rollback", self.new)):
            if op == "rollback":
                self.run_op("update")
            broken = False
            def interrupt(path, *args):
                nonlocal broken
                if broken:
                    raise OSError("disk error")
                real(path, *args)
                if path == self.root / "package.json":
                    broken = True
                    raise KeyboardInterrupt()
            with patch.object(m, "publish", interrupt), self.assertRaisesRegex(m.Refused, "recover"):
                self.run_op(op)
            self.assertTrue((self.root / m.PENDING).exists())
            (self.root / "LICENSE").write_bytes(b"unknown drift")
            with self.assertRaises(m.Refused):
                self.run_op("recover")
            (self.root / "LICENSE").write_bytes(self.new["LICENSE"])
            with patch.object(m, "health_check", side_effect=AssertionError("no Node on recover")):
                self.run_op("recover")
            self.state(before, prior)
        self.run_op("rollback")
        self.state(self.v101, prior)

    def test_delta_format_and_packer(self):
        src, base, out = self.tmp / "source", self.tmp / "base.zip", self.tmp / "delta.zip"
        populate(src, self.new | self.user)
        base.write_bytes(b"synthetic baseline")
        with patch.object(m, "V100_ZIP", m.digest(base.read_bytes())), self.assertRaises(m.Refused):
            m.pack(src, base, out, delta=True)
        with patch.object(m, "V105_ZIP", m.digest(base.read_bytes())):
            latest = self.tmp / "delta105.zip"
            m.pack(src, base, latest, delta=True)
            changes = {k: v for k, v in self.new.items() if self.v105[k] != v}
            self.assertEqual(latest.read_bytes(), m.archive(changes, "delta105"))
        with patch.object(m, "V101_ZIP", m.digest(base.read_bytes())):
            m.pack(src, base, out, delta=True)
            self.assertEqual(out.read_bytes(), self.delta)
            (src / "LICENSE").unlink()
            with self.assertRaises(m.Refused):
                m.pack(src, base, self.tmp / "other.zip", delta=True)
        with zipfile.ZipFile(out) as z:
            manifest = json.loads(z.read("manifest.json"))
            self.assertEqual(manifest["kind"], "delta")
            self.assertEqual(manifest["bases"], {"v1.0.1": m.V101})
            self.assertEqual(manifest["files"], m.hashes(self.new))
            self.assertEqual(set(z.namelist()), {"manifest.json"} | {"payload/" + k for k in self.changes})
        for name in (*ADDITIONS, "package.json"):
            with self.assertRaises(m.Refused):
                m.unpack(m.archive({k: v for k, v in self.changes.items() if k != name}, "delta"))
        for bad in ({"LICENSE": self.new["LICENSE"]}, {"config.json": b"private"}, {"../evil": b"bad"}):
            with self.assertRaises(m.Refused):
                m.unpack(m.archive(self.changes | bad, "delta"))
        with self.assertRaises(m.Refused):
            m.unpack(m.archive(self.changes))
        # Enforce the full rollback archive limit even if the delta alone fits.
        with patch.object(m, "MAX_ARCHIVE", len(self.delta)), self.assertRaises(m.Refused):
            m.expand_delta(self.v101, self.changes)

    def test_v100_rejects_drift_nonpublic_tags_and_previous_journal(self):
        populate(self.root, self.v100)
        receipt = self.root / m.INSTALLED
        valid = V100_RECEIPTS["v1.0.0-R13-legacy"]
        for invalid in (m.LEGACY_RECEIPT, V100_PIN.encode(), valid + b"\n", valid.upper(),
                        valid.replace(b"R13-legacy", b"R14"), valid.replace(b"v1.0.0", b"v1.0.5"),
                        valid.replace(b"v1.0.0", b"v1.0.6"),
                        valid.replace(V100_PIN.encode(), m.V100_ZIP.encode()), m.install_tag("R9", self.pin)):
            with self.subTest(invalid=invalid):
                receipt.write_bytes(invalid)
                for op in ("preflight", "update", "backup", "rollback"):
                    with self.assertRaises(m.Refused):
                        self.run_op(op)
                with self.assertRaises(m.Refused):
                    m.maintain("backup", self.root)
                self.state(self.v100, invalid)
        receipt.write_bytes(valid)
        pending = self.root / m.PENDING
        pending.write_bytes(b"update:" + valid)
        for op in ("preflight", "update", "rollback", "recover"):
            with self.assertRaises(m.Refused):
                self.run_op(op)
        self.assertEqual(pending.read_bytes(), b"update:" + valid)
        pending.unlink()
        for name in ("README.md", "src/runtime/astra-studio.js", "test/maintenance_test.py"):
            for data in (None, b"local changes"):
                path = self.root / name
                if data is None:
                    path.unlink()
                else:
                    path.write_bytes(data)
                with self.assertRaises(m.Refused):
                    self.run_op("update")
                self.assertEqual(m.read_file(path, missing=True), data)
                path.write_bytes(self.v100[name])
        self.assertFalse(list(self.root.glob("Prism-backup-*.zip")))
        self.state(self.v100, valid)

    def test_v100_recover_after_receipt_change_in_both_directions(self):
        origin = "v1.0.0-R13-legacy"
        prior = V100_RECEIPTS[origin]
        populate(self.root, self.v100 | {m.INSTALLED: prior})
        real = m.publish
        tag = m.install_tag(origin, self.pin)
        for action, before, during in (("update", prior, tag), ("rollback", tag, prior)):
            if action == "rollback":
                self.run_op("update")
            broken = False
            def fail(path, *args):
                nonlocal broken
                if broken:
                    raise OSError("persistent error")
                real(path, *args)
                if path == self.root / m.INSTALLED:
                    broken = True
                    raise KeyboardInterrupt()
            with patch.object(m, "publish", fail), self.assertRaisesRegex(m.Refused, "recover"):
                self.run_op(action)
            self.assertEqual((self.root / m.PENDING).read_bytes(), action.encode() + b":" + tag)
            self.assertEqual((self.root / m.INSTALLED).read_bytes(), during)
            (self.root / m.INSTALLED).write_bytes(V100_RECEIPTS["v1.0.0-R9"])
            with self.assertRaisesRegex(m.Refused, "凭据漂移"):
                self.run_op("recover")
            (self.root / m.INSTALLED).write_bytes(during)
            self.run_op("recover")
            self.assertEqual((self.root / m.INSTALLED).read_bytes(), before)
            self.state(self.v100 if action == "update" else self.new, before)
        self.run_op("rollback")
        self.state(self.v100, prior)

    def test_hotfix_unknown_receipt_and_new_path_refused(self):
        populate(self.root, self.public)
        for name in ("src/runtime/astra-capsule.js", "src/runtime/codex-prism-client.js", "test/astra-deck.cjs",
                     "test/astra-capsule.cjs", "bin/manager.cjs", m.INSTALLED):
            with self.subTest(name=name):
                path = self.root / name
                path.write_bytes(b"0" * 64)
                for op in ("preflight", "update", "rollback"):
                    with self.assertRaises(m.Refused):
                        self.run_op(op)
                with self.assertRaises(m.Refused):
                    m.maintain("backup", self.root)
                self.assertEqual(path.read_bytes(), b"0" * 64)
                if name in self.public:
                    path.write_bytes(self.public[name])
                else:
                    path.unlink()
        self.assertFalse(list(self.root.glob("Prism-backup-*.zip")))
        self.state(self.public)

    def test_preflight_checks_disk_and_untrusted_code_without_running_it(self):
        trap = self.tmp / "executed"
        payload = self.new | {
            "bin/manager.cjs": f"require('node:fs').writeFileSync({json.dumps(str(trap))}, 'ran')".encode(),
            "prism_maintenance.py": f"open({str(trap)!r},'w').close()".encode(),
            "test/astra-r15.test.mjs": b"import 'never-resolve-this-package';",
        }
        raw = m.archive(payload)
        self.package.write_bytes(raw)
        self.pin = m.digest(raw)
        with patch.object(m.shutil, "disk_usage") as usage:
            usage.return_value.free = 0
            with self.assertRaisesRegex(m.Refused, "空间不足"):
                self.run_op("update")
        with patch.dict(os.environ, {"NODE_OPTIONS": "--require=does-not-exist", "NODE_PATH": str(self.root)}):
            self.assertIn("预检通过", self.run_op("preflight"))
            self.assertFalse(list(self.root.glob("Prism-backup-*.zip")))
            self.state(self.old)
            self.run_op("update")
            self.run_op("rollback")
        self.assertFalse(trap.exists())
        self.state(self.old)

    def test_preflight_refuses_local_node_and_read_only_target(self):
        fake = self.root / ("node.exe" if os.name == "nt" else "node")
        fake.write_bytes(b"must not run")
        fake.chmod(0o700)
        with patch.object(m.os, "get_exec_path", return_value=[".", str(self.root)]), \
                patch.object(m.subprocess, "run") as run, self.assertRaisesRegex(m.Refused, "Node.js"):
            self.run_op("preflight")
        run.assert_not_called()
        access = m.os.access
        def blocked(path, mode):
            return False if path == self.root / "README.md" else access(path, mode)
        with patch.object(m.os, "access", blocked), self.assertRaisesRegex(m.Refused, "README.md"):
            self.run_op("update")
        self.assertFalse(list(self.root.glob("Prism-backup-*.zip")))
        self.state(self.old)

    def test_old_pending_and_malformed_rollback_receipt_refused(self):
        populate(self.root, self.public)
        pending = self.root / m.PENDING
        pending.write_bytes(b"update:" + m.LEGACY_RECEIPT)
        for op in ("update", "recover", "rollback"):
            with self.assertRaises(m.Refused):
                self.run_op(op)
        self.assertEqual(pending.read_bytes(), b"update:" + m.LEGACY_RECEIPT)
        pending.unlink()
        self.run_op("update")
        for tag in (self.pin.encode(), m.install_tag("R14", self.pin), m.install_tag("R13", "a" * 64)):
            (self.root / m.INSTALLED).write_bytes(tag)
            with self.assertRaises(m.Refused):
                self.run_op("rollback")
            self.state(self.new)

    def test_package_health_failures_are_precommit(self):
        for name, bad in (("package.json", self.v100["package.json"]),
                          ("package.json", b'{"name":"codex-prism-astra","version":"13.0.0"}'),
                          ("src/runtime/astra-studio.js", b"const = ;"), ("bin/auto.cjs", b"function("),
                          ("test/astra-r15.test.mjs", b"import {"), ("preview.png", b"no PNG"),
                          ("src/runtime/astra-studio.css", b" "), ("src/runtime/fonts/provenance.json", b"[]"),
                          ("prism_maintenance.py", b"def :"), ("config.example.json", b'{"k":0,"k":1}'),
                          ("config.example.json", b'{"k": NaN}'), ("config.example.json", b"not json")):
            with self.subTest(name=name):
                raw = m.archive(self.new | {name: bad})
                self.package.write_bytes(raw)
                with self.assertRaises(m.Refused):
                    m.maintain("update", self.root, self.package, m.digest(raw))
                self.assertFalse(list(self.root.glob("Prism-backup-*.zip")))
                self.state(self.old)

    def test_post_install_health_failure_automatically_restores_each_origin(self):
        real = m.health_check
        for before, prior in ((self.old, None), (self.public, None), (self.public, m.LEGACY_RECEIPT),
                              *((self.v100, value) for value in V100_RECEIPTS.values())):
            populate(self.root, before)
            if prior is not None:
                (self.root / m.INSTALLED).write_bytes(prior)
            else:
                (self.root / m.INSTALLED).unlink(missing_ok=True)
            seen = []
            def broken(root, files):
                seen.append(files)
                if len(seen) == 2:
                    self.assertIsNot(files, seen[0])
                    self.assertEqual(m.snapshot(root, self.new), self.new)
                    self.assertTrue((root / m.PENDING).exists() and (root / m.INSTALLED).exists())
                    raise m.Refused("postflight failure")
                return real(root, files)
            with patch.object(m, "health_check", broken), self.assertRaisesRegex(m.Refused, "已恢复到操作前版本.*postflight"):
                self.run_op("update")
            self.assertEqual(len(seen), 2)
            self.state(before, prior)

    def test_post_install_failure_and_interrupted_legacy_recovery(self):
        populate(self.root, self.public | {m.INSTALLED: m.LEGACY_RECEIPT})
        real = m.publish
        def block_legacy(path, data, *args):
            if path == self.root / m.INSTALLED and data == m.LEGACY_RECEIPT:
                raise OSError("blocked restore")
            real(path, data, *args)
        with patch.object(m, "health_check", side_effect=[None, OSError("postflight")]), \
                patch.object(m, "publish", block_legacy), self.assertRaisesRegex(m.Refused, "recover"):
            self.run_op("update")
        self.assertTrue((self.root / m.PENDING).exists())
        with patch.object(m, "health_check", side_effect=AssertionError("recovery must not require Node")):
            self.run_op("recover")
        self.state(self.public, m.LEGACY_RECEIPT)
        self.run_op("update")
        real_remove = m.remove_exact
        def interrupt(path, *args):
            if path == self.root / m.PENDING:
                raise OSError("blocked journal removal")
            real_remove(path, *args)
        with patch.object(m, "remove_exact", interrupt), self.assertRaisesRegex(m.Refused, "recover"):
            self.run_op("rollback")
        self.run_op("recover")
        self.state(self.new)
        self.run_op("rollback")
        self.state(self.public, m.LEGACY_RECEIPT)

    def test_packer_exact_and_reproducible(self):
        src = self.tmp / "合成源码"
        populate(src, self.new | self.user)
        base = self.tmp / "synthetic.zip"
        base.write_bytes(b"synthetic baseline")
        out = self.tmp / "分发.zip"
        with self.assertRaises(m.Refused):
            m.pack(src, base, out)
        for attr in ("R13_ZIP", "V100_ZIP", "V101_ZIP", "V102_ZIP", "V103_ZIP", "V104_ZIP", "V105_ZIP"):
            with patch.object(m, attr, m.digest(base.read_bytes())):
                other = self.tmp / (attr + ".zip")
                m.pack(src, base, other)
                self.assertEqual(other.read_bytes(), self.raw)
        with patch.object(m, "R9_ZIP", m.digest(base.read_bytes())):
            m.pack(src, base, out)
            self.assertEqual(out.read_bytes(), self.raw)
            with self.assertRaises(m.Refused):
                m.pack(src, base, out)
            with self.assertRaises(m.Refused):
                m.pack(src, base, src / "out.zip")
            (src / "PERF.md").unlink()
            with self.assertRaises(m.Refused):
                m.pack(src, base, self.tmp / "other.zip")
        with zipfile.ZipFile(out) as z:
            manifest = json.loads(z.read("manifest.json"))
            self.assertEqual(manifest["format"], "codex-prism/astra-v1.0.6/8")
            self.assertEqual(manifest["bases"], {"R9": m.BASE, "R13": m.R13, "v1.0.0": m.V100, "v1.0.1": m.V101,
                                                 "v1.0.2": m.V102, "v1.0.3": m.V103, "v1.0.4": m.V104, "v1.0.5": m.V105})
            self.assertEqual(manifest["files"], m.hashes(self.new))

    def test_pin_and_missing_files(self):
        for pin in (None, "", "?" * 64, "a" * 64):
            with self.assertRaises(m.Refused):
                m.maintain("update", self.root, self.package, pin)
        self.package.write_bytes(self.raw[:-1])
        with self.assertRaises(m.Refused):
            self.run_op("update")
        self.state(self.old)
        for name in ("README.md", "Maintain-Prism.cmd", "CREDITS.md", "Ad-Astra-MIT.txt", "preview.png", *AUTO_SOURCE):
            with self.subTest(name=name), self.assertRaises(m.Refused):
                m.unpack(m.archive({k: v for k, v in self.new.items() if k != name}))
        for name in ("R10.md", "Check-Prism.cmd", "Prism-Manager.cmd", "src/runtime/astra-drafts.css"):
            with self.subTest(name=name), self.assertRaises(m.Refused):
                m.unpack(m.archive({k: v for k, v in self.new.items() if k != name}))
        with self.assertRaisesRegex(m.Refused, "ZIP 目录异常"):
            m.unpack(m.archive({str(n): b"a" for n in range(m.MAX_ENTRIES)}))

    def test_untrusted_names_even_with_matching_digest(self):
        for path in ("../elsewhere", "config.json", "CON", "README.md:alt", "src/runtime/new.js", "README.MD",
                     r"..\evil", "foo.", "/abs", "D:/path", ".git/hooks/pre-commit", "src/../README.md", "a//b",
                     "PrismResident.exe", "bin/custom.cjs", "install-prism.cmd", ".gitignore", ".gitattributes",
                     "private-proxy.json", m.PENDING, m.INSTALLED, *AUTO_MARKERS):
            with self.subTest(path=path):
                raw = m.archive(self.new | {path: b"x"})
                self.package.write_bytes(raw)
                with self.assertRaises(m.Refused):
                    m.maintain("update", self.root, self.package, m.digest(raw))
        self.state(self.old)

    def test_zip_metadata_bombs_duplicates_manifest(self):
        for mode in ("compressed", "duplicate", "link", "comment", "manifest", "oversized"):
            with self.subTest(mode=mode), warnings.catch_warnings():
                warnings.simplefilter("ignore", UserWarning)
                out = io.BytesIO()
                with zipfile.ZipFile(io.BytesIO(self.raw)) as src, zipfile.ZipFile(out, "w") as dst:
                    for entry in src.infolist():
                        data = src.read(entry)
                        if entry.filename == "payload/README.md":
                            if mode == "compressed":
                                entry.compress_type = zipfile.ZIP_DEFLATED
                            if mode == "duplicate":
                                dst.writestr(entry, data)
                            if mode == "link":
                                entry.external_attr = 0o120777 << 16
                            if mode == "oversized":
                                data = bytes(m.MAX_FILE + 1)
                        if mode == "manifest" and entry.filename == "manifest.json":
                            data = b'{"files":{},"files":{}}'
                        dst.writestr(entry, data)
                    if mode == "comment":
                        dst.comment = b"forbidden"
                with self.assertRaises(m.Refused):
                    m.unpack(out.getvalue())
        with self.assertRaises(m.Refused):
            m.unpack(self.raw + b"trailing")

    def test_drift_existing_addition_and_receipt(self):
        for name in ("README.md", "PERF.md", *AUTO_SOURCE):
            path = self.root / name
            path.write_bytes(self.new[name])
            with self.assertRaises(m.Refused):
                self.run_op("update")
            self.assertEqual(path.read_bytes(), self.new[name])
            if name in self.old:
                path.write_bytes(self.old[name])
            else:
                path.unlink()
        self.run_op("update")
        path = self.root / "MAINTENANCE.md"
        path.write_bytes(b"drift")
        with self.assertRaises(m.Refused):
            self.run_op("rollback")
        self.assertEqual(path.read_bytes(), b"drift")
        path.write_bytes(self.new[path.name])
        (self.root / m.INSTALLED).unlink()
        with self.assertRaises(m.Refused):
            self.run_op("rollback")
        self.assertEqual(m.snapshot(self.root, self.new), self.new)

    def test_lock_refusal_and_release(self):
        for lock in m.PID, m.LOCK:
            path = self.root / lock
            path.write_bytes(b"do not remove")
            for op in ("backup", "preflight", "update", "rollback", "recover"):
                with self.assertRaises(m.Refused):
                    self.run_op(op)
            self.assertEqual(path.read_bytes(), b"do not remove")
            path.unlink()
        with m.exclusive(self.root):
            self.assertTrue((self.root / m.LOCK).exists())
            with self.assertRaises(m.Refused):
                self.run_op("update")
        self.state(self.old)

    def test_auto_marker_blocks_every_entry_before_lock(self):
        base = self.tmp / "synthetic.zip"
        base.write_bytes(b"synthetic baseline")
        out = self.tmp / "blocked.zip"
        self.run_op("update")
        for name in AUTO_MARKERS:
            marker = self.root / name
            for directory in (False, True):
                if directory:
                    marker.mkdir()
                else:
                    marker.write_bytes(b"")
                with self.subTest(marker=name, directory=directory), patch.object(m.os, "open", wraps=os.open) as op:
                    for action in ("backup", "preflight", "update", "rollback", "recover"):
                        with self.assertRaises(m.Refused):
                            self.run_op(action)
                    with self.assertRaises(m.Refused):
                        m.maintain("backup", self.root)
                    with patch.object(m, "R9_ZIP", m.digest(base.read_bytes())), self.assertRaises(m.Refused):
                        m.pack(self.root, base, out)
                    op.assert_not_called()  # No transient .prism-maint.lock either.
                    self.assertFalse(out.exists())
                    self.assertFalse(list(self.root.glob("Prism-backup-R10*.zip")))
                    self.state(self.new)
                if directory:
                    marker.rmdir()
                else:
                    self.assertEqual(marker.read_bytes(), b"")
                    marker.unlink()

    def test_auto_marker_after_lock_blocks_backup(self):
        real = os.open
        marker = self.root / ".prism-auto.lock"
        def race(path, *args):
            fd = real(path, *args)
            if path == self.root / m.LOCK:
                marker.write_bytes(b"busy")
            return fd
        with patch.object(m.os, "open", race), self.assertRaisesRegex(m.Refused, marker.name):
            self.run_op("update")
        self.assertEqual(marker.read_bytes(), b"busy")
        self.assertFalse(list(self.root.glob("Prism-backup-*.zip")))
        self.state(self.old)

    def test_auto_marker_during_commit_blocks_replacement_and_recovery(self):
        real = m.read_file
        readme = self.root / "README.md"
        for action, expected, name in (("update", self.old, AUTO_MARKERS[0]), ("rollback", self.new, AUTO_MARKERS[1])):
            if action == "rollback":
                self.run_op("update")
            marker = self.root / name
            def race(path, *args, **kwargs):
                data = real(path, *args, **kwargs)
                if path == readme and not marker.exists() and list(self.root.glob(".prism-tmp-*")):
                    marker.write_bytes(b"busy")  # After staging, immediately before replacement.
                return data
            with patch.object(m, "read_file", race), self.assertRaisesRegex(m.Refused, "recover"):
                self.run_op(action)
            self.assertEqual(readme.read_bytes(), expected["README.md"])
            self.assertEqual(marker.read_bytes(), b"busy")
            with self.assertRaises(m.Refused):
                self.run_op("recover")
            self.assertTrue((self.root / m.PENDING).exists())
            marker.unlink()
            self.run_op("recover")
            self.state(expected)

    def test_pid_appears_during_commit(self):
        real = m.publish
        pid = self.root / m.PID
        def conflict(path, *args):
            if path == self.root / "README.md":
                pid.write_bytes(b"running")
            real(path, *args)
        with patch.object(m, "publish", conflict), self.assertRaisesRegex(m.Refused, "recover"):
            self.run_op("update")
        self.assertEqual((self.root / "README.md").read_bytes(), self.old["README.md"])
        self.assertEqual(pid.read_bytes(), b"running")
        self.assertTrue((self.root / m.PENDING).exists())
        pid.unlink()
        self.run_op("recover")
        self.state(self.old)

    def test_drift_between_backup_and_commit(self):
        real = m.backup
        def drift(*args):
            result = real(*args)
            (self.root / "PERF.md").write_bytes(self.new["PERF.md"])
            return result
        with patch.object(m, "backup", drift), self.assertRaisesRegex(m.Refused, "备份期间"):
            self.run_op("update")
        self.assertEqual((self.root / "PERF.md").read_bytes(), self.new["PERF.md"])
        self.assertFalse((self.root / m.PENDING).exists())
        self.assertEqual(m.snapshot(self.root, self.old), self.old)

    def test_tampered_backup_blocks_rollback(self):
        self.run_op("update")
        path = next(self.root.glob("Prism-backup-R9-*.zip"))
        path.write_bytes(m.archive(self.old | {"README.md": b"tampered"}, "backup-R9"))
        with self.assertRaises(m.Refused):
            self.run_op("rollback")
        self.state(self.new)

    def test_fail_once_and_restore_both_directions(self):
        real = m.publish
        for action, expected in (("update", self.old), ("rollback", self.new)):
            if action == "rollback":
                self.run_op("update")
            def fail(path, *args):
                if path == self.root / "README.md":
                    raise OSError("simulated sharing violation")
                real(path, *args)
            with patch.object(m, "publish", fail), self.assertRaisesRegex(m.Refused, "已恢复到操作前"):
                self.run_op(action)
            self.state(expected)

    def test_interrupted_both_directions_and_mismatched_recovery(self):
        real = m.publish
        for action, expected in (("update", self.old), ("rollback", self.new)):
            if action == "rollback":
                self.run_op("update")
            broken = False
            def fail_after(path, *args):
                nonlocal broken
                if broken:
                    raise OSError("persistent disk error")
                real(path, *args)
                if path == self.root / "README.md":
                    broken = True
                    raise KeyboardInterrupt()
            with patch.object(m, "publish", fail_after), self.assertRaisesRegex(m.Refused, "recover"):
                self.run_op(action)
            self.assertTrue((self.root / m.PENDING).exists())
            with self.assertRaisesRegex(m.Refused, "recover"):
                self.run_op(action)
            other = m.archive(self.new | {"NOTICE": b"other"})
            path = self.tmp / "other.zip"
            path.write_bytes(other)
            with self.assertRaises(m.Refused):
                m.maintain("recover", self.root, path, m.digest(other))
            self.run_op("recover")
            self.state(expected)

    def test_recovery_never_overwrites_unknown_drift(self):
        self.run_op("backup")
        (self.root / m.PENDING).write_bytes(b"update:" + m.install_tag("R9", self.pin))
        drift = self.root / "README.md"
        drift.write_bytes(b"unexpected")
        with self.assertRaises(m.Refused):
            self.run_op("recover")
        self.assertEqual(drift.read_bytes(), b"unexpected")
        self.assertTrue((self.root / m.PENDING).exists())

    def test_hardlink_refusal(self):
        other = self.tmp / "untouched"
        os.link(self.root / "NOTICE", other)
        with self.assertRaises(m.Refused):
            self.run_op("update")
        self.assertEqual(other.read_bytes(), self.old["NOTICE"])

    def test_directory_redirect_refusal(self):
        sub = self.root / "src"
        dest = self.tmp / "redirect"
        sub.rename(dest)
        if os.name == "nt":
            # Use controlled, simple relative names; no test paths interpolated into shell syntax.
            subprocess.run([os.environ["SystemRoot"] + r"\System32\cmd.exe", "/d", "/c", "mklink", "/J", "src", r"..\redirect"],
                           cwd=self.root, check=True, stdout=subprocess.DEVNULL)
        else:
            sub.symlink_to(dest, target_is_directory=True)
        try:
            with self.assertRaises(m.Refused):
                self.run_op("update")
            with self.assertRaises(m.Refused):
                m.inspect(sub / "runtime" / "style.css")
            self.assertEqual((dest / "runtime" / "style.css").read_bytes(), self.old["src/runtime/style.css"])
        finally:
            if os.name == "nt":
                sub.rmdir()
            else:
                sub.unlink()

    @unittest.skipUnless(os.name == "nt", "Windows only")
    def test_cmd_menu_and_unsafe_windows_paths(self):
        for path in (r"\\host\share", r"\\?\D:\root", r"D:test", r"D:\file:stream", "CON.txt", "file. "):
            with self.assertRaises(m.Refused):
                m.local(path)
        for name in ("Maintain-Prism.cmd", "prism_maintenance.py"):
            shutil.copyfile(HERE / name, self.tmp / name)
        # Feed only the exit choice. No real installation, no shell file path interpolation.
        result = subprocess.run([os.environ["SystemRoot"] + r"\System32\cmd.exe", "/d", "/c", "Maintain-Prism.cmd"],
                                input=b"0\r\n\r\n", cwd=self.tmp, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn(b"R13", result.stdout)

    def test_menu_handles_quoted_paths(self):
        with patch("builtins.input", side_effect=["2", f'"{self.root}"', str(self.package), self.pin.upper()]):
            m.menu()
        self.state(self.new)


if __name__ == "__main__":
    unittest.main(verbosity=2)
