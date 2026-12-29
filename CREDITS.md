# Codex Prism · 孤星 / Astra v1.0.1 — 来源、许可与致谢

**2026-12-29 修改版，非官方。** [本版源码](https://github.com/ZGRay00/Codex_Ad_Astra)在 Codex Prism 上增加孤星主题、动态星空与工作台，调整窗口识别、任务和用量统计，并加入兼容性检查、离线维护工具及可选的当前用户按需启动。感谢下列项目及贡献者。这里区分了随源码发布的内容、移植关系、设计参考和外部工具；被列名不代表参与本版开发或为其背书。

程序整体按 **GPL-3.0-only** 发布，允许按许可条款修改和再分发，在适用法律允许的范围内不提供担保。请一并阅读并保留 [GPLv3 全文](./LICENSE)、[修改与归属声明](./NOTICE)、[上游第三方声明及 MIT 许可正文](./THIRD_PARTY_NOTICES.md)、[Ad Astra 的 MIT 许可](./Ad-Astra-MIT.txt) 和下列各字体的 OFL。此页不替代许可原文。

## 程序从哪里来

1. **直接代码基线**：[WSdzy/codex-prism](https://github.com/WSdzy/codex-prism)，提交 [`602c65350ed53bc015c107019d89198d9c3289fd`](https://github.com/WSdzy/codex-prism/tree/602c65350ed53bc015c107019d89198d9c3289fd)（GPL-3.0-only）。该项目将 Prism 适配到 Windows 版 Codex Desktop，提供守护进程、调试桥、光学工作台、输入栏水瓶及会话与项目统计。本版保留并修改了这些实现，并非从零重写。参见[基线发布说明](https://github.com/WSdzy/codex-prism/blob/602c65350ed53bc015c107019d89198d9c3289fd/RELEASE_NOTES.md)和[基线 NOTICE](https://github.com/WSdzy/codex-prism/blob/602c65350ed53bc015c107019d89198d9c3289fd/NOTICE)。
2. **经上述基线继承的移植代码**：[RMvdesi / Obsidian Prism（黑曜棱镜）](https://github.com/RMvdesi/obsidian-prism)，`Copyright (C) 2026 RMvdesi`，GPL-3.0-only。包括 [CDP 传输](./src/cdp/transport.cjs)、[弹簧动效](./src/runtime/motion-engine.js)、[水瓶物理与绘制](./src/runtime/vial-core.js)、[平滑光标](./src/runtime/smooth-caret.js)、[涟漪](./src/runtime/ripple-core.js)、[桌宠](./src/runtime/dual-mascot-rig.js)及[经典样式](./src/runtime/style.css)。[运行时组装逻辑](./src/daemon/bundle.cjs)会为孤星排除经典涟漪和桌宠脚本，但源码包仍包含它们。

## 孤星主题：移植的设计与独立的资源来源

**[Apollyonin / Ad Astra // LONE TRAIL](https://github.com/Apollyonin/astra-theme-antigravity/tree/f20024beb739c19f77b6446abb9cecf53a574db6)** · [`f20024beb739c19f77b6446abb9cecf53a574db6`](https://github.com/Apollyonin/astra-theme-antigravity/commit/f20024beb739c19f77b6446abb9cecf53a574db6) · `Copyright (c) 2026 Apollyonin` · [MIT 原文](https://github.com/Apollyonin/astra-theme-antigravity/blob/f20024beb739c19f77b6446abb9cecf53a574db6/LICENSE)。

- [孤星样式](./src/runtime/astra-skin.css)改编了 [Lunar / Starfield 调色板](https://github.com/Apollyonin/astra-theme-antigravity/blob/f20024beb739c19f77b6446abb9cecf53a574db6/packages/design-tokens/src/palettes.ts)和航天制图元素。轨道与仪表在此适配到 Codex 的页面结构，见[轨道图层](./src/runtime/astra-skin.js)和[动态星空](./src/runtime/astra-sky.js)。本版[控制中心](./src/runtime/astra-studio.js)与[相位样式](./src/runtime/astra-studio.css)参考上述主题的六相位命名、视觉和 Studio 思路，在 Codex 窗口内实现本地预览与日程；没有随包提供 Antigravity、上游 Studio 应用、ASAR 补丁、上游预览截图或启动字标。
- [主题原说明](https://github.com/Apollyonin/astra-theme-antigravity/blob/f20024beb739c19f77b6446abb9cecf53a574db6/README.md)将《明日方舟：孤星》列为灵感来源。其特别致谢还包括 Obsidian Prism、[AGY Capsule](https://github.com/Lumidarin/agy-capsule) 和 [Antigrative Dashboard](https://github.com/ATtacK030130/antigrative-dashboard)。这些生态协作关系不等于本版打包了相应插件，也不意味着主题的 MIT 许可涵盖游戏或品牌权利。
- 随附的 [Ad-Astra-MIT.txt](./Ad-Astra-MIT.txt) 与上述提交的许可文件相同，SHA-256：`3a098b70eaf9f903867110ffecf478d995f22485d53528a65d1fc74f3abc24f9`。

### 实际随包分发的字体

以下为 [Fontsource](https://github.com/fontsource/fontsource) 的 `@fontsource-variable` **5.3.1** 原包中的 Latin、normal 可变字体子集，均按 **SIL OFL-1.1** 单独分发，不改用 GPL 或 MIT。孤星从本地读取这三个 WOFF2 并嵌入样式；中文依靠系统字体回退。CSS 中列出的其他字体名称不表示随包分发了那些字体。

| 字体项目与版权 | 取自 npm 原包 · 随附许可 | 分发文件与 SHA-256 |
| --- | --- | --- |
| [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono) · Copyright 2020 The JetBrains Mono Project Authors | [jetbrains-mono 5.3.1](https://registry.npmjs.org/@fontsource-variable/jetbrains-mono/-/jetbrains-mono-5.3.1.tgz) · [OFL](./src/runtime/fonts/jetbrains-mono-OFL.txt) | [jetbrains-mono-latin-wght-normal.woff2](./src/runtime/fonts/jetbrains-mono-latin-wght-normal.woff2) · `18be452724bfdc236c074ca94a249a7f41a86752c7d04ab258ce9ed5651f6a7e` |
| [Saira](https://github.com/Omnibus-Type/Saira) · Copyright 2020 The Saira Project Authors | [saira 5.3.1](https://registry.npmjs.org/@fontsource-variable/saira/-/saira-5.3.1.tgz) · [OFL](./src/runtime/fonts/saira-OFL.txt) | [saira-latin-wdth-normal.woff2](./src/runtime/fonts/saira-latin-wdth-normal.woff2) · `d5f1ee1ce85a2f6611d76bcd98738132f4706b099dc167f02c2093a1ec5eb975` |
| [Tektur](https://github.com/hyvyys/Tektur) · Copyright 2023 The Tektur Project Authors | [tektur 5.3.1](https://registry.npmjs.org/@fontsource-variable/tektur/-/tektur-5.3.1.tgz) · [OFL](./src/runtime/fonts/tektur-OFL.txt) | [tektur-latin-wdth-normal.woff2](./src/runtime/fonts/tektur-latin-wdth-normal.woff2) · `19d3beb395906c32f206c82d01580e993d257a8872277e254b97c6ca96a64dc1` |

核验方法：[来源清单](./src/runtime/fonts/provenance.json)的 `integrity` 是各个 `.tgz` 的 SHA-512（Base64），`sha256` 是包内 `package/files/` 下对应字体的摘要。三份原包均与清单相符；每份 WOFF2 及同包的 `package/LICENSE` 均与本版字体及对应 OFL 文件逐字节相符。再分发字体时请保留版权与许可，不单独售卖字体文件。

## Obsidian Prism 继承的 MIT 声明

下表按[随附的第三方声明](./THIRD_PARTY_NOTICES.md)追溯，版权行按各项目所链的许可列出。**“吸收”描述的是 Obsidian Prism 的历史**，不表示这里分发了完整上游项目。表中的版本号来自该声明，并非本版依赖版本。

| 项目与许可 | 原始版权行 | 与本版的关系 |
| --- | --- | --- |
| [0DNANCY/agy-claude-style](https://github.com/0DNANCY/agy-claude-style) · [MIT](https://github.com/0DNANCY/agy-claude-style/blob/702394c18eaab8a132801360ec37ddaee5ff0583/LICENSE) | `Copyright (c) 2026 0DNANCY` | 光学主题、弹簧、涟漪、像素桌宠与打包设计的前身；本版经 Prism 继承相关实现。 |
| [ATtacK030130/antigrative-dashboard v0.9.1](https://github.com/ATtacK030130/antigrative-dashboard/tree/v0.9.1) · [MIT](https://github.com/ATtacK030130/antigrative-dashboard/blob/v0.9.1/LICENSE) | `Copyright (c) 2026 AG Pulse contributors` | 上游吸收了仪表、用量统计和实例发现组件；本版没有随附其完整仪表插件。 |
| [LLYSH-HANNARI/antigravity-Codex-Claude-effort-slider](https://github.com/LLYSH-HANNARI/antigravity-Codex-Claude-effort-slider) · [MIT](https://github.com/LLYSH-HANNARI/antigravity-Codex-Claude-effort-slider/blob/c1e3370dc86a3cdafaa57ee4ae9e0a9070e89a97/LICENSE) | `Copyright (c) 2026 月上寒` | 上游吸收了推理强度滑杆；本版未附该滑杆插件。 |
| [yiheng8023/antigravity-chinese v3.3.63](https://github.com/yiheng8023/antigravity-chinese/tree/v3.3.63) · [MIT](https://github.com/yiheng8023/antigravity-chinese/blob/v3.3.63/LICENSE) | `Copyright (c) 2026 Antigravity Chinese Localization Contributors` | 上游中文词典与 DOM 翻译匹配参考；本版未附该词典和翻译插件。 |
| [wp3171216237/dsh-TUI · Deepy](https://github.com/wp3171216237/dsh-TUI/tree/main/assets/deepy) · [MIT](https://github.com/wp3171216237/dsh-TUI/blob/b37bbfe87eaceb846438e5a3477ecc0697c9a82d/LICENSE) | `Copyright (c) 2026, chimney (ccch1mneyyy)` | 上游据其轮廓、蓝白配色和喷水构思改绘鲸鱼。本版继承的是经典桌宠代码，不是 Deepy 原始帧包。[原素材说明](https://github.com/wp3171216237/dsh-TUI/blob/main/assets/deepy/README.md)也注明是非官方作品。 |

以上 MIT 授权、保留通知条件及免责声明见[第三方声明第 3 节](./THIRD_PARTY_NOTICES.md#3-preserved-upstream-mit-license-text)。该声明以 `chimney / @wp3171216237` 标注 Deepy；上表补列项目许可文件的原始版权行，保留两处各自的写法。

### 仅追溯设计和交互灵感

以下沿用 Obsidian Prism 的致谢，不据此主张复制了这些项目的代码或取得其他授权：

- [Nwflower/dsh-claude-style](https://github.com/Nwflower/dsh-claude-style)：排版、输入区边框和暖色界面。
- [Microqian2th/dsh-codex-effort-slider](https://github.com/Microqian2th/dsh-codex-effort-slider)：星轨、档位吸附与阻尼手感。
- [mobius/dsh-performance-slider](https://github.com/mobius/dsh-performance-slider)：性能档位与即时视觉反馈。
- [claudenoshujin/claude-web](https://github.com/claudenoshujin/claude-web)：桌宠堆叠和相互响应。上游还将白龙造型归为社区灵感，并未列出单独的原画来源。

## 外部环境与模拟测试

- **R11–R13 参考**：按需启动参考了 Obsidian Prism 的监视与恢复思路；回合面板参考 Antigravity 生态的 AGY Capsule 交互，针对 Codex 本地记录独立实现，不附带这些插件。首 Token 使用 [Codex 完成事件的可选字段](https://github.com/openai/codex/pull/17696)，不假定 [app-server v2 Turn](https://github.com/openai/codex/blob/main/codex-rs/app-server-protocol/schema/typescript/v2/Turn.ts) 有同名字段。
- **运行与维护**：Codex Desktop 是适配对象（见 [Codex 项目的桌面版入口说明](https://github.com/openai/codex/blob/main/README.md)）；[Node.js](https://nodejs.org/) 运行桥接与统计代码，使用 [Chrome DevTools Protocol](https://chromedevtools.github.io/devtools-protocol/) 通信。[Python](https://www.python.org/) 用于[离线维护](./prism_maintenance.py)，[Windows Forms](https://learn.microsoft.com/dotnet/desktop/winforms/) 用于可选的[托盘启动器源码](./PrismDesktop.cs)。本版的[按需启动安装器](./bin/auto.cjs)使用 Windows PowerShell 和 .NET Framework 4.x 的 `csc.exe` 在本机编译[无托盘监视器](./PrismResident.cs)，与 [Node.js 监听服务](./bin/resident.cjs)配合；图标来自本机客户端，不可用时使用默认图标。源码包不分发客户端图标、预编译启动器、宿主或上述工具。
- **测试**：[浏览器用例](./test/astra-browser.cjs)用外部 Chrome 和[合成页面](./test/astra-shell.html)渲染；[引擎用例](./test/astra-native.cjs)调用另备的 [Codex CLI](https://github.com/openai/codex)，使用临时目录和本地模拟响应。模拟界面、示例任务和用量不是官方客户端资源、线上服务验证或官方兼容性认证。

**名称与商标**：OpenAI、Codex、ChatGPT、GPT、Google、Antigravity、Gemini、Claude、Clawd、DeepSeek、《明日方舟》及其相关名称、标识和形象的权利归各自权利人。提及它们只为说明兼容性、历史来源或主题灵感。本版与上述厂商、游戏方和上游项目均无官方隶属或背书关系；开源许可不等于商标、角色或品牌授权。

<details>
<summary>附录：Obsidian Prism 的历史 NOTICE 原文（英文）</summary>

直接基线的 NOTICE 已保留其自己的移植说明。为便于核对其中缩写的条目，另附 [2026-11-25 的上游 NOTICE](https://github.com/RMvdesi/obsidian-prism/blob/dd4695ac76b5f59b4ec13b3e9ccba0376707faf8/NOTICE)。此版本用于核对声明，不代表已确定每个模块对应的原始提交。以下为历史引文，并非本版另加的许可限制。

```text
Obsidian Prism (黑曜棱镜) — Optical UI, Motion & Thought Suite for Antigravity
Copyright (C) 2026 RMvdesi (https://github.com/RMvdesi/obsidian-prism)

================================================================================
1. PRIMARY LICENSE & DOWNSTREAM DERIVATIVE OBLIGATIONS (GPL-3.0 + Section 7)
================================================================================

Obsidian Prism as a unified work and all original modules authored for this
project are licensed under the GNU General Public License v3.0 (GPL-3.0-only).
See the `LICENSE` file in the root directory for the full license text.

Pursuant to Sections 4, 5, and 7 of the GNU General Public License v3.0, any
person or entity distributing copies, modified versions, ports, repackaged
installers, or derivative works based on Obsidian Prism MUST comply with all of
the following conditions:

  (a) Copyleft / Open-Source Reciprocity (Sections 5 & 6):
      Any modified or derivative work distributed in source, bundled script, or
      binary installer form MUST be licensed as a whole at no charge under the
      GNU General Public License v3.0, with complete corresponding source code
      made publicly accessible. Closed-source repackaging or proprietary
      redistribution is strictly prohibited.

  (b) Preservation of Legal & Attribution Notices (Section 7(b)):
      You MUST retain all copyright notices, this `NOTICE` file, the
      `THIRD_PARTY_NOTICES.md` file, and visible attribution crediting the
      original project and author:
        - Project: Obsidian Prism
        - Author:  RMvdesi
        - Source:  https://github.com/RMvdesi/obsidian-prism
      If the derivative work includes an interactive settings or "About" UI
      where legal notices or credits are displayed, equivalent attribution to
      Obsidian Prism (RMvdesi) and its upstream contributors MUST be preserved.

  (c) Prominent Modification Marking & Non-Endorsement (Sections 5(a), 7(c)-(e)):
      Modified files and derivative distributions MUST carry prominent notices
      stating that you changed the files and the date of modification. You may
      NOT use the name "Obsidian Prism" or the author handle "RMvdesi" to
      endorse or promote derived products or misrepresent modified versions as
      official releases without prior written permission.

================================================================================
2. ABSORBED UPSTREAM OPEN-SOURCE COMPONENTS (MIT LICENSE — GPL-3.0 COMPATIBLE)
================================================================================

Obsidian Prism incorporates and adapts components from the following permissively
licensed (MIT) open-source projects, whose original copyright and permission
notices are preserved in full in `THIRD_PARTY_NOTICES.md`:

  - 0DNANCY/agy-claude-style (https://github.com/0DNANCY/agy-claude-style)
    Copyright (c) 2026 0DNANCY — MIT License (compatible with GPL-3.0-only)
  - ATtacK030130/antigrative-dashboard v0.9.1 (https://github.com/ATtacK030130/antigrative-dashboard)
    Copyright (c) 2026 AG Pulse contributors — MIT License (compatible with GPL-3.0-only),
    absorbed and adapted in `vendor/pulse-dashboard/`
  - LLYSH-HANNARI/antigravity-Codex-Claude-effort-slider (https://github.com/LLYSH-HANNARI/antigravity-Codex-Claude-effort-slider)
    Copyright (c) 2026 月上寒 / LLYSH-HANNARI — MIT License (compatible with GPL-3.0-only),
    absorbed and adapted in `vendor/effort-slider/`
  - yiheng8023/antigravity-chinese v3.3.63 (https://github.com/yiheng8023/antigravity-chinese)
    Copyright (c) 2026 Antigravity Chinese Localization Contributors — MIT License (compatible with GPL-3.0-only),
    dictionary & DOM translation reference re-architected into pure CDP Channel 4 in `vendor/host-i18n/`

Design & interaction inspiration is also gratefully credited to:
  - Nwflower/dsh-claude-style
  - Microqian2th/dsh-codex-effort-slider
  - mobius/dsh-performance-slider
  - claudenoshujin/claude-web (Mascot Pile & Micro-Ecology Interaction Inspiration)
  - wp3171216237/dsh-TUI (Deepy DeepSeek pixel whale design & water-spout inspiration, MIT License)

================================================================================
3. NON-AFFILIATION DISCLAIMER
================================================================================

Obsidian Prism is an independent open-source project and is not affiliated with
or endorsed by Google LLC. "Antigravity" and "Google" are trademarks or product
names of Google LLC, referenced solely to describe compatibility.
```

</details>
