# 第 322 批　对话字体的归属与副歌循环位置

本批改动待 GitHub 托管验证。第 277 和 297 批新增结果见下文。

## 同名脚本对象与对话字体

[2.32 的 Layer](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L4903-L4914)在第一次读取字体时创建对象。[构造函数](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L9963-L9983)使用内部保留的字体类。此前 Web 端通过脚本字段 `__id` 查找图层，每次首次访问都按名字解析 `Font`。脚本改写该编号或覆盖同名全局变量，可能使两个文本层共用错误的字体，或使第一次读取失败。

- [图层服务](../../src/engine/scene/layer-objects.ts)在安装绑定时保留本会话的字体类，结束时释放。继续按需创建各层的字体。游戏仍可以通过现有的 `new Font(layer)` 扩展取得独立观察对象。构造缺参及无效图层按消息标识处理。
- [Layer.font](../../src/engine/tvp/layer.ts)和原有 `__fontData` 通过接收对象的原生身份查找状态。正常路径只需一次状态查询。失效回调和关闭中的图层继续走常规路径。[字体属性和方法](../../src/engine/tvp/font.ts)直接访问对应图层的数据，避免同名脚本成员改变读写目标。已有的缓存字体及其生命周期仍归图层所有。
- 对照[原版方法](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L9675-L9812)，[TJS 内核](../../native/tjs2/bridge.cpp)为 `getList`、`doUserSelect`、`mapPrerenderedFont`、`unmapPrerenderedFont` 增加原生入口。先判断接收对象，再检查最低参数个数，分别是 1、4、1、0。即使调用方丢弃返回值，这四项操作也照常执行。六个测量方法保留忽略结果时跳过测量的规则。
- `nativeFontMetrics` 版本为 2。版本 1 只安装六个测量入口，缺少导出时保留脚本路径。未更改文件字体、画布文字的栅格化算法或系统字体选择范围。

[相同的对照脚本](../../tests/helpers/font-methods.ts)进入 [Windows 原版](../../tests/probes/transition-sdk.ts)和 [Web 集成检查](../../tests/integration/font-methods.test.ts)，检查错误顺序、重绑接收对象和两份 TFT 字形的宽度。Web 另以源码、字节码和两种宿主调用路径检查图层身份、同名字段、等待字体选择时的挂起与恢复、对象释放。[浏览器字幕场景](../../tests/browser/font-mapping-height.spec.ts)的字节码版本在首次创建图层前将全局 `Font` 设为空，继续逐像素比较三个阶段，包括销毁并重建左侧字幕。

## 副歌循环点

[第 297 批 Firefox 普通第 2 组日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17414416204)中，JSPI 源码和字节码都在第二次恢复播放后、开始采样前读到了 144000。样片每秒 48000 帧，SLI 在 144000 处跳回 48000，正确副歌区间为 `[48000,144000)`。原断言保留。

[原版播放位置](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L2969-L2988)通过设备播放指针查找当前数据块，再按[片段的左闭右开区间](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/WaveSegmentQueue.cpp#L237-L260)映射到源文件。当一次输出恰好在跳转点结束，原 Web 混音器会等到下一次请求采样才跳转。两次请求之间的暂停或查询就可能读到上一段的末端。

[混音器](../../src/engine/media/mixer.ts)在直接播放的 Wave 到达明确跳转点时推进到目标，沿用原有的连续跳转、循环检测和步数上限。此时不消费目标标签或执行旗标表达式。下一次实际取样仍负责标签与自然结束。流式播放的预检查继续在缺页时回退。经过滤镜和条件解码队列的片段位置由原队列处理。

[精确边界检查](../../tests/conformance/wave-loop-resampling.test.ts)用同一份 WAV 和 SLI，按每块 128 帧播放两轮，每轮 750 块。核对每块源位置、每次首块的双声道采样、暂停静音、恢复及标签次数。另有内存与流式连续跳转、缺页恢复和目标旗标检查。[原版 KAG 浏览器场景](../../tests/browser/kag-bgm-label-order.spec.ts)在位置断言前保存混音器读数。

## 补收的托管证据

以下均为第 1 次尝试的快照。新增五个浏览器分组均核对提交、运行、构建、唯一计划标识、开始和结束事件，未发现重试。上次的数字见[第 321 批](321-explicit-window-pictures.md)。

### [第 277 批 Tests 361](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284)

提交 `7f46492bac2dc46c1490145fe62f86ee9b21e841`。取回时 79 个作业中成功 43、失败 32、跳过 3，WebKit 普通第 2 组仍在运行。

- [WebKit 普通第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284/artifacts/17414307079)通过 234 项，失败 1 项，跳过 1 项。WMV1 未在时限内显示就绪消息。
- [WebKit 普通第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284/artifacts/17414117145)通过 267 项，失败 5 项。Windows Media 检查期望源画面 0，得到 1。四项原版存档迁移在 SDK 书签分支没有等到编号 44 或 46 的回显，收尾时仍显示运行中。
- [WebKit 游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284/artifacts/17413528690)通过 114 项，失败 8 项，涉及四项自选入口和四项光盘启动。
- 累计普通浏览器 19/20 组通过 4950 项，失败 142 项，跳过 6 项。游戏库 5/5 组通过 681 项，失败 24 项。离线应用通过 68/68。
- 按浏览器、套件、文件与完整标题对照[第 295 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532)，以上新增 14 项失败均有同名通过记录。累计 166 项失败中，158 项同名通过，2 项 WebKit JSPI 切页跳过。另 6 项仍失败，分别为 Firefox 原始影片校准、Firefox 切页 4 项及 WebKit 字幕分片影片 1 项。

### [第 297 批 Tests 381](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)

提交 `b9ae43f50c0d96375e9981aa6254ed7836f4a13d`。取回时 86 个作业中成功 53、失败 19、跳过 3，另有 11 个没有最终结论。[WebKit 独立兼容性作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/job/156568381244)的失败步骤为应用与工具类型检查。此前取得的兼容性清单 32/32 仍有效。

| 范围 | 已收 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| 普通 Chromium | 4/4 | 1858 | 0 | 6 |
| 普通 Firefox | 8/8 | 1852 | 11 | 1 |
| 普通浏览器合计 | 12/20 | 3710 | 11 | 7 |
| 游戏库 | 3/5 | 495 | 1 | 0 |
| 离线应用 | 2/3 | 46 | 0 | 0 |

[Firefox 游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17413868934)的 JSPI 低内存源码用例在自动识别后 1791.88 毫秒显示就绪。日志进入 `LAUNCHER READY`，第一次 `combinedPaths()` 查询等待约 5024 毫秒仍无回显，尚未进入存档和恢复步骤。相同入口的另外七项 Firefox 用例与八项 Chromium 用例通过。该提交早于[第 298 批的等待状态记录](298-dialogue-fonts-and-fragment-addresses.md)，无法确定当时的执行阶段。

[Firefox 普通第 2 组完整报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17414411121)和相应精简日志已经分别核对 SHA-256。完整报告的压缩包为 `063d684367f26a7a43af60ee7daf2d34cf36450316e1d4322ac3d95d914152d3`。230 项中通过 227 项。失败的两次音乐场景都已听到第一次恢复后的副歌，接着暂停，再次恢复后在第二次采样前失败。两次使用的声音编号均为 1，未报告页面异常。

| JSPI 观察脚本 | 首次恢复采样前后 | 再次暂停 | 第二次恢复的脚本位置 | 随后的混音器读数 |
| --- | --- | ---: | ---: | ---: |
| 源码 | 62464 → 87808 | 131328 | 142208 | 144000 |
| 字节码 | 61568 → 86912 | 132096 | 142080 | 144000 |

另一项失败为画布文字的 `Raster width`。附件记录冷测量 9 次，重复测量额外调用 0 次。文件字体载入、替换和还原的宽度为 10、18、10。外部字体加入前、加入宽字体、改为窄字体和删除后的宽度分别为 14、18、10、10。字体集版本已从 4 升到 7，卸载后仍读到窄字体的度量。该现象与[第 306 批](306-dialogue-font-removal-and-paused-pictures.md)记录一致，需要从后续运行验证字体卸载处理。本批对脚本字体归属的修改不作为该失败已解决的依据。

取回时第 278 至 283 批和第 298 至[第 321 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50747730023)仍待调度。第 297 批尚缺全部 WebKit 普通、游戏库和离线应用分组。第 322 批沿用完整托管大批次，下次取回实际结果。
