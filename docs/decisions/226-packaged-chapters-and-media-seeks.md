# 第 226 批　分卷章节、过场跳转和配乐

## 第 223 批已取回的报告

[托管运行 50102150338](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338) 的以下报告均对应提交 `023b48889747904ad93abbe4a93446ec78c69a5f`。此前核对的原版对照、游戏专项、转档和 UDF 挂载结果保留在[第 225 批记录](225-disc-reopen-and-cutscene-timing.md)。

| 归档 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/artifacts/17140959374) | 182 | 0 | 0 |
| [Chromium 普通套件 1/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/artifacts/17144405215) | 382 | 11 | 0 |
| [Chromium 普通套件 2/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/artifacts/17141699853) | 382 | 9 | 0 |
| [Chromium 普通套件 3/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/artifacts/17140539306) | 392 | 0 | 0 |
| [Chromium 普通套件 4/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/artifacts/17141062491) | 360 | 22 | 4 |

普通套件合计 1516 项通过，42 项失败，4 项跳过。其中 9 项视频校准在核对文件列表时即失败，未进入解码。制片清单已有 `inherited.mp4`，本批把这部影片也加入[独立校准](../../tests/browser/video-presentation-calibration.spec.ts)，保留整表、文件散列和每部 72 张参考图的检查。Firefox 和 WebKit 的普通套件仍需另取报告。

[Node 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/job/154484444334)已取消。[原始执行记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/artifacts/17142335553)中有 15935 行事件，20 个文件里有 31 条失败用例记录。文件级失败汇总行未重复计入。510 个已出队的测试文件中，只有 `archive-volumes.test.ts` 缺结束记录，最后进入的是 ZIP 内分卷 XP3 从游戏库重开的用例。记录没有最终汇总，不能据此推算全套通过数。本批将逐项事件和可能的写入错误一并加入精简的 `node-reports`，保留完整归档。

## 游戏包、窗口与剧情

压缩 ZIP 中的 XP3 也可以包含压缩的章节。此前两层共用串行队列，章节会等候排在自己后面的 ZIP 读取。现在按来源的嵌套层数分开排队，合并分卷时取来源的最大层数，保留光驱内独立队列。各层共享缓存上限和停止信号。验收在清缓存后同时读取启动脚本和章节，覆盖分卷本体、分卷更新包以及由宿主拖入的压缩成员。重开用例设 15 秒超时，超时会留下单项故障记录。[解压队列](../../src/formats/binary/deflate-ranges.ts) · [分卷重开](../../tests/conformance/archive-volumes.test.ts) · [拖入压缩成员](../../tests/conformance/dropped-storage.test.ts)

窗口隐藏时浏览器会忽略滚动写入，重新显示时再同步两个方向的位置。隐藏滚动条时，布局按实际滚动范围设置占位大小。直角旋转的下划线和删除线按变换后的边界绘制。字形验收用居中画布独立检查是否截掉阴影，另在相同绘制原点逐字节比较完整图像，并记录两处画布因平移产生的差异。[滚动与点击](../../tests/browser/window-geometry.spec.ts) · [字形和阴影](../../tests/browser/font-backend.spec.ts)

原版双击先于第二次按下，验收在松开之前检查事件顺序。对照另覆盖撤销模态后单图层失去焦点、有子图层时焦点绕回根图层的情况。KAG 验收区分首次转场前的空计数与完成后的数值零，通过宏参数传递带接收者的时钟，并读取仍在写入的历史行。其他用例分别检查 ZIPX 存档目录确认、精确指定的注册表路径与换盘时仍在显示的标题画面。[双击](../../tests/browser/mouse-button-choice.spec.ts) · [焦点对照](../../tests/helpers/layer-focus-result.ts) · [转场](../../tests/browser/kag-transition-events.spec.ts) · [历史记录](../../tests/browser/kag-intro-reading-modes.spec.ts)

## 过场和声音

暂停补帧和公开定位现在采用相同的时间精度。带编辑列表的 `colors.mp4` 第 12 帧换算后是 1000.0000000000001 毫秒。此前公开定位能选到它，补帧却在 1000 毫秒处退出。[补帧边界与反例](../../tests/conformance/video-clock-presentation.test.ts)

第 223 批 Chromium 的分片影片在 2.5 秒处完成定位，首次呈现和重试回调均为 2.666667 秒。原始分片的解码起点是 30720，首个同步样本的呈现偏移是 2048，时间单位为 1/12288 秒。现在只在未应用编辑列表、请求正好落在该分片解码起点且同步画面具有唯一呈现时间时识别该额外画面。它仍须提供新时间戳、递增帧计数和正确暂停时钟。其他位置沿用原先的样本区间。各浏览器在边界处可能显示不同画面。验收按独立回调核对整幅颜色和两个图层，另在 1.75 秒和 2.25 秒检查红、绿画面，换配音前后逐像素比较。[轨道时间表](../../src/formats/video/mp4.ts) · [定位](../../src/backends/video/browser/clock-seek.ts) · [过场按钮与配音](../../tests/browser/video-fragment-duration.spec.ts)

四种分片布局均用 ffprobe 独立核对关键帧和音轨。两条 AAC 音轨在 296000 采样点结束，末包起点为 295744，完整解码块长 1024，只有 256 个采样点属于本段。验收区分轨道长度与末包解码长度，保留每包位置和散列比较。打开影片时，超时会报告原有期限错误，已被替换的旧请求即使成功返回也不能更新播放器。[时长与逐包校验](../../tests/conformance/video-fragment-duration.test.ts) · [迟到的打开回复](../../tests/conformance/video-resource-source.test.ts)

流式配乐在首次加载时为立即跳转保留读取位置，平滑循环优先请求首个解码块。直接调用混音器设置小数位置时保留插值相位，普通条件配乐在整数位置恢复四个预解码单元。MIDI 总音量作用于所有声部混合后的左右声道，静音期间仍推进音符。KAG 配乐用原版配置入口选择 Wave，并在真实混音器上确认被替换的声音已经关闭。[流式播放](../../tests/conformance/audio-stream-mixer.test.ts) · [条件循环](../../tests/conformance/wave-loop-resampling.test.ts) · [MIDI 总音量](../../tests/conformance/midi-master-volume.test.ts) · [KAG 配乐](../../tests/browser/kag-bgm-label-order.spec.ts)

本批修订待 GitHub 托管验证。后续继续核对第 224 至 226 批已有报告、KAG 对象释放、UDF 1.50 挂载、Windows 声音差异及浏览器过场播放。未执行、取消和缺报告的项目均保留原状态。
