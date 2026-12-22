# 第 413 批　片头定位后收到延迟的片尾事件

本批实现和用例等待 GitHub 托管验证。以下定位依据来自[第 391 批 WebKit 第 7 组跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17569692967)。归档为 82,403,627 字节，补齐中断的传输后核对了完整 SHA-256。

## 影片选项还没显示，脚本在打开影片时退出

`4868d` 运行 Asyncify 字节码。`movie-choices.cjs` 在 `VideoOverlay.open("colors.mp4")` 抛出 `Video frame seek changed the requested media clock`。这段 1.5 秒的影片没有声音，18 幅画面，准备显示在两个带独立点击区域的图层上。脚本尚未输出 `movie-choice-ready`。

| 页面时间（毫秒） | 实际观察 |
| ---: | --- |
| 1938 | 已加载数据，可定位区间为 0 至 1.5 秒 |
| 3294 | 在游戏不可见的区域静音试播，时钟为零 |
| 7420 | 收到时间戳为零的首帧，提交计数 1，时钟仍为零 |
| 7444 至 7446 | 暂停事件的时钟为零，随后请求 125 毫秒 |
| 8448 | 撤销旧请求后再次定位到 125 毫秒，收到该位置的 `seeked` |
| 9267 | `ended` 将时钟推到了 1.5 秒，元素已暂停 |
| 9424 | 收到第二幅画面，时间戳为 1/12 秒，提交计数 2。时钟仍在片尾 |

[现有试播恢复](397-opening-seeks-and-audio-reference.md)要求先拿到另一幅画面再返回片头，防止用旧的零秒画面完成打开。[第 405 批](405-displaced-wmv-opening-and-legacy-movie-reads.md)处理了等待定位结束期间停错位置的情况。这次定位已经结束，发出片尾事件后又过了 157 毫秒才收到目标画面。

[影片宿主](../../src/backends/video/browser/host.ts)仅给首次打开、没有重播过的私有解码器提供恢复条件。暂停前后均读到零，首幅画面也从零开始，按实际试播用时与速率计算，影片可能已播完。[定位逻辑](../../src/backends/video/browser/clock-seek.ts)还要求以下条件同时满足。

- 最初一次定位曾卡住，已经在等待过程中重发，且已成功定位。现在元素仍暂停、已结束，时钟与片长一致。播放器仍拥有它，页面可见，游戏未暂停，原始和当前的连续可定位区间均覆盖整部影片。
- 回调属于仍在等待的请求。提交计数增加，时间戳精确命中目标画面，提交时间介于重新登记和当前时刻之间。跨帧、旧计数或仅落入画面区间的回调都不能触发恢复。

符合条件时，重新登记一次回调，再写回同一个中间位置。保留已经见过的最大计数和原来的打开期限。收到计数更高的目标画面并确认定位成功后，继续走原有的片头恢复流程。第二次漂移仍会失败。游戏脚本的主动定位、循环播放和换轨沿用原来的逻辑。

## 停止时收到的首帧

`13790` 刻意扣留打开时的回调，以检查停止后重新启动的会话会不会受到旧回调影响。第一个请求在 7136 毫秒收到真实画面，7194 毫秒被撤销。第二个请求在 7195 毫秒登记，13959 毫秒收到画面，16407 毫秒在打开超时后撤销。最多同时有一个活动请求。原测试的跨进程轮询没有及时观察到有效的请求，未能点击停止。

[停止检查](../../tests/browser/video-readiness.spec.ts)现在在浏览器内部记录首次满足条件的时刻。真实回调必须已经到达，原请求仍有效，媒体已有解码数据。画面先到则等到 `loadeddata` 再检查一次。仍保留 12 秒观察上限。分别核对收到画面时和可信停止点击时只有一个请求，均未发布打开成功消息。停止后核对全部请求撤销，重新启动后交付扣留的旧回调，确认只打开一次。

## 新增验证

- [时序用例](../../tests/conformance/video-private-opening.test.ts)重放 125 毫秒、1.5 秒和 1/12 秒画面的先后关系。分别让更新后的画面或时钟先到，检查错误计数、片尾再次出现、时间戳不符、过期或未来提交、时间不足、区间收缩、关闭、暂停和超时。
- [浏览器控制场景](../../tests/helpers/web-video-lifetime.ts)使用真实的三色短片。在静音试播期间临时降速，控制暂停读数、首次定位停滞和末尾状态。让浏览器先定位到 125 毫秒，扣留该画面，再定位到实际片尾并检查蓝色画面，才把扣留的回调交给宿主。检查后续两个新提交、恢复的 12,288 个 RGBA 字节、单次播放、同一个解码器和最终零秒。受控时序用于复现故障条件，真实环境的复现频率仍需单独观察。
- [影片选项](../../tests/browser/video-hotspots.spec.ts)继续直接运行源码与字节码，保留双层像素、点击区域、裁剪、播放、定位、循环和关闭检查。

## 历史托管结果

### [第 391 批 Tests 475](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769)　`dfce8c39`　最终失败

90 个作业中 65 个成功、18 个失败、7 个取消。新增的 [WebKit 普通第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17570346688)计划 169 项，实际结束 169 项，167 项通过，2 项失败。两项失败见上文。

| 套件 | 有完整逐项记录的分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| 普通浏览器 | 15/20 | 5026 | 13 | 7 |
| 游戏库 | 2/5 | 396 | 0 | 0 |
| 离线应用 | 2/3 | 48 | 0 | 0 |

[第 4 组上传失败](412-ppmd-games-and-split-bookmarks.md)只有 270 项通过的摘要。WebKit 普通第 1、3、6、8 组、游戏库两组和离线应用没有执行步骤。Firefox 游戏库第 1 组失去托管机。保留其余[普通浏览器和影片失败](409-delayed-voice-opening-and-cutscene-bookmarks.md)。

### [第 381 批 Tests 465](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195)　`40eb58b9`

取回时有 48 个成功、20 个失败、2 个取消、8 个执行中、11 个排队。核对了八份新增普通浏览器报告的提交、构建、运行编号、尝试次数以及计划与结束用例。2829 项中 2788 项通过、34 项失败、7 项跳过。

| 托管报告 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [Chromium 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17571480039) | 531 | 0 | 0 |
| [Chromium 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17570746093) | 612 | 16 | 0 |
| [Chromium 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17570605451) | 427 | 4 | 6 |
| [Firefox 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17569427736) | 268 | 0 | 1 |
| [Firefox 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17569977243) | 266 | 1 | 0 |
| [Firefox 5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17567689187) | 252 | 8 | 0 |
| [Firefox 7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17570082671) | 170 | 1 | 0 |
| [Firefox 8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17570521335) | 262 | 4 | 0 |

- Chromium 和 Firefox 的窗口检查各四项多出 1107 × 731 的全屏尺寸，另各四项没有等到列车游戏重开的 `reopened`。Chromium 的八项分片影片时长相差约 0.167 秒。后续修改见[第 383 批](383-fullscreen-players-and-menu-motion.md)和[第 388 批](388-streamed-wave-bookmarks-and-cutscene-duration.md)。
- 两个浏览器各四项长循环音乐采集超时，[第 391 批](391-cutscene-audio-edits-and-chapter-scrolling.md)已调整采集上限。Firefox 另有一项[长菜单拖选](408-chapter-popup-edges-and-bookmark-selection.md)失败，直接校准 `inherited.mp4` 时六个播放器均未送出首帧。
- [集成清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17568943535)只收齐 147/296 个文件。[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/job/157815330136)在安装媒体解码器时取消，[报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17567834449)中 74 个文件均未完成。第 2 组缺报告，第 3 组中断一个文件，第 4 组完整。另一个取消作业为 [WebKit 兼容性对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/job/157815330657)。保留[前次结果](412-ppmd-games-and-split-bookmarks.md)，离线应用仍为 2/3 组 48/48。

### [第 392 批 Tests 476](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033)　`da1f1393`

取回时已创建 35 个作业，32 个成功、2 个失败，[生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/job/157842807413)仍在执行。尚无主套件报告。

- [工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17571065304)中 `modal-loop.test.ts` 第 55 行少传一个参数，后续改动见[第 395 批](395-modal-cleanup-and-save-confirmation.md)。
- [Windows 原版](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17569237707)的 ERI 49/49、KAG 245/245、透明转场 102/102、转场及脚本 301/301。本次两组影片参数均匹配。返回对象 22/23，`menu-construction` 的四种错误构造收到 `EAccessViolation`。声音 66/83，其余 17 项均报告缺少声音驱动。
- [Wine 声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17570536637)83/83，缓冲检查 8/8。[JPEG 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17570876423)43/43。

[第 412 批 Tests 496](https://github.com/fenghengzhi/krkr2-web/actions/runs/51115649837)取回时仍在排队，PPMd 新增功能尚无验证结论。
