# 第 251 批　带字幕与章节的多轨过场影片

## 对游戏的影响

游戏打开一部多语言影片时，[浏览器宿主](../../src/backends/video/browser/host.ts)会先制作只播放所选音视频的文件视图。这个步骤在首帧显示之前就会发生。旧逻辑只接受声音和视频轨道，还会拒绝章节引用。即使视频和配音都能解码，额外的字幕轨或章节标记也会阻止打开。

[选轨器](../../src/formats/video/mp4-audio.ts)现在保留内嵌 `tx3g` 字幕、FFmpeg 写入的 QuickTime 文本章节轨和 Nero 章节表。例如，按视频、日语、字幕、英语和章节排列的五条轨道，游戏仍看到一条视频和两条声音。选择 `enabledAudioStream=1` 会保留英语、当前视频、字幕和章节。只选音轨时，全部视频轨保留。

这次处理封装和选轨。没有增加脚本字幕接口、字幕绘制或外部字幕加载。保留字幕数据不保证浏览器把字幕叠印到游戏图层。TTML、图形字幕、加密样本、引用外部媒体的文件及其他未列入支持范围的轨道仍可能无法选轨。

## 怎样保留原文件

- [FFmpeg 的轨道类型选择](https://github.com/FFmpeg/FFmpeg/blob/n6.1.1/libavformat/movenc.c#L2997-L3017)和[媒体头写入](https://github.com/FFmpeg/FFmpeg/blob/n6.1.1/libavformat/movenc.c#L3238-L3259)用于区分普通字幕和文本章节。除核对处理器名称外，还要求媒体头与样本描述匹配。修改声音轨的处理器名称无法将它伪装为字幕。
- [字幕描述检查](../../src/formats/video/mp4-text.ts)按[字体表的写入格式](https://github.com/FFmpeg/FFmpeg/blob/n6.1.1/libavcodec/movtextenc.c#L238-L312)检查显示参数、字体记录、可选码率记录和实际边界。检查轨道分类时只读取字节，分类里的 URI 不会被访问。
- [章节轨](https://github.com/FFmpeg/FFmpeg/blob/n6.1.1/libavformat/movenc.c#L6679-L6746)与[引用它的轨道](https://github.com/FFmpeg/FFmpeg/blob/n6.1.1/libavformat/movenc.c#L4611-L4615)可以先后出现。读取全部描述后，逐一确认 `tref/chap` 目标是会保留的章节轨。检查也涵盖将被移除的音视频轨。另按[章节表布局](https://github.com/FFmpeg/FFmpeg/blob/n6.1.1/libavformat/movenc.c#L4387-L4411)读取 `udta/chpl` 的时间和标题边界。
- 文本轨和音视频轨共用样本数、文件范围、时间和数据引用检查。分片中的文本数据也参与相邻轨道起始位置的计算。去掉一条配音后，仍要校正保留轨道的分片偏移和随机访问序号。媒体数据不移动。文件分块读取只需要元数据和媒体块头。

## 待托管检查

[素材生成](../../scripts/generate-mp4-text-fixtures.mjs)在 GitHub 托管机上将两句对白放在两种配音之间。普通文件附带两个章节，分片文件有两组不同尺寸、帧率和颜色的视频。生成命令、输入摘要、独立解出的字幕、章节和媒体包信息保存在 `independent-cutscene-readback/timed-text.json`。

[选轨与独立读回](../../tests/conformance/video-timed-text.test.ts)检查六种音视频组合。内存和文件分块路径应产生相同字节。用 ffprobe 比较保留的每个包的原始位置、大小、时间和摘要，再从选轨文件中独立解出字幕和章节。还检查损坏的字体表、无效引用、加密描述、越界的字幕样本、取消及失败后的源文件。结果在 `cutscene-reports` 的 `cutscene-timed-text.tap` 和 `timed-text/comparison.json`。

[浏览器配音用例](../../tests/browser/video-audio-tracks.spec.ts)从压缩 XP3 打开带章节的影片，通过游戏按钮换配音，检查 440 Hz 和 880 Hz、静音、暂停帧、循环和关闭。[视频切换用例](../../tests/browser/video-stream-selection.spec.ts)在两个视频之间往返，与同一分片文件独立提取的参考画面比较，另查声音、播放位置和资源释放。第 251 批尚未取得执行结论。

## 补收第 241 批

[第 241 批第一次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363)对应 `606696a4b9b99de6d8d6ac6d2d70ff6cfa595fa2`。本次核对 12 份归档的 SHA-256，均与 GitHub 发布值一致。取回时整批仍运行，第 242 至 250 批排队。上次已经归档的 [Node、工具检查和普通浏览器结果](250-route-shifts-and-saves.md)保留。

Chromium 游戏库[执行记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17184272520)计划 209 项，开始和结束均为 209 项，205 通过、4 失败。[四份错误现场](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17184417379)均显示 `UDF: inconsistent directory flag`。同一组的普通 ZIP 4 项、分卷发行包 4 项和大影片重开 1 项通过。追加写入光盘用例仍需核对[第 246 批的制盘改动](246-midi-clocks-and-object-release.md)。

- 对象身份分配 [Asyncify](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17181334913)、[JSPI](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17182131257)各有 60 条结果，失败列表均为空。寄存器池的[地址与未定义行为检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17181434154)和[线程检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17180704164)各通过 8 个场景。
- 窗口尺寸在 [Windows 2022](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17181043590) 与 [Windows 2025](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17180933711) 各收齐 24 项。窗口移动在 [2022](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17182860013) 与 [2025](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17181631648) 各收齐 7 项。退出在 [2022](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17181512412) 与 [2025](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17181981170) 各 7 项无干预，另各 1 项由驱动关闭所属界面后观察到结果。
