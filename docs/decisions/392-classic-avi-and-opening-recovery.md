# 第 392 批　旧 AVI 转换、影片首帧恢复与 KAG 按钮截图

本批代码和新增用例待 GitHub-hosted Actions 验证。下文列出的运行结果属于较早的提交。保留失败、超时、中断和未获托管机的记录。

## 旧 AVI 过场

[兼容转换构建](../../scripts/build-legacy-media.mjs)在现有 FFmpeg 5.1.9 模块中启用 `msmpeg4v2` 和 `msrle`。游戏从普通文件或 XP3 打开 AVI，先由独立 Worker 转换为 H.264/AAC MP4，再由原有的 `VideoOverlay` 控制。转换有损。这里没有接入 Windows 系统滤镜，也没有增加插件。

| 样片 | 原画面 | 原音频 | 无颜色标记时的处理 |
| --- | --- | --- | --- |
| `legacy-mp42.avi` | Microsoft MPEG-4 v2，含 I、P 帧 | G.711 A 律 | 普通 40 字节位图头，8 位 4:2:0，宽不超过 720、高不超过 576。采用有限范围 BT.601 矩阵，BT.709 原色和传递函数 |
| `legacy-rle4.avi` | 4 位 Microsoft RLE，16 项调色板 | 16 位 PCM | 普通 40 字节位图头和完整调色板，实际解码为 PAL8。缩放器确实输出有限范围 BT.601 时标为 sRGB |
| `legacy-rle8.avi` | 8 位 Microsoft RLE，256 项调色板，两次换色 | 16 位 PCM | 同上 |

这些是旧片没有标记时的兼容选择。扩展位图头、额外数据、已识别的 ICC、HDR 或已声明的色彩不进入这套默认值。[转换补丁](../../native/legacy-media/rgb-bitmap-colors.patch)分别判断容器、解码帧与转换结果。可对照 FFmpeg 的 [AVI 编码表](https://github.com/FFmpeg/FFmpeg/blob/n5.1.9/libavformat/riff.c#L129-L130)、[初始调色板](https://github.com/FFmpeg/FFmpeg/blob/n5.1.9/libavformat/avidec.c#L748-L766)、[换色包](https://github.com/FFmpeg/FFmpeg/blob/n5.1.9/libavformat/avidec.c#L1235-L1245)和 [RLE 解码器](https://github.com/FFmpeg/FFmpeg/blob/n5.1.9/libavcodec/msrle.c#L84-L125)。

### 如何判断画面和声音是否正确

1. [制片脚本](../../scripts/generate-legacy-video-fixtures.mjs)保留 96×64 的 RGB 原图与 48 kHz 单声道 PCM，每片 4 秒、每秒 25 帧。原生 FFmpeg 编码 MP42。[独立的 RIFF 写入器](../../scripts/avi-rle-fixture.mjs)按 [AVI 结构](https://learn.microsoft.com/en-us/windows/win32/directshow/avi-riff-file-reference)和[位图压缩规则](https://learn.microsoft.com/en-us/windows/win32/gdi/bitmap-compression)写入两种 RLE。关键帧在第一个色块边界跨色写入五个索引，覆盖 [4 位索引的高低顺序和补齐字节](https://github.com/FFmpeg/FFmpeg/blob/n5.1.9/libavcodec/msrledec.c#L64-L89)。其余帧只更新下方 24 行，利用位移保留左边缘和上一幅的上半部。RLE8 在第 40、70 帧之前各插入一个不占时间的 `00pc` 包，复用第 255 号颜色。
2. 转换前用原生 FFmpeg 读回每帧的时间、七位帧号、中心色和各段音调。两份 RLE 还要求各自的 614400 个像素与 192000 个 PCM 采样完全符合原稿。[托管工作流](../../.github/workflows/test.yml)单独保留 `avi-classic-fixture-evidence` 与日志，制片失败会使相应检查失败。
3. [实际 WASM 转换](../../tests/conformance/legacy-media.test.ts)检查 RIFF 索引、画面和声音包、换色、转换后的每幅帧号、时刻、颜色与配音。核对 H.264 和 MP4 两处色彩声明，分别越过标清宽、高上限，并保留媒体包替换为[扩展位图头](../../tests/helpers/legacy-video-colors.ts)做对照。
4. 两套后端分别执行源码和字节码。[连续播放](../../tests/browser/legacy-video.spec.ts)覆盖准备、播放、暂停和声音。[逐片启动](../../tests/browser/avi-color.spec.ts)从独立的压缩 XP3 启动，检查帧 0、25、50、80，再回到 25 和 50。每次对照媒体元素、生产读回和两张图层的全部像素，点击后还要有对应的呈现回执。源片与有损输出按帧号、颜色容差和音调比较。

## WebKit 在影片开场停住

[第 376 批 WebKit 第 3 组跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17528596739)中，`legacy-wmv1.wmv` 有两种独立失败。

- Asyncify 字节码在打开时超时。音频从 0 开始，画面从 43 毫秒开始。静音预热后，解码器在 123 毫秒提交了计数为 3 的画面。回到 43、63 毫秒均无可用画面。再次访问 123 毫秒时收到了时间戳 43 毫秒、计数 4 的回调。回到 43 毫秒后浏览器完成了定位，却没有再提交画面。访问其他帧时收到的回调不能证明返回后仍显示首帧。
- JSPI 源码完成准备后首次播放，媒体时钟停在约 0.327 秒，声音峰值从接近零升到 0.185，超过静音上限 0.005。此处沿用[第 387 批的首播处理](387-staged-chapter-focus-and-converted-audio.md)，结果仍待取回。

[视频宿主](../../src/backends/video/browser/host.ts)只在首次打开图层影片、尚未交给游戏时启用本次恢复。要求有提前开始的音轨，解码器确实已停在后续画面，音频起点和整个首帧在同一段可定位范围内。[首帧定位](../../src/backends/video/browser/paused-seek.ts)保留音频原始时刻。在访问后续画面再回到首帧边界仍无通知时，允许再试一次首帧中间的时刻。若仍未收到画面，可从音频前段静音播放一次。继续使用原有期限和图像内存预算。

[回调检查](../../src/backends/video/browser/clock-seek.ts)要求提交计数超过访问期间已见的最大值。恢复音频起点前后逐字节比较整幅画面，回退到另一帧或图像不同仍会失败。[时序用例](../../tests/conformance/video-private-opening.test.ts)重现 43、63、123、43 毫秒的顺序，分别检查新的中间时刻回调、静音重播、重复计数、取消、可定位范围断开和期限耗尽。[浏览器用例](../../tests/browser/video-host-lifetime.spec.ts)在真实三帧影片第二次回到首帧中间时关闭，核对画面仍未交付、声音静音、回调撤销、URL 与解码器释放。

## Firefox 中的 KAG 按钮

[第 388 批 Firefox 第 3 组跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17528777565)中，Asyncify 字节码版 `padKeyMap` 的 F8 只触发一次点击。脚本记录 `1,13122580,0,0`。画布按钮由蓝色变为红色，内部 24×16 个像素全部为 `[200,60,20,255]`。两次元素截图各耗时 10064 和 10126 毫秒，均为 640×481 的单色背景 `[16,23,34,255]`，SHA-256 同为 `271b10acf6719fb9356fe6f3e9abb736d48288de4acba7e0813d6c7eb53ef8c0`。稍后的跟踪预览能看到红色按钮，有损预览无法确认准确的通道值。

Firefox 的 [OffscreenCanvasDisplayHelper](https://github.com/mozilla-firefox/firefox/blob/main/dom/canvas/OffscreenCanvasDisplayHelper.cpp#L493-L587)包含向 Worker 请求快照并限时等待的路径。现有证据不足以判断本次是否在这里超时。

[按钮检查](../../tests/helpers/kag-button-picture.ts)在画布可见且页面已绘制后捕获视口 PNG，按实际位置与缩放读取中心。截图前后必须保持画布位置和尺寸，两个时刻都检查内部全部 RGBA 值。应用到[真实按键](../../tests/browser/kag-posted-input.spec.ts)和[图层次序](../../tests/browser/kag-layer-order.spec.ts)用例。保留首次不符的 PNG，元素读回不能替代视口截图。没有改动 KAG 事件派发。

## 本次取回的托管结果

三批均为第一次尝试。归档数只包含已核对 GitHub 发布的 SHA-256 的文件，包含[上次已收记录](391-cutscene-audio-edits-and-chapter-scrolling.md)。按运行号、提交、构建、分组计划及唯一结束事件汇总。未收到报告的分组不计入已收用例数。

### 第 376 批最终失败

[Tests 460](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781) 对应 `e4b6cc68`。90 个作业中 67 个成功、22 个失败、1 个取消。补收 [WebKit 普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17528167426)和详细跟踪，累计 58 份归档。该组 260 项通过，两项失败均为上述 WMV1。

| 范围 | 已收分组 | 通过 | 失败 | 超时 | 跳过 | 已收用例 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2071 | 22 | 4 | 6 | 2103 |
| Firefox 普通 | 8/8 | 2077 | 25 | 0 | 1 | 2103 |
| WebKit 普通 | 7/8 | 1797 | 39 | 0 | 2 | 1838 |
| 普通合计 | 19/20 | 5945 | 86 | 4 | 9 | 6044 |
| 游戏库 | 5/5 | 795 | 0 | 0 | 0 | 795 |
| 离线应用 | 3/3 | 71 | 0 | 0 | 0 | 71 |

[WebKit 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/job/157430507415)多次未取得托管机，最终取消。用文件、行号和用例标题比对，Firefox 普通全集中缺于 WebKit 记录的 265 项恰与[同次 Firefox 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17521347468)的计划相同。这只说明缺口范围，没有 WebKit 执行结果。Node 集成第 2 组退出码 143，仍缺 74 个文件。

### 第 377 批首次取回

[Tests 461](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494) 对应 `f869257c`。取回时 47 个作业成功、4 个失败、15 个运行中、22 个排队。本次收录 10 份归档，尚无浏览器分组结论。

- [生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17529727017)与[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17529560619)作业成功。Node 集成[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17530271184)和[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17531075076)各覆盖 74 个文件，通过 482 和 650 项，均无失败或跳过。第 2、3 组和一致性套件待收。[Node 专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17528643135)包含事件生命周期两次各 46 项、输入两次各 9 项、JSPI 的 MIDI 输出 1 项和容器工厂 7 项、随机数三次各 16 项，分别通过。
- 菜单生命周期[默认模式](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17530256182)与 [Liftoff 模式](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17529637889)各运行三次。Node 24.19.0 每次注册、开始和通过均为 26 项，进程退出码 0。清单预期 24 项，`observedClean` 为假，两个作业都失败。分别跟进[第 380 批清单](380-popup-chapter-drag-and-menu-coverage.md)和[第 389 批引号修正](389-retained-chapter-panels-and-fragment-headers.md)。
- [原版参考](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17528472263)中 ERI 49/49、KAG 245/245、返回对象 21/21、转场透明度 102/102。另一路转场 295/297，`video-arguments-first` 和 `video-arguments-changed` 的第 9 至 13 字段出现 `EAccessViolation`。SLI 66/83，其余 17 项报告没有声音驱动。独立的 [PulseAudio 声音作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17528988200)中 SLI 83/83，Wave 缓冲观察 7/7，三种标志都有记录。两份环境的结果各自保留。
- [UDF VAT](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17529647563)完成 6/7。Linux `7.0.0-1020-azure` 只读挂载 mkudffs 生成的原始 CD-R 嵌入式 VAT 1.50 时无法读取超级块。Web 读取、补齐后的镜像和 `udfinfo` 检查成功。独立光盘作业失败，保留[此前的挂载证据](245-standalone-video-cd.md)。

### 第 388 批继续取回

[Tests 472](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374) 对应 `b319aa20`。取回时 58 个作业成功、21 个失败、3 个运行中、7 个排队。新增五份分组日志和一份详细跟踪，累计 44 份归档。

| 范围 | 已收分组 | 通过 | 失败 | 超时 | 跳过 | 已收用例 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2140 | 14 | 0 | 6 | 2160 |
| Firefox 普通 | 8/8 | 2144 | 15 | 0 | 1 | 2160 |
| WebKit 普通 | 1/8 | 276 | 0 | 0 | 0 | 276 |
| 普通合计 | 13/20 | 4560 | 29 | 0 | 7 | 4596 |
| 游戏库 | 3/5 | 530 | 0 | 0 | 0 | 530 |
| 离线应用 | 2/3 | 48 | 0 | 0 | 0 | 48 |

Firefox 普通[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17530270626)通过，[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17528009613)仅上述 KAG 按钮截图失败。Firefox 游戏库[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17527368511)和[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17529355094)、WebKit 普通[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17528526550)通过。先前的工具类型检查失败和 Node 第 2 组缺报仍保留。

分支快照中，[第 378 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108)至[第 387 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50999503641)、[第 389 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653)至[第 391 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769)仍在等待。后续按批取回。
