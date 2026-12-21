# 第 340 批 图层淡入淡出、图像偏移与窗口动作

本批待 GitHub 托管机验证。目标是让脚本顺利完成选章、过场和读档，尤其是淡出以负值结束、窗口动作会嵌套调用另一段脚本的场景。

## 脚本读取的透明度

[原版图层](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L1009-L1019)保存传入的有符号整数。[是否参与绘制准备](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.h#L296-L298)取决于可见且透明度非零。以 255 开始、每次减 64 的脚本会在第四次得到 -1。如果写入时限制到 0，脚本等待 `opacity < 0` 的分支将一直无法进入。

- [图层](../../src/engine/scene/layers.ts)保存有符号 32 位读数，主图层仍只接受 255。[合成](../../src/engine/scene/composer.ts)、[离屏绘制](../../src/engine/scene/completion.ts)和[视频混合](../../src/engine/media/video-mixing.ts)在输出时把普通图层的混合系数限制在 0 至 255。分组用的 Binder 图层在非零时照常传递子图层。复制前判断是否需要绘制准备仍看原始非零值。越界时的像素采用 Web 端的保护处理，尚未证明和 Windows 混合器逐像素相同。
- [浏览器选章用例](../../tests/browser/layer-province.spec.ts)通过真实点击启动定时器，淡出至 -1，保存二进制书签并释放图像。在背景上点击读档，重建主图和点击区域，淡入至 319，再次点击卡片。检查每一步读数、三个阶段的画面像素、窗口和图层的动作顺序及命中的区域编号。用例运行期间，游戏把 `Array` 和 `Dictionary` 两个全局名称改作他用。

## 图像行距与加载失败后的恢复

[原版行距查询](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L2551-L2574)分别检查主图和 Province 平面，[两个属性只读](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L9550-L9604)。Windows 的[位图分配](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/LayerBitmapImpl.cpp#L1384-L1402)将行字节数向上对齐至 16，按自下而上的顺序存储，[行距](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/LayerBitmapImpl.cpp#L1898-L1901)为负。

- `mainImageBufferPitch` 以每像素 4 字节计算，`provinceImageBufferPitch` 以每像素 1 字节计算，各取对应的实际图像宽度。平面缺失返回 0。Web 内部保留紧密排列的字节数组，未开放插件内存指针。[共享图像](../../tests/conformance/shared-layer-images.test.ts)和[内存预算](../../tests/conformance/layer-province-budget.test.ts)用例检查边界宽度、共享引用、加载中的点击区域以及预算拒绝前后的状态。
- [原版图像偏移](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L2166-L2219)在主图缺失时抛错。偏移不变就直接返回。单独修改 `imageLeft` 或 `imageTop` 时只检查相应方向，`setImagePos` 修改时先检查两个方向，全部合法才写入。这样，解码报错前若已换上较小的主图，脚本仍可依次把两轴移回合法范围。
- [损坏 PNG 用例](../../tests/helpers/image-partial-fixtures.ts)从 19 × 24 的图像开始，在读完 5 × 17 的像素后遇到尾部 CRC 错误。两种恢复顺序均检查旧点击区域、裁剪框、显示尺寸和修改标记。[集成用例](../../tests/integration/image-main-partial.test.ts)检查缓存与解码内容，[浏览器用例](../../tests/browser/image-main-partial.spec.ts)检查恢复后的整幅画面。

## 窗口与图层的默认动作

[原版窗口点击](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L881-L892)、[文件拖入](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L1004-L1014)和[图层点击](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L8072-L8090)由同一组[动作宏](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/EventIntf.h#L195-L224)调用。每次生成[新的事件字典](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/EventIntf.cpp#L872-L898)。[子图层列表](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L603-L645)保存原生数组和它的清除方法，顺序发生变化时复用数组。

[虚拟机桥接](../../native/tjs2/bridge.cpp)现在为[窗口](../../src/engine/tvp/window.ts)与[图层](../../src/engine/tvp/layer.ts)创建内部数组和字典。游戏替换同名全局变量时，自己的定义保留。图层列表在第一次交给游戏前保存清除方法。窗口动作取消事先的 `typeof` 查询，以免带副作用的取值函数被执行两次。默认事件转交动作结果，保留原目标、绑定对象和传入文件列表。待释放对象存在时，仍由宿主先处理清理队列。旧内核转交宿主的容器请求由[脚本运行时](../../src/engine/script/runtime.ts)处理。

[TJS 方法调用](../../third_party/tjs2/tjsObject.cpp)让取值结果持有本次调用的方法及接收者，避免方法抛错后泄漏引用，空对象返回调用失败。[集成用例](../../tests/integration/layer-pixel-read.test.ts)让外层窗口点击进入图层回调，内层读取存储脚本，再连续四次让拖入动作抛错。每轮检查八次取值、六个临时接收者的析构、两个空返回值、窗口销毁时的图层失效和停止后的引用数。

[同一组 TJS 脚本](../../tests/helpers/layer-pixels.ts)交给 [Windows 原版](../../tests/probes/transition-sdk.ts)、Web 集成和浏览器执行。`layerPixels` 从 9 项增加到 14 项，新增三项行距、一项透明度和一项替换全局容器名称的场景。后续应逐项比较原版与 Web 的实际结果，包含两个内核、源码及字节码。

## 已取回的历史结果

### 第 331 批

[Tests 415](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933) 对应 `6f2ec897`。本次取回时共有 89 个作业，61 个成功、21 个失败、7 个尚未结束。新增三份有终止记录的报告，提交和运行编号一致，未重试。

| WebKit 分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [普通 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17447126799) | 247 | 0 | 0 |
| [普通 8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17448651327) | 240 | 0 | 2 |
| [离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17446959239) | 22 | 0 | 0 |

两项跳过均为 `wave-focus.spec.ts` 中切换标签页后维持背景音乐音量的 JSPI 用例，分别使用源码和字节码。合并[上次记录](339-paused-video-and-opening-clocks.md)，普通浏览器已收 15/20 组，4654 项中 4603 通过、42 失败、9 跳过。游戏库已收 3/5 组，共 506/506 通过。离线应用三组收齐，共 68/68 通过。仍缺 WebKit 普通 1、2、3、5、6 组和游戏库两组。

第 331 批 [Windows 原版报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17438968176) 中 `transition/comparison.json` 有 227/230 一致，其中旧版 `layerPixels` 为 9/9。这份报告无法验证本批的五个新增场景。

### 第 281 批

[Tests 365](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609) 对应 `97aaa753`。首轮取回 [Firefox 普通 5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17448573803) 和 [普通 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17450126024)，分别通过 182/184 和 224/232。两项存档、四项音轨选择与字幕、四项变帧率影片时钟失败。按浏览器、套件、文件和用例名称对照，第 331 批的这十项均已通过，保留第 281 批的失败结果。[Chromium 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17448145943)和 [Firefox 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17447843420)各通过 23/23。

[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17447060969)在五个文件中报告七个错误。[浏览器运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17448306092)通过 6/6。独立兼容清单中，[Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17447868199)与 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17449035815)均通过 32/32，[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17449127205)只收到 18 项通过记录，余下 14 项缺结果。尚未收齐普通浏览器和游戏库记录。

[第 339 批 Tests 423](https://github.com/fenghengzhi/krkr2-web/actions/runs/50827927507) 取回时仍在等待。第 340 批只提交到 GitHub 托管机，下一次取回结果。未运行、取消、跳过和缺少记录的项目均不计为通过。
