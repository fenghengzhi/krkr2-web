# 第 279 批　暂停的过场影片定位到两帧之间

游戏脚本可以指定 `VideoOverlay.frame` 或 `position`。前者按标称帧率换算时间。例如 12 fps 的影片请求第 2 帧，脚本读回第 2 帧、167 毫秒，解码器实际要停在 166.6666 毫秒。若这是一部变帧率影片，编号 1 的画面从约 83.333 毫秒持续到 250 毫秒，玩家应看到编号 1。不能直接按脚本帧号取第 2 幅图。

## 从托管数据复现

[第 247 批 WebKit 普通第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17223459578)的 `vfr-seek-registrations` 和 `vfr-clock-log` 记录了上述影片。两项 Asyncify 都执行到了给 `variableMovie.frame` 赋值，没等到 `2,167`。同一组的两项 JSPI 通过。四项使用相同的[带编号影片](../../scripts/generate-video-track-fixtures.mjs)和[观察脚本](../../tests/browser/video-clock.spec.ts)。

| 执行方式 | 页面发起定位的时刻，毫秒 | 交付画面的时刻，毫秒 | 画面时间，秒 | 提交计数 |
| --- | ---: | ---: | ---: | ---: |
| Asyncify 源码 | 8339 | 未见后续回调 | 未知 | 未知 |
| Asyncify 字节码 | 9978 | 9997 | 1/12 | 5 |
| JSPI 源码 | 2424 | 2448 | 1/12 | 2 |
| JSPI 字节码 | 1727 | 1733 | 1/12 | 2 |

字节码版预热期间已在计数 3 见到 1/12 秒的画面，随后在计数 4 返回零秒。计数 5 的回调报告呈现时刻 9902 毫秒，早于定位。加上画面与当前媒体时钟之差，推算取得画面的时刻约为 9985 毫秒。已有[时间判定](../../src/backends/video/browser/clock-seek.ts)只对尚未见过的画面使用这种推算。该限制继续生效。源码版没有后续回调，不能给它归因于时间戳偏早。

[旧播放器](https://github.com/fenghengzhi/krkr2-web/blob/5f231a33275760c7cb9af21de4957aee03ddd7c1/src/backends/video/browser/clock-seek.ts)在视频直接显示或混合显示时，只对精确落在画面起点的暂停定位发起原位重试。以上两个记录都只有一次 0.1666666 秒的定位。另有一项普通 12 fps 影片请求第 10 帧，已在 0.8333333 秒原位重试，依然没等到后续画面。这条记录与落在区间内部的情况分开追踪。

## 如何恢复画面

- [定位目标](../../src/backends/video/browser/clock-seek.ts)核对当前轨道的实际时间表。起点必须唯一，目标时间离前后边界都超过 1 微秒，且有前一幅可从中接近。首幅、时间戳重复、时长异常、存在不同或无法识别的分片同步画面时，不启用这条新路径。截断到 100 纳秒的原版帧时间仍有单独的边界判断。
- 可见的覆盖层和混合层首次请求这类帧号时，提交的画面必须落在同一采样区间内。仍要求新提交和原有的时间证明。定位已完成但一直缺少合格画面时，一秒后在原时钟重试。重试时，相邻画面已经用过的提交计数不能再次证明命中目标。
- 再等一秒仍无画面时，[影片宿主](../../src/backends/video/browser/host.ts)用静帧遮住可见视频，保留混合透明度和上层位图，关闭增益并静音。用实际画面起点确定[播放起点](../../src/backends/video/browser/paused-seek.ts)，最多提前 200 毫秒。播放起点、画面起点、请求时间都要在同一可定位区间。按半速播放时，必须收到精确标识该画面的新提交。等待暂停生效后再恢复原时钟，逐字节比较恢复前后的图像。中间的时钟、画面和声音不交给游戏。
- 每次暂停定位完成而画面仍缺失时，重新检查页面刷新。静音播放启动后也可以检查一次。重试、暂停、关闭和恢复成功都会清理相应的检查。沿用[第 275 批](275-cutscene-page-refresh.md)的页面刷新方法。原有 15 秒总期限、2 秒静音播放限制、128 MiB 保留图像预算不变。浏览器拒绝播放或始终不交付画面时仍会失败。

## 本批待托管验证

1. [时钟与画面](../../tests/conformance/video-paused-seek.test.ts)以托管记录复现无回调、预热后重复画面、相邻帧和复用计数，检查原位成功、不连续的可定位区间、播放中断、迟到回调、单字节像素差异和返回时钟偏差。查看 `game-lettering-and-openings.tap`。
2. [播放器](../../tests/browser/video-clock.spec.ts)保留真实浏览器自然运行组，另有四项在暂停时扣住前两次画面通知。源码用覆盖层，字节码用混合层。检查时间、画面条码、遮盖、静音、真实回调和恢复后的脚本属性，见 `vfr-private-playback`、`vfr-frame-seek`、`vfr-seek-registrations` 和 `vfr-clock-log`。
3. [宿主生命周期](../../tests/helpers/web-video-lifetime.ts)用两条配音的编号影片，将暂停位置设为 3025 毫秒。重取第 36 幅画面时检查 12,288 字节的图像、声音增益、平衡、混合透明度和页面重排。再次定位到 1525 毫秒时分别停止和关闭，检查画布、回调与媒体资源。见 `paused-interior-overlay` 和 `paused-interior-mixer` 的 `video-host-ownership`。

## 分开保存 Node 执行记录

[第 246 批](277-kag-fast-forward-widths-and-timers.md)和[第 247 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/job/155111280879#step:7:4366)的 Node 主套件接连以 143 退出。第 247 批从 11:43:49 UTC 执行到 11:46:50 UTC，第 8 至 16 步均跳过，包含原始报告上传。作业页面没有说明终止原因，无法核实已执行的主套件用例数。

[同一次工作流](../../.github/workflows/test.yml)内改用三个独立的 GitHub 托管 Ubuntu 作业，保留各自的 20 分钟上限，任意一组失败都不取消其他组。汇总仍要求全部成功。

| 作业 | 本次范围 | 精简附件 |
| --- | --- | --- |
| conformance | `tests/conformance/*.test.ts`，当前 293 个文件 | `node-reports-conformance` |
| integration | `tests/integration/*.test.ts`，当前 271 个文件 | `node-reports-integration` |
| diagnostics | 跨内核读档、JSPI 与两种 Wasm 代码回收设置下的事件生命周期 | `node-reports-diagnostics` |

构建产物和 `build-logs` 先保存两份文件清单。两组主测试在运行前核对清单，运行后[按文件比对](../../scripts/report-node-files.mjs)登记、开始和结束事件。各组的 `node-files.json` 分开记录执行是否完整、未完成文件、失败文件和 Node 用例总计。一个文件可以包含多项用例，文件结束事件不加入用例总数。只有报告来源和序号完整且测试进程和报告检查都成功，才可认定该组作业通过。跳过项另计。

完整附件使用 `node-results-` 前缀，崩溃原件使用 `node-native-cores-` 前缀，均附上作业名。托管机中途退出仍可能丢失该组现场。保留下来的构建清单只说明预定范围，其他组和专项报告不能补算为通过。

## 第 247 批新增证据

[Tests 第 331 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732)第 1 次尝试，提交 `5f231a33275760c7cb9af21de4957aee03ddd7c1`。本次新增 9 组浏览器事件，计划、开始、结束编号一致，均未重试。合并[上批取回的结果](278-software-window-presentation.md)，同一浏览器同一套件内无重复编号。以下是累计结果，链接指向本次增加的分组。

| 项目 | 已收分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| Chromium 普通 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17224386749)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17224806393) | 3/4 | 1225 | 1 | 4 |
| Firefox 普通 [6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17224238579)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17224771083) | 5/8 | 995 | 18 | 1 |
| WebKit 普通 [4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17226021313)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17225132217)、[6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17223249936) | 3/8 | 582 | 20 | 0 |
| [Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17224207388) | 1/1 | 213 | 0 | 0 |
| [Firefox 游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17225776117) | 1/2 | 102 | 1 | 0 |
| WebKit 游戏库 | 0/2 | 未取回 | 未取回 | 未取回 |

- 普通浏览器共 2802 项通过、39 项失败、5 项跳过。影片时钟 12 项在 Chromium、Firefox 均通过，WebKit 通过 9 项、失败 3 项。Chromium 跳过四项标签页声音焦点检查，Firefox 跳过一项旧文件系统入口检查。离线应用仍为 68/68。
- 第 247 批新增的内层 ZIP 游戏库重开在 Chromium 和 Firefox 共通过 8/8。[Firefox 详细记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17225626399)的源码场景最终回到东线，字节码场景最终回到西线，均从 `game://./Release/routes.xp3#route.ks` 取剧本。另一项 144 MiB 影片换轨后两次指定 3 秒，在页面时间 2473、3475 毫秒收到定位完成。第二个播放器最后可见的画面通知为零秒，17472 毫秒取消等待并报画面超时。
- [Chromium 第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17225145704)首帧恢复的取消场景期望两条音频通路，观察时只剩一条，日志已经出现第三次恢复标记。后续对照[第 265 批](265-backup-restore-and-cutscene-stop.md)的实际停止时点。
- [Firefox 第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17222953756)有 8 项暂停换配音等待首帧超时。4 项普通影片的替代播放器播到 6 秒，4 项交错影片停在零秒。另 8 项换配音脚本等待表达式返回，最后的定位完成分别在 0.5 和 0.24 秒。[第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17223318459)两项多声道音乐均到达停止，录音观察器分别报告 2138 和 4 次 `Actual worklet event budget exceeded`。参见[第 254 批](254-multisession-game-discs.md)的分析和[后续录音修订](257-linked-music-playback.md)。
- [WebKit 第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17223459578)除 3 项时钟外，另有 2 项临时存储、5 项配音切换、10 项 Video CD 失败。临时存储两项都残留首块且未触发预期的事务中止。10 项 Video CD 都已到达第 50 帧，回零收到了定位完成，最后一次画面通知仍为 1.970911 秒。后续分别对照[第 260 批](260-large-cutscene-storage-and-selection.md)和[第 261 批](261-cutscene-rewind-and-language.md)。

9 份事件 ZIP、Chromium 第 4 组及 Firefox 游戏库第 2 组完整 ZIP 均核对了发布的 SHA-256。其余三个详细报告按范围取回 `out/ci/build-info.json` 和 `out/ci/results.json`，核对成员 CRC-32 和构建身份，未核对整包摘要。

| 详细报告 | `results.json` 的 CRC-32 | 解压后 SHA-256 |
| --- | --- | --- |
| Firefox 第 6 组 | `d3cf8ebc` | `c0337c824df529c89392d83b25b92894a3114653f4741d5c748b3e992f1c7c8a` |
| Firefox 第 8 组 | `0cf90fc3` | `44bd76412130e117a9c4e2aa7f837ce927b4348ada9bf5832c042621c39b96f5` |
| WebKit 第 6 组 | `7b74aadd` | `8cdc0ff278c2b9a42f0c0589374f4f8b4678382794f1f8d9b8ab052b4054d08e` |

读取时第 247 批已有失败作业，尚无整批最终结论。第 248 至[第 278 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573)仍待执行。以上历史记录未覆盖本批改动。
