# 第 410 批　MIDI 轻重音与声部满载时的旋律

本批实现和新增检查待 GitHub 托管验证。下文的执行数字只适用于注明的历史提交。

## 轻奏为什么偏响

[原版 MIDIImpl](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/MIDIImpl.cpp#L447-L513)会重算通道音量 CC7，音符的力度仍交给 MIDI 输出设备。原版没有固定音源。Web 端沿用[第 209 批](209-lzma-games-save-imports-and-midi.md)选用的微软合成器控制规则。

过去 Web 音源把力度直接除以 127。以同一乐器的同一个键为例，力度 64 的振幅会达到满力度的约一半。微软的[消息处理](https://github.com/microsoft/MIDI/blob/4db4520bd0e95ed224bb4458ad810091df783aac/src/in-box/Libs/MidiSynthLib/UmpDispatcher.cpp#L1242-L1251)先按 [MIDI 规范的 7 位到 16 位扩展规则](https://amei.or.jp/midistandardcommittee/MIDI2.0/MIDI2.0-DOCS/M2-104-UM_v1-1-1_UMP_and_MIDI_2-0_Protocol_Specification.pdf#page=96)保留中点。[音符起音](https://github.com/microsoft/MIDI/blob/4db4520bd0e95ed224bb4458ad810091df783aac/src/in-box/Libs/MidiSynthLib/SynthEngine.cpp#L725-L730)再应用 [DLS 衰减曲线](https://github.com/microsoft/MIDI/blob/4db4520bd0e95ed224bb4458ad810091df783aac/src/in-box/Inc/MidiSynth/DlsUnits.h#L73-L87)。因此力度 64 的振幅约为满力度的四分之一。

| 力度 | 扩展值 | 相对满力度的振幅 |
| ---: | ---: | ---: |
| 32 | 16384 | 约 6.25% |
| 64 | 32768 | 约 25% |
| 100 | 51492 | 约 61.7% |
| 127 | 65535 | 100% |

[力度换算](../../src/engine/media/midi-volume.ts)在每个音符开始时执行一次，适用于乐谱和脚本直接发送的 `midiOut`。力度为零的 Note On 继续松键。原版低层接口可传入最高位为 1 的数据字节，保留原始消息，Web 音源将超出 127 的力度限制在满力度。音量、表情、主音量、声像与演奏力度分别生效。

## 在声部占满时保留主旋律

过去第 129 个音符总会删除最早发声的音符，低优先级的伴奏可能切掉正在持续的旋律。[Web 合成器](../../src/engine/media/midi-synth.ts)现在先清理已经衰减到阈值的声音，再沿用微软兼容模式的[声道顺序和替换规则](https://github.com/microsoft/MIDI/blob/4db4520bd0e95ed224bb4458ad810091df783aac/src/in-box/Libs/MidiSynthLib/SynthEngine.cpp#L483-L636)。

1. 通道 10 的优先级最高，其次是 1 至 9，再到 11 至 16。GS 改变接收声道后，以实际发声的乐器声部判定。若现有音符的优先级全部更高，本次新音不发声。
2. 按优先级从低到高检查同级或更低的声部，每个声部按起音顺序检查。松键后进入衰减的音可以替换持续音，多个衰减音之间选择左右增益之和较小的一个。后面遇到更早起音的持续音时，按参考实现更新候选。延音踏板仍踩住的音算持续音。
3. 在消息对应的乐曲时间计算音量包络、力度和声道增益。这样即使从存档直接跳过前一段，也能在同一时刻判断让出哪个位置。两组固定长度的索引仅在满载时重建，保留同一时刻的消息次序。

Web 端保留原有的每台合成器 128 音上限和程序生成音色。微软[兼容配置](https://github.com/microsoft/MIDI/blob/4db4520bd0e95ed224bb4458ad810091df783aac/src/in-box/Inc/MidiSynth/SynthConfig.h#L142-L157)使用 32 个常规声部和 8 个临时位置。本批没有模拟该配置的额外缓冲、音色采样或设备内部重采样。

## 托管验证设计

- [音源检查](../../tests/conformance/midi-concert.test.ts)逐一核对全部非零力度和控制器变化，比较旋律与打击乐的双声道样本。覆盖声道间竞争、同声道替换、GS 路由、延音踏板、相同响度、不同起音顺序，以及落在两个采样之间的控制器变化。
- [演奏场景](../../tests/helpers/midi-concert.ts)先让主旋律和 127 个静音伴奏音占满声部，在第 37 毫秒同时加入两个不同优先级的声部，随后关闭静音伴奏。将结果与只有两条应保留旋律的独立乐谱比较。
- [运行时检查](../../tests/integration/midi-concert.test.ts)覆盖源码、字节码、Asyncify、JSPI。在 44.1 和 48 kHz 之间双向更换输出设备，检查第 17640 个源采样的书签、双声道逐样本值、直接按键与释放。
- [浏览器检查](../../tests/browser/midi-concert.spec.ts)从压缩 XP3 启动，用鼠标加奏、保存和恢复。录制实际 AudioWorklet 输出，独立测量 220、440、880 Hz 三个频率的左右振幅。重新打开后检查书签字节、继续播放的两条旋律、已松开的琴键和 Worker 释放。

## 取回的历史结果

### [第 379 批 Tests 463](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046)　`9132a4e1`　最终失败

90 个作业中 62 个成功、19 个失败、9 个取消。补收 [WebKit 普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17565945225)，计划与结束均为 267 项，266 项通过，1 项失败。[跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17564711879)中 Asyncify 字节码打开 `legacy-wmv1.wmv` 后超时。媒体与回调登记均无丢失记录。

| 页面时间（毫秒） | 观察 |
| ---: | --- |
| 9597 至 9598 | 媒体时钟约 110 至 111 毫秒，画面时间 43 毫秒，提交计数 1 |
| 9672 | 123 毫秒处画面计数 3 |
| 9673、10679 | 分别请求 43 毫秒和 63 毫秒 |
| 11693 至 11714 | 再去 123 毫秒时收到 43 毫秒的画面，计数 4，然后收到 123 毫秒的画面，计数 5 |
| 11714 之后 | 回到 43 毫秒，未收到新的画面提交，开片失败 |

[第 392 批](392-classic-avi-and-opening-recovery.md)已针对这类回退增加检查。第 379 批继续保留失败，退出时的页面状态也为运行失败。

普通浏览器最终收到 15/20 组，4977 项通过、49 项失败、4 项超时、10 项跳过。游戏库 3/5 组 530/530，离线应用 2/3 组 48/48。WebKit 普通第 2、4、5、6、7 组、游戏库两组、离线应用和系统 WKWebView 均无执行步骤。

### [第 380 批 Tests 464](https://github.com/fenghengzhi/krkr2-web/actions/runs/50972453241)　`269c7962`

取回时已登记 32 个作业，28 个成功、2 个失败、2 个执行中，尚无普通浏览器报告。已核对本批所取六份归档的 SHA-256。

- [工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50972453241/artifacts/17565711178)在 `menu-lifetime-coverage.ts` 第 11、13 行的英文撇号处解析失败。[第 389 批](389-retained-chapter-panels-and-fragment-headers.md)已修订字符串。
- [原版 Windows 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50972453241/artifacts/17566131077)中 KAG 245/245，字典 4 项记录齐全。MIDI 8/8 涵盖文件打开和格式错误。返回对象 20/21，转场与脚本 295/297。菜单构造和两组影片参数出现 `EAccessViolation`。声音 66/83，另 17 项均报告 DirectSound 初始化失败。
- [注册表](https://github.com/fenghengzhi/krkr2-web/actions/runs/50972453241/artifacts/17564377517)观察相符并完成清理，[播放器配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50972453241/artifacts/17564876718) 12/12，[WAVE 声道](https://github.com/fenghengzhi/krkr2-web/actions/runs/50972453241/artifacts/17565656373) 16/16。[UDF 2.50 光盘](https://github.com/fenghengzhi/krkr2-web/actions/runs/50972453241/artifacts/17564057980)制盘成功，7-Zip 文件树有 18 项。

### [第 391 批 Tests 475](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769)　`dfce8c39`

取回时 89 个作业中 63 个成功、13 个失败、4 个取消、6 个执行中、3 个排队。WebKit 普通第 3、6 组、游戏库第 2 组和离线应用取消，均无执行步骤。普通浏览器、游戏库和离线应用的已收分组数与[第 409 批记录](409-delayed-voice-opening-and-cutscene-bookmarks.md)相同。第 381 至 387 批和第 392 至 [409 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51103225948)取回时仍待执行。未将缺报或取消计为通过。
