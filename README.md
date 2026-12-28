# Codex Prism · 孤星 / Astra R10.2

**给 Windows 版 Codex Desktop 加一张随对话更新的任务卡。** 不用翻回长会话的开头找计划：输入框上方标出当前步骤，下方显示剩余上下文；需要看一段时间的用量，再按 `Alt+J`。

[本版仓库](https://github.com/ZGRay00/Codex_Ad_Astra) · [版本说明](./RELEASE_NOTES.md) · [兼容性与排障](./R10.md) · [升级与回滚](./MAINTENANCE.md) · [来源与许可](./CREDITS.md) · [宣传素材](./MEDIA.md)

![孤星深色主题，左侧是项目与会话，右侧是轨道回放示例、四步计划和输入栏。模拟界面，非官方。](./starfield.png)

*深色「孤星破穹」 · 本页所有图片均用离线模拟页面和虚构数据生成，不是官方客户端截图。*

> **先了解风险。** 这是非官方修改版，通过本机 [Chrome DevTools Protocol（CDP）](https://chromedevtools.github.io/devtools-protocol/) 向客户端窗口加载脚本和样式，不改宿主安装包。调试端口可能允许同机其他进程读取对话或操控窗口。只在可信、受控的电脑上使用，不要转发或公开端口。**停止 Prism 不会关闭调试端口**；用完请从托盘完全退出 Codex，再从官方入口重开。

## 第一次使用：选一种启动方式

**想先试用**，直接手动启动。**想以后点桌面上的 Codex 就用孤星**，可以安装当前用户的按需启动。两种方式不要同时运行。

准备 Windows x64、商店版 [Codex Desktop](https://github.com/openai/codex/blob/main/README.md)（`OpenAI.Codex`，启用 `chatgpt-desktop.exe` 应用执行别名）和 [Node.js 24 LTS x64](https://nodejs.org/)（标准安装位置 `%ProgramFiles%\nodejs\node.exe`）。安装按需启动还需要 Windows PowerShell 和 .NET Framework 4.x 的 64 位 C# 编译器 `csc.exe`。日常使用无需 `npm install` 或 Python。

从[本版仓库](https://github.com/ZGRay00/Codex_Ad_Astra)取得完整源码，或核对可信来源的完整包与独立提供的 SHA-256。解压到**新的、可写且只有可信用户能修改的本地目录**，不要覆盖旧版。先保存工作，等任务结束，停止其他 Prism 实例，从托盘完全退出 Codex。不同目录的运行锁不互通。

### 方式一：手动启动，不注册登录项

双击 [Start-Prism.cmd](./Start-Prism.cmd)，保留终端窗口。它运行常驻服务，尝试连接或启动带调试桥的客户端。**没有配置时默认经典 Prism**。在普通对话页按 `Alt+P → 界面主题 → 孤星`（英文 `Workspace → Ad Astra`）。用完在终端按 `Ctrl+C` 停止服务。

### 方式二：安装按需启动（可选）

1. 双击 [Install-Prism.cmd](./Install-Prism.cmd)，读完提示，确定安装再输入 `y` 并回车；直接回车则取消。**首次安装不会静默注册。** 如果当前用户的官方登录启动项已启用，经确认后会将其关闭；只要之后没有另行更改该值，卸载时就会恢复。安装器在本机编译启动器，使用本机客户端图标（不可用时用默认图标），直接引用解压目录里的源码；安装后不要移动、改名或删除该目录。
2. 安装器在当前用户的开始菜单和桌面创建 **Codex** 快捷方式。与已有同名入口冲突时会拒绝覆盖，请先核对旧入口。仅当目录中没有 `config.json` 时才写入**孤星 + 跟随系统**，已有偏好不变。
3. 安装完成后，当前会话就有一个**不显示托盘图标**的监视器。安装时和以后登录 Windows 时都只启动监听，不自动打开 Codex。要使用孤星，请点刚创建的 **Codex**。想从任务栏打开，请手动固定这个新入口，并取消固定原来的 **ChatGPT**；系统支持时可合并分组，不保证所有版本都能合并。
4. 双击 [Prism-Auto.cmd](./Prism-Auto.cmd)，选 `4` 查看状态、`2` 暂停、`1` 恢复、`3` 卸载。**暂停只到下次点击受管入口或登录**，也不会关闭调试端口。

从原生入口打开，或 Codex 已在运行却没有可用调试端口时，Prism 不会强杀客户端或给已有进程补参数。等任务结束，从托盘完全退出 Codex，再用新入口打开。启动器不硬编码代理地址。

两种方式都可在 `Alt+P` 切换经典 Prism 与孤星，选择跟随系统、浅色「特里蒙」或深色「孤星破穹」。孤星下按 `Alt+J` 或点输入栏右下的方格打开工作台，`Esc` 收起。偏好写入本目录的 `config.json`，同一服务管理的窗口共用。[默认值示例](./config.example.json)展示的是手动模式的无配置默认值。一次性注入不提供常驻设置和持续刷新。

## 从一条长任务开始

| 想知道什么 | 去哪里看 | 怎么读 |
| --- | --- | --- |
| 现在做到哪一步？ | 输入框上方的任务卡 | 点标题或按 Enter / 空格折叠。`2/4` 表示计划中两步已完成，不是耗时预测，也不等于目标达成。没有可靠的结构化计划时不猜进度。 |
| 还能放下多少上下文？ | 输入栏用量行 | 水瓶水位是**已用**，文字是**剩余**。点开看最近一次记录的缓存命中和额度快照。 |
| 哪几天用量最高？ | `Alt+J → 用量` | 看当前会话的输入、输出及近期增量，或切到全项目的 14 日、12 周、12 月视图。区间均速包含工具等待，不是瞬时生成速度。 |
| 如何回到一段讨论？ | `Alt+J → 目录 / 收藏` | 目录只列已加载内容，较早的消息需先往上滚再刷新。收藏可自行命名、分组、加标签；跳转需要侧栏有唯一匹配行。 |
| 有几扇窗口仍在执行？ | `Alt+J → 窗口` | 用临时编号看状态。默认应用内提醒；系统提醒需手动启用并授权。漏掉执行到结束的变化时可能没有提醒。 |
| 同一段提示要用很多次？ | `Alt+J → 模板` | 保存后点复制，再自行粘贴和检查。复制写入系统剪贴板，不覆盖草稿，也不自动发送。 |

![浅色特里蒙，模拟项目标题、折叠箭头和右侧分隔线，以及代码和终端。](./lunar.png)

*浅色「特里蒙」 · 分隔线只占「项目」箭头右边的空白，不会盖住项目名称或圆角行。*

`Alt+J → 外观` 可组合原色、潮汐、琥珀与三档透明度。`Alt+P` 可调动态背景强度和 15 / 30 / 60 FPS 上限，默认 30。后台或失焦时暂停，性能优先或减少动态效果时可退回静态底图。孤星不加载经典桌宠和字符涟漪；偏好这些效果可切回经典主题。

<details>
<summary>查看用量工作台（琥珀配色，模拟数据）</summary>

![工作台用量页展示会话输入、输出、区间均速、缓存命中、额度快照和按日统计。](./usage.png)

</details>

## 数据从哪里来，哪些会留下

- **读取范围**：本机 Codex 目录（通常为 `~/.codex`，可由 `CODEX_HOME` 指定）下的会话和归档日志，包括 JSONL 与受支持的压缩归档。全项目概览会扫描历史，不只读当前会话。孤星按实时路由或选中的侧栏行匹配本地线程；归属不明时可能留空。开启任务展示且身份确认后，还可只读查询 `goals_1.sqlite`。显示来自本地记录，不为计算进度向模型追加请求。
- **可见范围**：目标、步骤和统计可能出现在屏幕上，解析结果会在本机进程内存中暂存。关闭任务展示会清空任务显示，但不会停止已有统计扫描。目录在窗口内临时取已加载消息短摘；跨窗口状态面板共享编号、状态和计数等，不共享任务正文。截图、录屏、通知和剪贴板仍可能泄露信息。
- **持久化**：除主题配置外，收藏（含线程 ID，最多 256 条）及模板（最多 40 条，每条 4,000 字符）写入当前客户端的 `localStorage`，**明文、同源可读，可能跨账号**。不要保存密钥。移除 Prism 不会清除这些记录；有需要请在停用前逐条移除。不要上传运行目录、个人配置、诊断原文或浏览器配置目录。
- **可选安装记录**：`.prism-auto.enabled` 包含安装与快捷方式路径、文件摘要及原登录项状态，用于核验和卸载。`.prism-auto.status` 记录监视器最近的状态码与时间。不要公开这些本地文件。
- **数字的限制**：日志可能缺失、被截断或仍在索引，账号也不一定可区分。配额和重置时间是最近记录，不是实时查询；以官方界面与账单为准。不能据此核账，也不能用它判断服务端是否仍在运行。

## 停用、排障与升级

- **临时回到原生界面**：按需模式用 [Prism-Auto.cmd](./Prism-Auto.cmd) 暂停，手动模式在启动终端按 `Ctrl+C`。从托盘完全退出 Codex，再从官方入口启动。仅暂停监视、停止服务、关闭窗口或移除主题都不足以关闭调试端口。
- **卸载登录集成**：在原解压目录双击 [Uninstall-Prism.cmd](./Uninstall-Prism.cmd)，按提示输入 `y` 确认。卸载会撤销监听自启及未改动的受管入口；若提示某个快捷方式已变化，请自行核对。主题偏好、收藏和模板保留；任务栏固定项需手动取消。确认卸载完成后再移动或删除目录。
- **启动冲突**：出现 `CODEX_BUSY` 或 `.daemon.pid` 时，先核对旧服务与客户端是否仍在运行，不要强杀进程或盲删锁。遇到维护标记先按[维护说明](./MAINTENANCE.md)恢复。
- **客户端更新后没显示**：回到有输入框的会话，双击 [Check-Prism.cmd](./Check-Prism.cmd) 检查现有调试窗口，不会启动客户端。也可执行 `node bin/codex-prism.cjs probe` 查看结构诊断。找不到唯一输入框或操作区时会暂停挂载；不要强行注入。`status` 可能包含路径和配置，请勿整份公开。[故障代码与边界](./R10.md)
- **升级或回滚前**：先卸载登录集成，不能只暂停。只有与指定基线逐字节一致的 R9 可用[专用更新包](./MAINTENANCE.md)升级。R10、R10.1、其他版本或改过文件的副本，请保留旧目录，停服后在新目录解压完整源码，手动核对并迁移偏好。不要把 GitHub 自动生成的源码 ZIP 当维护包。

## 开发与验证

在独立 PowerShell 窗口、源码根目录执行。完整回归需要 Node.js 24（含 SQLite 和 Zstandard）、Python 3.10+ 和 Chrome。浏览器脚本使用临时配置与匿名管道，默认查找 Windows Chrome，可通过 `CHROME_BIN` 指定可信的测试浏览器。不要把测试输出提交到仓库。

```powershell
$box = (New-Item -ItemType Directory -Path (Join-Path $env:TEMP ('prism-' + [guid]::NewGuid()))).FullName
$env:TEMP = $env:TMP = $box
node test/astra-browser.cjs "$box/ui"
node test/astra-r8-browser.cjs "$box/visual"
$env:USERPROFILE = $env:HOME = $env:APPDATA = $env:LOCALAPPDATA = $env:CODEX_HOME = $box
node --test --test-reporter=spec 'test/*.test.mjs'
python -I -B -X utf8 test/maintenance_test.py
```

浏览器用例覆盖模拟宿主的侧栏布局、键盘、用量、动效及卸载恢复。它们不证明真实客户端的 DOM、内容安全策略或事件落盘行为兼容。另见 [R10 历史性能基准](./PERF.md)。

## 代码与视觉来源

本版于 **2026-12-28** 修改，程序整体按 **GPL-3.0-only** 发布，在适用法律允许的范围内不提供担保。

- 直接代码基线：[WSdzy / Codex Prism · 602c653](https://github.com/WSdzy/codex-prism/tree/602c65350ed53bc015c107019d89198d9c3289fd)。经此继承 [RMvdesi / Obsidian Prism（黑曜棱镜）](https://github.com/RMvdesi/obsidian-prism) 的移植代码，包括光学样式、动效、水瓶和 CDP 传输。
- 孤星视觉改编自 [Apollyonin / Ad Astra // LONE TRAIL · f20024b](https://github.com/Apollyonin/astra-theme-antigravity/tree/f20024beb739c19f77b6446abb9cecf53a574db6) 的配色与航天制图设计。保留 [MIT 许可](./Ad-Astra-MIT.txt)。JetBrains Mono、Saira、Tektur 拉丁子集来自 [Fontsource](https://github.com/fontsource/fontsource)，分别遵循 SIL OFL 1.1；[字体来源和哈希](./src/runtime/fonts/provenance.json)。中文使用系统字体回退。
- [完整致谢及逐项来源](./CREDITS.md) · [GPLv3 全文](./LICENSE) · [修改声明与上游原文](./NOTICE) · [第三方声明和 MIT 正文](./THIRD_PARTY_NOTICES.md)。再分发请保留相关许可、版权、可见署名及修改记录，并按 GPL 提供对应源码。

这是独立的非官方适配，与 OpenAI、Google、相关游戏权利人及上述上游项目无官方隶属或背书关系。名称与商标属于各自权利人。
