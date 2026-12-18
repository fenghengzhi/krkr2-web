# 第 275 批　过场换轨后页面和画面都不再刷新

## 为什么重建播放器后仍会卡住

[第 246 批 Firefox 普通第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17218781004)里，有 14 项大影片在换过画面后选择第二条配音时超时。另有 16 项选轨游戏在打开第一份独立参考影片时超时。30 份记录均报 `Video first frame timed out`。

- 每项的第 1、2 个视频元素都已提交画面。第 3 个视频元素在静音播放后没有画面通知。按[第 244 批](244-cutscene-decoder-recovery.md)的逻辑重建为第 4 个元素，仍未收到通知。
- 从第 3 个元素的首次静音观察到第 4 个元素的最后一次观察，页面一直可见，影片有待交付的画面请求，丢帧计数为零。每份记录中，页面请求的刷新比已交付和已取消的合计多一次，期间计数不再增长。最后一个视频通知和最后一次页面刷新相差 0 至 4 毫秒。最后一份静音记录在页面停止刷新后 14763 至 15050 毫秒。画面、预播和媒体事件的记录没有截断。
- [Firefox 游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17218246057)中，从 XP3 重开同一部 151152358 字节的影片，选中第二条视频轨，脚本接着指定 3000 毫秒。第二台播放器在页面时间 2252 和 3254 毫秒完成定位，时钟均在 3 秒。最后一次画面仍是第 0 秒。页面共请求刷新 86 次、交付 85 次、取消 0 次。最后交付时间为 2245 毫秒，到 17251 毫秒播放器取消等待，报告 `Video frame seek presentation timed out`。

[Firefox 的文档队列](https://github.com/mozilla-firefox/firefox/blob/main/dom/base/Document.cpp#L13990-L14013)在队列从空变成非空时安排刷新。[刷新驱动](https://github.com/mozilla-firefox/firefox/blob/main/layout/base/nsRefreshDriver.cpp#L2032-L2088)会收集文档及子文档，先处理视频再处理页面动画。[视频元素](https://github.com/mozilla-firefox/firefox/blob/main/dom/media/mediaelement/HTMLVideoElement.cpp#L764-L815)还要确认有可交付的新图像。记录能说明两类回调在同一段时间内停住，尚不能确认触发原因。第 246 批尚未包含[第 258 批的延后换轨](258-sound-and-video-controls.md)和[第 260 批的重新注册](260-large-cutscene-storage-and-selection.md)。

## 本批处理

[影片宿主](../../src/backends/video/browser/host.ts)在已有可解码数据但首帧仍未到达、[完成定位仍缺目标画面](../../src/backends/video/browser/clock-seek.ts)、[返回有声音前导的片头](../../src/backends/video/browser/paused-seek.ts)，以及开始或继续播放后第一幅画面还未到达时，检查一次页面刷新。正常连续播放不逐帧启动定时器。

1. [页面刷新检查](../../src/backends/video/browser/presentation-refresh.ts)在影片所在文档申请一次 `requestAnimationFrame`。页面刷新或目标帧先到都会结束检查。等待时页面必须可见，游戏必须没有挂起。
2. 350 毫秒后两项都未到达，且元素仍在页面、没有媒体错误、还有画面数据时，临时加入一个透明的 1 × 1 像素空白 iframe。它不设置来源、不载入游戏内容、不接收指针和键盘输入。通过子文档独立申请一次刷新。同一个页面的多部影片可共享这次申请。
3. 父页面恢复刷新、收到目标画面、取消、挂起或再过 350 毫秒都释放本次申请。播放器暂停与页面隐藏分开处理。迟到的回调不能接管后来的操作。350 毫秒是本批选用的恢复间隔，尚待实测。浏览器或嵌入环境可能禁止子文档，或仍然不刷新。
4. 若重建的解码器静音预播仍符合原有的 750 毫秒和至少 3 帧进展要求，等下一次页面刷新，或到达上述检查时限后，允许在仍然播放的同一个元素上重新登记一次画面请求。不会仅凭计数、定时器、页面刷新或 `seeked` 向游戏回复画面已经到达。打开和定位保留原有的 15 秒期限、真实视频回调检查和暂停换配音时的整幅像素比较。

## 过场的托管验证计划

- [时序测试](../../tests/conformance/video-presentation-refresh.test.ts)纳入 `game-lettering-and-openings.tap`。覆盖正常刷新、丢失数据、页面与游戏暂停、同时等待、子文档不可用、关闭后旧回调，以及两段计时结束后定位仍必须收到正确画面。
- [真实媒体与资源释放](../../tests/browser/video-host-lifetime.spec.ts)在浏览器中播放带编号的影片，通过[测试夹具](../../tests/helpers/held-video-refresh.ts)暂扣页面刷新和[宿主收到的真实视频通知](../../tests/helpers/web-video-lifetime.ts)。`refresh-open`、`refresh-seek`、`refresh-play`、`refresh-close` 和 `refresh-rebuilt-stall` 检查打开、定位到 3 秒后的全部像素、暂停后继续播放、打开中途关闭和重建后再次登记。见 `video-host-ownership`。这些用例用于检查恢复顺序与清理，能否恢复自然发生的停顿还要看下列游戏。
- [大影片](../../tests/browser/video-large-file.spec.ts)、[视频选轨](../../tests/browser/video-stream-selection.spec.ts)和[游戏库重开](../../tests/library-browser/video-large-file.spec.ts)保留原始的解码、录音、画面和时钟条件。在 `large-cutscene`、`video-stream-selection` 和 `library-cutscene-stages` 中查看 `refreshAttempts`、刷新次数和实际提交。正常页面可以没有恢复记录。停止后检查成对的创建与移除，以及页面没有残留的子文档。

## 区分淡出时长和发送指令的间隔

[WebKit 普通第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17217963787)的变速音频检查有一项失败。原始录音的采样率是 48000 Hz。0.5 与 1.5 两种时间系数下的可听长度分别为 157.271、125.292 毫秒，差 31.979 毫秒，超过原有 30 毫秒要求。两份录音中，页面先后收到播放与淡出回复的时间差分别为 37.333、5.333 毫秒。两次淡出回复到完成事件均约为 120 毫秒。这些时间是页面见到消息时的设备时钟，未精确定位命令生效的采样点。

[发布版混音器](../../src/backends/audio/web/mixer.worklet.ts)在已经渲染过音频的情况下，对 `play`、`fade` 和原有的 `inspect` 回复附上下一设备帧号和未取整的源位置。沿用现有可选字段 `renderCursor`。脚本看到的播放位置、滤镜算法和原来的 60 毫秒音量步进均保持不变。

[浏览器录音](../../tests/browser/phase-vocoder.spec.ts)在同一个页面任务里按顺序发送播放与淡出，分别核对两份真实回复。录音起点按[实际拷贝的第一个音频块](../../tests/helpers/phase-capture-page.ts)记录。保留原先两份录音的可听长度差小于 30 毫秒、淡出回调次数和末尾静音检查。再用淡出命令生效的设备帧与实际最后一个可听采样点核对 120 毫秒，两份录音各自的误差和彼此差值都要求小于 1 毫秒。查看 `fade-time-0.5.json`、`fade-time-1.5.json` 及同名 WAV。[混音器时钟](../../tests/conformance/worklet-stats.test.ts)还会让两条命令之间固定相隔 128 个采样点，检查设备帧、源位置、淡出结束位置和回调。见 `game-textures-and-cd-loops.tap`。以上待托管验证。

## 第 246 批新取回的报告

[Tests 第 330 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629)第 1 次尝试，提交 `593d427d4823a807b9c1ab4a47b0e5086829c97e`。本次取回的 8 份事件日志均与发布的 SHA-256 一致，计划、开始和结束的编号逐一匹配，无重试。各浏览器同一套件中已收到的分组没有重复用例编号。合并[第 273 批](273-selected-save-export.md)与[第 274 批](274-layer-transfers.md)取得的记录后，普通浏览器共收到 15/20 组，3878 项中 3787 项通过、85 项失败、6 项跳过。

| 套件 | 本次补收的分组 | 累计通过 | 累计失败 | 累计跳过 | 尚缺 |
| --- | --- | ---: | ---: | ---: | --- |
| Chromium 普通 | [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17217768874) | 1631 | 6 | 4 | 已收齐 |
| Firefox 普通 | [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17218626933)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17219848300)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17218945949) | 1564 | 76 | 1 | 已收齐 |
| WebKit 普通 | [4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17216294545)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17217314958) | 592 | 3 | 1 | 2、3、6、7、8 |
| Firefox 游戏库 | [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17217871669) | 98 | 1 | 0 | 1 |
| WebKit 游戏库 | [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17219597500) | 99 | 0 | 0 | 1 |

[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17218246057)和 [WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17219787211)游戏库第 2 组里，WORM 追加章节光盘的 8 次启动都通过，最后的 `routeState()` 均是 `east|*east|file://./g/release/routes.xp3#route.ks|route.ks|route.ks`，错误列表为空。加上[上次 Chromium 的 4 项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17217940863)，已核对 12/12。

- Chromium 普通第 2 组和 Firefox 第 3 组各有 4 项剧情分支失败。[Firefox 第 3 组详细报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17220191408)中 4 份 `river-log` 都有 `Expected flag tag choose`。见[第 250 批的移位修订](250-route-shifts-and-saves.md)。Firefox 第 2 组另有 2 项原版教程阅读失败，本次只核对事件日志。
- Firefox 第 7 组除上述 30 项外，另有 4 项 IndexedDB 影片和 2 项远程读取超时。前 4 项已收到等长的 151152358 字节 Blob，尚无媒体事件。4 项分片影片的初始时钟为零、首帧通知为 0.166666 秒、可定位起点为 0.166667 秒，均停在旧的起点相等检查。见[第 259 批](259-paused-cutscenes-and-avi-color.md)和[第 260 批](260-large-cutscene-storage-and-selection.md)。其余是 4 项首帧恢复、1 项独立校准和 8 项失焦配乐失败。
- WebKit 第 5 组只出现上文列出的 1 项变速音频失败。第 4 组 184 项都通过。

本次另核对 Firefox 普通第 3 组、WebKit 普通第 5 组及两份游戏库完整报告的 ZIP 摘要，4 份均与发布的 SHA-256 相符。Firefox 普通第 7 组只取回 ZIP 中的 `out/ci/results.json`，已核对成员 CRC-32 `98173c1e`，解压后 SHA-256 为 `9398577856b18516ee34a790c8368d39df691cdaecae4057c29b0b8a3f393fdc`，未核对整包摘要。

取回时第 246 批仍在运行。除表中缺少的分组，还未取得 Node 主套件和 WebKit 离线应用。第 247 批至[第 274 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301)仍待按提交取回。上述数据均不能说明第 275 批已经通过。
