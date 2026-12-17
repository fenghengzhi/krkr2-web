# 第 234 批　对话图层、循环配乐与 Video CD 开场

## 对话框逐字绘制

[第 224 批 Firefox 第一组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17156789014)的原版 KAG 教程里，两个后端均完成历史翻页。第一条路线已通过菜单保存、重开并读档，分别走到第 2 页和第 3 页后达到 180 秒上限。第二条路线的 Asyncify 在等待第一段时仍在逐字输出，最后一次观察为 `*about_kag` 第 158 行第 28 列。JSPI 答完计算题，已在 `*about_kag_9` 翻页，整条路线达到 360 秒上限。WebKit 两个后端完成了第二条路线，分别耗时 5.4 和 5.6 分钟。这些结果没有单独测出渲染或脚本所耗时间。

教程的 `MessageLayer` 逐字调用行图层的 `drawText`，定稿时再把整行合入消息图层。原来的 WebGL 路径在位图版本改变时总是上传整张纹理。

- [位图](../../src/engine/graphics/bitmap.ts)记录上次交给渲染器的版本，把其后发生的绘字、填色、像素修改和贴图写入合为一个矩形。矩形使用图像内坐标，保留绘制裁剪，独立于窗口缩放、图层偏移和屏幕可见区域。共享图像在写入时继续分离。
- [场景合成](../../src/engine/scene/composer.ts)只为直接显示的原始位图提供更新范围。每帧仍有完整图像。[WebGL 渲染器](../../src/backends/render/webgl2/renderer.ts)仅在显卡持有相同尺寸、相同起始版本的纹理时按原图行宽上传矩形，随后还原行宽。整图替换、可变缓冲区外借、版本不符、资源重建和合成结果沿用完整上传。窗口仍重画全部可见层。
- [位图验收](../../tests/conformance/texture-update.test.ts)重建完整 RGBA 并与原图逐字节比较，检查共享、裁剪、跳过一帧和调整尺寸。[浏览器验收](../../tests/browser/texture-update.spec.ts)用实际鼠标点击，在 193 × 83 图像右下方修改 12 × 8 个像素，再写入对话。检查上传范围和源偏移量，并将文字画面与整图重画、显卡上下文恢复后的画面逐字节比较。
- [游戏观察助手](../../tests/helpers/kag-game-controls.ts)在触发控制台前订阅本次有编号的回复，避免每次查询都等一次页面轮询。仍检查实际显示的结果，保留首次和后续读取时限、原版剧本、逐字速度、点击、键盘和整条路线时限。

## 让短曲从最后一个样本接回开头

[WebKit 第一组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17155304903)中，Microsoft ADPCM 立体声第二轨长 44137 个采样帧。三次失败均是比较 880 Hz 振幅。每份录音为 48 kHz、12000 帧，两声道均从第 0 帧到第 11999 帧有信号。录音前后两次查询的曲目位置分别为 33243 到 3571、31399 到 550、32340 到 668。查询之间跨过了循环点。旧记录的查询时刻与录音起止点并不完全相同。

1. [混音器](../../src/engine/media/mixer.ts)原先在虚拟光盘曲目的最后一个整数采样点后重复尾样本。整曲循环现在把下一个采样点取自本曲开头。流式播放若缺曲首页，当前输出位置和标签不提前推进。关闭循环时保留原有尾样本。该边界只影响跨界插值的样本，不能独自解释整个频谱差异。
2. 该曲目比整秒多 37 帧。跨循环时正弦波的相位发生变化，用曲中固定的四分之一秒作为参考会改变振幅比较。[工作线程](../../src/backends/audio/web/mixer.worklet.ts)对 `inspect` 另报下一输出帧和对应的原始采样位置。游戏脚本仍获得原来的整数位置。
3. [浏览器验收](../../tests/browser/cdda-ima.spec.ts)按录音前的读数和实际设备帧号，从独立 FFmpeg 解码结果中取出相同片段，跨循环时从所选曲目起点接续。逐声道检查每个样本，最大绝对误差须小于 0.000001。保留 440、550、880 Hz 的 0.006 误差上限。非跨界片段还与曲中固定窗口比较。录音结束后另查时钟推进，不能通过搜索最佳匹配位置来对齐波形。
4. [混音验收](../../tests/conformance/cdda-loop.test.ts)覆盖 32、44.1、48、96 kHz 输出、常驻与流式音频、短尾页、缺页后恢复和循环开关。[时钟验收](../../tests/conformance/worklet-stats.test.ts)分别检查设备输出帧、暂停期间的播放位置和未取整位置。

## 恢复光盘影片的第一张画面

[WebKit 第四组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17159381378)中，4 个 DAT 文件和 2 个 CUE 加 BIN 场景在首次定位等待画面时超时。其中一份记录在 10.911111 毫秒收到首张画面，私下定位到 50.911111 毫秒后收到第二张。回到开头时已经收到 `seeked`，上一次画面通知仍停在第二张。

[开场恢复](../../src/backends/video/browser/first-frame-recovery.ts)沿用[第 227 批](227-returned-registers-and-cutscene-audio.md)的做法，将内部定位也用于返回首张画面的步骤。仅当视频晚于原始时钟开始、起点落在两个整数微秒之间、解码器停在后续画面时，才选择首个样本内可定位的位置。仍须收到该画面的真实提交，再恢复原始时钟。公开跳转和换轨目标不变。缺少通知仍会超时。[Video CD 场景](../../tests/browser/video-cd.spec.ts)额外保存真实定位和回调，检查开场画面提交与停止后的请求清理，继续核对编号图像、完整图层和音调。

## 第 224 批终态

[运行 50106604812](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812)第一次尝试，提交 `7eb61a4a9e46e09ba742d8d2f22012b2abdcf2bf`。[应用和兼容性汇总失败](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/job/154634690894)，总时长 3 小时 18 分 59 秒。本次补收第一和第四组，两份 ZIP 的 SHA-256、提交、运行、构建与分组均已核对。前三次回收的记录见[第 231 批](231-split-saves-and-mixed-disc-audio.md)、[第 232 批](232-launcher-messages-and-archive-paths.md)和[第 233 批](233-playing-seeks-and-movie-layers.md)。

| WebKit 普通套件 | 通过 | 失败 | 跳过 | 未报告 | 作业 |
| --- | ---: | ---: | ---: | ---: | --- |
| [1/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17155304903) | 360 | 14 | 1 | 18 | [75 分钟超时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/job/154564592510) |
| [2/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17157416639) | 258 | 39 | 0 | 98 | [75 分钟超时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/job/154564592420) |
| 3/4 | — | — | — | — | [未取得托管机，未执行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/job/154564592309) |
| [4/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17159381378) | 242 | 64 | 0 | 80 | [75 分钟超时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/job/154564592247) |
| 有报告的三组 | 860 | 117 | 1 | 196 | 全部超时取消 |

第一组还涉及 1 项媒体启动、3 项游戏库客户端停止、1 项旋转字形、4 项 KAG 配乐和 2 项自动阅读。第四组共有 53 项视频、9 项 Wave 和 2 项窗口几何失败。隐藏滚动条时读到的纵向偏移仍为 80。部分影片和游戏库用例在建立会话或取得临时目录时已经失败，需与解码后的画面问题分别追踪。未计入第三组或两份游戏库的缺口。

第 234 批仍待 GitHub 托管执行。首个 `game-textures-and-cd-loops.tap` 步骤在长时间的游戏导入验收之前独立运行。浏览器精简归档增加 [browser-events.jsonl](../../tests/helpers/hosted-browser-reporter.ts)，分组开始时记下选择的用例，随后逐次记录开始和实际结束状态。按运行、尝试、分组、用例和重试序号对照。没有结束事件、明确中断或只有报告器结束记录的项目都不能算通过。
