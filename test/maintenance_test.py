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
R15_NAMES = NAMES | m.REQUIRED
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
    files = {name: b"synthetic R15/" + name.encode() for name in R15_NAMES}
    for name in files:
        if name.endswith((".js", ".cjs", ".mjs")):
            files[name] = b"throw new Error('must not run'); // " + name.encode()
        elif name.endswith(".py"):
            files[name] = b"raise RuntimeError('must not run')\n"
        elif name.endswith(".png"):
            files[name] = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
        elif name.endswith(".json"):
            files[name] = b"{}"
    files["package.json"] = m.canonical({"name": "codex-prism-astra", "version": "1.0.0"})
    files["src/runtime/fonts/provenance.json"] = m.canonical([
        {"file": Path(k).name, "sha256": m.digest(v)} for k, v in sorted(files.items()) if k.endswith(".woff2")])
    return files


class Maintenance(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix="维护 测试 ! & ", dir=HERE)
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.root = self.tmp / "孤星 R9"
        self.package = self.tmp / "更新 包.zip"
        self.old = {name: b"synthetic R9/" + name.encode() for name in NAMES}
        self.public = {name: b"synthetic public R13/" + name.encode() for name in R13_NAMES}
        self.new = synthetic_release()
        self.new["LICENSE"] = self.old["LICENSE"]
        self.user = {"config.json": b"private", "src/config.json": b"user", "Codex Prism.exe": b"tray",
                     ".git/HEAD": b"private", "src/runtime/custom.js": b"user", "mine.ico": b"icon",
                     "PrismResident.exe": b"unmanaged binary", "bin/custom.cjs": b"local",
                     ".gitignore": b"user git", ".gitattributes": b"custom", "private-proxy.json": b"private"}
        populate(self.root, self.old | self.user)
        for attr, images in (("BASE", self.old), ("R13", self.public)):
            baseline = patch.object(m, attr, m.hashes(images))
            baseline.start()
            self.addCleanup(baseline.stop)
        self.raw = m.archive(self.new)
        self.package.write_bytes(self.raw)
        self.pin = m.digest(self.raw)
        capture = contextlib.redirect_stdout(io.StringIO())
        capture.__enter__()
        self.addCleanup(capture.__exit__, None, None, None)

    def run_op(self, action):
        return m.maintain(action, self.root, self.package, self.pin)

    def state(self, expected, legacy=False):
        self.assertEqual(m.snapshot(self.root, self.new.keys() | self.user.keys()), expected | self.user)
        self.assertFalse((self.root / m.LOCK).exists())
        self.assertFalse((self.root / m.PENDING).exists())
        self.assertFalse(list(self.root.rglob(".prism-tmp-*")))
        self.assertEqual((self.root / m.INSTALLED).exists(), expected == self.new or legacy)
        if legacy:
            self.assertEqual((self.root / m.INSTALLED).read_bytes(), m.LEGACY_RECEIPT)

    def test_roundtrip_and_noops(self):
        self.assertEqual(len(NAMES), 74)
        self.assertEqual(len(R13_NAMES), 112)
        self.assertTrue(NAMES < R13_NAMES < R15_NAMES)
        self.assertTrue(AUTO_SOURCE <= m.REQUIRED)
        self.assertTrue({"Check-Prism.cmd", "R10.md", "Prism-Manager.cmd", "src/runtime/astra-fleet.js"} <= m.REQUIRED)
        self.assertEqual(m.MAX_ENTRIES, 144)
        self.assertLessEqual(len(self.new) + 1, m.MAX_ENTRIES)
        m.maintain("backup", self.root)
        self.assertIn("已更新至 v1.0.0", self.run_op("update"))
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
            self.assertEqual(m.unpack(path.read_bytes(), "backup-R9" if old else "backup-v1.0.0", m.hashes(files)), files)
        self.run_op("update")
        self.state(self.new)

    def test_public_r13_roundtrip_with_and_without_legacy_receipt(self):
        populate(self.root, self.public)
        legacy_backup = self.root / "Prism-backup-R9-legacy.zip"
        legacy_backup.write_bytes(b"leave alone")
        self.assertIn("R13", self.run_op("preflight"))
        self.assertFalse(list(self.root.glob("Prism-backup-*-v2-*.zip")))
        self.assertIn("R13", m.maintain("backup", self.root))
        for legacy in (False, True):
            if legacy:
                (self.root / m.INSTALLED).write_bytes(m.LEGACY_RECEIPT)
            self.state(self.public, legacy)
            self.assertIn("原 R13", self.run_op("update"))
            self.state(self.new)
            origin = "R13-legacy" if legacy else "R13"
            self.assertEqual((self.root / m.INSTALLED).read_bytes(), m.install_tag(origin, self.pin))
            self.assertIn("R13", self.run_op("rollback"))
            self.state(self.public, legacy)
        self.assertEqual(legacy_backup.read_bytes(), b"leave alone")
        self.assertEqual(len(list(self.root.glob("Prism-backup-*-v2-*.zip"))), 2)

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
        for name, bad in (("package.json", b'{"name":"codex-prism-astra","version":"13.0.0"}'),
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
        for before, legacy in ((self.old, False), (self.public, False), (self.public, True)):
            populate(self.root, before)
            if legacy:
                (self.root / m.INSTALLED).write_bytes(m.LEGACY_RECEIPT)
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
            self.state(before, legacy)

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
        self.state(self.public, True)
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
        self.state(self.public, True)

    def test_packer_exact_and_reproducible(self):
        src = self.tmp / "合成源码"
        populate(src, self.new | self.user)
        base = self.tmp / "synthetic.zip"
        base.write_bytes(b"synthetic baseline")
        out = self.tmp / "分发.zip"
        with self.assertRaises(m.Refused):
            m.pack(src, base, out)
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
            self.assertEqual(json.loads(z.read("manifest.json"))["files"], m.hashes(self.new))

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
