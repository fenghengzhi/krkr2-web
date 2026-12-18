# 第 246 批　配乐节拍、菜单释放和光盘剧情

## 补收的失败

[第 240 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359)第一次执行对应 `ee0565a7458a04174df19df340ce99510131fced`。本次取回另外 23 份归档，SHA-256 均与 GitHub 发布值一致。取回时整批仍在执行。第 241 至 245 批当时在排队。以下记录只覆盖已经发布的报告。

[Node 主报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177003264)共 5000 项，4973 通过、23 失败、4 跳过。四项跳过是另行运行的 UDF 制盘检查，实际两项完成、两项失败，见[第 245 批](245-standalone-video-cd.md)。同归档五份 JSPI 专项合计 60 项通过。[游戏专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17176658027)的 28 份 TAP 共 1471 通过、15 失败。两套计数有重叠。

| 主报告失败 | 数量 | 当时的结果与本批处理 |
| --- | ---: | --- |
| 混合光盘音频、旧影片转换 | 3 | 两个测试文件缺少 `mixedCddaGame` 导出。`legacy-media.test.ts` 的文件级退出码是 1。导出和解码器退出分别在[第 242 批](242-disc-speakers-and-decimal-limits.md)和[第 245 批](245-standalone-video-cd.md)修订，待验。 |
| MIDI 主音量与 PCM 增益 | 4 | 一项逐样本比较、两项游戏会话、一项 Wave 与其他声部隔离。调整乐谱和混音器时钟，修复无合成器的音量控制。 |
| 菜单父子关系、终结器重新持有对象 | 6 | 两项菜单、四项对象复活。增加返回时和回收时的分段观察及原版对照。 |
| 绘图设备和字体 | 5 | 四项按旧图层输出方式验收，另有一项普通 FreeType 字号 257 没报错。检查完整投影及实画边界，限制放大采样。 |
| 光盘启动和补丁 | 5 | 三项遇到目录标志不一致，两项读到低优先级剧情。修正制盘和脚本输入，保留原有读取要求。 |

### 各浏览器及原生专项

- 补收普通浏览器 Chromium [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177781104)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17175468878)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177950545)，Firefox [3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177771109)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177112903)，WebKit [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17175449948)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17178365268)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177182437)、[6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17176737906)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177414487)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17176079825)。这 11 组和上次的 9 组均在收集阶段报告同一导出错误。20 组执行零项。
- 独立离线验收 [Chromium 23 项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177626606)、[Firefox 23 项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17175884597)、[WebKit 22 项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17178636139)通过。[原生焦点与活动窗口](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177423911)通过 25 项。[直接运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177591646)三种浏览器各两种执行后端都报 `child must not retain parent`，6 组失败。
- 对象身份分配 [Asyncify](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177167255) 和 [JSPI](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17176407128) 各 60 条、失败列表为空。[地址与未定义行为检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177005978)及[线程检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17176807415)各 8 个原生寄存器池场景通过。[Windows 注册表](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177251593)三条匹配且已清理。

## 配乐的两个时钟

第 240 批的主音量对照在恢复声音时仍输出了一个零样本，预期约为 0.002409。按乐谱从前一条消息累加秒数时，三个 100 毫秒相加会略大于 0.3 秒。44.1 kHz 时第 13230 帧比较事件时间，音量恢复因此可能推迟一帧。两份游戏集成报告只写出了外层异常。本批会保留具体设备、声道和首个差异位置。

- [SMF 读取](../../src/formats/audio/midi.ts)使用整数累计节拍。PPQ 格式每秒有 `division × 1000000` 个单位，每拍的微秒数决定一小格所占单位。SMPTE 保留已有的帧率约定。重置设备的 50 毫秒等待和乐谱共用一个整数时间基准，原始事件时间与最早物理输出时刻仍分开。只对尾部不足一个采样点的部分向上取整。最长 24 小时。
- [混音器](../../src/engine/media/mixer.ts)在普通 MIDI 乐谱中用源帧位置乘设备采样率表示进度。每个输出样本只累加播放频率。变速保留相位，定位重建，越过曲尾先处理末拍消息，循环时保留超出的分数。原有带标签和跳转的资源继续逐个经过边界。
- 底层同步 `midiOut` 的延时队列原先在全部乐谱声部渲染后才处理。现在以设备输出帧的二十分之一为单位，到达延时边界时先递送消息再继续混音。原始消息也带上各自的[合成器时间](../../src/engine/media/midi-synth.ts)。公开 TJS 的 `midiOut` 仍由[宿主计时器](../../src/engine/media/midi-output.ts)等待。PCM 形式的 MIDI 声部使用音量、第二音量和声像。实时合成的乐谱仍由 CC7 控制缓冲音量，避免重复衰减。
- [逐样本验收](../../tests/conformance/midi-master-volume.test.ts)比较 11025、44100、48000 和 96000 Hz 下的事件、分块、静音及恢复，检查跨分轨变速、连续重置、暂停、跳转、短循环和最后一拍。[PCM 验收](../../tests/conformance/wave-gain.test.ts)在 Wave 已静音时核对另两类声部的音量与淡出。[游戏会话](../../tests/integration/midi-master-volume.test.ts)另用 TJS 在 44.1 kHz 输出上保存第 8820 个源帧，退出后换 48 kHz 输出读档，检查前 4800 个样本静音以及随后恢复的声音。实际设备的音色和系统延迟仍须另行比较。

## 函数返回后的对象

[原版编译器](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/tjs2/tjsInterCodeGen.cpp#L2511-L2560)关闭了自动清空局部变量和临时寄存器的代码生成。[函数返回](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/tjs2/tjsInterCodeExec.cpp#L887-L906)清除栈上代理后归还寄存器，[池中其余值](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/tjs2/tjsInterCodeExec.cpp#L631-L713)可以保留到覆盖或整理。原版[菜单登记与失效](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/MenuItemIntf.cpp#L70-L138)由父项持有子项，父项失效时让子项失效。上次断言在函数刚返回时就要求子项失效，未区分寄存器仍持有父项和子菜单持有父项。

[同一份脚本](../../tests/helpers/returned-objects.ts)分别观察普通对象和菜单。取样后，走两条独立路径，一条调用有 16 个形参的函数复用原位置，另一条执行 `System.doCompact(clIdle)`，最后再次整理并检查次数。复活对照仍要求第一次终结抛出的异常被脚本接到、对象由新引用保活、显式失效再次终结，最后所有句柄释放。新增的[原版进程](../../tests/probes/returned-objects-sdk.ts)独立于 KAG 项目，按步骤写入原始日志。Web 源码和字节码都与原版逐值对照。新取样时点的预期属于待验证假设。此次没有更改第 227 批的虚拟机寄存器回收策略。

## 画面和光盘

- [绘图设备对照](../../tests/conformance/draw-device-geometry.test.ts)分别读取合成前的 101 × 103 原图和 51 × 52 的目标矩形，保留子图层、光标、输入法位置、裁切和更换主图层检查。[实际拖动](../../tests/browser/window-mouse-manager.spec.ts)在按下前读回边界内外和鼠标命中点的像素。[FreeType](../../src/backends/text/freetype/face.ts)和浏览器文字后端共用[高度限制](../../src/engine/graphics/font.ts)。仅标明内部四倍或八倍采样的单个黑白字形可以超过普通 256 像素上限。
- [追加章节镜像](../../tests/helpers/udf-revisions.ts)把 `Release` 的文件标识符改为目录。另构造校验值正确但目录位错误的记录，[仍要求拒绝](../../tests/conformance/udf-revisions.test.ts)。生产读取器继续检查目录位。
- [启动补丁验收](../../tests/integration/boot-disc-patches.test.ts)此前在一次 `session.evaluate` 内用分号连接两次 `addAutoPath`。求值模式会在第一条表达式前[插入 return](../../third_party/tjs2/tjsLex.cpp#L1597-L1602)。改为独立调用，先查低优先级路线，再查更新包、移除更新、重新注册和换盘恢复。仍检查两个盘符、压缩分卷、禁止写入和冷启动后的存档。

本批待 GitHub 托管验证。下次优先复核旧失败的用例名、返回时点、跨输出频率的整段音频、实际像素和重开存档。未执行、取消或缺少报告的项目均不计为通过。
