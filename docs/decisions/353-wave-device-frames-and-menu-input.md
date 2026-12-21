# 第 353 批　短循环的采样位置和环绕声菜单操作

本批代码和用例待 GitHub 托管验证。取回历史报告时，[第 352 批 Tests 436](https://github.com/fenghengzhi/krkr2-web/actions/runs/50877398270) 对应 `bd69236f`，仍在排队。

## 游戏配乐和虚拟 CD

一段 8 kHz 的音乐在 48 kHz 设备上播放，每个输出采样前进 1/6 个源采样。原先的[混音器](../../src/engine/media/mixer.ts)逐帧累加这个小数。误差虽小，却可能让恰好按在切点上的暂停仍读出切点前一帧，或把下一段开头的标签提前送到脚本。短循环会多次经过同一处切点。

- [PCM 时钟](../../src/engine/media/pcm-clock.ts)以设备采样率为分母，直接用播放频率作为每个输出采样的增量。跨过标签、循环或[音频处理队列](../../src/engine/media/audio-filter-chain.ts)的分块时，仍用整数计算剩余距离。预读检查和正式播放使用相同的步长。音频线程按原来的相邻采样做线性插值。
- 当一个输出块恰好在普通 Wave 的硬跳转处结束，脚本应读到目标位置。目标处的标签要等首个采样播放时才触发。保留整曲自然结束、解码预读、滤镜的分段映射和 MIDI 乐谱各自的处理顺序。
- 整数频率、整数设备采样率和能精确表示为设备计数的起点使用新计算。若音源长度乘以设备采样率再加一次步长达到 2⁵²，或直接调用者指定了其他频率和起点，沿用浮点帧。这里核对的是 Web 音频输出时间和脚本状态，没有测量 Windows 声卡的插值波形。

## 环绕声菜单为何在暂停时报错

[第 332 批的 WebKit 记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17469927338)里，Asyncify 字节码使用 2 毫秒的循环，每秒约有 500 个 `phrase` 标签。[作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/job/156952104546)在检查暂停后的静音录音时报告页面积压达到 4096 条。

1. 第一次录音已取得 116 条消息，其中有 111 个标签。录音结束调用耗时约 3.96 秒。Playwright 跟踪在这次调用结束与开始附加 WAV 之间还有约 6.52 秒，包括解包和频谱计算。跟踪没有细分这段时间内每项操作的耗时。
2. 暂停按钮在页面计时 14.553 秒时收到真实按下，脚本输出了 `mask-paused:1`。页面首次超限时还在等 16 组各 256 条消息的传输确认。最后收到 17 组完整消息，仍然保留该用例失败。现有资料无法据此认定中置声道混音或暂停后的实际波形有误。
3. [录音工具](../../tests/helpers/web-phase-vocoder.ts)现在可以先返回同一混音端口确认的结束时间和事件编号。[环绕声用例](../../tests/browser/wave-speaker-mask.spec.ts)在两次中置声道录音完成后分别点击暂停和切换到下一首，再取回录音、分析频谱。核对取回的终点与点击前一致。仍检查全部十次切歌、暂停静音、1.25 秒内至少 512 个标签、每个名称、每个左右声道采样和后台错误。保留页面 4096 条上限和每组 256 条的传输方式。

## 托管检查

- [混音器](../../tests/conformance/wave-loop-resampling.test.ts)用跨越第 8192 帧的 16 帧短句，在 44.1、48、96 kHz 下分别走内存、分页、普通和 16 位转换路径。连续 30 遍后在切点暂停，核对恢复时的首个标签。另测一个采样内连续跳转、运行中变速和小数定位。[虚拟 CD](../../tests/conformance/cdda-loop.test.ts)比较原始扇区和真实输出，两秒后要求曲内位置精确相等。
- [脚本集成](../../tests/integration/wave-loop-resampling.test.ts)在 44.1、48 kHz 下以 700 Hz 播放，暂停时改为 900 Hz，继续后再恢复原速。逐帧检查双声道，核对脚本读出的采样位置和第 4、8、13 次提示。源码和字节码进入[现有 Asyncify 和 JSPI 作业](../../.github/workflows/test.yml)。
- [实际浏览器](../../tests/browser/wave-loop-resampling.spec.ts)从录音前后的混音器回复读取设备帧号和未取整的源位置。按两次回复间实际输出的帧数计算四帧乐句的余量，检查整曲、硬跳转和暂停恢复。

## 历史验证增量

核对新归档的 GitHub SHA-256、首次尝试编号、提交与应用构建来源。三份逐项日志的计划、开始和结束编号一致，无重试。下面分别记录取回时的结果，未运行和取消的作业不计为通过。

### 第 332 批

[Tests 416](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273) 对应 `47df7083`，89 个作业中 62 个成功、23 个失败、3 个取消，WebKit 游戏库第 2 组尚在运行。[WebKit 普通第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17471045460)新增 239 项通过、1 项环绕声失败、2 项 JSPI 切页配乐跳过。

- 普通浏览器已收 18/20 组，5397 项中 5352 项通过、35 项失败、10 项跳过。Chromium 和 Firefox 各有 1963 项。WebKit 的 1471 项按文件、行号和完整标题对应，另有 492 项缺记录。[第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/job/156952104561)、[第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/job/156952104657)和[独立 WebKit 兼容作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/job/156952104222)均未分配托管机。
- 游戏库已收 4/5 组，636/636 通过，离线应用通过 68/68。工具检查失败和 Node 集成第 1 组缺 72 个文件的记录保留。

### 第 282 批

[Tests 366](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957) 对应 `81de5bad`，81 个作业中 39 个成功、28 个失败、2 个取消、3 个跳过、9 个尚无结论。

- [WebKit 普通第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17471100910)新增 202 项通过、10 项影片失败、1 项超时。超时出现在 Asyncify 源码的分段字幕影片模式 2 换轨。[第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17468769471)新增 218 项通过、4 项切页配乐失败、2 项环绕声失败。[完整录音报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17470781367)中 Asyncify 源码和字节码均出现观察记录超限。
- 合并[此前结果](352-midi-between-output-samples.md)，普通浏览器已收 14/20 组，4025 项中 3892 项通过、127 项失败、1 项超时、5 项跳过。游戏库 3/5 组，456 项通过、16 项失败。离线应用 2/3 组通过 46/46，独立兼容清单通过 96/96。保留类型检查、原版对照失败和 Node 中断。
- 以浏览器、套件、路径和完整标题对照第 332 批。普通浏览器和游戏库的 143 项失败有 128 项通过，6 项仍失败，2 项跳过，7 项缺对应结果。重复失败的有 Firefox 四项切页配乐、一项 `inherited` 影片时钟校准和 WebKit 一项字节码环绕声。单列的影片超时也缺对应结果。
