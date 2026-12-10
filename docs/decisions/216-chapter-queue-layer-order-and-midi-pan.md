# 第 216 批　切章队列、转场层序与配乐声像

## 切章后继续执行已排队的标签

原版 KAG 的 Conductor 先处理队列里的标签，再读取场景正文。它覆写的 `loadScenario()` 会清空队列，原引擎的 `curStorage` 属性则直接进入底层场景读取。游戏用后者切章时，Web 版现会保留已经排队的标签。浏览器验收让玩家从子章节返回，点击继续，在尾声看到由排队标签设置的人物名。另有对照覆盖给属性赋相同文件名以重读章节、赋新文件名以切章，以及显式调用覆写方法。[原版属性实现](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L2583-L2600) · [章节对照](../../tests/helpers/kag-routing.ts) · [浏览器游玩验收](../../tests/browser/kag-rewind.spec.ts)

子章节临时弹出宏参数后，原版仍在解析器内保留调用者的参数字典。`[return]` 会恢复该字典及调用时的深度。Web 版此前会在这一步报栈错误。本次验收覆盖连续游玩和从磁盘书签恢复后再返回，并检查参数值、对象身份和调用栈深度。[原版参数栈](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1223-L1242) · [返回调用者](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1293-L1358) · [书签用例](../../tests/helpers/kag-macro-slots.ts)

## 恢复转场后的遮挡关系

两页使用绝对层号时，无条件对调层号会让一张立绘压住原本可见、可点击的按钮。现按原版顺序将参与转场的图层移出并重新加入父层。同一相对排序父层中的两层交换位置。使用绝对排序时保留各对象原有的层号。跨父层且排序模式不同的图层使用加入新父层时分配的位置。验收核对层序、可见性、子层归属、转场完成事件和重叠区域的命中对象。[原版层序恢复](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L905-L943) · [图层实现](../../src/engine/scene/layers.ts) · [共享验收场景](../../tests/helpers/layer-order.ts)

## 配乐在左右声道之间移动

内置 MIDI 合成器按微软 GM 参考合成器的等功率曲线处理 CC10。声像居中时，左右增益各约为 0.707。乐谱将持续音移向一侧时，两路增益平方和保持为 1。验收用五个声像值比较实际左右声道的采样，也检查切换声道、重置控制器和重播后的输出。这个调整作用在内置设备的声像分配上，原始 MIDI 端口继续接收游戏发送的控制器字节。[微软 CC10 处理](https://github.com/microsoft/MIDI/blob/4db4520bd0e95ed224bb4458ad810091df783aac/src/in-box/Libs/MidiSynthLib/SynthEngine.cpp#L1179) · [设备混音](https://github.com/microsoft/MIDI/blob/4db4520bd0e95ed224bb4458ad810091df783aac/src/in-box/Libs/MidiSynthLib/SynthEngine.cpp#L1689) · [采样和声道验收](../../tests/conformance/midi-controller-reset.test.ts) · [浏览器播放验收](../../tests/browser/midi-controller-reset.spec.ts)

## 托管验证状态

最近的远端提交仍为第 206 批。保存下来的该批 Windows SDK 报告列出 141 项 KAG 对照，138 项匹配，3 项有差异。第 216 批新增的切章和书签用例已经接入同一对照流程。第 207 至 216 批等待推送和托管验证。[第 206 批原版 SDK 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48229951649/job/148406890411)
