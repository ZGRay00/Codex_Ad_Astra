# Codex Prism · 孤星 / Astra R10.2

**2026-12-28 · 10.2.0 · Windows x64 源码版 · 非官方 · GPL-3.0-only**

[本版仓库](https://github.com/ZGRay00/Codex_Ad_Astra) · [安装与使用](./README.md) · [排障](./R10.md) · [升级与回滚](./MAINTENANCE.md) · [模拟预览](./MEDIA.md)

## 2026-12-29 · R10.2 后续修复

- 修复图片预览、搜索跳转和编辑区重建可能反复卸载主题的问题。只在已验证的主编辑器上复用原状态栏，不把旧会话任务带到新会话。
- 更新重启后，使用新调试桥身份重新核验、连接并刷新版本缓存。若新版原生实例没有携带调试参数，按需模式可在确认升级后提供一次[安全恢复提示](./R10.md#检查官方更新)，不会强制关闭应用。

## 相对 R10.1 的变化

现在可以从开始菜单或桌面上的 **Codex** 快捷方式按需启动。**安装和登录都只启动无托盘图标的监视器，不主动打开 Codex**。也可以完全不安装，继续双击脚本手动运行。

| 想做什么 | 入口与行为 |
| --- | --- |
| 试用，不注册登录项 | [Start-Prism.cmd](./Start-Prism.cmd) 在终端运行常驻服务。没有配置时默认经典 Prism，按 `Alt+P → 界面主题 → 孤星` 切换。 |
| 以后从快捷方式启动 | [Install-Prism.cmd](./Install-Prism.cmd) 首次需确认，仅为当前用户安装。在本机编译启动器并使用本机图标，创建开始菜单、桌面入口，拒绝覆盖同名冲突项。只有缺少 `config.json` 时才写入孤星并跟随系统。 |
| 管理监听 | [Prism-Auto.cmd](./Prism-Auto.cmd)：`1` 恢复、`2` 暂停、`3` 卸载、`4` 状态。暂停后，下次点击受管入口或登录会重新监听。 |
| 撤销集成 | [Uninstall-Prism.cmd](./Uninstall-Prism.cmd) 移除监听自启及受管入口，保留偏好。安装时经确认关闭的官方当前用户登录项，若未被另行更改则恢复。请自行取消任务栏固定。 |

- **环境**：Windows x64、商店版 `OpenAI.Codex`、可用的 `chatgpt-desktop.exe` 应用执行别名、[Node.js 24](https://nodejs.org/)（标准 `%ProgramFiles%\nodejs` 安装）。可选安装还需要 .NET Framework 4.x 的 `csc.exe`。源码在解压目录就地使用，安装后请勿移动目录。启动器不硬编码代理。
- **任务栏**：手动固定新建的 Codex，取消固定原 ChatGPT。系统支持时可合并分组。原生入口不等同于新入口；已有客户端无调试端口时不会被强杀，也不会被补加启动参数。保存工作并从托盘完全退出后，再点新入口。
- **原有功能**：保留侧栏分隔线、设置中的来源与许可、任务卡、用量工作台和逐窗口兼容性检查。参见[深色任务页](./starfield.png)、[浅色代码页](./lunar.png)与[用量页](./usage.png)。均为离线模拟界面及虚构数据，不是官方截图。

## 新装与升级

首次使用请核验完整源码，解压到新的、可信可写目录。切换版本或使用维护工具前，**先卸载登录集成**并正常停服；仅暂停不够。旧版请保留原目录，手动对照配置，不要覆盖安装。只有指定的原版 R9 可通过专用更新包升级到 R10.2；R10、R10.1 或改动过的 R9 均不适用。回退旧版升级须用当时匹配的工具、原包和备份。完整源码 ZIP 与专用更新 ZIP 不可混用，校验值应从独立可信渠道取得。

## 安全与验证范围

- 通过本机 [CDP](https://chromedevtools.github.io/devtools-protocol/) 加载界面，其他本机进程可能读取或控制窗口。仅限可信环境，不转发端口。**暂停、卸载或停止服务均不关闭调试端口**；用完请从托盘完全退出 Codex 后从官方入口重开。
- 统计会扫描本地会话和归档；任务依赖可匹配的结构化记录。收藏与模板在客户端明文保存，可能跨账号，卸载不清除。不要保存密钥。用量与配额以官方记录为准。
- [隔离回归方法](./README.md)和[历史性能记录](./PERF.md)不能证明特定客户端版本、登录设置或任务栏分组一定兼容。客户端更新后请重新[检查兼容性](./R10.md)。

## 归属与许可

本版基于 [WSdzy / Codex Prism（602c653）](https://github.com/WSdzy/codex-prism/tree/602c65350ed53bc015c107019d89198d9c3289fd)，继承 [RMvdesi / Obsidian Prism](https://github.com/RMvdesi/obsidian-prism) 的移植实现；视觉改编自 [Apollyonin / Ad Astra（f20024b）](https://github.com/Apollyonin/astra-theme-antigravity/tree/f20024beb739c19f77b6446abb9cecf53a574db6)。程序整体 [GPL-3.0-only](./LICENSE)，保留[修改与版权声明](./NOTICE)、[上游第三方及 MIT 声明](./THIRD_PARTY_NOTICES.md)、[Ad Astra MIT](./Ad-Astra-MIT.txt)。JetBrains Mono、Saira、Tektur 的 OFL 1.1、[Fontsource](https://github.com/fontsource/fontsource) 原包和贡献者详见[来源清单](./CREDITS.md)。各名称和商标归相应权利人；本版不代表官方及上游项目，未获其背书。
