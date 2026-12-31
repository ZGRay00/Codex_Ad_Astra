"""Offline maintenance for Codex Prism Astra R9 / public R13 / v1.0.0 / v1.0.1 / v1.0.2 / v1.0.3 / v1.0.4 / v1.0.5 -> v1.0.6. Python >= 3.10."""
import argparse
from contextlib import contextmanager
from hashlib import sha256
import io
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import stat
import struct
import subprocess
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
# Public R13 source only (excluding .gitignore / .gitattributes), not a local hotfix.
# Keep the original R9 hashes for the 40 byte-identical files.
R13_ZIP = "22bc5c035061474a98c9797c0523a8709f00ae5c259fd5826e9043e199f4115b"
R13 = BASE | {
    "CREDITS.md": "3011b4481c810c2f02fa9b29b0b512a0358b868b4e0228372839a6b29e6de979",
    "Check-Prism.cmd": "3506aa85c8554f3fee93a7ad90e18a7c7fc21f36c53c83fafc8fdd9f5496bdfc",
    "Install-Prism.cmd": "3bf5bfb985c5cb5e57bce10021148fd422632bbc6a3878f2fc9670a1fcefe22a",
    "MAINTENANCE.md": "69a56a8e87af228ae4b46b74ae980f77ba1416908e5c02a3c3faa97a01ef1c4a",
    "MEDIA.md": "056a3a97c98d3cfeab9e13afebbf40b1c366758233d2bae0e3773835252346d1",
    "Maintain-Prism.cmd": "5ad436c8aff66ef06ab02406be6333297ff899ba735aa5c14576b0275d488fc2",
    "NOTICE": "dbaa24dafa923e32e6bb734a543f6f3987f8a8e430db8cd229b8c084eb79128e",
    "PERF.md": "d7c242118726a1a73efb181e5fbf16d8fa5d457c051042e167a52c3b9d809181",
    "Prism-Auto.cmd": "b02ef03ab833e41aa5631ee75391ece43ad172e48faacd49926eca85c5d5718a",
    "PrismResident.cs": "acabf386552d55107b43a45cacdffdce243545380ac81a149cc9e9150152c2dc",
    "R10.md": "d0f43b344edb09c7a6f9511d6422f0995980108b2ea8cfecd960f65f1ac86198",
    "README.md": "2c5b17c5e1ce29969555080fefffb1d663e9b336801284ca6ee504dc729603b1",
    "RELEASE_NOTES.md": "90be3e564b389960e52cea78f4a4c418fa85a7abd20d7aff09ca98b2436e2979",
    "Uninstall-Prism.cmd": "5725291f8ab97cbea6b0c764e964a266acbefcc1c51284ffee7a6e71a54e79da",
    "bin/auto.cjs": "9133075493df3b84cce3e4a04967cd1b6a705bb5a9b6fa65bce9450f3d5df32c",
    "bin/codex-prism.cjs": "1d474841b223d49932bf853a57f1eff596937929cfcdda8559cab728dc92af8e",
    "bin/desktop.cjs": "fcb3a47ee56ad9a9ef73b349d791fdb3682dbea9ea5e4819740ea97dcd45ffbc",
    "bin/resident.cjs": "3497c56d516e5651686b3422479fd4f18f7e0901f0d3849e193be901e533c6fa",
    "bin/shortcut-guard.cjs": "6f05dd85ffde13844896254b934b5224b234412bf34fd20d1eeef201fb8f688e",
    "config.example.json": "ed7289c334bd53deb36ad2b023beb75406f231a7e441eabeaf37fa787d99a7fc",
    "lunar.png": "c665de917f2c0a0bfc8bdce10a57844e15aeb6dbc9b545a3321f2685d6894999",
    "package.json": "260eab32a77e0ed7fe9d9067ddcb9c917bc6089cc6b516077eedcc9c09821841",
    "preview.png": "cfef0ca5147cb4c2acfbb233f34cd9cd0de00100818c64794f712c68ad11861f",
    "prism_maintenance.py": "58aec58ecb65f691a8757608a9e718c60366fccfcb7f50ae8b4f79b824700351",
    "src/cdp/discovery.cjs": "0ddaccd087ac26092363dd3b1cce8a4edf54e076a5228321922b506baea5dfc2",
    "src/cdp/transport.cjs": "4c687d186a09bda39f906e697ef3006509611a38ca5ee2fe36b2855f1525b7e8",
    "src/compat/guard.cjs": "9e5df2e71bb896c087a545e4aa17f95f1c66334cb977544d53cd80ae2091ea71",
    "src/compat/host-selectors.cjs": "bcb94ed71d5b01f660c6426ef8c5be44b3da5a9b2e1bde3d97d90939c21909cc",
    "src/config/schema.cjs": "1faeb10d4920e2f6055b1880bc8921bf2cba342f4f0618d098aba5359988c2fc",
    "src/daemon/bundle.cjs": "72d3714b094006cdbacbd0b5f59a54e01d0cb173734dde549cf9da7b853fdfd2",
    "src/daemon/ownership.cjs": "e66929ddaca6a530a337e4325da729c34708550c5891ecd8a8d500d90f23c3f0",
    "src/daemon/service.cjs": "9c9383096b7a38d1a9deee729c1fc3b3cfdad52ee6d2625bf963d35df119a0cb",
    "src/runtime/astra-capsule.js": "70661f6ecde376db54452da2d1be8fa7ab7a581d6cbacb534f1273d134ff56ab",
    "src/runtime/astra-flow.css": "bd113bf01e3519e166d802b6ff89ea3a9b58613fa374864a86bea1a717c4a31e",
    "src/runtime/astra-flow.js": "3a125cd6cb0d786f3b9ad07963da71cf4c12703094507c277c4d59c6261fb9d1",
    "src/runtime/astra-hud.css": "0c304a4ea9d85211c7a798cf6f45fdb726aea2b23d98fbece1b2db96be4412be",
    "src/runtime/astra-organizer.js": "954b6de9644dc5111eeb23620bc91487589700b62e5b1b767c40db2bc281d8a7",
    "src/runtime/astra-skin.css": "bca15ce287f09e2409a630e69b67cef86629e7321b42df86b5644365cac601e1",
    "src/runtime/astra-workbench.css": "0add0fe4c76b32e68cd31faf7ca150be6cc3630bf824d6056ca5aea86e1681a2",
    "src/runtime/astra-workbench.js": "f88763169f4c3924651b64e4e589641c7d8dd1d4bf051873309250cfbd30a06c",
    "src/runtime/codex-prism-client.js": "078524142dd1581282adabfc9fb818e54666016275eaa278c756979ba6963b28",
    "src/runtime/dual-mascot-rig.js": "812e5b3175921ac7d9e5141529f1198ff4fdcd53155fb0de4277d8a37eb5089d",
    "src/runtime/ripple-core.js": "4587bed1441bd255899c225896cf529662988ac2318aa749adadbd0775552f1e",
    "src/runtime/ripple-host.js": "388c9b741754a990085bc68f5dd8a875f80f35f764ff26969fa680a78745d8f3",
    "src/runtime/style.css": "89da9d9f7795d49a7985ad6510e43299b86787883f869c7868f7b6ddaaadd5c6",
    "src/runtime/vial-core.js": "91114817700dbdd8f92d789fa97a4cd95eee28d83effb0b9164ca0a73f4fa9e7",
    "src/telemetry/codex-rollout-reader.cjs": "9c953eae8450d63f19f1b383fe94bb6f79ee4107642e2a40776770c64beb4928",
    "src/telemetry/project-overview.cjs": "9b390f28bc634b26a3227447563c41e657767ffc0289bd1e2bbf095011df322c",
    "src/telemetry/rollout-capsule.cjs": "c9db4b7796964fb0d311cb5aaa7d2175a2140e2bbd2394af88ec63c22ee14957",
    "src/telemetry/rollout-mission.cjs": "de29e4afaf44638b1778e7e69c37f078b6e72d8eec0289c22b756323808fb9f7",
    "src/telemetry/window-reader.cjs": "f984814ffbfb3ac295d67609e770b60991678ade8db715933b6d8f80ca5f5fb8",
    "starfield.png": "2991d204576d950b6afc4342809ee7abe27799451a578de7ca51965560ae651a",
    "test/astra-bridge.test.mjs": "66a78073291256a3b103a1faa8460a795eb2470feb198ed2f6c5d278254ec16f",
    "test/astra-browser.cjs": "59e42ad34c441b34bb74168acea6b5554f09a56e88855f59c68499f5a6bb0fa6",
    "test/astra-capsule.cjs": "0adcf3b92b7832889cebc2f7cbea0dc8bcf09f53d162895d4792e324c58d1830",
    "test/astra-deck.cjs": "1335e15168339842b4762c5bcdb5f10312d1624f6078c2575a54d0472312d1f4",
    "test/astra-flow.cjs": "100f9ab029993dd089d44553e91218954312ffee0bef10d7d53ff5f66214ad78",
    "test/astra-native.cjs": "9996d23f92898cdf395bcf8470a0a690b62e229cbd03888db18213502846f430",
    "test/astra-r10-perf-bench.cjs": "d89883166463768e910788a4df44c8136039b9d721fb2a9125dc41b2ddf597e6",
    "test/astra-r10-perf.test.mjs": "30929e48670aa08726d1b224445fdb4cef869c16169d3aee46360539338498af",
    "test/astra-r10.test.mjs": "6a93bb251c3b8c7637110b0cb0eb10b221d310b413d1bb992c1584248c429937",
    "test/astra-r11.test.mjs": "dee06048bfa30f40e783b7260d04876ad647650a8712be92e6db406c9bf47f0f",
    "test/astra-r12.test.mjs": "cb3481f4ebc63569ad3bdd58287073abeb4f0a41b409c9b1d381143d295edbb1",
    "test/astra-r8-browser.cjs": "5740d94b320370f4c4a0a0d26495600e4e9fcad73a1f3828519b033b64892a84",
    "test/astra-r8.html": "3b6304c45d4f05eba48ff3626077296353e252664341ed1193f649116e4e8b30",
    "test/astra-shell.html": "7f876e9abe42d5e2e62bd7a6bff78c4feb5cee1fc5b906f4fb9d3905dc0e71d7",
    "test/auto.test.mjs": "4733afa9a093c2d40246d145845c229dd8d8ec3f170292ddb69794617e862eb6",
    "test/daemon-v2.test.mjs": "55cf7e8ae3bdb1909cb26354984ba831fae0a8e7b683b67d22467fe89a1997bf",
    "test/host-fixture.cjs": "87151f27d1f806e36af0bfae981c3dd6c4cb75657a3683eb91af7a37eb2cd5c5",
    "test/maintenance_test.py": "7792f5a9c9aab505c0890ecded11777581461caeeeaed287e2f230cbbeef0156",
    "test/resident.test.mjs": "4231cf1947493230f82e5cd2cb063efee4ed048dc6bf5a1b5643aa562c2b8e83",
    "usage.png": "742c0aabb81fd1475b467add3bbbf110832ab7abbb34d1c1164073c56e7a19fa"
}
# SHA-256 of the same 112 files packaged by the original R9 -> R13 packer.
LEGACY_RECEIPT = b"abac351f1a6fbf81be9573928887da83abe99f7190d258287b97cfe231f32f0b"

# Public v1.0.0 Source (without the two Git files) equals the original update payload.
# 73 files unchanged from R13. Only this update digest can occur in an old v1.0.0 tag.
V100_ZIP = "dfecbd70cdabd31756c63fb664090ef21da2d39ba42bef0c657dd19f96e9e207"
V100_UPDATE = "9542ba6a6bb200460e1871597f3f2cdd33b8605ab3a00bd281a5997a02239d4a"
V100 = R13 | {
    "CREDITS.md": "294cc9e681f32784353a8c1a3acfa2802c5b46b3729e23dad7aadd267266b66e",
    "MAINTENANCE.md": "1b49f3db760f37032e72216f20a715ff3fd3cca621593031e5dbc55d0247cd72",
    "MEDIA.md": "b38824b289c4b3710f3572259eadbd3ab9af889d1a69d52aab12aa7a25a8980d",
    "NOTICE": "9a7d19feb0ec0b257eaf04b4c23a4c26db26ffde81aa5629f82c08dc05fb90f1",
    "Prism-Manager.cmd": "a213651052c40cb7ee23e2f677b4adcc8c164bc162c6b25c7c9e6a7938a77f07",
    "PrismResident.cs": "5c0d097b50f6a0c2bc5204948b31d1151e724b4f2b55040ccc2955e2f5c187dd",
    "R10.md": "59d73e4d3e18539b703a08f7ca35fff5b11cf5bbbf067c2fefa79e861d4496fa",
    "README.md": "0be27ae7fb2702b70887f0a69142f0fbb840afd221e963bf0c15eee677460a6d",
    "RELEASE_NOTES.md": "12fb901e42255129ecb7b73fe8adf4203188a69a2f11f60ac7eac4450b0ff27d",
    "bin/auto.cjs": "c6cc20675963b286ad8be799abbaa59b3ac17dc99838717649e84a1fc566a49e",
    "bin/codex-prism.cjs": "3bef86e80d1a699f84435693b13e2ac83625bf872ca5dc91e4d48a4efc55e9c4",
    "bin/manager.cjs": "aa526610181720b13fec301271d8fa5a66a475e525729b11628336c89a7a078a",
    "bin/resident.cjs": "ca0b720e60047dd598379e5d3903f58d108ea6acd93f861fe8e16ff674e1133b",
    "config.example.json": "d340ca283b8f6fc76e2e252d131a8194e44d2d6a21524672213532bc31b0519a",
    "package.json": "626c34d4e2145d6e552a3c0fec5b05d2a3f66dc512941789176a3129ecfb4ec3",
    "preview.png": "dd98779eb260e19084916cb92023ddac8805fce60185c12b128f28df80b6e523",
    "prism_maintenance.py": "3acc1cbe32d587038d50d9391f6c38fd7f72b546b4f38e7309752a2212031981",
    "src/config/schema.cjs": "ef0bf8137941257606530db9807f399d1bc4c038bf70961c7a8624133e968eda",
    "src/config/transfer.cjs": "e1d020be1359789f67a639bd208933f47a3eb12d86204531006bfd64652f221c",
    "src/daemon/bundle.cjs": "aa47af31afddc4f660f0e92c3c9e3e56a0e9e38612f4792e738a5b27bbeb598a",
    "src/daemon/modules.cjs": "7a0c89f69e18777938f969fc5a2a659d22aba2094ad0c36c07aa273abd92fd8e",
    "src/daemon/service.cjs": "56096820de011b0ba9b9fda23ec9f09d46f8cd8239618a16bd843c7db2ee6c81",
    "src/runtime/astra-capsule.js": "5da6183dc6df68298d95fa7102a31079a0aa2fc4aeb09185567d53852bf40f06",
    "src/runtime/astra-dock.js": "3b9b55766707b8b738aa43a7807cdb96c88422d0762d3f13900e73c2ff7adcbd",
    "src/runtime/astra-drafts.css": "9423fca963de16dbf261f0bba08f30d2dc7e787662e02acc0fdc553877c7e726",
    "src/runtime/astra-drafts.js": "621dc7a8d1df85dc010c058e0468f09433b8edf4b8a953038ec2a5130985a209",
    "src/runtime/astra-fleet.js": "7752ece51f1ff9041e4a975d78ce8b742d79060f0272f34dc858631c7d960602",
    "src/runtime/astra-flow.css": "24337f42868a314b407292cdd4656632f5ad5a3390bec124f542a6b5cacdc30a",
    "src/runtime/astra-flow.js": "19696c6e6c3cd3a711fbd99218f053d80b47acd9ee84e03b1eea1120c4674a1e",
    "src/runtime/astra-focus.js": "59fced8fd154b870902d9a6ba2ecd64938c9794df89239f1bdd3ddc26b18e1e6",
    "src/runtime/astra-images.css": "b4105efa5b803e391bb4bb918f092336d7cc5ec4b214fdaae7723f9d10962502",
    "src/runtime/astra-images.js": "155a904eb33a5a8caf0baea5a0d3572e8997d051a5214e689b8f625d75f4dca1",
    "src/runtime/astra-library.js": "1ad89c60ad43e7ef2d75fd1fab7e0116e55dfdbd3101efb43430d6e6dcda93f6",
    "src/runtime/astra-meter.js": "828ca4fd69b0b17626b807850e2961da4d26794fbea4b9ce8cf07ac0fa860760",
    "src/runtime/astra-outline.js": "3cf3584ac661ac226eec2052f20cad0924444530d592bd011cc5fc70ca9cb4c0",
    "src/runtime/astra-prompts.js": "dd99736cd52d0262d348d2e1a30590f47ce70fc2ac8a7ca2764686884a3bc70c",
    "src/runtime/astra-reading.css": "45746dd2ccc52c1393abfd36512e6b3c3508617541c192947f9e9453afd4c7a1",
    "src/runtime/astra-reading.js": "598ee2de0b6e43b5c7b034c351ca71f159b0fa4c23f51a593ebc0c4bba9abd25",
    "src/runtime/astra-skin.css": "fa15b2163fc5d581c288592e3e3a0c49b0008b7e4be5342029ac8cb28b32663c",
    "src/runtime/astra-skin.js": "8e1e8a51a96481bf744ea63bf4d5166aff90ba89bf7ef43a78dd89c62de32ca0",
    "src/runtime/astra-sky.js": "1ec50234fa98df3602c34c3495bb76c74a50daa1ef12f358d0ba17aee4d2148b",
    "src/runtime/astra-studio.css": "75c1fd9d87a1e02646b7202b210aa11a410587560894f09ee7cdbf728cc05acc",
    "src/runtime/astra-studio.js": "43ee6ea8cb5709a30de713156e5035ac1ff27d7373d4db93d0c2f89c013afc9b",
    "src/runtime/astra-workbench.js": "f918ee23ecc2e99287725b377d0a308d2ac542150de99c5420993171752d8a8d",
    "src/runtime/codex-prism-client.js": "4321fc92655481ffd08288e660437dd7c060bc52839473ae6bb253fdb7193b06",
    "src/telemetry/project-overview.cjs": "a5f921be3fd3086ace4d841f4e079a316d3faca7395e91eb008c8ad2d4564453",
    "src/telemetry/rollout-mission.cjs": "cbd9c85a875179f0f0285576b1490c753e647dd4f8dd04893b5a15bd235e2066",
    "src/telemetry/window-reader.cjs": "1e47fb8b8c93cb51d8418eaa5c7a2e2b1504676871ba2adf8ab71c6b11063db4",
    "test/astra-bridge.test.mjs": "fe9235fb4afb9a186dc52f14bb7bc92a7afd4c17fc23a59125f4e8cce0d29129",
    "test/astra-browser.cjs": "cd868ef30d3e9bec4df3a3f55574cf78ef3effc1f2e15737208dd6ee0f20dc84",
    "test/astra-capsule.cjs": "cf705c1d88492b4f8eb1788f4d278a34454c74e7e5a5e27d868a79edb2c56f93",
    "test/astra-deck.cjs": "674fc1fa98718aacbefeb27f6cab2e225e29436e0623dd8da1405832a54f8450",
    "test/astra-modules.cjs": "15fd382f777057d46bddf57eadc01092c3530911dd3d88f5641ec30203a14bb2",
    "test/astra-native.cjs": "4f8e1b232c29a4048c7b675ef3ef1e32fb65a33f1d889cfafaec3a2e1af49c3e",
    "test/astra-r14.test.mjs": "85723cbb1e3e218e15c8f49a757656b5e0e3964ab1962c641c96e3f29f69af66",
    "test/astra-r15.test.mjs": "4f74b78fc191f2858202abb59ee95c44b083d6b30c88a7563e17a456513f9880",
    "test/astra-studio.cjs": "a3db6602b5bfe9ba440f2871b955ba390c484ba2a37661111fa0e9056acc7166",
    "test/auto.test.mjs": "f6e5cf2ef8f2e2c66f424c6e8dc55f30eab08244c4046b63ba3f85169ed14dff",
    "test/daemon-v2.test.mjs": "ef474b3f3dcad60a3939a30c22395528f86b9cf1faa75fed39247bff246d9efe",
    "test/maintenance_test.py": "76d9ca7d43b826fd6f45b7db0655a6058621fc77c45580dcec4958fe0026729b",
    "test/resident.test.mjs": "7d457d03da783322da09f4e5f98f69beb0618d040001f7e4b8ad65e355e0e9a1"
}

# Public v1.0.1 Source, excluding the two Git files; 104 files unchanged from v1.0.0.
V101_ZIP = "1057feaf7b8a031deea82a6d7597d34e39b382dad879b694991740e302de02d9"
V101_UPDATE = "240ba5a64e0639b4bb5f5dfcc448de3ec145d13113451a256af8f8b639ce1041"
V101 = V100 | {
    "CREDITS.md": "76487dbaabb2628cb6a35198eb9ccca56d7fb44fa495dfb3cd4cad91ef5e6a9c",
    "MAINTENANCE.md": "df80e77f20f5cbac52ca8fa71848d6e9845b433b35292494bfe4fc3261cb263f",
    "MEDIA.md": "e7435a3e588402bb569a5e1fa920ceb7ff906fdcec63e79b06cdfddf47df91e4",
    "NOTICE": "c2d4f133422a76cb101efe51bf65d7efafaeff0d5e4568f064cf6f9e4ff20d00",
    "Prism-Manager.cmd": "02b1ad799d267589c98ce63221bad9115f32e10628d8025f365d63c6f33c86e5",
    "R10.md": "116346894eb45f30ef3fafbbcfdecf03cce715a52bd16c43ef33815bda4bd0e1",
    "README.md": "aac799aed735885e6d9cb98ef3b030db59f1e45d30d9de1809c173e9c1712e6e",
    "RELEASE_NOTES.md": "3f4724ba2224558967c4f34061daaf510a6bfec0d21177db9264d0f3c4917746",
    "bin/codex-prism.cjs": "27288cf615dff999f7e572539e9f3f053da6f606dc237103e2e92cbb2267061b",
    "bin/manager.cjs": "0221e9896ded7cf082d7635f53761cf19a6010a21695809bd6e847ab9e95e662",
    "config.example.json": "7b4d30ab49d0962ad08d64d3d575fb887bc950de14f5f5956bb9f65df074b11c",
    "package.json": "12546721281e1368a00155775e86241b6aee516e6c0dad3d773dfb10a0680cc2",
    "prism_maintenance.py": "d5f7530564307a3b36022daadf05fbe2a11f04394e674b729e7862a9157a0b24",
    "src/config/schema.cjs": "cb730cb81c083bd85ecfdb297eb9cc8ee2b603ba09af7d19f1c32fdc85203295",
    "src/config/transfer.cjs": "0817975d6b1785a37bc627cf3f664e6339edc02b53a8933e10e20fb7a0bef526",
    "src/daemon/modules.cjs": "fe60e3dd908433f41641200958c344bbd13e77bd030d9209da5b761b279f4fd2",
    "src/runtime/astra-hud.css": "c9a74082fd62ab840d09c34b810dc7ca66611226639f1ccfa35583e04ace5612",
    "src/runtime/astra-skin.js": "a6f369aa5c7241a57a46e0a3c9b3bfcc751763f28dfe927e2039e2ec88deb3d6",
    "src/runtime/astra-sky.js": "32dc3886907e8ed795b008ea39eeb7dca3ffbec0044553234c878bfa026537c4",
    "src/runtime/astra-studio.js": "04d6001c73a28cb0ba90a8723d6b26995441d3c2ac9093ebd89d9f9b7e53c3a8",
    "src/runtime/astra-workbench.js": "d91f513028626d3e698eefcf53b3b81726efc8cd7cae9a398a40f1989504a05a",
    "src/runtime/codex-prism-client.js": "66cae3b4af617b8da83e3b971759783974bd2b5f6c78c1a156c879615ec80fe3",
    "test/astra-browser.cjs": "2c1d162c9d359931676d5386c810f0d5579f765c06d789182c0513079e0e3828",
    "test/astra-modules.cjs": "bdb57e6954ddd992c84a30e969b53b3ffa37774529fa83fc7b11509a83fc2906",
    "test/astra-r14.test.mjs": "473f425ac938731fdef48add6ff5342f8fa535e50aaaf4947987ca552305f701",
    "test/astra-r15.test.mjs": "14908001691365911e21c0b19b60a874cb2e0100f9201d6ee7a5d8943d829387",
    "test/astra-sky.cjs": "8bea6c73e14e093387912b68adc6dc97de67dc49813f21095ce3c1b512a473b7",
    "test/astra-sky.test.mjs": "86c0011973313e12b4f131ca846464ddd45d7f430c09172e4fa20a9102f5927a",
    "test/astra-studio.cjs": "60816fbda2a0d1cc68f219f5d527b164324b7d20ac563ec22ffd098a81be872c",
    "test/maintenance_test.py": "0538f874875497e29865739450933c4a7c32184f83187dc8a5caddba20de5818",
}

# Public v1.0.2: identical target for the full and v1.0.1 delta releases.
V102_ZIP = "3d63efe3865bcbffa91a61c88274893374989205cb5b025a4887102252db9415"
V102_UPDATE = "f6277a7513a97e13862136502daae4f3014cab91600e8225e7bc71a5279a4e93"
V102_DELTA = "413c74330accb7187242054d58a0f927c501506de037e2cd0c586b17123ce6e2"
V102 = V101 | {
    "MAINTENANCE.md": "062b7d36c3386121cd8e2bbc5823b531b524492d111abd22b06201ef31350381",
    "Prism-Manager.cmd": "e4f59960cd92da035dda1a5cda913437e90198f7f071ede62fe0e68a8ede5dde",
    "README.md": "9ca4dbcc0bf47eaa0931e8c684f3ec65190f3e09706b04f7e11c8c087c6d9074",
    "RELEASE_NOTES.md": "84030e23e2f74e6462d8fc1e59759a9234863a88e6376c2a552af89a7039a0d5",
    "bin/codex-prism.cjs": "acd2bbb8c46357160ed56598724be685a221901e56ecb67327ba76ca20921b76",
    "bin/manager.cjs": "a9c3a30ea333854b4acef66a9de9bac657e286d5dc85e11e9649aca597c236ba",
    "package.json": "0b529d07939b002b4a335b927546e3818abcd4d8fd2eec26a64b7c5d6835a926",
    "prism_maintenance.py": "941e5f1c4d4e5b7634b92b89cf10c76b14e76a14b834f80ffb5dc773c455c365",
    "src/daemon/releases.cjs": "1b5c6d34e264bf86bf0f0cd3283eab6eada5e11ac9c2221ed7d6e275f0efe83d",
    "src/daemon/service.cjs": "8923a5402b53db5e996638982e86f6f354ecf8eb9882bd7c3fc2ae58c7aeeb52",
    "src/runtime/astra-dock.css": "c905d772d932c02c0bcba92cc9c2dc7764310a3cd64aa61855232283aecae64b",
    "src/runtime/astra-hud.css": "85256abf46d42a174a92738719df47860b8ad46bc813c1f5d65c5dd4f5dded95",
    "src/runtime/astra-skin.css": "ae44d544f2472ad9e711c5b5a221d65266eee1d8aff9c032b49bab6fa57f5c7a",
    "src/runtime/astra-workbench.js": "b845e0af2371239dc2f9e6e12dce9124ab6c77816b4fc7f0ed91fb8a7fc7c121",
    "src/runtime/codex-prism-client.js": "40b7642858bd4e1cce430ca1746b5fd03059b02c3509c0532ebe2c23caf80af7",
    "test/astra-browser.cjs": "2d7dfb75e49744c16c757c8d779ff235edd5e9eca4f65cf1af918b9c256df190",
    "test/maintenance_test.py": "3593ff3f52ee268fe60575e51c07e6b3e74764600438f0213d003a738d89f5fa",
    "test/releases.test.mjs": "d74485712f58426f7429aa18c3016ac02dc1eae0a2a931e1f9ae912d9ae8b55b"
}

# Public v1.0.3: full update and both delta packages have the same target.
V103_ZIP = "7199cacbb6ded521f9a51918cbe284dfb85f7a8fa6ff4f0c25fb577ede3ec960"
V103_UPDATE = "29f9e2252a196b93cc8ce7042aaffb45fe1b8b4caf3e2008c429e9228ef61fc1"
V103_DELTAS = {
    "v1.0.1": "dff60c8802b497f1a93a67277daeb082345b05a8103c11dcfdb9a67da6583e5c",
    "v1.0.2": "85d922b65e7c36e3402bcc49a8df1df735d8c4f8e495c5b880a405aa9644b1fe",
}
V103 = V102 | {
    "MAINTENANCE.md": "8c971f0075b95605c3e58c53c58028661e614bc9cb80d91b693ec2ac5e74a647",
    "Prism-Manager.cmd": "dbce3875deabe9e91f88a201efb167c6de5ef5c88991604e162e7c28bb5c8128",
    "README.md": "325932983cfdd692fa6ca3ac0c15b1bbf3d2bf708d17d34f818ad407b86070fa",
    "RELEASE_NOTES.md": "a64982c7390307f92fde83c13380772aa2c7e6193bdc54f1063e247fa89b7b33",
    "package.json": "40638e7c0e4df1e41e8cc724971c9201c5747f893132649997b55316245abe51",
    "prism_maintenance.py": "5810b4f14ef666c5f341ef750bceadc542d5c1a2712d353f9c6227b826e579a1",
    "src/runtime/astra-dock.css": "35f457f4a414d87739abc7ed6c0fbbba30427879529f6ff0a0aad6a5ed2790c4",
    "src/runtime/astra-skin.css": "05491062c6b7fe38badb3efc43f4b0cf0db3ae979d077bb3e1dba2c169921506",
    "src/runtime/codex-prism-client.js": "4d32d970035870b0a71ad5ecc2324e464765b44c2805d0b1909e011674a6e122",
    "test/astra-r8-browser.cjs": "4bbbfeb546cf5712f3740ba3788ed6ae5a00584fe2d11463ebbe84b4b31b9834",
    "test/maintenance_test.py": "55d37301440cf91923501b80da1c16a66245eca2e27ff822e19b2ce71f5d23c9"
}

# Public v1.0.4: full update and three deltas share a target.
V104_ZIP = "d7f529ca74d83a091e1054ab2a97e8a1a69214602692e0ad4b21f3e9c63f2494"
V104_UPDATE = "1fba1401d26ed6a3ec8a08c90cf66f757549318e36e5cc221c37d669c25d7aaf"
V104_DELTAS = {
    "v1.0.1": "10ce85e239735303e316418a0dc9dcbfa6f20d1950a79d058a3cbb4e18641361",
    "v1.0.2": "416f5b9da431b02cce24605bf8a948629c0ef88c7e3ce3e3673cafaa51114f7b",
    "v1.0.3": "35ac8c0f523cdd0228f9ef8f7eee34b6d59bae350b6610bbb291a81b0a39bd4a",
}
V104 = V103 | {
    "MAINTENANCE.md": "c464503e7465fab135b3261854711e8a1a68869bb96ed744430f60ff0b80345e",
    "Prism-Manager.cmd": "8ecfd6fd3f385f2dc5494a03c7b1c6741a43cc05c60114d68ae2af986da78fbf",
    "README.md": "15ba6d92037059ca0303f67b7e936fad1ee52d65db38ea7fcea2761fef28535b",
    "RELEASE_NOTES.md": "b1f9084f39b79c9b73dd66fbf8a41e5bb9abb45fbef4bf0f3a23e867f2a8dbd0",
    "package.json": "0b4dd044b1a5e1e43e0890a90f32371caaff36c21591526b5d3d680bb7b43d7a",
    "prism_maintenance.py": "ce46d2180ae504861f1cac0dc520a936e4396ce44128043c94474bf1d92d53ac",
    "src/daemon/releases.cjs": "f83c31247b066fff64c9e1f51a5ac7a431fd115695a9f6db8b8ee56abbdf58ee",
    "src/daemon/service.cjs": "11c36215dc49fb29d6ac8f7b59131eb72d0e58ac37b910cee11effbe866507ce",
    "src/runtime/astra-meter.js": "fea19666d89c8862602c1e621ec07fd422764ec45b871a9b8512ea9520169191",
    "src/runtime/astra-skin.css": "8d34426acadb1e418a971972b4eb0fb5127cd2ee8607854ab0a10a0addc12b55",
    "src/runtime/astra-skin.js": "2f5ff1d16514353a2c495daf23e2c2d7d2291c1c8f2aeb95c2df5ab0703d4044",
    "src/runtime/astra-studio.js": "ed90933b3c5f3a4b4781379fd5696e47b690e23cac8bd1ef03702515bf8d82b6",
    "src/runtime/codex-prism-client.js": "b0616cff955a58eaa16e26514f21561488897e97aead68a6bbbf811da441fd56",
    "src/runtime/style.css": "bb75ae69f31c1f9052c5f3494055dc00ecf1fd33543ba1c147aa104e458ba155",
    "src/telemetry/project-overview.cjs": "b5b94bff7cdcdc7f321f6b0455df2a1a334a96bb1bc08064affcdbb31e4dd725",
    "test/astra-browser.cjs": "c16d5b5da61858fa18d6e98210383029686fb7c96c7ed7ce779e86bef5126ec8",
    "test/astra-r14.test.mjs": "1811c0ff403c0958121f2fe9ac4992c943ab3e73b1cd33ad538c005a3ef7040c",
    "test/maintenance_test.py": "77626b3bf4425e774473090fcbb4bbd095e5b4fce901d19c224c070d89c7e9e4",
    "test/releases.test.mjs": "a7e35ffe29da1c88ff20684450bfd3f02090d45bbbca0b23510f73e9ee7c7121",
    "test/stats-v2.test.mjs": "3fdc744f5dae007396898e361519e36875af93771a9e1b23c6d9e96722713805"
}

# Public v1.0.5: full update and four deltas share a target.
V105_ZIP = "da01948dd9974bce7761cb7b9f1fec712dd355ad68d5ad3a34bda279e4858a7b"
V105_UPDATE = "af3b5bb26d67d89137068ec34fbbf724886df2a4f982e9143d29bb9996b113e2"
V105_DELTAS = {
    "v1.0.1": "42ed33bcbea154a1e3d573d460d48c2b92a180ba57dea6a74f689da8ccf49f80",
    "v1.0.2": "aa09acd51f73d8cd54008c501fb817bfc81845bd35dad209d142a992776299f1",
    "v1.0.3": "c7213c6413f434219771fa8e3b5f339d9b2078d3d75bfbbb0defabd5e6ebaf85",
    "v1.0.4": "491a8219bd43e1b4f999d60cf7554087cdd8604bb463d7cc08819a229531a6b2",
}
V105 = V104 | {
    "MAINTENANCE.md": "bcf4fe47670cb5ccc2572a1dae755e43a0e34352581e191d686278cabc4b7d7d",
    "Prism-Manager.cmd": "d798354c22a10033445596e351b636aa1a307eb048aa4677c5d839b1fe0f0f5e",
    "README.md": "ae5e18539fbdbfe2dd320dae1c18de9ea00a7371bc57e4c6473c73a8339efc9a",
    "RELEASE_NOTES.md": "fb4a12a1d2c72b04904e2a605e3886f57d3d1293fcfa6f55dae46e7da031a837",
    "package.json": "c9f1d7bec38371c86d88cb5040ed5b0ff1869c5ffd5d5aec11913000591dc269",
    "prism_maintenance.py": "2bb650bc72050170ea248837542c5549f9cf05a964ee69ec34149f7b2fa2a172",
    "src/runtime/astra-skin.css": "4288ccb19a404a5c2d6f30f3d1a338a85a28e76577465cee149113044b8144f2",
    "src/runtime/astra-skin.js": "dfe116210e30984ad1675c5801047e07347993ada138318eb50cb7cc656dae1a",
    "src/runtime/astra-studio.js": "26301428e4d029a09c3a1c12265fd2640768862d27773211160dcad5e6229a54",
    "src/runtime/codex-prism-client.js": "2614401e0584cb0e072d509f4bf272cf8c5a09d39f3ddbfceecf0e869aaf4ecd",
    "test/astra-browser.cjs": "b43a4fb3e0e231f9dd86c3ddcb3659b3acdcd4b9d7d60c33a548aef3539cdada",
    "test/astra-r14.test.mjs": "3b4d22e8e764f7898d23d93f0b7198df0206f79945b3e159f20686eecb46b75d",
    "test/maintenance_test.py": "b5daed83972d253386e5f4176f67e377cd7fcfed5a230b08112e4a5a282eb3ef",
}

REQUIRED = {
    "CREDITS.md", "RELEASE_NOTES.md", "MEDIA.md", "preview.png", "lunar.png", "starfield.png", "usage.png",
    "prism_maintenance.py", "Maintain-Prism.cmd", "MAINTENANCE.md", "test/maintenance_test.py",
    "src/compat/guard.cjs", "src/daemon/ownership.cjs", "test/astra-r10.test.mjs", "test/host-fixture.cjs",
    "PERF.md", "test/astra-r10-perf.test.mjs", "test/astra-r10-perf-bench.cjs",
    "Install-Prism.cmd", "Uninstall-Prism.cmd", "Prism-Auto.cmd", "PrismResident.cs",
    "bin/shortcut-guard.cjs", "src/runtime/astra-capsule.js", "src/runtime/astra-flow.css",
    "src/runtime/astra-flow.js", "src/runtime/astra-organizer.js", "src/telemetry/rollout-capsule.cjs",
    "test/astra-flow.cjs", "test/astra-capsule.cjs", "test/astra-r11.test.mjs", "test/astra-r12.test.mjs",
    "bin/auto.cjs", "bin/resident.cjs", "test/resident.test.mjs", "test/auto.test.mjs",
    "Check-Prism.cmd", "R10.md",
    # v1.0.0 additions: review this list before publishing; never auto-discover writable paths.
    "Prism-Manager.cmd", "bin/manager.cjs", "src/config/transfer.cjs", "src/daemon/modules.cjs",
    "src/runtime/astra-studio.js", "src/runtime/astra-studio.css", "test/astra-r15.test.mjs",
    "test/astra-modules.cjs", "test/astra-studio.cjs", "test/astra-r14.test.mjs",
    "src/runtime/astra-meter.js", "src/runtime/astra-focus.js", "src/runtime/astra-drafts.js",
    "src/runtime/astra-reading.js", "src/runtime/astra-images.js", "src/runtime/astra-drafts.css",
    "src/runtime/astra-reading.css", "src/runtime/astra-images.css", "src/runtime/astra-library.js",
    "src/runtime/astra-outline.js", "src/runtime/astra-prompts.js", "src/runtime/astra-fleet.js",
    "src/daemon/releases.cjs", "test/releases.test.mjs",
}
LOCK, PID = ".prism-maint.lock", ".daemon.pid"
AUTO_MARKERS = (".prism-auto.enabled", ".prism-auto.lock")
PENDING, INSTALLED = ".prism-maint.pending", ".prism-maint.installed"
MAX_FILE, MAX_ARCHIVE, MAX_ENTRIES = 4 << 20, 24 << 20, 144
VERSION = "1.0.6"
RELEASE = "v" + VERSION
FORMAT = f"codex-prism/astra-{RELEASE}/8"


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
    bases = {"R9": BASE, "R13": R13, "v1.0.0": V100, "v1.0.1": V101, "v1.0.2": V102,
             "v1.0.3": V103, "v1.0.4": V104, "v1.0.5": V105}
    delta_versions = {"delta": "v1.0.1", "delta102": "v1.0.2", "delta103": "v1.0.3",
                      "delta104": "v1.0.4", "delta105": "v1.0.5"}
    if kind in delta_versions:
        version = delta_versions[kind]
        bases = {version: bases[version]}
        kind = "delta"
    manifest = {"format": FORMAT, "kind": kind, "bases": bases,
                "files": bases[version] | hashes(files) if kind == "delta" else hashes(files)}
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


def read_archive(raw, kind="update", expected=None):
    require(22 <= len(raw) <= MAX_ARCHIVE, "包长度异常")
    # Bound the directory *before* ZipFile allocates its entries. No ZIP64,
    # comments, split disks, prepended data, compression, links or extra fields.
    sig, disk, start, count, total, size, offset, note = struct.unpack("<4s4H2LH", raw[-22:])
    require(sig == b"PK\x05\x06" and disk == start == note == 0 and count == total <= MAX_ENTRIES
            and size <= 32768 and offset + size == len(raw) - 22
            and raw[-42:-38] != b"PK\x06\x07", "ZIP 目录异常")
    files = {}
    allowed = BASE.keys() | REQUIRED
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
        if files.keys() == allowed and archive(files) == raw:
            return files, False
        require("package.json" in files, "升级包缺少必需文件")
        for version, baseline, mode in (("v1.0.1", V101, "delta"), ("v1.0.2", V102, "delta102"),
                                        ("v1.0.3", V103, "delta103"), ("v1.0.4", V104, "delta104"),
                                        ("v1.0.5", V105, "delta105")):
            if baseline.keys() | files.keys() == allowed and archive(files, mode) == raw:
                require(all(baseline.get(k) != digest(v) for k, v in files.items()), "增量包包含未变化文件")
                return files, version
        raise Refused("增量清单、内容或 ZIP 格式不匹配")
    else:
        require(hashes(files) == expected, "备份与预期版本不一致")
    require(archive(files, kind) == raw, "清单、内容或 ZIP 格式不匹配")
    return files, False


def unpack(raw, kind="update", expected=None):
    return read_archive(raw, kind, expected)[0]


def expand_delta(base, payload, version="v1.0.1"):
    # Only reuse bytes matching the pinned baseline, even on no-op or rollback.
    target = base | payload
    baseline = {"v1.0.1": V101, "v1.0.2": V102, "v1.0.3": V103, "v1.0.4": V104, "v1.0.5": V105}[version]
    require(hashes(target) == baseline | hashes(payload), f"增量包需要精确 {version}，未变化文件缺失或漂移")
    require(sum(map(len, target.values())) <= MAX_ARCHIVE, "增量还原后总量超限")
    archive(target, "backup-" + RELEASE)  # A small delta must still allow a full rollback backup.
    return target


def load_update(package, pin):
    require(isinstance(pin, str) and re.fullmatch("[a-fA-F0-9]{64}", pin), "请输入独立的 64 位 SHA256")
    path = local(package)
    require(path.suffix.lower() == ".zip", "需要 ZIP 文件")
    raw = read_file(path, MAX_ARCHIVE)
    require(digest(raw) == pin.lower(), "更新包 SHA256 不符")
    return read_archive(raw)


# Only this fixed parser runs. Package text goes through stdin, never the command
# line or a loader. No evaluation, module linking, user startup hooks or npm.
NODE_PARSER = r"""
const vm = require('node:vm');
if (Number(process.versions.node.split('.')[0]) < 22) process.exit(22);
const entries = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
for (const [name, source] of entries) {
  try {
    if (name.endsWith('.mjs')) new vm.SourceTextModule(source);
    else if (name.endsWith('.cjs')) vm.compileFunction(source.replace(/^#![^\r\n]*/, ''),
      ['exports', 'require', 'module', '__filename', '__dirname']);
    else new vm.Script(source);
  } catch {
    process.stdout.write(name);
    process.exitCode = 1;
    break;
  }
}
"""


def external_node(root):
    # Do not let Windows search CWD, PATHEXT, or the installation for an executable.
    binary = "node.exe" if os.name == "nt" else "node"
    for directory in os.get_exec_path():
        if not Path(directory).is_absolute():
            continue
        try:
            node = local(directory) / binary
            inspect(node)
            if root.resolve() not in node.resolve().parents and os.access(node, os.X_OK):
                return node
        except (OSError, Refused):
            continue
    raise Refused("健康检查需要目标目录外、可信 PATH 上的本地 Node.js 22+")


def strict_document(data):
    def unique(pairs):
        obj = dict(pairs)
        require(len(obj) == len(pairs), "JSON 含重复字段")
        return obj

    def invalid(_):
        raise Refused("JSON 含非法数字")

    return json.loads(data.decode("utf-8-sig"), object_pairs_hook=unique, parse_constant=invalid)


def health_check(root, files):
    scripts, documents = [], {}
    for name, data in sorted(files.items()):
        require(data.strip(), f"健康检查失败：空文件 {name}")
        try:
            if name.endswith((".js", ".cjs", ".mjs")):
                scripts.append((name, data.decode("utf-8-sig")))
            elif name.endswith(".py"):
                compile(data.decode("utf-8-sig"), name, "exec", dont_inherit=True)
            elif name.endswith(".json"):
                documents[name] = strict_document(data)
            elif name.endswith(".png"):
                require(data.startswith(b"\x89PNG\r\n\x1a\n") and data[12:16] == b"IHDR", f"图片异常：{name}")
        except (ValueError, SyntaxError, RecursionError) as error:
            raise Refused(f"健康检查失败：语法或编码异常 {name}") from error
    package = documents["package.json"]
    require(isinstance(package, dict) and package.get("name") == "codex-prism-astra"
            and package.get("version") == VERSION and isinstance(documents["config.example.json"], dict),
            f"不是预期的 {RELEASE}，或配置示例格式异常")
    fonts = documents["src/runtime/fonts/provenance.json"]
    expected = {Path(name).name: digest(data) for name, data in files.items() if name.endswith(".woff2")}
    require(isinstance(fonts, list) and len(fonts) == len(expected)
            and all(isinstance(row, dict) and isinstance(row.get("file"), str) for row in fonts)
            and {row["file"]: row.get("sha256") for row in fonts} == expected, "字体资源摘要异常")
    node = external_node(root)
    env = {k: os.environ[k] for k in ("SystemRoot", "WINDIR") if k in os.environ}
    try:
        result = subprocess.run([str(node), "--no-warnings", "--experimental-vm-modules", "-e", NODE_PARSER],
                                input=canonical(scripts), stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                cwd=node.parent, env=env, timeout=30, shell=False)
    except subprocess.TimeoutExpired as error:
        raise Refused("Node 健康检查超时") from error
    require(result.returncode != 22, "健康检查需要 Node.js 22+")
    require(result.returncode == 0, "Node 语法自检失败：" + result.stdout[:128].decode("ascii", "replace"))


def pack(source, baseline, output, delta=False):
    root, out = local(source), local(output)
    require(root not in out.parents and out.suffix.lower() == ".zip", "请输出到源码目录外的新 ZIP 文件")
    pin = digest(read_file(local(baseline), MAX_ARCHIVE))
    if delta:
        sources = {V101_ZIP: (V101, "delta"), V102_ZIP: (V102, "delta102"), V103_ZIP: (V103, "delta103"),
                   V104_ZIP: (V104, "delta104"), V105_ZIP: (V105, "delta105")}
        require(pin in sources, "增量打包需要公开 v1.0.1、v1.0.2、v1.0.3、v1.0.4 或 v1.0.5 源码 ZIP")
        baseline, mode = sources[pin]
    else:
        require(pin in (R9_ZIP, R13_ZIP, V100_ZIP, V101_ZIP, V102_ZIP, V103_ZIP, V104_ZIP, V105_ZIP),
                "不是指定的 R9、公开 R13、v1.0.0、v1.0.1、v1.0.2、v1.0.3、v1.0.4 或 v1.0.5 基线 ZIP")
    with exclusive(root):
        require(inspect(root / PENDING, missing=True) is None, "存在未完成事务")
        names = BASE.keys() | REQUIRED
        files = snapshot(root, names)
        missing = sorted(names - files.keys())
        require(not missing, "打包缺少必需文件：" + ", ".join(missing))
        payload = {k: v for k, v in files.items() if baseline.get(k) != digest(v)} if delta else files
        raw = archive(payload, mode if delta else "update")
        checked, is_delta = read_archive(raw)
        if is_delta:
            checked = expand_delta({k: v for k, v in files.items() if k not in checked}, checked, is_delta)
        require(bool(is_delta) == delta and checked == files, "更新包回读不一致")
        health_check(root, checked)
        clean(root)
        publish(out, raw, root=root)
    print(f"{out}  ({len(payload)} files)\nSHA256: {digest(raw)}")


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


def backup_path(root, version, expected):
    # Same file-table digest, different manifest: preserve older v2/v3/v4/v5/v6/v7 backups.
    return root / f"Prism-backup-{version}-v8-{digest(canonical(expected))}.zip"


def backup(root, version, expected, files=None):
    path = backup_path(root, version, expected)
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
            publish(root / INSTALLED, new_receipt, receipt, root)
    require(snapshot(root, names) == after and read_file(root / INSTALLED, 128, missing=True) == new_receipt,
            "提交后复核失败")
    clean(root)


def origins():
    # Bind an exact previous receipt to each origin. Never parse a user-supplied
    # version or digest into a path, or copy arbitrary metadata into the journal.
    result = {"R9": ("R9", BASE, None), "R13": ("R13", R13, None),
              "R13-legacy": ("R13", R13, LEGACY_RECEIPT), "v1.0.0": ("v1.0.0", V100, None)}
    for source in ("R9", "R13", "R13-legacy"):
        prior = f"v1.0.0:{source}:{V100_UPDATE}".encode("ascii")
        result["v1.0.0-" + source] = ("v1.0.0", V100, prior)
    # v1.0.1 could be installed over exactly the seven origins above.
    for source in tuple(result):
        prior = f"v1.0.1:{source}:{V101_UPDATE}".encode("ascii")
        result["v1.0.1-" + source] = ("v1.0.1", V101, prior)
    result["v1.0.1"] = ("v1.0.1", V101, None)
    for source, (version, _, _) in tuple(result.items()):
        prior = f"v1.0.2:{source}:{V102_UPDATE}".encode("ascii")
        result["v1.0.2-" + source] = ("v1.0.2", V102, prior)
        if version == "v1.0.1":
            prior = f"v1.0.2:{source}:{V102_DELTA}".encode("ascii")
            result["v1.0.2-d-" + source] = ("v1.0.2", V102, prior)
    result["v1.0.2"] = ("v1.0.2", V102, None)
    for source, (version, _, _) in tuple(result.items()):
        prior = f"v1.0.3:{source}:{V103_UPDATE}".encode("ascii")
        result["v1.0.3-" + source] = ("v1.0.3", V103, prior)
        if version in V103_DELTAS:
            prior = f"v1.0.3:{source}:{V103_DELTAS[version]}".encode("ascii")
            result["v1.0.3-d-" + source] = ("v1.0.3", V103, prior)
    result["v1.0.3"] = ("v1.0.3", V103, None)
    # Compact new origin labels keep even the longest rollback journal under 128 bytes.
    for source, (version, _, _) in tuple(result.items()):
        prior = f"v1.0.4:{source}:{V104_UPDATE}".encode("ascii")
        result["4f-" + source] = ("v1.0.4", V104, prior)
        if version in V104_DELTAS:
            prior = f"v1.0.4:{source}:{V104_DELTAS[version]}".encode("ascii")
            result["4d-" + source] = ("v1.0.4", V104, prior)
    result["v1.0.4"] = ("v1.0.4", V104, None)
    # No separator after 5f/5d: the longest rollback journal is exactly 128 bytes.
    for source, (version, _, _) in tuple(result.items()):
        prior = f"v1.0.5:{source}:{V105_UPDATE}".encode("ascii")
        result["5f" + source] = ("v1.0.5", V105, prior)
        if version in V105_DELTAS:
            prior = f"v1.0.5:{source}:{V105_DELTAS[version]}".encode("ascii")
            result["5d" + source] = ("v1.0.5", V105, prior)
    result["v1.0.5"] = ("v1.0.5", V105, None)
    return result


def install_tag(origin, pin):
    return f"{RELEASE}:{origin}:{pin.lower()}".encode("ascii")


def identify(current, receipt):
    actual = hashes(current)
    for origin, (_, expected, old_tag) in origins().items():
        if actual == expected and receipt == old_tag:
            return origin
    diffs = [sorted(k for k in actual.keys() | expected.keys() if actual.get(k) != expected.get(k))
             for expected in (BASE, R13, V100, V101, V102, V103, V104, V105)]
    closest = min(diffs, key=len)
    require(closest, "受管文件符合基线，但安装凭据与该版本不匹配")
    raise Refused("非精确 R9/公开 R13/v1.0.0/v1.0.1/v1.0.2/v1.0.3/v1.0.4/v1.0.5：受管文件漂移或同名冲突；最近基线差异："
                  + ", ".join(closest[:5]))


def preflight(root, version, expected, current, target):
    clean(root)
    for name, data in target.items():
        if data != current.get(name):
            path = root / name
            require(os.access(path.parent, os.W_OK) and (name not in current or os.access(path, os.W_OK)),
                    f"更新目标只读或不可写：{name}")
    if inspect(root / INSTALLED, missing=True) is not None:
        require(os.access(root / INSTALLED, os.W_OK), "旧安装凭据不可写")
    required = sum(map(len, target.values())) + MAX_FILE + (1 << 20)
    if inspect(backup_path(root, version, expected), missing=True) is not None:
        backup(root, version, expected)
    else:
        required += len(archive(current, "backup-" + version))
    require(shutil.disk_usage(root).free >= required, "安装空间不足，请为备份、暂存与回退留出空间")
    health_check(root, target)
    clean(root)


def transaction(root, op, base, target, origin, tag, recovery=False):
    journal = root / PENDING
    record = op.encode("ascii") + b":" + tag
    version, _, prior = origins()[origin]
    old, new, old_tag, new_tag = base, target, prior, tag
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
        if op == "update":
            # Check an independent, post-write snapshot while rollback is still armed.
            installed = snapshot(root, target)
            require(installed == target, "安装后文件复核失败")
            health_check(root, installed)
            require(snapshot(root, target) == target and read_file(root / INSTALLED, 128) == tag,
                    "健康检查期间文件或凭据漂移")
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
    return f"已更新至 {RELEASE}（原 {version}，健康检查通过）" if op == "update" else f"已回滚至 {version}"


def maintain(action, root, package=None, sha256=None):
    require(action in ("backup", "preflight", "update", "rollback", "recover"), "未知操作")
    root = local(root)
    inspect(root, directory=True)
    require(not Path(__file__).resolve().is_relative_to(root.resolve()), "请从目标目录外运行可信维护工具")
    with exclusive(root):
        pending = read_file(root / PENDING, 128, missing=True)
        if action == "recover" and pending is None:
            return "没有未完成的事务"
        require(action == "recover" or pending is None, "发现中断记录；请先用原包执行 recover")
        receipt = read_file(root / INSTALLED, 128, missing=True)
        if action == "backup" and package is None and sha256 is None:
            current = snapshot(root, BASE.keys() | REQUIRED)
            version, expected, _ = origins()[identify(current, receipt)]
            backup(root, version, expected, current)
            return f"{version} 备份完成"
        require(package is not None, "需要原更新 ZIP 和独立 SHA256")
        payload, delta = load_update(package, sha256)
        tags = {install_tag(origin, sha256): origin for origin, (version, _, _) in origins().items()
                if not delta or version == delta}
        if action == "recover":
            op, _, tag = pending.partition(b":")
            require(op in (b"update", b"rollback") and tag in tags, "中断记录不匹配此更新包或工具版本")
            origin = tags[tag]
            version, expected, _ = origins()[origin]
            base = backup(root, version, expected)
            target = expand_delta(base, payload, delta) if delta else payload
            if op == b"rollback":
                target = backup(root, RELEASE, hashes(target))
            return transaction(root, op.decode("ascii"), base, target, origin, tag, recovery=True)
        current = snapshot(root, BASE.keys() | REQUIRED)
        target = expand_delta(current, payload, delta) if delta else payload
        if current == target:
            require(receipt is None or receipt in tags, "此目录已由其他版本管理或凭据有误")
            if action in ("preflight", "update"):
                health_check(root, current)
                return f"已经是同一 {RELEASE}，健康检查通过，无需更新"
            if action == "backup":
                backup(root, RELEASE, hashes(target), current)
                return f"{RELEASE} 备份完成"
            require(receipt in tags, "未找到本次安装凭据，不能回滚独立安装版")
            origin = tags[receipt]
            version, expected, _ = origins()[origin]
            base = backup(root, version, expected)
            target = backup(root, RELEASE, hashes(target), current)
            return transaction(root, action, base, target, origin, receipt)
        origin = identify(current, receipt)
        version, expected, _ = origins()[origin]
        require(not delta or version == delta, f"增量包只适用精确 {delta}；其他受支持旧版请用全量包")
        if action == "rollback":
            return f"已经是 {version}，无需回滚"
        if action in ("preflight", "update"):
            preflight(root, version, expected, current, target)
            if action == "preflight":
                return f"{version} → {RELEASE} 预检通过，未更新"
        base = backup(root, version, expected, current)
        if action == "backup":
            return f"{version} 备份完成"
        return transaction(root, action, base, target, origin, install_tag(origin, sha256))


def prompt_path(label):
    return input(label).strip().strip('"')


def menu():
    print(f"孤星 R9 / 公开 R13 / v1.0.0 / v1.0.1 / v1.0.2 / v1.0.3 / v1.0.4 / v1.0.5 → {RELEASE} 本地维护（增量按来源版本选择）\n请先卸载登录集成，正常退出 Prism 和 Codex。请从外部可信目录操作。")
    print(f"1 备份旧版    2 一键更新到 {RELEASE}    3 回滚至原版    4 恢复中断事务    5 备份 {RELEASE}    6 仅预检    0 退出")
    choice = input("请选择：").strip()
    if choice == "0":
        return
    action = {"1": "backup", "2": "update", "3": "rollback", "4": "recover", "5": "backup", "6": "preflight"}.get(choice)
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
    for command in ("pack", "pack-delta"):
        build = subs.add_parser(command, allow_abbrev=False)
        for flag in ("source", "baseline", "output"):
            build.add_argument("--" + flag, required=True)
    for command in ("backup", "preflight", "update", "rollback", "recover"):
        task = subs.add_parser(command, allow_abbrev=False)
        task.add_argument("--root", required=True)
        task.add_argument("--package", required=command != "backup")
        task.add_argument("--sha256", required=command != "backup")
    kwargs = vars(parser.parse_args())
    cmd = kwargs.pop("command")
    if cmd == "menu":
        menu()
    elif cmd in ("pack", "pack-delta"):
        pack(**kwargs, delta=cmd == "pack-delta")
    else:
        print(maintain(cmd, **kwargs))


if __name__ == "__main__":
    try:
        main()
    except (Exception, KeyboardInterrupt) as exc:
        print(f"维护未完成：{exc or type(exc).__name__}", file=sys.stderr)
        sys.exit(1)
