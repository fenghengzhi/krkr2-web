# 第 421 批　连续拖动和移动中的章节选择

本批输入实现和新增用例待 GitHub 托管验证。触摸是 Web 扩展，下面区分它的行为和 KRKR2 2.32 的鼠标行为。

## 触摸和点击落在同一块画面上

在屏幕横坐标 70 按下，章节 B 在该位置。游戏在 `Window.onTouchDown` 里把画面右移 60 像素后，原处变成了章节 A。此前，图层收到触摸时按新原点计算，兼容鼠标按下时用的却是旧原点。一次触摸可能分别触发 A 的按下和 B 的点击。

- [页面输入](../../src/backends/input/browser.ts)在观察到每次触摸时，记下当时的[绘图原点](../../src/engine/scene/draw-device.ts)，包括缩放、滚动和全屏裁剪。触摸与它产生的鼠标事件共用该原点。画布丢失捕获或第二根手指取消点击时，沿用最后一次有效采样的原点。后续真实移动和松开都有各自的采样。
- [会话](../../src/engine/session.ts)检查并复制传入的原点。嵌入方没有提供原点时，在输入进入会话队列时取值。[原版鼠标](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L320-L381)先用整数坐标通知窗口，再把同一点交给绘图设备。Web 保留鼠标取整规则。窗口触摸回调依然收到客户区的原始坐标和触点大小，图层回调使用采样时的原点、窗口回调后的目标尺寸，并保留小数。
- [输入控制器](../../src/engine/input/controller.ts)在窗口回调前登记本次按下。脚本可以从窗口或图层回调中解除捕获。回调中已被隐藏、禁用或脱离图层树的目标无法再取得捕获。重复使用触点编号时先释放旧图层，重新命中。松手时即使窗口已隐藏、图层消失或脚本抛错，也要清理该次捕获。旧回调退出时不能释放嵌套按下取得的新捕获。

## 连续拖动

第一根手指移动一次，通常依次产生 `touchMove` 和 `move`。旧队列只合并相邻同类事件，脚本稍慢时交错的事件能耗尽 256 个位置，清空队列并取消输入。两根手指交替移动也会出现这个问题。

[独立画布](../../src/backends/input/browser.ts)与[多窗口队列](../../src/backends/input/coordinator.ts)共用[合并规则](../../src/backends/input/pending-motion.ts)。在同一窗口连续等待发送的触摸移动中，每个触点只留最后一次，按最后采样顺序发送。对应的鼠标移动只有在触摸也还在队列里时才一起替换。已经发出的触摸所对应的鼠标移动仍须发送。其他窗口、按键、释放、文件拖放、独立鼠标输入等会中断合并。保留队列上限、即时物理指针观察以及引擎对过期鼠标移动的过滤。

## 新增检查

- [浏览器输入队列](../../tests/conformance/browser-input-coordinator.test.ts)在按下等待期间发送 700 次移动，中间插入一对按键。另查 400 次移动后取消、发送途中的半对事件、双指交替移动、跨窗口、缩放后移交捕获和按下时的点击坐标。
- [坐标与清理](../../tests/conformance/window-mouse-coordinates.test.ts)覆盖小数触点、回调中改缩放、隐藏和禁用目标、主动解除捕获、打断取得捕获的过程、松手回调中断及同编号嵌套按下。[源码和字节码集成](../../tests/integration/input.test.ts)从窗口和图层分别抛出松手异常，检查其他触点继续工作、编号复用后的目标和停止后的引用计数。
- [浏览器选章](../../tests/browser/input.spec.ts)在 Asyncify、JSPI 的源码和字节码模式中，先读取画布截图，再用浏览器触摸两次相同位置。按下回调移动画面，要求每次的触摸、鼠标、点击事件都交给按下时看到的章节。截图采样点应从红色变为绿色，再恢复红色。保留坐标和脚本日志。

## 本次取回的托管结果

以下是两次首次运行的中途快照，均在[第 420 批](420-audio-mixer-startup-and-ensemble-saves.md)记录基础上追加。新增归档均核对了 GitHub 发布的 SHA-256。浏览器逐组核对提交、构建、计划、唯一用例和结束事件。

### [第 383 批 Tests 467](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779)　`c9eb4de3`

89 个作业中 50 个成功、24 个失败、6 个取消、2 个跳过、2 个执行中、5 个排队。新取回三份归档，累计 45 份。[Chromium 普通 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17583022212) 533 项通过、2 项失败，[Firefox 普通 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17583850776) 267 项通过。普通浏览器已收 12/20 组，4231 项通过、37 项失败、7 项跳过。游戏库已收 3/5 组 530/530，离线应用 2/3 组 48/48。WebKit [普通 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/job/157903091323) 和[普通 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/job/157903091291) 均未执行步骤即取消。

[Chromium 详细归档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17583617419)共 51,881,577 字节，分六段取回。Asyncify 和 JSPI 的捕获移交检查都等了 12 秒，期待 `canvas-move`，实际为空。两份跟踪均显示，操作脚本控制台时页面滚动位置由 27 变为 3160，随后变为 3167。下次按下、移动前没有重新测量画布。两份跟踪都没有显示输入队列溢出。

[第 391 批](391-cutscene-audio-edits-and-chapter-scrolling.md)已修改用例，在读完控制台后重新滚到画布并测量三个点。[第 392 批 Chromium 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17577192043)同一文件的六项全部通过，含两次捕获移交和两次原版 Introduction 选章。第 383 批的两次失败保留，本批新增的拖动和选章检查另行验证。

### [第 393 批 Tests 477](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750)　`90249151`

90 个作业中 53 个成功、8 个失败、3 个取消、16 个执行中、10 个排队。新取回三份归档，累计 30 份。

- [集成第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17583132093)补齐 74 个文件，652 项通过。合并前次的[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17582428001)、第 2 组[上半](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17583330122)和[下半](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17581432623)、[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17582746926)，共 296 个不同文件，2411 项通过。完整文件名与[构建计划](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17580158321)逐项一致。[独立文件覆盖作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/job/157945019026)取回时仍在排队。
- [Chromium 普通 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17584147812) 433 项通过、6 项跳过，普通浏览器已收 1/20 组。`wave-smooth.spec.ts` 八项均通过，包括四项 `long L2`。同四项在[第 383 批 Chromium 普通 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17580936754)失败，第 391 批修订了录音时长上限。
- [Chromium 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17581423991) 24/24，与[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17583190439)合计 48/48，已收 2/3 组。[系统 WKWebView 音乐标签切换](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/job/157931450231)和 [WebKit 兼容清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/job/157931450335)均未执行步骤即取消。

[第 420 批 Tests 504](https://github.com/fenghengzhi/krkr2-web/actions/runs/51145541476)取回时仍在排队。
