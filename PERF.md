# 孤星 R10 · 本地统计性能验证（历史基准）

R10.1 随附这份 R9 与 R10 的对照记录，便于复核优化方法。下列数字和复跑次数均来自 R10，不是本次 R10.1 的新测量，也不是官方客户端的性能承诺。

本项优化只动 `src/telemetry/project-overview.cjs` 和 `src/telemetry/rollout-mission.cjs` 内部。无新增运行依赖；公开导出、参数、返回值、服务与窗口协议均不变。未改配置、历史统计口径、来源优先级或资源上限。

## 实测（合成负载）

Node v24.19.0，基线为独立 R9 源码包。同一进程、同一合成输入和计数器先后读取两版实现，不涉及真实客户端、日志、网络或用户目录。

| 场景 | 指标 | R9 | R10 | 降幅 |
|---|---|---:|---:|---:|
| 256 次小追加 | `fd.read` 次数 | 1,792 | 1,280 | 28.6% |
| 同上 | 读入字节 | 3,583,784 | 2,448,976 | 31.7% |
| 256 次小追加，连续任务、计划与 16 条协作证据 | `fd.read` 次数 | 6,400 | 1,536 | 76.0% |
| 同上 | 读入字节 | 4,743,464 | 3,604,304 | 24.0% |
| 约 16 MiB 短行冷扫 | 累计不同读缓冲容量（字节） | 16,786,608 | 140,288 | 99.2% |
| 同上 | `fd.read` 次数 / 字节 | 133 / 16,786,608 | 133 / 16,786,608 | 0 |
| 64 次未变的缓存命中 | `fd.read` 次数 | 0 | 0 | — |
| 5 个归档，首个慢完成，重复取最近 4 项 | zstd 解压次数 / 压缩输入字节 | 8 / 1,480 | 5 / 925 | 37.5% |

**口径：** `test/astra-r10-perf-bench.cjs` 在内存替换 `fs.promises.open/stat`，按 FileHandle 实际返回长度计读量，按传给 `read` 的 Buffer 对象身份用 WeakSet 去重、累加其 `length`。不是 RSS、堆峰值、所有内存分配量、物理磁盘读取量或实机耗时；不含行碎片副本、拼接、JSON 解析、`stat` 和系统页缓存。解压走真实 Node zstd，输入由内存流提供；统计流次数与输入长度，不把节省的解压次数折算成 CPU 百分比。不同 zstd 版本的压缩字节数可能不同。

追加场景先预热一次，再逐条追加 `token_count`，逐次断言仅扫描增量且累计令牌为 1…256。冷扫检查消息数。对照模式深比较两版冷扫与追加的最终缓存条目、任务和回合输出，以及归档读取的会话 ID 序列（`finalStatesEqual: true`），并非所有可能状态的等价证明。

## 为什么有效，哪些检查不能省

- **指纹：** R9 每次增长分别读取上次 LF 检查点和本次大小的首尾，扫描后再独立复核。R10 仅在扫描前共享头部样本与 SHA-256 前缀状态，合并相交或相接的两个尾部，不读空隙。每个签名仍是前 4096 字节加不重复的末 512 字节；短文件按原范围截取。扫描后的样本不复用；无 LF 的临时结果仍单独取检查点签名。与 R9 一样，这不是整文件哈希，不能保证探测到所有未采样且无任务证据的中部改写。
- **任务复核：** 调用、回执和协作证据按源偏移排序，仅合读相接区间，每次最多 128 KiB。逐条检查原 SHA-256 和前后 LF；超长拒绝记录仍分块校验，短读或不匹配则全扫。无跨文件缓冲或新增常驻字节缓存，不改变任务私有 WeakMap、会话匹配、窗口复制和历史脱敏。
- **冷扫：** 128 KiB 缓冲只在一次扫描内复用。跨块短尾在覆写之前复制；长尾转移原块所有权，不为整段长行再做一次预复制。完整单块行不再逐行分配空碎片数组。超长行仍有原来的拼接成本；小追加、稀疏证据和冷扫的收益不同。
- **归档：** R9 的并行解压按完成顺序更新 LRU，先请求但慢完成的 A 可能挤掉更新的 B；首次七套回归中既有 `astra-r51.test.mjs:134` 也出现这一顺序问题。基准用闸门固定请求 A、B、C、D，完成 B、C、D、A，再请求 E、B、C、D、E。R10 按最后请求序号淘汰，包括单飞期间追加的订阅；保留新鲜无效标记供历史索引判断。容量 4、并发 2、排队 32、每订阅者取消、损坏输入 5 秒退避及解压边界不变。

## 复跑

从本项目根目录用 PowerShell 和启用内置 zstd、SQLite 的 Node 24 运行。无需安装依赖。默认只跑当前实现；仅当有可信、完整的 R9 源码时，才加 `--compare-r9 <R9源码目录>`（会执行指定版本的代码）。基准及新增九组回归使用内存句柄；部分既有回归在下面新建的隔离目录中生成和清理合成归档与 SQLite 数据库。建议在独立 PowerShell 进程内执行，避免改变调用方环境。

```powershell
$root = (Get-Location).Path
$box = Join-Path $root ('test/.r10-perf-' + [guid]::NewGuid().ToString('N'))
foreach ($k in 'HOME','USERPROFILE','LOCALAPPDATA','APPDATA','TEMP','TMP','TMPDIR','CODEX_HOME','XDG_DATA_HOME','XDG_CONFIG_HOME','XDG_CACHE_HOME','XDG_STATE_HOME','DSH_HOME','SQLITE_TMPDIR') {
  Set-Item -Path "Env:$k" -Value $box
}
$env:NODE_OPTIONS=''; $env:NODE_PATH=''; $env:NODE_DISABLE_COMPILE_CACHE='1'
$null = New-Item -ItemType Directory -Path $box
try {
  node test/astra-r10-perf-bench.cjs # 有基线时在 .cjs 后加 --compare-r9 <R9源码目录>
  if ($LASTEXITCODE) { throw 'benchmark failed' }
  node --test test/astra-data.test.mjs test/stats-v2.test.mjs test/astra-r5.test.mjs test/astra-r51.test.mjs test/astra-r6.test.mjs test/astra-r7.test.mjs test/astra-r10-perf.test.mjs
  if ($LASTEXITCODE) { throw 'regression failed' }
} finally {
  if ((Resolve-Path -LiteralPath $box).Path -ne [IO.Path]::GetFullPath($box)) { throw 'Unexpected path' }
  [IO.Directory]::Delete($box, $false) # 仅删除此次创建的空目录
}
```

本分支隔离复跑七套 **88/88，连续四轮全部通过，零跳过**。新增 `test/astra-r10-perf.test.mjs` 覆盖指纹边界与尾部覆盖、LF 检查点、逐条协作证据及分隔符、稀疏短读、超长重置证据、UTF-8/CRLF/长行与短读、扫描中改写、读缓冲回收、逆序解压与单飞触达。其余套件覆盖历史和归档优先级、任务回执、目标、取消、分支与跨窗口隔离。未运行依赖真实服务或配置的套件。
