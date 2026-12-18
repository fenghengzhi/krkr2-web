# 第 263 批　Windows Media、QuickTime 颜色和暂停定位

## 19 项颜色失败的实际文件

[第 243 批 WebKit 普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17199024203)在 2 秒检查绿色场景时有 19 项颜色失败。每项的 MP4 SHA-256 与[独立转档报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17193468845)一致。根据[独立来源](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17193906350)的显示时间选取画面，预期编号、浏览器解码图像编号和播放器读回编号都相符。后两者的整幅图像哈希也相同。颜色检查在逐层比较之前失败，无法据此确认当时两张图层的每个像素。

| 实际文件 | 次数 | 画面编号 | 同一 MP4 的独立解码 RGB | WebKit 读回 RGB |
| --- | ---: | ---: | --- | --- |
| `legacy-xvid.avi` | 4 | 50 | 该批未记录 | 59, 212, 37 |
| `legacy-div3.avi` | 4 | 50 | 23, 209, 38 | 59, 213, 40 |
| `legacy-wmv1.wmv` | 2 | 48 | 24, 210, 36 | 59, 212, 37 |
| `legacy-vc1.wmv` | 2 | 49 | 24, 210, 36 | 59, 212, 37 |
| `legacy-part2.mp4` | 3 | 50 | 24, 210, 36 | 59, 212, 37 |
| `legacy-avc-pcm.mov` | 4 | 50 | 24, 210, 36 | 59, 212, 37 |

原始画面中心是 25, 210, 35。红通道偏差 34，容许值仍为 32。六份输出均缺少 MP4 颜色声明。同组已标记的 MPEG-2 在这个位置读到 26, 216, 40，Windows Media 9 为 29, 216, 38。数据支持继续检查颜色描述的作用。不同来源的编码也不同，仍需用改动后的同一输入对照。Xvid 和 DivX 3 的修订见[第 259 批](259-paused-cutscenes-and-avi-color.md)。

## 只对缺少描述的标清影片采用默认值

[转换器补丁](../../native/legacy-media/rgb-bitmap-colors.patch)沿用[微软关于标清 YUV 转换的说明](https://learn.microsoft.com/en-us/windows/win32/medfound/recommended-8-bit-yuv-formats-for-video-rendering)，在宽不超过 720、高不超过 576 的 8 位 4:2:0 画面上选择有限范围、BT.601 矩阵及 BT.709 原色和传递函数。这个选择无法确定作者原先使用的色彩空间。

- ASF 的 WMV1、WMV2、VC-1 和 QuickTime 或 MP4 的 `mp4v` 加入已有的转码路径。先检查输入流和解码画面的颜色字段。已有原色、传递函数、矩阵、全范围、可识别的 ICC 或 HDR 配置时不填默认值。QuickTime 中即使只提供 `gama` 或未能解释的 `colr`，也跳过该默认值。
- 仅需把旧式音轨转换成 AAC 的 QuickTime 影片可以直接复制 H.264。对于无颜色或范围声明、单个 SPS 的标清 `avc1`，在[复制输出参数](https://github.com/FFmpeg/FFmpeg/blob/n5.1.9/fftools/ffmpeg.c#L2711-L2755)后只给 [MP4 复用器](https://github.com/FFmpeg/FFmpeg/blob/n5.1.9/libavformat/movenc.c#L2315-L2324)提供颜色信息。要求原始视频包、解码顺序、显示时间、时长和 `avcC` 配置保持不变。允许带内配置变化的 `avc3`、多个 SPS 或显式颜色范围均排除。原本直接交由浏览器播放的 AVC/AAC 影片路径不变。
- 旧组的 WMV1 和 PCM 影片先失败，阻止了后面的 WMV2 和 A-law 用例。这两种后续影片依据同类未标色输入纳入检查，未计入表中的 19 项。

## 时钟返回时只收到上一张画面

同一组还有两份 WMV1 和两份 VC-1 记录未等到 `legacy-action:0:1:pause`。四份都已把时钟定位到 1 秒，因缺少画面通知短暂访问前一幅。定位完成后随即写回 1 秒。过了 6 至 12 毫秒，收到的却仍是 WMV1 的 923 毫秒或 VC-1 的 960 毫秒。在日志截止前没有目标画面。WMV1 的另两次尝试中，相邻帧通知之后又收到了 963 毫秒的目标画面。此前[静音播放恢复](259-paused-cutscenes-and-avi-color.md)尚未加入这次运行。

[暂停定位](../../src/backends/video/browser/clock-seek.ts)在进入相邻画面前先登记回调。[图层解码器和换轨候选解码器](../../src/backends/video/browser/host.ts)在相邻画面的定位完成后，若还没有收到对应画面，最多再等 100 毫秒才返回目标位置。已经收到则立即返回。私下收到的帧计数和样本历史用于过滤迟到、重复的通知。中间画面不发给游戏。超时只允许开始下一次定位，仍须获得目标画面的新提交。原有的静音播放恢复、停止清理和 15 秒总期限继续生效。

## 托管验收

1. [独立转档](../../tests/conformance/legacy-media.test.ts)检查实际影片的全部 100 帧、音轨及时间。另用 23 个短片对照 720×576、736×576、720×592、明确指定或留空的颜色字段、ICC、伽马、全范围和 `avc3`。查看 `cutscene-reports` 内 `windows-quicktime-color/comparison.json`、`windows-media`、`vc1` 和 `quicktime`。原始 AVC 信号另从裸流读取。
2. [八个独立 XP3 场景](../../tests/browser/avi-color.spec.ts)在两种内核分别执行源码和字节码。核对输出的颜色声明、真实影片、游戏读回、两张图层以及原始画面时间和颜色。WMV1 的首幅起于 43 毫秒，[来源生成器](../../scripts/generate-legacy-video-fixtures.mjs)为 WMV1、WMV2 保留全部 100 幅的颜色及编号，避免用平均帧号代替来源画面。原有[多影片播放](../../tests/browser/legacy-video.spec.ts)继续检查循环和音频。
3. [暂停定位用例](../../tests/conformance/video-paused-seek.test.ts)重放两种时钟，检查相邻通知早到、迟到、丢失、重复计数、替换、失败、取消和总期限。[游戏内恢复](../../tests/browser/video-layer-recovery.spec.ts)仅拦住两次目标定位的通知，继续要求真实播放、静音、画面和全部资源释放。

## 历史记录的边界

本次按范围下载第 243 批结果压缩包中的目录和完整 `out/ci/results.json` 等条目。已核对条目 CRC、提交 `55109331ab1a57318621b434d372a4714ab805f9`、运行号和分组。`results.json` 的 SHA-256 为 `4836209268ec6b9633f5f83c1e6124446574453669fcf6acde87bcbf30996bcd`。执行清单与文本日志的哈希分别与[上批已核对的完整日志包](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17199912624)相同。未取得整个结果压缩包的哈希。

第 243 批另一项 QuickTime Animation 在准备后读到第 2 帧，游戏仍保留第 1 帧。四份 KAG 路线日志全都报告 `Expected flag tag choose`，另一次转场测试已经读到 `*menu` 和背景色 `0xa04020`，但画布检查超时。[转场检查](../../tests/browser/kag-transition-events.spec.ts)过去每次传输全画面的 1228800 个通道值，且自动截图时游戏窗口已关闭。现在仍将原画布按实际尺寸绘制，要求 640×480 和同一块 16×16 区域的全部 1024 个通道值完全相等，只传回该区域。每次记录耗时、尺寸和首个不符的通道，失败时在停止前保存画布截图。上次缺少这些信息，暂时无法判断是像素偏差还是读图超时。原批次结论见[第 262 批汇总](262-kag-return-frames-and-reader-lifetime.md)。

读取运行列表时第 244 批仍在队列，第 245 至 262 批等待运行。本批改动尚待 GitHub 托管验证。
