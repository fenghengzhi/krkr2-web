# 第 259 批　图层影片暂停定位、准备播放和标清 AVI 颜色

## 暂停定位为什么会卡住

[第 243 批的 Firefox 双语影片](258-sound-and-video-controls.md)已经换过一次配音。之后游戏要求暂停并跳到第 6 帧。分片 MP4 和 MPEG 的媒体时钟分别停在 500 毫秒和 240 毫秒，都收到了两次目标定位完成通知，但最后一张有记录的画面时间仍在约 2 秒处。此时还没有第三台解码器的记录。换轨清理时机见[第 258 批](258-sound-and-video-controls.md)。

[影片宿主](../../src/backends/video/browser/host.ts)先保留图层原有的相邻画面定位和返回。第二次定位完成后仍然缺少实际画面通知，才允许[短暂静音播放](../../src/backends/video/browser/paused-seek.ts)。图层模式的两个游戏图像保持原样。其他模式仍在视频上覆盖保留的画面。公开位置保持在请求值，内部解码过程不触发游戏帧、片尾或剧情提示。

1. 对图层模式，按实际样本时间表找出包含请求时钟的画面。时钟可以在画面区间内。排除第一幅、重复时间戳、无法区分的微秒边界和不可连续定位的区间。可见的叠加与混合模式仍要求请求正好落在单一帧的时间上。
2. 在同一可定位区间里从该样本开始前至多 200 毫秒处，以半速、静音和双声道零增益播放。必须收到该样本的真实呈现时间戳，要求新的提交时间和递增的帧计数。播放中的一个区间内时钟不能替代样本时间戳。
3. 暂停后回到精确的请求时钟，前后逐字节比较完整图像。核对成功后才把最终画面交给游戏。图层模式只为两张读回图像预留空间，其他模式另有一张遮盖画面。继续共用 128 MiB 保留图像限额、两秒播放限制和原来的 15 秒定位期限。关闭、暂停页面和覆盖旧请求时沿用原来的清理流程。

浏览器阻止静音播放、没有更早的可用画面、始终不提交目标帧、图像或时钟不一致，仍可能导致定位失败。

## 准备播放后保留哪张画面

[第 225 批 WebKit 现场](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17166963012)中以下三项都把第 1 帧交给了游戏。回到零秒后，独立观察器记录的是 80 毫秒的第 2 帧，实际解码图像的编号也是 2。时间为页面加载后的毫秒数。该作业最终超时，参见[第 240 批](240-opening-clocks-and-glyph-sampling.md)。

| 影片 | 暂停时钟（秒） | 回零请求 | 定位完成 | 第 2 帧通知 |
| --- | ---: | ---: | ---: | ---: |
| MPEG-2，Asyncify 字节码 | 0.353189 | 16181 | 16202 | 16207 |
| MPEG-1，Asyncify 源码 | 0.352834 | 15129 | 15162 | 15155 |
| RPZA，JSPI 源码 | 0.334960 | 9578 | 9601 | 9608 |

[准备播放](../../src/engine/tvp/video.ts)仍先让游戏处理 `onFrameUpdate` 和 `onPeriod(2)`。完成时只重置解码器，不重画图层。若第一幅画面有唯一的零时间戳，且暂停时钟或已提交画面已越过首帧，[回到片头](../../src/backends/video/browser/clock-seek.ts)会在设置时钟前注册画面回调。即使时钟已显示零，也要求新的片头提交，并核对定位已经完成。分片中的后续同步画面不能替代第一幅画面。若仍在第一幅内、存在片头空白编辑段或没有可用索引，保留原来的时钟处理。

## 分片影片的起始位置

[第 242 批 Firefox 的四份记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17189417109)中，分片影片首次打开时钟为 0，首幅画面通知的时间为 0.166666 秒，可定位范围却从 0.166667 秒开始。检查在打开阶段就因两个时钟不同而停止。按[第 238 批的换配音规则](238-scaled-chapters-and-opening-frames.md)，播放器需要保留已经停在零秒的首幅画面。

游戏主动指定第 0 帧或零毫秒时，需要使用可以定位的起点。从旧代码看，初始时钟与请求值相同会直接返回零，之后检查可定位范围却会得到 0.166667 秒，从而报 `Video seek target is no longer addressable`。这是根据代码推断出的后续错误，以上记录没有执行到这一步。现在[影片宿主](../../src/backends/video/browser/host.ts)在明确请求暂停定位时重新查找可用位置，换配音仍保留原来的冻结时钟。已经开始的同位置定位继续等待原操作完成。

[分片游戏](../../tests/browser/video-fragment-duration.spec.ts)只在没有写过时钟、收到零秒处的真实首幅通知、脚本也读到零秒和第 0 帧时接受这种初始状态。打开时还需保留两块标题图。随后指定第 0 帧，核对浏览器收到的定位值、画面通知、两块完整的影片图像和游戏位置。再指定零毫秒复核。另在[换轨用例](../../tests/helpers/web-video-lifetime.ts)中给真实播放器设置同样的可定位范围，检查换轨时没有写入时钟，之后两次主动定位都返回 167 毫秒，音轨和首幅画面保持不变。

## 标清 AVI

[第 243 批转档报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17193468845)中，`legacy-xvid.avi` 和 `legacy-div3.avi` 的输入都是 96×64 的 `yuv420p`，原色、传递函数、矩阵都未指定。两份输出均无 MP4 颜色声明，独立读取 H.264 信号也只得到宽高。[第 242 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968)中三份 MPEG-2 与 Xvid 组合用例的通道偏差为 34，原有上限为 32。这些摘要没有标明失败时具体打开的文件，尚不能认定来自 Xvid。

[转换器补丁](../../native/legacy-media/rgb-bitmap-colors.patch)把[已有标清规则](223-kag-macro-routes-and-cutscene-recovery.md)扩展到 AVI 中的 MPEG-4 Part 2 和 Microsoft MPEG-4 v3。按[微软的 8 位 YUV 视频说明](https://learn.microsoft.com/en-us/windows/win32/medfound/recommended-8-bit-yuv-formats-for-video-rendering)选择有限范围、BT.601 矩阵、BT.709 原色和传递函数。这是给缺失颜色信息的影片选择的兼容默认值，不能还原制作者未声明的调色设置。

补丁在 [FFmpeg 的 AVI 读取器](https://github.com/FFmpeg/FFmpeg/blob/n5.1.9/libavformat/avidec.c#L760-L852)中检查流格式数据。只有 `strf` 和位图头长度都是 40 字节时才启用默认值。记录这个条件可区分文件头里的扩展数据和之后从视频包解析的编码配置。实际解码时继续核对宽度不超过 720、高度不超过 576、8 位 4:2:0、非全范围、没有显式颜色字段、ICC 或 HDR 信息。只补描述，不重算视频采样值。扩展 AVI 头和其他容器中的 MPEG-4 不使用该默认值。

## 托管验收

- [时钟与准备播放](../../tests/conformance/video-clock-presentation.test.ts)重放上表中通知早于或晚于定位完成的顺序。[暂停恢复](../../tests/conformance/video-paused-seek.test.ts)检查 500 和 240 毫秒、3025 毫秒处的中间时钟、迟到回调、重复计数、单字节差异、取消和期限。结果在 `game-lettering-and-openings.tap`。
- [媒体宿主](../../tests/helpers/web-video-lifetime.ts)在原有叠加与混合模式以外，增加图层的受控恢复与中止，并在静音播放期间重排窗口。[真实游戏](../../tests/browser/video-layer-recovery.spec.ts)在两种内核分别执行源码和字节码。一条路线在准备回调里选择第 12 帧，要求解码器回到第 0 帧，两层保留第 12 帧。另一条只扣住两次暂停提交，检查静音播放期间两张图层、两声道增益与峰值，以及最终 3025 毫秒的第 36 帧。查看 `paused-layer-frames.json.gz` 和 `paused-layer-clocks`。
- [独立转档](../../tests/conformance/legacy-media.test.ts)核对两种 AVI 各 100 帧的编号、时钟和颜色。另查 V4、V5 头、原始视频包与解码图像，以及 720×576、736×576、720×592 六个尺寸对照。检查 MP4 `colr`、裸 H.264 颜色信号和工具退出码。查看 `cutscene-reports` 中的 `avi-color`、`mpeg2-xvid`、`avi-adpcm`。
- [压缩 XP3](../../tests/browser/avi-color.spec.ts)为每种 AVI 单独启动游戏，读取浏览器实际播放的本地影片，按画面按钮跳到第 25、50、80 帧。连同第 0 帧一起比较原始设计颜色、系统解码器读数、Web 图像和两张完整图层。原来的每通道上限 32 不变。查看 `avi-colors` 和 `avi-images.json.gz`。

以上均待 GitHub 托管验证。

## 第 243 批补收

[Tests 第 327 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140)首次尝试，提交 `55109331ab1a57318621b434d372a4714ab805f9`。本次先读取作业摘要，下载入口一度返回 HTTP 500，恢复后补收下表八份日志。SHA-256 与 GitHub 公布值相符。作业、构建和执行计划的提交一致，运行和尝试编号相符，计划与开始、结束的用例编号逐一对应，无重试。整批终态尚未取回，第 244 至 258 批上次记录仍在等待。

| 补收日志 | 通过 | 失败 | 涉及场景 |
| --- | ---: | ---: | --- |
| [Chromium 普通 2/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17195337889) | 403 | 4 | KAG 两条路线的标志与重开 |
| [Firefox 普通 2/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17196930646) | 198 | 2 | 原版教程的自动阅读和跳过已读 |
| [WebKit 普通 4/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17196026366) | 180 | 0 | 无失败 |
| [WebKit 普通 5/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17195791655) | 203 | 1 | 资源路径场景初始画面红通道读到 0 |
| [Firefox 普通 7/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17196532932) | 153 | 51 | 影片 43 项、声音焦点 8 项 |
| [WebKit 普通 7/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17196896570) | 171 | 33 | 影片 29 项、声音焦点 4 项 |
| [Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17195174459) | 205 | 4 | 追加光盘首屏 |
| [Firefox 游戏库 2/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17195602720) | 94 | 5 | 追加光盘首屏 4 项，XP3 大影片 1 项 |

加上[此前九份普通组日志](258-sound-and-video-controls.md)，普通浏览器已收 15/20 组，3815 项中 3701 项通过、109 项失败、5 项跳过。Firefox 第 3 组和 WebKit 第 1、2、3、6 组待收。游戏库另计，已收两组共 308 项中 299 项通过、9 项失败。

两份摘要截断的第 7 组均有 204 项执行完毕。按用例文件归类如下。

- [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/job/154893441590) 有大影片 18 项、流选择 16 项、分片时长 4 项、打开 2 项、可定位范围回退 2 项、画面校准 1 项失败，另有声音焦点 8 项失败。大影片涉及原始 CUE、压缩 ZIP 和临时存储。
- [WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/job/154893441448) 有大影片 7 项、分片时长和流选择各 4 项、播放器控制 3 项、影片时钟、首帧恢复和打开各 2 项失败。宿主资源、图层几何、混合、提示事件和基础影片各失败 1 项，另有声音焦点 4 项失败。

执行日志能核对结果和用例名。大影片在存储、打开或换轨哪一步出错，仍需读取现场附件。
