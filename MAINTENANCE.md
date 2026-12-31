# 孤星 R9 / 公开 R13 / v1.0.0 / v1.0.1 / v1.0.2 / v1.0.3 / v1.0.4 / v1.0.5 → v1.0.6 离线维护

**2026-12-31 修改版。** [项目指南](./README.md) · [按需启动排障](./R10.md)

**更新提示仅引导下载，不会自动安装。** 下载后从目标目录外运行可信的 v1.0.6 维护工具。按当前安装选择一个包：

| 当前版本 | 更新包 |
| --- | --- |
| 精确公开 v1.0.5 | 推荐 `Prism-Astra-v1.0.5-to-v1.0.6-delta.zip`，也可用全量更新包 |
| 精确公开 v1.0.4 | 推荐 `Prism-Astra-v1.0.4-to-v1.0.6-delta.zip`，也可用全量更新包 |
| 精确公开 v1.0.3 | 推荐 `Prism-Astra-v1.0.3-to-v1.0.6-delta.zip`，也可用全量更新包 |
| 精确公开 v1.0.2 | 推荐 `Prism-Astra-v1.0.2-to-v1.0.6-delta.zip`，也可用全量更新包 |
| 精确公开 v1.0.1 | 推荐 `Prism-Astra-v1.0.1-to-v1.0.6-delta.zip`，也可用全量更新包 |
| 精确 R9、公开 R13 或公开 v1.0.0 | `Prism-Astra-v1.0.6-update.zip`，可直接升级 |

增量包仅携带变化和新增文件的完整正文；其余文件在本地逐项核对并复用。用户无需下载旧源码包。两种包使用同一菜单，均核对完整受管文件及凭据，不只看版本号；全量包也不能强制覆盖漂移。支持独立源码版和从上述更早版本用对应公开更新包升级、仍保留原凭据的版本。请保留**实际使用的原包、对应摘要、工具和备份**；增量和全量摘要不同，不能在回滚或恢复时互换。

R10–R12、R13 热修版、定制版、缺文件、未知凭据或新路径同名冲突均拒绝；没有强制覆盖选项。不要删改凭据或拿原版文件覆盖定制版来通过检查；保留旧目录，在新目录安装，再按需迁移自己的配置。旧版未完成的事务仍须用旧工具、旧包和原摘要恢复。

## 一键更新

1. **先在旧目录卸载登录集成**。如装过按需启动，运行原版 [Uninstall-Prism.cmd](./Uninstall-Prism.cmd)，确认监听自启和受管入口均已撤销。仅暂停不够；任务栏固定项需手动取消。不要删除标记或强行清锁，安装/卸载中断请先按[排障说明](./R10.md)处理。保存工作，正常退出 Prism 服务、启动器和 Codex（含托盘）。工具不会关闭真实应用、启动服务或修改登录集成。
2. 在**旧目录外**准备可信的 v1.0.6 管理工具、本地原始增量或全量更新 ZIP 和经**独立可信渠道**核对的该包 SHA-256（64 位十六进制）。旧版工具不能处理新版包；完整源码 ZIP 不是更新包。不要解压覆盖，也不要运行未验证包里的脚本。包内清单、同目录校验文件或自己计算的摘要都不能证明发行方身份。
3. 使用可信的 Python 3.10+；更新、预检和发行打包还需要在目标目录之外、可信 PATH 上的本地 Node.js 22+。不需要联网、npm 或 pip。可从新版管理菜单调用，或把可信的 [Maintain-Prism.cmd](./Maintain-Prism.cmd) 与 [prism_maintenance.py](./prism_maintenance.py) 放在一起，双击前者，选 `2`，拖入旧版文件夹（含 `package.json`）、更新包，粘贴独立摘要。
4. 工具持锁执行预检、核验备份、逐项换入和安装后自检。看到“已更新至 v1.0.6（原 …，健康检查通过）”再启动；需要登录集成时另行安装。重复操作同一更新包不会重复改写。已有独立 v1.0.6 可按包验证和备份，没有本次升级凭据则不能回滚。

外部维护菜单：`1` 备份精确旧版，`2` 一键更新，`3` 回滚，`4` 恢复中断，`5` 按包备份 v1.0.6，`6` 只做更新预检，`0` 退出。除 `1` 外都请保留并提供**原更新包和同一独立摘要**。只预检会短暂持锁，不创建备份或写入受管文件；执行更新时重新检查。备份、回滚、恢复不依赖 Node。

## 事务和恢复

- **安装前**：检查路径、排他锁、`.daemon.pid`、`.prism-auto.enabled`、`.prism-auto.lock`、中断标志、包摘要、规范容器、完整基线和凭据、已有备份、暂存与回退空间估算。离线检查版本与配置示例格式、非空资源、PNG 头和字体摘要，编译检查 Python、JavaScript 和模块语法。只运行可信工具的固定解析器；脚本内容作为数据，不执行包内代码、模块加载或安装钩子。
- **备份**：保存完整受管文件正文。更新前备份 R9、R13、v1.0.0、v1.0.1、v1.0.2、v1.0.3、v1.0.4 或 v1.0.5，回滚前备份 v1.0.6；同内容复核后复用，损坏即拒绝。增量只节省下载量，不省略完整备份。根目录 `Prism-backup-<版本>-v8-<清单指纹>.zip` 与旧工具的 `v7` 和更早备份分开存放，不复用、不覆盖旧格式。指纹是文件表摘要，不是 ZIP 摘要。请另存离线副本；回滚依赖原目录的对应备份。
- **写入**：`.prism-maint.installed` 绑定来源、旧凭据类别和更新包摘要，`.prism-maint.pending` 另记操作方向。先备份、再写事务记录；同目录暂存并刷盘，逐文件原子换入，复核文件与凭据。安装后从磁盘重新读取、比对并再次执行健康检查，成功才清除事务记录。回滚移除本次新增文件，恢复原版字节与原凭据（如有）。例如 R9 → v1.0.1 → v1.0.6，使用本工具回滚只会回到 v1.0.1，并恢复原 v1.0.1 凭据；再向前回滚须另用 v1.0.1 工具及对应的原更新包、摘要和备份。独立源码版原本没有凭据，回滚后也不留凭据。
- **失败**：换入或安装后自检失败会自动尝试恢复操作前版本。遇持续 I/O 错误、标记冲突、未知漂移或意外断电时，**不要启动、删除标志、改写备份或使用半写目录中的工具**。先排除占用、权限和空间问题；从外部可信工具选 `4`。中断升级撤销到原 R9 / R13 / v1.0.0 / v1.0.1 / v1.0.2 / v1.0.3 / v1.0.4 / v1.0.5，中断回滚撤销到 v1.0.6。只接受相应包和备份中的两种已知内容，不覆盖第三种内容。恢复后可重试原操作。若无法核验，另存完整目录再用新目录安装。意外中断可能遗留 `.prism-tmp-*`，不会通配清理。
- **保留范围**：不读取或打包用户 `config.json`、私有代理、Git 文件（含 `.gitignore` 和 `.gitattributes`）、生成的 EXE、图标等非受管文件正文；它们原地保留，更新后修改的配置也不随回滚撤销。`config.example.json` 是受管示例。不是整盘快照，不保留 ACL、时间戳和备用数据流等元数据。

## 命令行与菜单接口

从外部可信工具目录运行。以下为 Windows CMD 示例；没有 `py` 可用 `python` 代替 `py -3`。每次只选要执行的命令。成功返回 0，失败非零；管理菜单应以独立参数列表调用，不拼接 shell 字符串。Python 入口为 `maintain(action, root, package=None, sha256=None)`。

```cmd
set "ROOT=D:\应用\旧版孤星"
rem 仅精确 v1.0.1 可用下列增量包；全量请换为 Prism-Astra-v1.0.6-update.zip 及其摘要
set "ZIP=D:\更新\Prism-Astra-v1.0.1-to-v1.0.6-delta.zip"
set "PIN=替换成独立核对过的64位摘要"
py -3 -I -B -X utf8 prism_maintenance.py backup --root "%ROOT%"
py -3 -I -B -X utf8 prism_maintenance.py preflight --root "%ROOT%" --package "%ZIP%" --sha256 "%PIN%"
py -3 -I -B -X utf8 prism_maintenance.py update --root "%ROOT%" --package "%ZIP%" --sha256 "%PIN%"
py -3 -I -B -X utf8 prism_maintenance.py backup --root "%ROOT%" --package "%ZIP%" --sha256 "%PIN%"
py -3 -I -B -X utf8 prism_maintenance.py rollback --root "%ROOT%" --package "%ZIP%" --sha256 "%PIN%"
py -3 -I -B -X utf8 prism_maintenance.py recover --root "%ROOT%" --package "%ZIP%" --sha256 "%PIN%"
```

## 发行者

在最终审阅的 v1.0.6 源码根目录运行，输出父目录须已存在，ZIP 必须是源码目录外的新文件。`pack-delta` 仅接受公开 v1.0.1、v1.0.2、v1.0.3、v1.0.4 或 v1.0.5 源码 ZIP；`pack` 可用以下任一指定基线，输出相同。只校验原包摘要，使用工具内固定的基线摘要表，不从包学习可写路径。

```cmd
py -3 -I -B prism_maintenance.py pack-delta --source . --baseline "D:\发行\Prism-Astra-v1.0.5-Source.zip" --output "D:\发行\Prism-Astra-v1.0.5-to-v1.0.6-delta.zip"
py -3 -I -B prism_maintenance.py pack-delta --source . --baseline "D:\发行\Prism-Astra-v1.0.4-Source.zip" --output "D:\发行\Prism-Astra-v1.0.4-to-v1.0.6-delta.zip"
py -3 -I -B prism_maintenance.py pack-delta --source . --baseline "D:\发行\Prism-Astra-v1.0.3-Source.zip" --output "D:\发行\Prism-Astra-v1.0.3-to-v1.0.6-delta.zip"
py -3 -I -B prism_maintenance.py pack-delta --source . --baseline "D:\发行\Prism-Astra-v1.0.2-Source.zip" --output "D:\发行\Prism-Astra-v1.0.2-to-v1.0.6-delta.zip"
py -3 -I -B prism_maintenance.py pack-delta --source . --baseline "D:\发行\Prism-Astra-v1.0.1-Source.zip" --output "D:\发行\Prism-Astra-v1.0.1-to-v1.0.6-delta.zip"
py -3 -I -B prism_maintenance.py pack --source . --baseline "D:\发行\Prism-Astra-v1.0.1-Source.zip" --output "D:\发行\Prism-Astra-v1.0.6-update.zip"
py -3 -I -B test\maintenance_test.py
```

- R9：`2501548ef83382b943a5e84ff30438f11251d65e3da00e935798a7ccb913a9fd`（74 个受管文件）。
- 公开 R13：`22bc5c035061474a98c9797c0523a8709f00ae5c259fd5826e9043e199f4115b`（114 项中排除两个 Git 文件，112 个受管文件）。兼容的旧规范更新凭据为 `abac351f1a6fbf81be9573928887da83abe99f7190d258287b97cfe231f32f0b`。
- 公开 v1.0.0 源码包：`dfecbd70cdabd31756c63fb664090ef21da2d39ba42bef0c657dd19f96e9e207`（136 项排除两个 Git 文件，134 个受管文件，和 v1.0.1 路径一致）。原更新包摘要为 `9542ba6a6bb200460e1871597f3f2cdd33b8605ab3a00bd281a5997a02239d4a`，不是源码包摘要，也不是 v1.0.1 更新摘要。仅兼容无凭据或精确的 `v1.0.0:<来源>:<原更新包摘要>`，来源为 `R9`、`R13`、`R13-legacy`。无凭据视为独立版，不能据此推断更早的安装历史。
- 公开 v1.0.1 源码包：`1057feaf7b8a031deea82a6d7597d34e39b382dad879b694991740e302de02d9`（134 个受管文件）。原更新包摘要为 `240ba5a64e0639b4bb5f5dfcc448de3ec145d13113451a256af8f8b639ce1041`。仅兼容无凭据或精确的 `v1.0.1:<来源>:<原更新包摘要>`，来源为 `R9`、`R13`、`R13-legacy`、`v1.0.0`、`v1.0.0-R9`、`v1.0.0-R13`、`v1.0.0-R13-legacy`。
- 公开 v1.0.2 源码包：`3d63efe3865bcbffa91a61c88274893374989205cb5b025a4887102252db9415`（136 个受管文件）。兼容独立安装、全量升级和从公开 v1.0.1 增量升级的精确凭据。
- 公开 v1.0.3 源码包：`7199cacbb6ded521f9a51918cbe284dfb85f7a8fa6ff4f0c25fb577ede3ec960`（136 个受管文件）。支持独立安装、全量更新及两种增量更新的原始凭据。
- 公开 v1.0.4 源码包：`d7f529ca74d83a091e1054ab2a97e8a1a69214602692e0ad4b21f3e9c63f2494`（136 个受管文件）。支持独立安装、全量更新及三种增量更新的原始凭据。新凭据以 `4f-` 或 `4d-` 标识旧版全量或增量来源。
- 公开 v1.0.5 源码包：`da01948dd9974bce7761cb7b9f1fec712dd355ad68d5ad3a34bda279e4858a7b`（136 个受管文件）。支持独立安装、全量更新及四种增量更新的原始凭据。新凭据以 `5f` 或 `5d` 直接接原来源标识，不加分隔符；最长回滚记录为 128 字节。回滚后恢复原凭据。
- 仅收录 `BASE` 与 `REQUIRED` 指定的 136 个文件，源文件全部必需。新增源码必须先审阅白名单和测试，发布前比对完整源码包。**将实际输出的增量和全量更新包 SHA-256 分别通过独立可信渠道发布**，并单独验证工具与源码来源。
- `codex-prism/astra-v1.0.6/8` 为本版格式标识，不接受旧版容器。维护包为确定性未压缩 ZIP，`manifest.json` 含 `format`、`kind`、`bases` 和完整目标摘要表 `files`。全量 `update` 列八套固定基线，增量 `delta` 只列对应来源版本基线，`payload/` 仅含变化与新增文件。单文件 4 MiB、总包 24 MiB、含清单最多 144 项。原始包摘要通过后按规范重建逐字节校验；拒绝重压缩、额外路径、重复项、路径穿越、异常元数据和清单不符。

## 安全边界

仅在可信、本地、无其他写入者的普通 Windows 目录维护，使用普通用户和可信 PATH。拒绝网络路径、重解析点和受管硬链接。`.prism-maint.lock` 在 Windows 关闭句柄时自动删除；R9 不理解维护锁，不要并发启动、编辑、同步或使用自定义配置目录绕过检查。工具不扫描其他实例，也不访问客户端、会话或网络。锁与复核不是对抗本机恶意并发写入者的隔离机制；逐文件替换不等于整目录原子事务，断电、坏盘或备份丢失时不能保证恢复。健康检查不等于执行真实应用、验证业务逻辑或证明发行方身份。测试只在隔离目录使用合成数据和故障注入，不涉及真实部署。
