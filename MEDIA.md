# 孤星 / Astra v1.0.1 · 分享素材

**2026-12-29 · Windows · 非官方修改版**　[本版仓库](https://github.com/ZGRay00/Codex_Ad_Astra) · [项目说明](./README.md) · [本版变化](./RELEASE_NOTES.md) · [完整来源与许可](./CREDITS.md)

![Codex Prism 孤星 v1.0.0：星轨背景、任务进度、右侧模拟窗口，底部列有程序和视觉来源。](./preview.png)

## GitHub 简介

> Windows 版 Codex Desktop 的非官方界面适配。用星轨和明暗配色整理工作区，在输入框旁看任务步骤、上下文和本地用量。可选按需启动，登录只监听，点新建的 Codex 才打开。使用本机 CDP，仅限可信环境。

## 分享文案

**切回来时，刚才跑到哪一步了？**

在孤星里，回到一条长对话，先看输入框上方。四步计划走到第三步，当前项会高亮；没有可靠记录时不编百分比。想知道这一轮用了多少上下文，看输入栏下面的水瓶。想对比最近两周，按 `Alt+J` 打开用量页。

按 `Alt+Shift+P` 打开控制中心，试试白天用 Rhine、晚上用 Stasis。可以先拖动模拟时刻看效果，再点应用。不需要的工具到「模块」里关掉，关掉工作台也还能再打开。

可以把孤星放到开始菜单和桌面，受管入口缺失时会尝试修复。点脉搏图标看本轮等待与异常，按 Alt+J 查找会话、整理项目。安装时先确认，登录时只监听，不会弹出 Codex。等你点新建的 **Codex**，才打开工作区。白天可以用浅色「特里蒙」，晚上换到深色「孤星破穹」。想看星空但不想鼠标发光？现在能单独关掉光晕和波纹。

[按需安装](./Install-Prism.cmd)只在没有配置时写入孤星并跟随系统，已有偏好照旧。想先试试？双击 [Start-Prism.cmd](./Start-Prism.cmd)，无配置时从经典 Prism 开始，按 `Alt+P → 界面主题 → 孤星`。两种方式任选一种。[安装、暂停与卸载](./README.md)

**分享卡展示 v1.0.0 的主题和任务进度示意。配图均为模拟界面和虚构数据，不是官方截图或性能实测。**

这是一次非官方适配，程序基于 [WSdzy / Codex Prism](https://github.com/WSdzy/codex-prism)，继承 [RMvdesi / Obsidian Prism](https://github.com/RMvdesi/obsidian-prism) 的移植实现，视觉改编自 [Apollyonin / Ad Astra](https://github.com/Apollyonin/astra-theme-antigravity)。上游列名只用于归属，不代表参与此次发行或为其背书。

**使用前请读**：本机 [CDP](https://chromedevtools.github.io/devtools-protocol/) 可能让其他本机进程读取或控制客户端。仅在可信电脑使用，不公开调试端口。暂停监听、停止 Prism 或卸载登录集成都不会关闭调试端口，用完请完全退出 Codex 后从官方入口重开。用量来自本地历史，非官方账单；收藏、模板明文保存，可能跨账号，请勿写入密钥。

## 配图和图注

| 原图 | 尺寸 | 建议图注 / 替代文本 |
| --- | --- | --- |
| [GitHub 分享卡](./preview.png) | 1280 × 640 | Codex Prism 孤星 v1.0.0，展示深色模拟任务页及上游署名。 |
| [Starfield · 孤星破穹](./starfield.png) | 986 × 780 | 模拟轨道采样任务：左侧项目名与短线分离，右侧四步计划已完成两步。 |
| [Lunar · 特里蒙](./lunar.png) | 1440 × 920 | 模拟浅色工作区：UTC 跨日示例、代码块和终端，背景为双轨与网格。 |
| [Flight Deck · 用量](./usage.png) | 986 × 780 | 琥珀配色下的模拟用量页，展示会话计数、区间均速、配额快照和按日柱图。 |

分享卡可用于 GitHub 的社交预览，参见 [GitHub 设置说明](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/customizing-your-repositorys-social-media-preview)。深色与用量图由[任务合成页](./test/astra-shell.html)渲染，浅色图由[外观合成页](./test/astra-r8.html)渲染。分享卡使用深色图另行排版，不分发 Windows 字体文件。请保留模拟声明和署名；若平台裁剪图底，将下面的文字放在正文里。分享时请指向[本版仓库](https://github.com/ZGRay00/Codex_Ad_Astra)，不要把上游仓库当作本版下载地址。

## 转载署名（纯文本）

```text
Codex Prism · 孤星 / Astra v1.0.1（2026-12-29 修改版）
非官方，模拟界面与示例数据。与 OpenAI、Google、游戏权利人及上游项目无官方隶属或背书关系。
本版源码：https://github.com/ZGRay00/Codex_Ad_Astra
代码基线：WSdzy / Codex Prism — https://github.com/WSdzy/codex-prism
移植来源：RMvdesi / Obsidian Prism — https://github.com/RMvdesi/obsidian-prism
视觉改编：Apollyonin / Ad Astra — https://github.com/Apollyonin/astra-theme-antigravity
程序 GPL-3.0-only；保留 MIT 声明。JetBrains Mono、Saira、Tektur 来自 Fontsource，SIL OFL 1.1。
具体版本、版权与更多贡献者见发行包 CREDITS.md、NOTICE 和 THIRD_PARTY_NOTICES.md。
```

上面的简署名不能代替再分发程序时的许可义务。请保留 [GPLv3](./LICENSE)、[NOTICE](./NOTICE)、[第三方声明](./THIRD_PARTY_NOTICES.md)、[Ad Astra MIT](./Ad-Astra-MIT.txt) 及 [JetBrains Mono](./src/runtime/fonts/jetbrains-mono-OFL.txt)、[Saira](./src/runtime/fonts/saira-OFL.txt)、[Tektur](./src/runtime/fonts/tektur-OFL.txt) 的 OFL 正文；[Fontsource](https://github.com/fontsource/fontsource) 版本与摘要见[字体来源](./src/runtime/fonts/provenance.json)。
