# 游戏合集、选项面板与配乐声部

## 从合集中启动指定版本

同一个 ZIP 可能装有体验版和完整版。此前玩家同时填写发行包和程序所在目录时，启动器找到外层 ZIP 后会丢掉目录选择，再次要求选择游戏。例如，填写 `Collection.zip` 和 `Edition B/` 时，启动器现在先查找已导入的 `Edition B/Collection.zip`。如果该文件不存在，就打开根目录 `Collection.zip` 里的 `Edition B/`。若两处都有同名文件，可用 `game://./Collection.zip` 指定根目录的包。托管用例核对实际打开的程序、配置和补丁，随后通过原版 KAG 保存章节，改变进度，从游戏库重新启动并读取先前的书签。[发行包选择](../../src/engine/storage/distribution.ts) · [游戏库验收](../../tests/library-browser/combined-launcher.spec.ts)

## 关闭选项后继续用键盘游玩

隐藏或禁用包含当前焦点的面板时，原版会询问该面板下一步应把焦点交给谁。子控件自己的 Tab 跳转目标可以不同。Web 版现在让正在关闭的面板执行这个回调。托管验收先点击选项，再按 Escape 关闭含有焦点控件的嵌套面板，然后按 Enter 继续剧情。另一游戏窗口的焦点也会被检查。[原版 BlurTree](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerManager.cpp#L579-L597) · [键盘验收](../../tests/browser/layer-panel-focus.spec.ts)

## 让一条 MIDI 声道演奏多个声部

Roland GS 乐谱可以让多个乐器声部接收同一 MIDI 声道。在旧版 Windows 合成器的兼容行为中，GS Reset 开启这种分配，接收声道从 1 开始编号。游戏发来的音符、音量和弯音消息随后都要送达对应声部。播放器现在保存这种分配，让每个声部保留自己的音色、声像和正在发声的音符。KRKR2 乐谱播放器按发送声道记忆音量。声道首次奏音、乐谱重设控制器或游戏调整缓冲区音量时，播放器按当时的接收关系重发音量。[微软合成器的接收声道实现](https://github.com/microsoft/MIDI/blob/4db4520bd0e95ed224bb4458ad810091df783aac/src/in-box/Libs/MidiSynthLib/SynthEngine.cpp) · [原版 MIDI 音量处理](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/MIDIImpl.cpp)

验收用一条声道同时演奏左侧旋律和右侧鼓点，并与直接在两条声道分别写音符的乐谱比较。会话验收逐样本核对立体声输出与循环，浏览器验收通过游戏按钮选曲并录取真实输出。另查定位、音量重发、改换接收声道、分段消息和模块复位。[合成器对照](../../tests/conformance/midi-rhythm.test.ts) · [实际游戏播放](../../tests/browser/midi-rhythm.spec.ts)

## 已取回的托管结果

第 190 批 Chromium 主浏览器第 2 分片共 418 项，406 项通过、12 项失败。其中 58 项 KAG 验收全部通过。四项图层颜色验收画出了章节按钮，点击后没有进入下一阶段。四项 AVI 验收在生成对照影片时中断。四项长 Vorbis 配乐验收在定位或回跳后录到了开头的静音。AVI 制片和 Vorbis 定位已有后续修订，章节按钮仍需结合后续命中记录定位。取回时，第 190 批仍在运行，第 191 至 198 批在排队。[Chromium 分片报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/48195012058/job/147973735427)

第 199 批实现提交 `72ab01c` 的托管验证已登记，初始状态为 `Waiting`，下一批取回结果。[第 199 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48214195783)
