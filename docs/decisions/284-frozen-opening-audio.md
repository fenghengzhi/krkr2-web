# 第 284 批　影片停在画面之前时换配音

## 旧播放器能显示画面，替换时却无法回到零秒

[第 248 批 Firefox 第 6 组详细报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17233640527)中，`numbered-interleaved` 的四个游戏都已打开影片，在零秒暂停并选中第二条配音。视频轨的第一幅图像出现在 1/6 秒，两个播放器交付的首幅图像时间都是 0.166666 秒。切回第一条配音时，第三个播放器能加载数据，首个可定位位置为 0.166667 秒，始终没有画面回调。

以 Asyncify 源码版为例，以下时间来自同一次 `numbered-complete-frame-handoff` 记录，单位为页面毫秒。

| 时间 | 事件 |
| ---: | --- |
| 1141 | 第二个播放器向宿主交付首幅画面 |
| 1146 | 第一个播放器的独立观察请求被取消 |
| 1147 | 第二个播放器向独立观察器交付同一幅画面 |
| 2527、2536 | 第三个播放器登记宿主和观察器请求 |
| 2539 | 已有数据。时钟为零，首个可定位区间从 0.166667 秒到 1.34 秒 |
| 17524、17528 | 两次请求均取消，未提交画面 |

四项都在暂停状态超时，`readyState` 为 4，帧计数为零。游戏时钟早于首幅画面。向播放器写入零秒也可能被限制到可定位区间的起点。静音播放再倒回同样有这个问题。此前[保留初始时钟](../../src/backends/video/browser/first-frame-recovery.ts)的逻辑持续等待，没有重建此类候选播放器。

## 如何恢复

[影片宿主](../../src/backends/video/browser/host.ts)保留旧播放器，在换配音、视频轨未变、游戏已经暂停时才启用[初始位置检查](../../src/backends/video/browser/held-opening.ts)。

1. 旧播放器必须实际提交过时间表中唯一的首幅画面。两个播放器都要连在页面上、暂停、已取得画面数据、尺寸相同、时钟完全一致。首个可定位区间必须覆盖首幅画面，且起点晚于游戏时钟。识别时间戳沿用一微秒的舍入范围。
2. 沿用已有的 100 毫秒索引检查。持续一秒没有画面回调，才允许更换候选解码器。页面隐藏、游戏暂停、解码等待、定位或播放器状态变化会重新计时。一秒是本批选择的恢复间隔。
3. 更换时沿用同一播放地址和静音通路设置。新解码器停在原始时钟，等它自身交付首幅画面。过期的回调不能完成新请求。与静音预播停滞共用一次重建机会，仍受原来 15 秒的启动期限约束。
4. 检查新画面的提交计数、样本、尺寸、时钟及全部像素，交接时仍保留[整轮回调结束后的检查](258-sound-and-video-controls.md)。换配音失败时保留原播放器。用户关闭影片时取消两个播放器。若浏览器持续不交付画面，仍可能超时。

## 待托管验证

- [边界测试](../../tests/conformance/video-held-opening.test.ts)纳入 `game-lettering-and-openings.tap`。覆盖第 248 批的两个时间戳、索引变化、旧画面身份、页面切换、停止、时钟漂移和失效解码器。
- [浏览器宿主](../../tests/browser/video-host-lifetime.spec.ts)的五项 `held-edit-*` 使用真实双语 MP4，控制可定位区间并延迟真实画面通知。检查暂停期间不重建，恢复后拒收旧回调，成功时对照 12288 个 RGBA 字节和图层输出。另测关闭、改变一个颜色通道、把回调时间改到下一幅、一直扣住回调。查 `video-host-ownership` 中的时钟写入、重建次数、旧图像和资源回收。时间与颜色改动仅用于拒绝路径。
- [游戏脚本](../../tests/browser/video-audio-handoff.spec.ts)保留普通观察与只观察宿主的两组，检查零秒切换、转到第 10 帧后往返切换、播放器和音频通路、图层、截屏、回调和临时页面元素。取回 `numbered-complete-frame-handoff` 和 `handoff-retired-requests` 后再判断实际浏览器能否恢复。

## 第 248 批新增报告

[Tests 332](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149) 第一次尝试，提交 `a48631a0db038ca2d74b788bd9ca142fa9c08992`。本次取回普通浏览器 7/20 组，均核对事件 ZIP 的 SHA-256、运行、提交、尝试次数和计划、开始、结束编号，各浏览器的已收编号均无重复，重试为零。

| 浏览器与分组 | 已结束 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| Chromium [3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17232228494) | 418 | 418 | 0 | 0 |
| Firefox [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17232108416)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17231714109)、[6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17233495811)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17232421961) | 778 | 761 | 16 | 1 |
| WebKit [5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17232537341)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17232339029) | 370 | 368 | 2 | 0 |
| 已收合计 | 1566 | 1547 | 18 | 1 |

- Firefox 四项普通 MP4 也没等到切回第一条配音的首帧。静音播放最终停在 6 秒，帧计数 144，丢帧为零。与上面四项交错 MP4 合计八项，均在第二台播放器同一帧的两个回调之间取消第一台播放器的请求。两项仅观察宿主的对照通过。记录表明顺序相同，无法直接确定原因。后续还需对照[延迟提交](258-sound-and-video-controls.md)和[页面刷新](275-cutscene-page-refresh.md)。
- 另有八项 Firefox 用例等待暂停、定位第 6 帧并换回第一条配音的表达式返回。四项继承偏移的分片影片最后三次完成定位为 0.5、约 0.417、0.5 秒，四项双语 MPEG 为 0.24、约 0.165、0.24 秒，均只观察到两台播放器。第 1 组跳过一个旧文件系统入口用例。
- [WebKit 第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17233312234)两项 Asyncify 多声道录音都读到游戏停止，记录器各报告一次 `Actual worklet event budget exceeded`，已收标签分别为 4989 和 5195。后续对照[第 257 批](257-linked-music-playback.md)的分块接收。
- WebKit 详细报告 ZIP 核对了整包 SHA-256。Firefox 详细报告按字节范围取回并核对构建身份与成员 CRC-32，未验证整包。Firefox 的 `results.json` CRC-32 为 `cf1940ef`，解压后 SHA-256 为 `3a99eac6349141084929eb52341f6969a153d58def304d276f5bc5bca2f33489`。

[此前取回的结果](283-window-drag-release.md)不变。读取时第 248 批仍无整批结论。第 249 至[第 283 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071)的 35 次推送均在等待。本批在推送中加 `[checkpoint]`，使这次应用与兼容性验证可以使用同一分支的另一条队列。保留原有排队任务、检查项目和报告。没有在本地运行测试。
