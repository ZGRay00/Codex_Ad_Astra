"""Offline maintenance for Codex Prism Astra R9 -> R10.2. Python >= 3.10."""
import argparse
from contextlib import contextmanager
from hashlib import sha256
import io
import json
import os
from pathlib import Path
import re
import secrets
import stat
import struct
import sys
from zipfile import ZIP_STORED, ZipFile, ZipInfo

if os.name == "nt":
    import ctypes
    _kernel = ctypes.WinDLL("kernel32", use_last_error=True)

# Pinned from the reviewed R9 distribution; never learn writable paths from a ZIP.
R9_ZIP = "2501548ef83382b943a5e84ff30438f11251d65e3da00e935798a7ccb913a9fd"
BASE = {
    "Ad-Astra-MIT.txt": "3a098b70eaf9f903867110ffecf478d995f22485d53528a65d1fc74f3abc24f9",
    "LICENSE": "49c1788213b2281d8b4f85188a63ac8e8e202728d6b6e78f25bfb222b85c686b",
    "NOTICE": "0b156d113d9af6f57ba8185ed196697525e3d25fee6c4cc2a734d3e54353e7dd",
    "PrismDesktop.cs": "ab2ea5d4a101f08a08adf1f7294a27d1749784dce628c9df839cc98ab46f31ff",
    "README.md": "4d856e63c6a216dc6361de35c89d1975ab97b0b1507cb415e9ee9db79de239a0",
    "Start-Prism.cmd": "65f9df2fb745028bbc37d6080bef39938a53ddcffeefaf719232336730a317a1",
    "THIRD_PARTY_NOTICES.md": "5ecf72b0bdb94d02430cf53a0020fb5f456e09850fd2a1efbd1e433d6e2a19c2",
    "bin/codex-prism.cjs": "e69f6050a9e1bae3e2101437d3a25c7f2b5cbb27793f96dea8ec535de1de2666",
    "bin/desktop.cjs": "be8e09adfe69c7209fde594c285364601167c4f6543fda0e4debb10fffe3206d",
    "config.example.json": "3cfe5b0494a20d15726e38684a3a218826dc4340a1d9e3f65ac7172fa14f72b3",
    "package.json": "1f68a8820728eab27f8cf81fedbd72031274fb71cd36cd09a404cf1c43249fc0",
    "src/cdp/discovery.cjs": "1bd855c701449c9a9eca54cd44eeca35d7ebc74a6ad32c15abba275f3e2b113e",
    "src/cdp/transport.cjs": "6c3e349660a522758a9d33eecb3365324631e5b79f39fc915bcea0268102d8f8",
    "src/compat/host-selectors.cjs": "bd8e4615cd1fb688ae4eeab998db721ebac4f7227be646262065b1e5746bcb8f",
    "src/config/schema.cjs": "c51a306066ce9e2c7ed954d3345be3312f1fe8eecad2ebf9a9f652f94ad37af4",
    "src/config/store.cjs": "68f38f98f402ad73a496e406ef281c922c4c3a806febc0c419c09040ed0c2bd8",
    "src/daemon/bundle.cjs": "9882ec463bc12fa31481c2b4bea7f8ab0ff8699327df4791a149e9b33a8da21c",
    "src/daemon/service.cjs": "1c3d0858216a7806cb8a69848a11b594a3ac2704ff3e28597363404aeb75db06",
    "src/daemon/window-board.cjs": "249000b51ab31061c2f5b2c2736f429037a334a0426174245aa4d3b7ae906d37",
    "src/runtime/astra-dock.css": "daf9b87a7029dddff1fe8c63acb74a047aac2f2d6b3cdd445071d8df4d005aa5",
    "src/runtime/astra-dock.js": "b9b203c934f4653c996b4f9747fc480d5206dff7bef4f1116e901b3da6cf4733",
    "src/runtime/astra-hud.css": "99fc5ae40f426534af02c7ac2d2fb6ba1d17140e15a64fdfe68049cccd324865",
    "src/runtime/astra-skin.css": "26e26d482f24ef6c0fc91dee2a4849494eb166f90ce80e1dbd9947c0c6fca5c8",
    "src/runtime/astra-skin.js": "64a794f927eac4a2f3f21b52d638f5ddd1cddd3c939f9a5d09bd83c9c56ebfc1",
    "src/runtime/astra-sky.js": "1433c66e7a1928d02f6f7416e273415ec3945c5b6667c17e86ffa3229bc81935",
    "src/runtime/astra-usage.css": "615809bf9d2b4df806857c879731b29600aa0b845d080c15c51c0fea384d38b7",
    "src/runtime/astra-usage.js": "094d230c41b4f08a85302108f2ba5dd754ff72e7f195deea98debde7e954a5f0",
    "src/runtime/astra-workbench.css": "b6c24c297b069709d53c90d83fc1760059982dee7bcb4dd38c78e5e4b0d5a7ab",
    "src/runtime/astra-workbench.js": "a83f707ca8252790f5ad571c3072131970f36e0a800adc8ca829723a912acd74",
    "src/runtime/codex-prism-client.js": "0b4c47a8e7e5ba6d9fedeb26f3c92d93737fc20b8199d4f994a4138be33d7e77",
    "src/runtime/dual-mascot-rig.js": "b6e0c6e86d4b54cab64afbb0d1c741b136a16ec23aa14b5865a32c26df90d835",
    "src/runtime/fonts/jetbrains-mono-OFL.txt": "403581b69dac5cff4079205e01c6b467e56af449ecbd7247693ddb1baafa005b",
    "src/runtime/fonts/jetbrains-mono-latin-wght-normal.woff2": "18be452724bfdc236c074ca94a249a7f41a86752c7d04ab258ce9ed5651f6a7e",
    "src/runtime/fonts/provenance.json": "ae36f920a479aabb2a79431aa4b235f7422f9ab701ca0d8f2de5c88753aff8f5",
    "src/runtime/fonts/saira-OFL.txt": "15698e92b26e825870a67c019d40fad6ba526931cf02fc1e7d050814203f498c",
    "src/runtime/fonts/saira-latin-wdth-normal.woff2": "d5f1ee1ce85a2f6611d76bcd98738132f4706b099dc167f02c2093a1ec5eb975",
    "src/runtime/fonts/tektur-OFL.txt": "865c2067daf0c957ed41ee040168088a5253be10df167549defcb775d0bbd0c3",
    "src/runtime/fonts/tektur-latin-wdth-normal.woff2": "19d3beb395906c32f206c82d01580e993d257a8872277e254b97c6ca96a64dc1",
    "src/runtime/motion-engine.js": "95ffc164b4a339283c5bf0f943157f3e894dc571351f6a98b63c25c49c7b9961",
    "src/runtime/ripple-core.js": "976d81c2bf66d96fec0735393c5c388babc343eac8e2d5d8a0bca3255abf4463",
    "src/runtime/ripple-host.js": "d31a50c5122ce040c84a2b5f5a437068b803bad99d0ece7847a9368d59014785",
    "src/runtime/smooth-caret.js": "3d4b4209492d5330bebb0a565c00b93f9135eb4a637707bcc45f711664e80763",
    "src/runtime/style.css": "72f23e2689ff5d06045048f69dffc9d0940f77c42e4c40d09dd17c6df706ce24",
    "src/runtime/vial-core.js": "eeb8117cfdba0c881190e2723ce24e54cf9a9bbed7412a2b0848d2842801f1f5",
    "src/telemetry/codex-rollout-reader.cjs": "9e77e0121789434af4060e12bc8f87c1f9f588b5b45c85d20df342cfe0453f1c",
    "src/telemetry/project-overview.cjs": "e20ef8ad41b15a6aaacd457a810dd0261cce281a0842824cc7d71906bbd0de72",
    "src/telemetry/rollout-agents.cjs": "bda3c0cb7f7ba77e8b3aa3d8524163826abff13f8a8dbaa57d0218acf57a52b5",
    "src/telemetry/rollout-mission.cjs": "c095ffc13aa49227400591142d0d0c2b06a74b93d0f97edb18ff3d7b4def7a3b",
    "src/telemetry/thread-goal.cjs": "a5183d2e6ad739b229de06de3d26e2855a0a5231a01e1f2687f04d37b5a39603",
    "src/telemetry/usage-history.cjs": "73e95212989c8bf10edc72f9a7c77d9e99e0c0c6b911f8003d7be992fec88ca8",
    "src/telemetry/usage-samples.cjs": "5920dd0615aca2cffd655174638fdc4531b07419f01eba17ca482e5e45fcf054",
    "src/telemetry/window-reader.cjs": "51a1d61b2f23bc9c71eb07b322780a1ac3f2a4f509799905e882fc29bb99159f",
    "test/astra-bridge.test.mjs": "a7713f070c795ef477fd08cd0d58b2858f8432e1fad902f946247a84e9f2a67c",
    "test/astra-browser.cjs": "899608b6c32a500aa788d5a462e36f4b0d1c01edec440ad704535036862104cd",
    "test/astra-data.test.mjs": "b91a4bf9dacd416a00bc3de674b15dd5afde9aa564fd5ca9f428017cbcc386ee",
    "test/astra-deck.cjs": "112a6fe68ee51d075513d360751f1cd1dfdfbf8aaa49e2a6b2090aa81203d52b",
    "test/astra-native.cjs": "03c8c2bf7f6c6bb1cf7ebb85a40bf7f2b06c793da5626b5cff9d439e8c9e4bba",
    "test/astra-r5.test.mjs": "badbf4d7f2df0d103c844bada06aff252a2cd4bc3bd3439cf4638b4332c165cf",
    "test/astra-r51.test.mjs": "44ba661ecd3548bb1697a9b7eb4cd60374d98ca03b42fc070a71edbcb90a1610",
    "test/astra-r6.test.mjs": "0f2a1b180f50916bfcbf6c6354d1980a0695e9a669acea1efa13b95bd760383a",
    "test/astra-r7.test.mjs": "9be9b550bf3b1a2fe70cdc321d9680467ef17894cab0869f8845fec05f91684d",
    "test/astra-r8-browser.cjs": "c3e5bd2ea5619d541e134cfda412a06b2ed82921fbb130a09201dcf408bb8ec0",
    "test/astra-r8.html": "df72c79faf1321eb45b9985cfc1288ee07c89388d3d8a5860f3a198d141e375b",
    "test/astra-r8.test.mjs": "45828a176e3528adfa383e5e15c721ec0bcf3ee082119803c14c2aa90cd3e106",
    "test/astra-r9.test.mjs": "631b84834f979c06f737e1cfdc36fd2de76123814738456379aa67eaa62f7b48",
    "test/astra-shell.html": "c58d2525c733bd6ae1de198b1ce7c38b2906ece2b14a7103c8ee057f407f42f6",
    "test/astra-skin.test.mjs": "9acd8b5544b009bbbd6208588f49f11bda04bd5c8ce6d5b89c4b839339befdcf",
    "test/astra-sky.cjs": "dc2ac4721eaf4e0aad39d1c1bb542291449ef6fbc02eba3605ef416bd85d8a68",
    "test/astra-sky.test.mjs": "8d69f0c0b4e13a9cdc46d59616f2f0fe53cd6248450f60b041bd00c8f34bf20e",
    "test/codex-prism.test.mjs": "87b628ca523a13374c277f45cedacf59761d3d27a4fc6e638e2f6fb6328d7374",
    "test/daemon-v2.test.mjs": "4d999efa274376a41f26d49fd3bba50a452e0e3c118ce7b400b293a90766c52c",
    "test/local.test.mjs": "71ec26f11b7349f852c7dba492f4fe88d673e0dcc078ac807c9430ce300ae696",
    "test/stats-v2.test.mjs": "f892a32dab29119c599e2ca552a06f1d4fddd49efc4fffc6f554f5f96fcdf5f6",
    "test/ui-v2.test.mjs": "95336353685bbff02894dc4a5639f788ea3fb551fd185085789600018842afcd",
}
REQUIRED = {
    "CREDITS.md", "RELEASE_NOTES.md", "MEDIA.md", "preview.png", "lunar.png", "starfield.png", "usage.png",
    "prism_maintenance.py", "Maintain-Prism.cmd", "MAINTENANCE.md", "test/maintenance_test.py",
    "src/compat/guard.cjs", "src/daemon/ownership.cjs", "test/astra-r10.test.mjs", "test/host-fixture.cjs",
    "PERF.md", "test/astra-r10-perf.test.mjs", "test/astra-r10-perf-bench.cjs",
    "Install-Prism.cmd", "Uninstall-Prism.cmd", "Prism-Auto.cmd", "PrismResident.cs",
    "bin/auto.cjs", "bin/resident.cjs", "test/resident.test.mjs", "test/auto.test.mjs",
}
OPTIONAL = {"Check-Prism.cmd", "R10.md"}
LOCK, PID = ".prism-maint.lock", ".daemon.pid"
AUTO_MARKERS = (".prism-auto.enabled", ".prism-auto.lock")
PENDING, INSTALLED = ".prism-maint.pending", ".prism-maint.installed"
MAX_FILE, MAX_ARCHIVE = 4 << 20, 24 << 20
FORMAT = "codex-prism/astra-R9-R10/1"


class Refused(Exception):
    pass


def require(ok, message):
    if not ok:
        raise Refused(message)


def digest(data):
    return sha256(data).hexdigest()


def hashes(files):
    return {name: digest(data) for name, data in files.items()}


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":")).encode("ascii")


# Accept paths from the operator, never from package metadata. No Path.resolve():
# following a junction before checking it would discard evidence of redirection.
def local(raw):
    path = Path(raw)
    require(str(raw).strip() and not str(raw).startswith(("\\\\", "//")), "请使用本地磁盘路径")
    if os.name == "nt":
        require(not path.drive or re.fullmatch(r"[A-Za-z]:", path.drive) and path.is_absolute(),
                "不允许 UNC、设备路径或相对盘符")
        for part in path.parts[1 if path.anchor else 0:]:
            device = part.partition(".")[0].rstrip().upper()
            require(part == ".." or (not part.endswith((" ", ".")) and not re.fullmatch(
                r"CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[0-9¹²³]", device)
                and not re.search(r'[<>:"|?*\x00-\x1f]', part)), "非法 Windows 路径")
    path = Path(os.path.abspath(path))
    if os.name == "nt":
        require(re.fullmatch(r"[A-Za-z]:", path.drive) and
                ctypes.windll.kernel32.GetDriveTypeW(path.anchor) in (2, 3, 6), "只允许本地磁盘")
    return path


def inspect(path, directory=False, missing=False):
    # Check all ancestors every time, including those of external ZIPs and backups.
    for item in [*reversed(path.parents), path]:
        if os.name == "nt":
            # lstat may follow non-name-surrogate reparse points on Windows.
            attrs = _kernel.GetFileAttributesW(str(item))
            if attrs == -1:
                code = ctypes.get_last_error()
                if missing and item == path and code == 2:
                    return None
                raise ctypes.WinError(code)
            require(not attrs & stat.FILE_ATTRIBUTE_REPARSE_POINT, f"路径含重解析点：{item}")
        try:
            info = item.lstat()
        except FileNotFoundError:
            if missing and item == path:
                return None
            raise
        require(not stat.S_ISLNK(info.st_mode) and not (
            getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT),
            f"路径含链接或重解析点：{item}")
        if item != path or directory:
            require(stat.S_ISDIR(info.st_mode), f"不是目录：{item}")
        else:
            require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1, f"非普通文件或硬链接：{item}")
    return info


def read_file(path, limit=MAX_FILE, missing=False):
    info = inspect(path, missing=missing)
    if info is None:
        return None
    require(info.st_size <= limit, f"文件过大：{path}")
    with path.open("rb") as stream:
        require(os.path.samestat(info, os.fstat(stream.fileno())), f"文件身份变化：{path}")
        data = stream.read(limit + 1)
    require(len(data) == info.st_size, f"文件长度异常：{path}")
    return data


def clean(root):
    for marker in AUTO_MARKERS:
        require(inspect(root / marker, missing=True) is None,
                f"检测到 {marker}；请先停用自动启动并退出常驻程序，维护工具不会清理标记")
    require(inspect(root / PID, missing=True) is None, "检测到 .daemon.pid；请先正常退出 Prism，不会终止进程")


@contextmanager
def exclusive(root):
    inspect(root, directory=True)
    inspect(root / "package.json")
    # Refuse even a transient maintenance lock in an auto-managed directory.
    # Check again under the lock to close the cooperative startup race.
    clean(root)
    lock = root / LOCK
    flags = os.O_CREAT | os.O_EXCL | os.O_WRONLY | getattr(os, "O_TEMPORARY", 0)
    try:
        fd = os.open(lock, flags, 0o600)
    except (FileExistsError, PermissionError) as exc:
        raise Refused("维护锁冲突或目录不可写") from exc
    try:
        clean(root)
        yield
    finally:
        os.close(fd)
        if os.name != "nt":
            lock.unlink()


def publish(path, data, previous=None, root=None):
    # Fully flush and check a sibling before a single rename. Never open the
    # destination for writing. Additions use no-clobber even at commit time.
    inspect(path.parent, directory=True)
    tmp = path.with_name(".prism-tmp-" + secrets.token_hex(16))
    created = False
    try:
        if root is not None:
            clean(root)
        with tmp.open("xb") as stream:
            created = True
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        require(read_file(tmp, MAX_ARCHIVE) == data, "临时文件校验失败")
        require(read_file(path, MAX_ARCHIVE, missing=True) == previous, f"目标已变化：{path}")
        if root is not None:
            clean(root)
        if previous is not None:
            os.replace(tmp, path)
        elif os.name == "nt":
            os.rename(tmp, path)  # Windows fails if destination already exists.
        else:
            os.link(tmp, path)
            tmp.unlink()
        created = False
    finally:
        if created:
            tmp.unlink(missing_ok=True)


def remove_exact(path, expected, root):
    require(expected is not None and read_file(path) == expected, f"目标已变化：{path}")
    clean(root)
    path.unlink()


# Canonical STORE archives: no path extraction, no decompressor and no metadata
# interpreted as instructions. Regenerate the exact expected container, including
# manifest, instead of trusting an arbitrary JSON decoder or ZIP implementation.
def archive(files, kind="update"):
    manifest = {"format": FORMAT, "kind": kind, "base": BASE, "files": hashes(files)}
    content = {"manifest.json": canonical(manifest)}
    content.update(("payload/" + name, data) for name, data in files.items())
    buf = io.BytesIO()
    with ZipFile(buf, "w", allowZip64=False) as z:
        for name in sorted(content):
            entry = ZipInfo(name, (2026, 1, 1, 0, 0, 0))
            entry.create_system = 0
            entry.external_attr = 0o100644 << 16
            z.writestr(entry, content[name])
    result = buf.getvalue()
    require(len(result) <= MAX_ARCHIVE, "包总大小超限")
    return result


def unpack(raw, kind="update", expected=None):
    require(22 <= len(raw) <= MAX_ARCHIVE, "包长度异常")
    # Bound the directory *before* ZipFile allocates its entries. No ZIP64,
    # comments, split disks, prepended data, compression, links or extra fields.
    sig, disk, start, count, total, size, offset, note = struct.unpack("<4s4H2LH", raw[-22:])
    require(sig == b"PK\x05\x06" and disk == start == note == 0 and count == total <= 128
            and size <= 32768 and offset + size == len(raw) - 22
            and raw[-42:-38] != b"PK\x06\x07", "ZIP 目录异常")
    files = {}
    allowed = BASE.keys() | REQUIRED | OPTIONAL
    with ZipFile(io.BytesIO(raw)) as z:
        require(len(z.infolist()) == total and sum(e.file_size for e in z.infolist()) <= MAX_ARCHIVE,
                "ZIP 项数或展开总量异常")
        seen = set()
        for entry in z.infolist():
            name = entry.orig_filename
            require(name == entry.filename and name not in seen and not entry.flag_bits
                    and entry.compress_type == ZIP_STORED and entry.compress_size == entry.file_size
                    and entry.file_size <= MAX_FILE and not entry.extra and not entry.comment
                    and entry.create_system == 0 and entry.external_attr == 0o100644 << 16,
                    "重复、压缩或非法 ZIP 项")
            seen.add(name)
            if name == "manifest.json":
                continue
            rel = name.removeprefix("payload/")
            require(name == "payload/" + rel and rel in allowed, "ZIP 含非受管路径")
            files[rel] = z.read(entry)
    require(len(seen) == total and "manifest.json" in seen, "缺少清单或目录不一致")
    if expected is None:
        require(BASE.keys() | REQUIRED <= files.keys(), "升级包缺少必需文件")
    else:
        require(hashes(files) == expected, "备份与预期版本不一致")
    require(archive(files, kind) == raw, "清单、内容或 ZIP 格式不匹配")
    return files


def load_update(package, pin):
    require(isinstance(pin, str) and re.fullmatch("[a-fA-F0-9]{64}", pin), "请输入独立的 64 位 SHA256")
    path = local(package)
    require(path.suffix.lower() == ".zip", "需要 ZIP 文件")
    raw = read_file(path, MAX_ARCHIVE)
    require(digest(raw) == pin.lower(), "更新包 SHA256 不符")
    return unpack(raw)


def pack(source, baseline, output):
    root, out = local(source), local(output)
    require(root not in out.parents and out.suffix.lower() == ".zip", "请输出到源码目录外的新 ZIP 文件")
    require(digest(read_file(local(baseline), MAX_ARCHIVE)) == R9_ZIP, "不是指定的 R9 基线 ZIP")
    with exclusive(root):
        require(inspect(root / PENDING, missing=True) is None, "存在未完成事务")
        names = BASE.keys() | REQUIRED | OPTIONAL
        files = snapshot(root, names)
        missing = sorted(names - OPTIONAL - files.keys())
        require(not missing, "打包缺少必需文件：" + ", ".join(missing))
        raw = archive(files)
        unpack(raw)
        clean(root)
        publish(out, raw, root=root)
    print(f"{out}  ({len(files)} files)\nSHA256: {digest(raw)}")


def snapshot(root, names):
    files = {}
    listings = {}
    total = 0
    for name in sorted(names):
        path = root / name
        data = read_file(path, missing=True)
        if data is not None:
            # Also reject case/8.3 aliases of managed names on Windows.
            if os.name == "nt":
                item = path
                while item != root:
                    if item.parent not in listings:
                        listings[item.parent] = set(os.listdir(item.parent))
                    require(item.name in listings[item.parent], f"路径别名冲突：{item}")
                    item = item.parent
            total += len(data)
            require(total <= MAX_ARCHIVE, "目标文件合计过大")
            files[name] = data
    return files


def backup(root, version, expected, files=None):
    path = root / f"Prism-backup-{version}-{digest(canonical(expected))}.zip"
    kind = "backup-" + version
    if files is not None:
        require(hashes(files) == expected, "拒绝备份漂移版本")
        if inspect(path, missing=True) is None:
            clean(root)
            publish(path, archive(files, kind), None, root)
    verified = unpack(read_file(path, MAX_ARCHIVE), kind, expected)
    print(f"已核验完整受管备份：{path}")
    return verified


def reconcile(root, before, after, old_receipt, new_receipt):
    # Same primitive in both directions. Only the two pinned file images or
    # absence for a known addition are legal, including during crash recovery.
    names = before.keys() | after.keys()
    current = snapshot(root, names)
    receipt = read_file(root / INSTALLED, 128, missing=True)
    require(receipt in (old_receipt, new_receipt), "本地安装凭据漂移")
    for name in names:
        require(current.get(name) in (before.get(name), after.get(name)), f"拒绝覆盖漂移文件：{name}")
    for name in sorted(names):
        previous, wanted = current.get(name), after.get(name)
        if previous == wanted:
            continue
        clean(root)
        if wanted is None:
            remove_exact(root / name, previous, root)
        else:
            publish(root / name, wanted, previous, root)
    clean(root)
    if receipt != new_receipt:
        if new_receipt is None:
            remove_exact(root / INSTALLED, receipt, root)
        else:
            publish(root / INSTALLED, new_receipt, None, root)
    require(snapshot(root, names) == after and read_file(root / INSTALLED, 128, missing=True) == new_receipt,
            "提交后复核失败")
    clean(root)


def transaction(root, op, base, target, tag, recovery=False):
    journal = root / PENDING
    record = op.encode("ascii") + b":" + tag
    old, new, old_tag, new_tag = base, target, None, tag
    if op == "rollback":
        old, new, old_tag, new_tag = new, old, new_tag, old_tag
    if recovery:
        require(read_file(journal, 128) == record, "恢复记录不符")
        reconcile(root, new, old, new_tag, old_tag)
        remove_exact(journal, record, root)
        return "已恢复到中断前版本"
    clean(root)
    require(snapshot(root, target) == old and read_file(root / INSTALLED, 128, missing=True) == old_tag,
            "备份期间目标漂移，未提交更改")
    publish(journal, record, None, root)
    try:
        reconcile(root, old, new, old_tag, new_tag)
        remove_exact(journal, record, root)
    except BaseException as original:
        if inspect(journal, missing=True) is None:
            raise
        try:
            require(read_file(journal, 128) == record, "恢复记录已变化")
            reconcile(root, new, old, new_tag, old_tag)
            remove_exact(journal, record, root)
        except BaseException as error:
            raise Refused(f"事务失败（{original}），自动恢复未完成（{error}）。不要启动，排除故障后运行 recover") from error
        raise Refused(f"事务失败，已恢复到操作前版本：{original}") from original
    return "已更新至 R10.2" if op == "update" else "已回滚至 R9"


def maintain(action, root, package=None, sha256=None):
    require(action in ("backup", "update", "rollback", "recover"), "未知操作")
    root = local(root)
    with exclusive(root):
        pending = read_file(root / PENDING, 128, missing=True)
        if action == "recover" and pending is None:
            return "没有未完成的事务"
        require(action == "recover" or pending is None, "发现中断记录；请先用原包执行 recover")
        receipt = read_file(root / INSTALLED, 128, missing=True)
        if action == "backup" and package is None and sha256 is None:
            require(receipt is None, "备份 R10.2 请提供原更新包和独立 SHA256")
            backup(root, "R9", BASE, snapshot(root, BASE))
            return "R9 备份完成"
        require(package is not None, "需要原更新 ZIP 和独立 SHA256")
        target = load_update(package, sha256)
        tag = sha256.lower().encode("ascii")
        require(receipt in (None, tag), "此目录已由其他版本管理或凭据有误")
        if action == "recover":
            require(pending in (b"update:" + tag, b"rollback:" + tag), "中断记录不匹配此更新包")
            op = pending.split(b":")[0].decode("ascii")
            base = backup(root, "R9", BASE)
            if op == "rollback":
                target = backup(root, "R10.2", hashes(target))
            return transaction(root, op, base, target, tag, recovery=True)
        current = snapshot(root, target)
        if current == target:
            if action == "update":
                return "已经是同一 R10.2，无需更新"
            if action == "backup":
                backup(root, "R10.2", hashes(target), current)
                return "R10.2 备份完成"
            require(receipt == tag, "未找到本次安装凭据，不能回滚独立安装版")
            base = backup(root, "R9", BASE)
            target = backup(root, "R10.2", hashes(target), current)
            return transaction(root, action, base, target, tag)
        require(receipt is None, "R10.2 受管文件有漂移，拒绝覆盖")
        actual = hashes(current)
        diff = sorted(k for k in target if actual.get(k) != BASE.get(k))
        require(not diff, "R9 基线不符或新增项同名冲突：" + ", ".join(diff[:5]))
        if action == "rollback":
            return "已经是 R9，无需回滚"
        base = backup(root, "R9", BASE, current)
        if action == "backup":
            return "R9 备份完成"
        return transaction(root, action, base, target, tag)


def prompt_path(label):
    return input(label).strip().strip('"')


def menu():
    print("孤星 R9 / R10.2 本地维护\n请先停用自动启动并正常退出 Prism。不要把工具或更新包解压到目标。")
    print("1 备份 R9    2 更新到 R10.2    3 回滚到 R9    4 恢复中断事务    5 备份 R10.2    0 退出")
    choice = input("请选择：").strip()
    if choice == "0":
        return
    action = {"1": "backup", "2": "update", "3": "rollback", "4": "recover", "5": "backup"}.get(choice)
    require(action, "选择无效")
    root = prompt_path("目标 Prism 文件夹（可拖入）：")
    require(root, "请指定目标目录")
    package = pin = None
    if choice != "1":
        package = prompt_path("原始更新 ZIP（可拖入）：")
        pin = input("独立可信渠道公布的 SHA256（64 位）：").strip()
    print(maintain(action, root, package, pin))


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    subs = parser.add_subparsers(dest="command", required=True)
    subs.add_parser("menu")
    build = subs.add_parser("pack", allow_abbrev=False)
    for flag in ("source", "baseline", "output"):
        build.add_argument("--" + flag, required=True)
    for command in ("backup", "update", "rollback", "recover"):
        task = subs.add_parser(command, allow_abbrev=False)
        task.add_argument("--root", required=True)
        task.add_argument("--package", required=command != "backup")
        task.add_argument("--sha256", required=command != "backup")
    kwargs = vars(parser.parse_args())
    cmd = kwargs.pop("command")
    if cmd == "menu":
        menu()
    elif cmd == "pack":
        pack(**kwargs)
    else:
        print(maintain(cmd, **kwargs))


if __name__ == "__main__":
    try:
        main()
    except (Exception, KeyboardInterrupt) as exc:
        print(f"维护未完成：{exc or type(exc).__name__}", file=sys.stderr)
        sys.exit(1)
