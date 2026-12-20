# 第 307 批　MIDI 音阶调律和曲中定位

本批待 GitHub 托管验证。游戏可以让某个声部的每个 A 音升高半个半音，同时让另一个声部的 A 音降低半个半音。改变音阶后，已经发出的音应保持起音时的调律。游戏从曲中恢复时，还需要还原之前的弯音、颤音和鼓声所处的位置。

## 音阶作用在哪些音符上

[KRKR2 的 MIDIImpl](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/MIDIImpl.cpp)将乐谱里的 F0、F7 和脚本发出的设备消息交给 MIDI 输出设备。实际音色取决于设备。本项目沿用[旧版 Windows GS 兼容行为](https://microsoft.github.io/MIDI/kb/in-box-general-midi-synth/#compatible-mode)，继续使用现有的过程合成音色。

- [设备分发代码](https://github.com/microsoft/MIDI/blob/4db4520bd0e95ed224bb4458ad810091df783aac/src/in-box/Libs/MidiSynthLib/UmpDispatcher.cpp)的 `DispatchSysEx` 在地址 `40 1p 40` 读取从 C 开始的音高偏移。对照[合成器](https://github.com/microsoft/MIDI/blob/4db4520bd0e95ed224bb4458ad810091df783aac/src/in-box/Libs/MidiSynthLib/SynthEngine.cpp)的 `SetScaleTuning`、`ChannelTuningCents`、`ResetAllControllers` 和音符初始化过程，只有 GS Reset 之后才应用这些偏移。GM、GM2 和 XG 重置会退出该模式。
- [消息读取](../../src/engine/media/midi-synth.ts)在结束字节到达后才应用整条指令。分段传输最多暂存 21 个字节，可保留七字节头、十二个偏移、尾部校验字节和一个超长标记。沿用设备端对末尾校验字节的处理，跳过该字节，不做额外校验。较短的有效载荷只覆盖开头几个音。继续独立处理 KRKR2 对特定完整重置指令的 50 毫秒等待和音量重发。
- [音高参数](../../src/engine/media/midi-pitch.ts)按接收声部分别保存十二个音级，每个偏移以 64 为中心，范围为负 64 至正 63 音分。起音时按键号对 12 取余，与精调、旋律声部的粗调相加。重新分配接收声道后，声部仍保留各自的调律。通道控制器重置和同曲停止后重播保留音阶。模块重置清除音阶，打开新乐谱和显式定位根据乐谱重建状态。
- 鼓组接受音阶、精调、弯音和调制轮，忽略粗调。鼓声按各自的播放位置读取一份共享的确定性噪声采样，长 32768 个单精度样本，占 128 KiB。按键号区分起点，以 44.1 kHz 为基准插值并允许回绕。鼓声的音色可能和上批不同。仍未复刻 Windows 乐器采样库、硬件弯音过渡或设备复音数。

## 读档后从曲中播放

旧定位过程累计弯音，但会漏掉调制轮产生的颤音。现在按事件把乐谱分段，根据当时声部的弯音和调制深度累计振荡周期。沿用本项目 5 Hz、最大 30 音分的颤音。对瞬时音高倍率的指数展开保留到六次项，分部积分计算每个区间。长段定位无需逐采样回放。实时输出按声部复用同一采样区间的计算，调制为零时直接使用原时长。

定位还会在达到 128 个发声名额时先清除已经衰减完的鼓声与松键尾音，保留尚未释放的持续音及原顺序。由于实时播放在输出采样边界交付消息，任意设备、非整数采样时刻与外部实时指令的完整波形等价仍需分别核对。

## 本批托管检查

- [声音专项](../../.github/workflows/test.yml)沿用 `game-fade-and-music.tap` 和 `game-wave-labels-jspi.tap`。两种内核各执行源码与字节码的[游戏控制](../../tests/integration/midi-pitch.test.ts)，对照只有普通弯音消息的独立乐谱。[游戏文件](../../tests/helpers/midi-pitch.ts)包含分段 F0/F7 乐谱和直接发送消息的按钮。
- [音阶对照](../../tests/conformance/midi-scale.test.ts)逐个比较两个八度的音符，检查短写、高低边界、退出 GS 模式、消息被中断、多个声部共享输入、鼓组及 200 次鼓点后的持续音。用独立中点积分对照颤音时长，另在 44.1 kHz 和 48 kHz 下比较连续播放与四个位置直接恢复的 1024 个输出样本。所选控制器时刻在两种采样率下均对齐。
- [浏览器录音](../../tests/browser/midi-pitch.spec.ts)保留原有八个音高阶段和 Escape 后的静音检查，新增六段。先将 A 提高 50 音分，发声中改为降低 50 音分，重置控制器后重播，再发送 GM 重置。最后打开分段消息文件并定位到 1.5 秒。各段保留真实 AudioWorklet 输出并比较频谱峰值，允许误差仍为 1 Hz。

## 新收到的历史结果

沿用[上一批](306-dialogue-font-removal-and-paused-pictures.md)的归档口径。[第 294 批 Tests 378](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806)提交 `a55206de`，新增两份日志，都来自首次尝试，与构建和运行号匹配。计划、开始和结束用例的身份一致，没有重试。

- [Firefox 普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17392176132)通过 241/241。Firefox 的普通浏览器八组已收齐。
- [WebKit 普通第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17391608951)通过 225、失败 2。`wave-focus` 的原生标签页源码和字节码都在请求 JSPI 时收到 `JSPI unavailable in the native tab host`，没有完成音量验证。原生标签页 Asyncify 两项和嵌入页面四项均通过。后续核对[第 295 批](295-wave-events-and-tab-activation.md)的系统宿主专项和自动选择记录。
- 普通浏览器累计收到 13/20 组，通过 3905、失败 9、跳过 5。游戏库 3/5 组，已收 488/488。离线应用已收 46/46。仍缺 WebKit 普通第 1 至 7 组、游戏库两组和离线应用。Node 集成取消及先前记录的其他失败保留。
- [原游戏声音专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/job/156395206060)内的 MIDI 叠音步骤成功。普通浏览器中 Chromium 和 Firefox 的 MIDI 用例各 44/44，分别含 4 项旧版音高检查。以上运行早于本批新增用例。[原版声音差异](303-title-shadows-and-fallback-spacing.md)仍保留，Windows 的 17 项设备初始化错误没有被 Wine 结果覆盖。

[第 274 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301)未新增归档，[WebKit 普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/job/156364124770)取回时仍在运行，其他分组累计结果不变。[第 306 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50691042362)提交 `d88a4a14` 尚在排队，第 275 至 283 批和第 295 至 305 批也尚待调度。未执行、取消、没有报告或跳过都不计为通过。
