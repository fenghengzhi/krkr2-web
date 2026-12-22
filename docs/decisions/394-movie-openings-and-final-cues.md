# 第 394 批　过场首帧、音频起点和最后一帧的事件

本批改动待 GitHub-hosted Actions 验证。以下定位依据来自[第 388 批 WebKit 第 6 组的浏览器附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17534975080)。该组有 15 项失败，其中 7 项涉及下面三种情况，另外 8 项涉及分片影片的时长。

## 影片尚未开始播放时取得第一幅画面

[暂停打开用例](../../tests/helpers/web-video-lifetime.ts)使用音频从零开始、画面时间分别为 43、1043 和 2043 毫秒的影片。以下时间均为各页面的毫秒数。五次打开都在加载前登记了第一个回调，随后把播放器移入隐藏区域并定位到 43 毫秒。浏览器完成了定位，却没有在试播前交付画面。

| 场景 | 定位完成 | 更新回调 | 开始试播 | 间隔 |
| --- | ---: | ---: | ---: | ---: |
| 保留首帧 | 582 | 1590 | 1608 | 18 |
| 重试回零 | 1228 | 2242 | 2260 | 18 |
| 回零时关闭 | 960 | 1964 | 1981 | 17 |
| 回零后出现相邻画面 | 1022 | 2025 | 2043 | 18 |
| 再次出现错误画面 | 926 | 1938 | 1955 | 17 |

[WebKit 的回调登记与撤销](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/html/HTMLVideoElement.cpp#L908-L939)在列表变空时停止采集帧信息。[AVFoundation 后端](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/platform/graphics/avfoundation/objc/MediaPlayerPrivateAVFoundationObjC.mm#L1346-L1382)停止采集时会清除待交付的帧信息。这里参考的是上游源码。托管运行没有记录内部采集状态，尚不能确认它是否丢弃了首帧。

[影片宿主](../../src/backends/video/browser/host.ts)在给有片头偏移的首个非 Layer 解码器设置来源前就准备好隐藏区域，避免在加载与定位之间搬动元素。若仍停在首次定位的画面起点且没有收到回调，先在同一个播放器上登记新回调，再撤销原来的回调。旧回调即使迟到也无法完成打开。换轨与 Layer 沿用各自的恢复流程。

[首帧恢复](../../src/backends/video/browser/first-frame-recovery.ts)保留首次一秒检查和原有的渲染机会。只有更新过的暂停请求可以用满原有的 350 毫秒窗口，收到画面就取消等待。若仍未交付，试播前要重新检查播放器和时钟。整个打开过程仍受原有 15 秒期限约束。[时序用例](../../tests/conformance/video-first-frame-recovery.test.ts)覆盖暂停、恢复、过期定时器和解码计数归零时的位置变化。五个浏览器场景仍要求没有调用 `play()`，不能用一次页面刷新、解码计数或时钟变化代替画面。

## 双语过场返回音频起点

[紧凑样本表的 XP3 影片](../../tests/browser/video-audio-tracks.spec.ts)在 Asyncify 字节码下等不到 `tracks-ready=2,0`。更换时长异常的解码器后，第二个播放器的可定位范围是 0 至 6.166 秒。画面时间为 1/6 秒，提交计数为 1。播放器在 4692 毫秒暂停，4698 毫秒时报告正在定位到零。一秒后又写入零，5699 毫秒发出 `seeked`，位置却回到 1/6 秒。

- 只在首次打开、同一个回零操作仍在等待时，允许对这种错误落点再写一次零。必须收到定位结束事件，先前有真实首帧提交，当前位置确实回到首帧，音频起点到首帧仍连续可定位，且页面和游戏均已恢复。收到正常零位置、失去所有权或被取消时撤销请求。
- 沿用原来的定位等待、画面监听和截止时间。成功仍要求零位置、完成定位和整幅画面逐字节相同。若回零时交付了后一幅画面，原有的错帧检查继续生效。
- [两个新浏览器场景](../../tests/browser/video-host-lifetime.spec.ts)先保持第一次回零的定位标志，再把第二次回零导向原生的 43 毫秒位置。恢复场景要求第三次回零后 12288 字节全部相同，取消场景要求不再写入、释放音频与媒体地址。紧凑样本表的实际换轨游戏也保存宿主读到的画面。

## 最后一帧的剧情事件

[双图层游戏](../../tests/helpers/video-frame-cue.ts)在第 17 帧切换剧情。素材长 1.5 秒，每秒 12 帧，从 0 开始编号。原记录中脚本收到第 1 至 15 帧后直接收到 18，触发剧情并暂停。两侧图层都读到 65791，颜色相同无法区分最后几帧。暂停时 `ended` 仍为假，位置约 1479.392 毫秒，最后一次画面时间为 1333.333 毫秒，对应第 16 帧。媒体时钟四舍五入为 18，与画面相差超过一帧，因而触发了沿用播放时钟的纠正规则。

[图层读回](../../src/backends/video/browser/layer-readback.ts)现在用脚本将收到的同一份时钟快照计算回调帧号。仅当游戏已消费过播放中的画面、正在等待能唯一识别的最后一帧，且本次纠正会越过或抵达该事件时，丢弃时间戳不符的旧画面。已经收到末帧但上一幅画面的屏幕回执尚未到达时，也不允许旧通知顶替末帧。影片结束后仍只等原定的 350 毫秒，缺帧时不得伪造事件。循环、片段播放、准备画面和未收过播放画面的时钟回退规则保持原状。

[时钟测试](../../tests/conformance/video-layer-readback.test.ts)覆盖上述位置、延后读图、不同帧间隔、微秒舍入与普通时钟纠正。[浏览器游戏](../../tests/browser/video-frame-cue.spec.ts)同时检查两个图层的画面、回调顺序、最后一帧只触发一次和帧号上限。即使未等到脚本结束，也在停止播放器之前记录最近的原始提交与延后交付时刻。

## 本次取回的托管结果

接续[第 393 批](393-kag-branch-fields-and-chapter-returns.md)，记录的是两个旧提交首次运行的快照。归档按 GitHub 公布的 SHA-256 核对，浏览器报告另核对运行、尝试、提交、构建、分组计划和每项唯一结束事件。以下均为累计已收结果。

### 第 388 批

[Tests 472](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374) 对应 `b319aa20`。取回时 61 个作业成功、22 个失败、5 个取消、1 个仍在执行。新收[WebKit 第 6 组日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17534267935)与[浏览器附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17534975080)，累计 49 份归档。该组通过 347 项，失败 15 项。

| 范围 | 已收分组 | 通过 | 失败 | 超时 | 跳过 | 已收用例 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2140 | 14 | 0 | 6 | 2160 |
| Firefox 普通 | 8/8 | 2144 | 15 | 0 | 1 | 2160 |
| WebKit 普通 | 4/8 | 1167 | 15 | 0 | 1 | 1183 |
| 普通合计 | 16/20 | 5451 | 44 | 0 | 8 | 5503 |
| 游戏库 | 4/5 | 661 | 0 | 0 | 0 | 661 |
| 离线应用 | 2/3 | 48 | 0 | 0 | 0 | 48 |

- 分片影片的偏移和延迟编辑各有四项失败。报告分别读到 12166 和 12666 毫秒，期望 6000 和 6500 毫秒。[第 390 批](390-passthrough-layers-midi-controls-and-movie-clocks.md)和[第 391 批](391-cutscene-audio-edits-and-chapter-scrolling.md)已修改重复计时与编辑边界，等待对应提交的验证。
- WebKit 普通[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/job/157469502861)也因多次未取得托管机取消，连同此前的普通[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/job/157469502784)、[第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/job/157469503008)、[游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/job/157469502909)与[离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/job/157469503022)，共有五个缺口。普通[第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/job/157469502957)仍在执行。相同提交下 Firefox 普通第 2、3、8 组的计划分别有 271、267、270 项，第 7 组 169 项，游戏库第 1 组 134 项。这里只用于估计缺少的覆盖范围，不计为 WebKit 的结果。

### 第 377 批

[Tests 461](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494) 对应 `f869257c`。取回时 64 个作业成功、13 个失败、4 个执行中、8 个排队。新收 15 份归档，累计 42 份。

| 范围 | 已收分组 | 通过 | 失败 | 超时 | 跳过 | 已收用例 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2083 | 18 | 0 | 6 | 2107 |
| Firefox 普通 | 6/8 | 1561 | 17 | 0 | 1 | 1579 |
| WebKit 普通 | 0/8 | — | — | — | — | — |
| 普通合计 | 10/20 | 3644 | 35 | 0 | 7 | 3686 |
| 游戏库 | 3/5 | 530 | 0 | 0 | 0 | 530 |
| 离线应用 | 3/3 | 71 | 0 | 0 | 0 | 71 |

- [Chromium 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17531029225)通过 525 项，触摸捕获转移有两项未收到 `canvas-move`。[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17532359493)通过 530/530。[Firefox 第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17531808349)通过 338 项，八项分片影片未等到菜单就绪。[第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17533250344)通过 262/262。后续滚动和分片改动仍待验证。
- 游戏库的 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17532138377)、[Firefox 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17531674277)与[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17532553071)分别通过 265、134、131 项。
- [KAG 书签](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17529467334)原版 245/245，Web 508/508。返回对象原版 21/21，Web 42/42。浏览器 20 项通过，无跳过或重试。[DCT 浏览器对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17529409168)通过 4/4。这些报告早于第 393 批新增的条件选章和长章节返回检查。
- [光盘启动](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17529656496)完成，月盘进入场景 42。[卷标搜索](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17529089753)和[游戏注册表](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17528561876)匹配，测试注册项已清理。[播放器配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17527818067)通过 12/12。[原版存档交换](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17528264637)完成六条记录，源码与字节码均保留序号 `9007199254741029`。另收[Web 写出的存档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17529745859)。

分支快照中，[第 378 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108)至[第 387 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50999503641)、[第 389 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653)至[第 393 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750)尚在等待。后续按批取回结果，保留旧提交的失败、中断、取消和缺报。
