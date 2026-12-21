# 第 329 批　声音对象、换曲回调与波形读取

先完成插件以外的 KRKR2 游戏运行路径。本批处理背景音乐、语音和预览音轨同时存在时的控制与回调，以及游戏绘制电平表时读取的样本。新增代码和用例均待 GitHub 托管机验证。

## 声音对象与事件

[原版基类](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/SoundBufferBaseIntf.cpp#L31-L54)要求构造参数是对象闭包，允许显式 `null`。[Wave](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/WaveIntf.cpp#L1027-L1166)、[MIDI](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/MIDIIntf.cpp#L66-L164) 和 [CDDA](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/CDDAIntf.cpp#L66-L164) 分别检查实际接收对象的原生实例。旧脚本包装的编号、动作和滤镜字段可能与游戏派生类同名，借给另一个对象的方法也可能使用错误的音轨。

- [TJS 原生声音类](../../native/tjs2/sound-buffers.inc)保存各自的动作、编号、标志对象、标签字典和滤镜数组。`incontextof` 绑定到同类的另一个对象时，方法操作新对象。跨类型调用先报告接收对象错误。`totalTime` 的[原版空写入](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/WaveIntf.cpp#L1244-L1266)只检查接收对象。保留 Web 播放器已有的 MIDI 与导入音轨定位等扩展。
- [Wave 首次分配](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L1871-L1887)读取声音选项，在检查动作之前完成。[播放器](../../src/player/create-session.ts)和[运行时](../../src/backends/script/tjs-wasm/runtime.ts)要求新内核具备 `nativeSoundBuffers` 版本 1。内置 `PhaseVocoder` 和 `midiOut` 随对应原生类注册。
- [动作事件](../../native/tjs2/action-events.inc)与计时器共用[原版事件字典规则](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/EventIntf.h#L195-L224)。带动作的状态与标签回调检查参数数量，字典传递 `type`、`target` 和相应的 `status` 或 `name`。动作返回值与异常保留。同步通知逐次检查事件开关，回调可以使对象失效，也可以打开并播放下一首。
- [换曲与关闭](../../src/engine/media/sounds.ts)仍按各自的介质准备顺序处理。Wave 重新打开时清除旧标签和卸载回调期间取得的标签，保留脚本持有的滤镜数组。显式失效撤销排队事件，实际后端关闭仍在会话检查点等待。弱观察与 VM 停止时的引用释放继续负责清理。
- [标志属性](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/WaveIntf.cpp#L1690-L1728)在没有循环管理器时忽略写入。有音源时先用 TJS 转成有符号 32 位整数，再按[管理器](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/WaveLoopManager.cpp#L200-L206)的规则限制到 0 至 9999。这样大整数低位、实数截断和无效值的异常都能影响正确的分支。

## 波形读取范围

[原版方法](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L3347-L3407)的第一个参数是原生插件提供的进程地址。Web 版不会向脚本给出的数字地址写入数据，数字目标返回 0。插件接口与进程地址兼容仍在范围之外。脚本可使用以下 Web 扩展读取自己播放的 Wave 音轨。

```tjs
var points=[];
music.useVisBuffer=true;
var frames=music.getVisBuffer(points,128,1,0);
```

- 返回实际读取的帧数。第四个参数是向前偏移的源采样帧数，默认 0。数组从索引 0 开始写入有符号 16 位交错样本，保留未覆盖的后缀。支持单声道或当前输出布局。关闭读取、停播、暂停、负偏移、布局不匹配或当前没有可读样本时返回 0。`freeDirectSound` 停止各条 Wave 后清除读取开关。
- 参照[原版二级缓冲](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L3204-L3318)，[混音器](../../src/engine/media/wave-visualization.ts)在音量、声像与设备重采样之前取样。固定路线沿硬跳转读现有 PCM，[流式音源](../../src/engine/media/stream-pcm.ts)缺页时返回可用前缀。条件路线、平滑跳转和滤镜读取[已排队的样本](../../src/engine/media/audio-filter-chain.ts)。读取不推进播放，不派发标签，不改标志，也不提交新读页。
- 一次调用最多写 16384 个样本，帧数还受 L1 容量和工作声道数限制。偏移按 L1 容量回绕。队列不足时可能短读。这里没有复刻任意时刻 DirectSound 旧环形缓冲里的残留内容，也不保证音频线程与物理设备读指针处于同一相位。

## 托管验证安排

1. [共用脚本](../../tests/helpers/sound-receivers.ts)新增五项对照，交给 [Windows 与 Wine 原版播放器](../../tests/probes/sli-sdk.ts)、两套 Web 内核和浏览器。原版波形观察只用尚未打开音源的对象，核对开关、参数数量和空读。
2. [源码与字节码集成](../../tests/integration/sound-receivers.test.ts)在 Asyncify 与 JSPI 上运行。两条音轨故意重用旧包装字段，重新绑定播放方法，停止回调内换曲。检查真实输出、交错样本、标签失效、滤镜复用和资源释放。
3. [混音器检查](../../tests/conformance/wave-visualization.test.ts)覆盖静音、暂停、偏移、声道、硬跳转、已选分支、末尾、缺页和上限。[浏览器检查](../../tests/browser/sound-open.spec.ts)在淡出降到零后，从 AudioWorklet 经 Worker 读取已知波形，并复查输出仍然静音。
4. [Wine 环境准备](../../.github/workflows/test.yml)保留 `setup.log`，软件包索引刷新及安装最多尝试三轮。用尽重试仍使作业失败。保留原有播放器启动、事件逐项对照和三种 Wave 配置的验收条件。

## 本次取回的历史证据

### 第 278 批

[Tests 362](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573) 对应 `5698db68d5e3db05f6210f0c1b10434ad3fa24e6`，最终失败。80 个作业成功 42、失败 34、取消 1、跳过 3。补收的两份日志均已核对运行、提交、构建与逐项记录，没有重试。

- [WebKit 普通第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17426510207)通过 202/211。影片图控制、宿主生命周期、打开、流选择和常规播放分别失败 1、3、1、3、1 项。
- [WebKit 游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17426207562)通过 114/122。自定义入口的 PKZIP 路径失败 4 项，追加章节的 CloneCD 和 Nero ZIP CD Extra 路径各失败 2 项。
- 普通浏览器收齐 20 份日志，19 份完整。计划 5322 项，通过 5146、失败 166、跳过 6。[第 3 组取消](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17422164061)留下 4 项旧影片检查没有结论。游戏库收齐 5 组，通过 681/705。离线应用通过 68/68。
- 将 190 项失败按浏览器、套件、文件和用例名与[第 297 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)核对，182 项同名通过，包括本次补收的 17 项。Firefox 继承影片地址的时钟校准、4 项切页音量与 WebKit 旋转文字装饰仍失败，2 项 WebKit JSPI 切页音量跳过。后续同名通过不改变第 278 批结论。

### 第 306 至 309 批

四批均最终失败。第 306 批的[Windows 2025 光标作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50691042362/job/156678484400)成功，[汇总](https://github.com/fenghengzhi/krkr2-web/actions/runs/50691042362/job/156681904680)失败。其余附件见[第 328 批记录](328-native-timers-and-trigger-actions.md)。

| 批次及运行 | 提交 | 成功 / 失败 / 跳过的作业数 | 构建与工具 |
| --- | --- | --- | --- |
| [306 · Tests 390](https://github.com/fenghengzhi/krkr2-web/actions/runs/50691042362) | `d88a4a14d143d8732cc912790d20258ecb9ef3f2` | 31 / 5 / 18 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50691042362/artifacts/17425229698) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50691042362/artifacts/17425077771) |
| [307 · Tests 391](https://github.com/fenghengzhi/krkr2-web/actions/runs/50692483092) | `551274cb90b576da5f3915fc20fb6f4d48f79260` | 30 / 4 / 19 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50692483092/artifacts/17425074632) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50692483092/artifacts/17424824485) |
| [308 · Tests 392](https://github.com/fenghengzhi/krkr2-web/actions/runs/50694555538) | `e9b0c65cc548afef62b041f2e9722341df384b83` | 30 / 6 / 18 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50694555538/artifacts/17426816285) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50694555538/artifacts/17426069088) |
| [309 · Tests 393](https://github.com/fenghengzhi/krkr2-web/actions/runs/50696539284) | `84903a7bf4c3bbc097c3a4e09ff6a62d3334507b` | 30 / 4 / 19 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50696539284/artifacts/17427661697) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50696539284/artifacts/17426489454) |

第 307 至 309 批的 `mp4.ts` 第 284 行均报告 TS2698，工具检查还报告 `nested-distribution.test.ts` 第 322 至 323 行的 TS7022 和 TS7024。应用浏览器用例没有运行。对应修改分别见[第 326 批](326-video-receivers-and-low-memory-lookup.md)和[第 317 批](317-conditional-music-and-silent-video.md)，此处的早期结果不能验证后来的修改。

| 原版附件 | KAG | 普通转场及绑定 | Windows 声音 | Wine 声音 | 原版配置 |
| --- | --- | --- | --- | --- | --- |
| [307](https://github.com/fenghengzhi/krkr2-web/actions/runs/50692483092/artifacts/17426540734) | 191/191 | 199/201 | 55/72 | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50692483092/artifacts/17426665424) | [12/12](https://github.com/fenghengzhi/krkr2-web/actions/runs/50692483092/artifacts/17426032615)，启动模式未运行 |
| [308](https://github.com/fenghengzhi/krkr2-web/actions/runs/50694555538/artifacts/17425533517) | 196/196 | 199/201 | 55/72 | [0/72，播放器未启动](https://github.com/fenghengzhi/krkr2-web/actions/runs/50694555538/artifacts/17426921212) | [0/12](https://github.com/fenghengzhi/krkr2-web/actions/runs/50694555538/artifacts/17425712813) |
| [309](https://github.com/fenghengzhi/krkr2-web/actions/runs/50696539284/artifacts/17426412695) | 196/196 | 199/201 | 55/72 | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50696539284/artifacts/17427300992) | [12/12](https://github.com/fenghengzhi/krkr2-web/actions/runs/50696539284/artifacts/17426831635)，启动模式未运行 |

- 三批均在两项影片参数观察读取 `movie.status` 时发生缺失成员错误，Windows 声音各有 17 项记录 `DirectSoundCreate` 失败，错误码 `88780078`。第 308 批完整启动模式出现 `EAccessViolation`。独立透明转场只匹配 1/81，进度停在 `ltAlpha-crossfade:start` 后出现同类异常。
- 第 307、309 批 Wine 的三种 Wave 缓冲配置也均匹配。[第 308 批 Wine 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50694555538/job/156686022438)准备 32 位环境与声音设备时退出码为 100，运行播放器的步骤跳过。附件没有进程记录和 PulseAudio 信息，三种配置也都没有有效观察。原始作业日志请求返回 HTTP 403，现有附件无法确认具体安装故障。
- 取回时第 279、310 批仍排队，[第 328 批 Tests 412](https://github.com/fenghengzhi/krkr2-web/actions/runs/50777694560)也未取得最终结论。本批推送后只确认工作流登记，下次集中取回结果。未运行、跳过、取消及缺失记录均不计通过。
