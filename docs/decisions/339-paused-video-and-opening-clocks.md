# 第 339 批　暂停时倒回片头和定位到指定画面

本批处理影片暂停时的两种等待。实现和新增用例待 GitHub 托管验证。以下定位记录来自较早的提交。

## 倒回第一幅画面之前的声音

[第 331 批 WebKit 第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/job/156803046499)有四项倒回片头超时，分别是图层和混合模式，以及各自暂停再恢复的版本。旧日志只记载等不到测试要求的状态，不能据此确定解码器停在哪个时间。普通倒回用例在 543 毫秒取得了首幅画面，恢复到 0 或 20 毫秒后比对了 12,288 字节。同一份三帧影片的另一项恢复用例记录到 `43 → 0 → 1043 → 43 → 1543 → 43 → 543 → 0` 毫秒。最后两次请求首帧时，只有 543 毫秒的请求收到画面，提交时间戳为 43 毫秒，帧计数为 4。

[播放器](../../src/backends/video/browser/paused-seek.ts)在音频先于首帧开始时保留原有的图层或遮盖。若帧内两次定位都未收到合格画面，仍先访问后续画面再回到首帧起点。此时若起点仍无合格提交，[定位逻辑](../../src/backends/video/browser/clock-seek.ts)允许在同一帧的原中点再试一次。此步骤只用于随后会恢复前段声音时钟的暂停请求。初次打开、普通帧号定位和切换音轨的内部预取没有这个附加步骤。

- 保留同一操作的取消信号、总时限和已观察到的最大帧计数。中途画面只供解码器使用。过期请求、旧计数及无效的提交时间不能完成最后一次定位。
- 重试时重新核对可见性、暂停和可定位区间。取得首帧后，在恢复声音时钟之前再次检查这段范围。两次读回的整幅画面要逐字节相同。
- [控制回调用例](../../tests/conformance/video-private-opening.test.ts)覆盖新画面、旧计数、迟到、取消、被新操作替换、恢复期间出现缺口、像素漂移和游戏恢复。[浏览器用例](../../tests/browser/video-host-lifetime.spec.ts)保留实际解码，记录每次时钟写入、定位完成、回调注册、提交和撤销。只有未在第 4 个地址收到回调时，才允许额外写入一次 543 毫秒。

## 可见影片的时间定位

[旧的换视频轨用例](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17445268281)在 Asyncify 字节码和混合模式下尚未执行切换按钮就超时。页面在约 399 毫秒选择文件，第一台解码器到 5163 毫秒才提交画面。8408 毫秒请求 1 秒位置，8420 毫秒和 9424 毫秒两次完成定位，均未提交画面。10428 毫秒开始静音回放，11054 毫秒收到时间戳 1 秒、计数 6 的画面。到 12609 毫秒才开始等第 4 台解码器，12846 毫秒取消。

本批将帧内已有的提前重试扩展到唯一且能以整数微秒表示的非首帧起点。仅用于可见的叠加和混合模式按时间定位。解码器须停在精确位置，`readyState` 为 4，可定位区间覆盖整帧。经过三个源帧间隔且至少 180 毫秒，再等页面刷新并复核条件。提前重试和一秒后备定时器只执行一次。不会用刷新或 `seeked` 代替视频提交。[测试](../../tests/conformance/video-paused-seek.test.ts)另查重复时间戳、分片同步图像不一致、区间收缩、关闭和迟到的刷新。

## 取回的历史结果

[第 331 批 Tests 415](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933) 取回时有 133 份产物，89 个作业中 58 成功、21 失败、10 个 WebKit 作业未结束。以下五组来自提交 `6f2ec897` 的第一次运行，逐项记录与计划数相符。累计数接续[第 338 批的记录](338-stationary-cursors-and-smooth-choices.md)。

| 新取回的分组 | 通过 | 失败 |
| --- | ---: | ---: |
| [Firefox 普通 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17446715392) | 235 | 0 |
| [Firefox 普通 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17444089477) | 246 | 0 |
| [Firefox 游戏库 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17445258694) | 130 | 0 |
| [Firefox 游戏库 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17444412834) | 123 | 0 |
| [WebKit 普通 7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17445268286) | 232 | 15 |

普通浏览器累计收齐 13/20 组，在 4165 项中 4116 通过、42 失败、7 跳过。游戏库 3/5 组，Chromium 和 Firefox 各通过 253/253。离线应用两组 46/46。缺 WebKit 普通 1 至 6 和 8、游戏库两组及离线应用。

WebKit 第 7 组除了上述 5 项，还有 4 项 KAG 控制脚本摘要不符和 4 项条件音乐失败。4 份 48 kHz、96000 帧的音乐记录中，第 6 次操作都先出现 5 次 `middle`，然后 1 次 `next`，接着回到 `middle`。与第 338 批取回的部分 Firefox 记录相同。KAG 和音乐分别待核对第 337 和 338 批的改动。

### 余下两项失败与本批处理

**双图层片头。** [WebKit 留下的截图和日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17445268281)中，Asyncify 的两个图层都是绿色，日志顺序为 `video-period=2`、`video-status=pause`。测试影片每秒 12 帧，前 6 帧红色，中间 6 帧绿色，最后 6 帧蓝色。旧记录缺少首次图层读回时的媒体时钟，尚不能判定是哪一步迟到。

[原版准备操作](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/VideoOvlImpl.cpp#L462-L471)倒回后播放。[窗口回调](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/VideoOvlImpl.cpp#L719-L751)先将实际画面交给两个图层，再调用脚本，之后的暂停和倒回不会补画图层。因此保留已交付的画面，在首次读回之前处理可能的延迟。

- [播放器](../../src/backends/video/browser/host.ts)仅在图层模式刚从零准备播放时检查首次读回。无音轨、唯一首帧从零开始、仍在播放且连续可定位，才考虑回退。[判定](../../src/backends/video/browser/layer-readback.ts)沿用丢帧检查的门槛，要求至少跨过三个采样和 250 毫秒，并且还未到末帧。最多回到零一次，仍须真实提交计数增加才向游戏发送画面。换模式、新播放轮次和准备状态解除会清除这次机会。
- [延迟用例](../../tests/helpers/web-video-lifetime.ts)保留真实浏览器回调，让无声影片进入绿色段再交付。重放旧回调，要求时钟只回退一次、图层收到全幅红色画面，并在静默定位后保持一致。[脚本场景](../../tests/browser/video.spec.ts)另查双层全部像素、真实解码图、脚本状态和两处屏幕颜色。检查 `opening-clock-and-submissions` 与 `first-prepare-and-layers`。这两个用例都保留原颜色要求。

**暂停配乐。** 旧的 Asyncify 编译脚本迟选场景出现 `overture-ready:play|1|0|0|4`，用例等的是末尾为 3 的文本。脚本已经正常启动，未走到音乐选择。375 毫秒的一级缓冲先装入 3 个单元，250 毫秒的二级缓冲在暂停时还可提前解码 2 个单元。脚本对 `flags[1]` 的读取另发一次查询。旧记录没有播放命令的即时回复，尚不能确定第 4 个单元进入的时点。

[新观察](../../tests/browser/wave-buffers.spec.ts)保留暂停状态下的真实混音器回复。首次播放回复须恰好含 2 或 3 个单元，脚本显示的数字须与实际查询相符。要求计数不回退、不越过两级容量且声音位置为零。设备帧号可用时另查经过的帧数。继续校验暂停静音、标签、立体声频谱、分支和两块章节颜色。[可控设备时钟](../../tests/integration/wave-buffers.test.ts)继续检查启动和每 125 毫秒读数。375 毫秒配置另外对比第 999、1000、1999、2000 个设备帧，核对计数从 3 变为 4，再到 5 时的静音和播放位置。

## 更早的整批结果

[第 280 批 Tests 364](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570) 最终失败。补收 WebKit [普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17445123317)，231 通过、17 失败。游戏库[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17445667624)通过 114/122，[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17446947659)通过 114/114。普通浏览器 20/20 组共 5358 项，5182 通过、170 失败、6 跳过。游戏库 5/5 组共 708 项，684 通过、24 失败。离线应用通过 68/68，独立兼容清单通过 96/96。

普通浏览器和游戏库合计 194 项失败。按浏览器、套件、文件和用例名称与[第 297 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)对照，186 项后来通过，6 项仍失败，2 项跳过。保留第 280 批各项原始结果。

[第 338 批 Tests 422](https://github.com/fenghengzhi/krkr2-web/actions/runs/50822249078) 取回时仍在等待。本批只提交到 GitHub 托管机，下一次取回。排队、未运行、取消、跳过与缺失的记录均不计为通过。
