# 第 239 批　分支配乐的缓冲长度与窗口焦点

## 玩家选择之后，哪一段音乐会变化

有的游戏先让配乐进入暂停播放状态，玩家选完分支才改 SLI 标志并继续播放。已经解码进播放缓冲的乐句要保留，后面的乐句才按新标志选取。以前 Web 在这条路径上固定预解码四段。原版的播放缓冲若只能放下两段，游戏可能更早听到新分支。

原版[第一次构造声音对象](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L1871-L1877)时调用选项初始化。[两个长度](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L182-L202)分别为 `-wsl1len` 和 `-wsl2len`，默认均为 1000 毫秒。取 TJS 整数的低 32 位作为有符号数，仅接受 1 至 599999。按[每秒八次访问](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.h#L40)和[缓冲分配](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L1964-L1996)的整数运算，每段取采样率除以 8 的整数部分，每级容量取毫秒数除以 125 的整数部分，至少两段。44.1 kHz 下每段为 5512 个采样帧。

[StartPlay](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L2797-L2825)在检查暂停之前尝试写入四段。[环形缓冲写入](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L2617-L2639)不能覆盖当前播放区。Web 按静止读指针估算为较小的那个数，即四段与第一级容量中的较小值。原版的 DirectSound 播放区和后台解码线程还会受设备调度影响。

- [脚本入口](../../src/engine/tvp/sound.ts)用实际 TJS 的 `int` 转换配置。[声音服务](../../src/engine/media/sounds.ts)保存首次创建 Wave 对象时的选项，重新打开音乐、重建声音对象及脚本修改参数后均沿用。会话协议升至 81。
- [混音器](../../src/engine/media/mixer.ts)把第一级长度用于开播与播放中跳转。普通流式 WAVE 和只做 16 位或单声道转换的 WAVE 等待相应的实际数据。普通条件 SLI 在[预解码](../../src/engine/media/audio-filter-chain.ts)时执行标志表达式，播放光标和可听标签只在输出对应样本时前进。暂停中的定位保留已排队的乐句。
- [第二级长度](../../src/engine/media/wave-buffers.ts)用于无跳转、无变速滤镜的连续源预读。开始输出后从当前采样位置向前算，排除当前页已经播放的部分。软件解码器每页 4096 帧，稳定播放至少预读三页，最多使用原有的 16 页缓存与四个读取名额。整曲循环时给开头留空间，实时跳转仍为旧播放位置留空间。高采样率和长缓冲都可能受上限约束。CD 音轨沿用自己的读取长度。
- Web 没有按最大配置分配两份十分钟的环形缓冲，也没有模拟 DirectSound 的驱动器写指针、线程抢占、条件分支的异步二级解码或滤镜的全部内部延迟。平滑衔接和变速滤镜继续使用各自的读取策略。

## 同一段配乐的三种分支

[测试音乐和脚本](../../tests/helpers/wave-buffers.ts)开头为 400 Hz，原乐句为 800 Hz，改选后的乐句为 1200 Hz。在 275 和 400 毫秒各有一次改选机会。脚本在暂停开播之后立即改变标志。以下为 Web 的验收预期，仍待原版和网页端实测。

| 一级长度 | 二级长度 | 开播前段数 | 第 320 毫秒 | 第 430 毫秒 | 剧情标签 |
| ---: | ---: | ---: | ---: | ---: | --- |
| 250 ms | 250 ms | 2 | 1200 Hz | 1200 Hz | `dusk,moon` |
| 375 ms | 250 ms | 3 | 800 Hz | 1200 Hz | `dawn,moon` |
| 1000 ms | 1000 ms | 4 | 800 Hz | 800 Hz | `dawn,sun` |

[原版对照](../../tests/probes/wave-buffers-sdk.ts)在 GitHub 托管 Linux 上通过 [Wine 和 PulseAudio](../../tests/probes/original-sound-wine.py)启动三个独立进程。分别核对暂停时已经执行的标志表达式次数和恢复后的前两个标签。`wave-buffers/comparison.json` 区分两类差异。原版只观察脚本状态及标签，未采集原版设备的 PCM。

[混音器验收](../../tests/conformance/wave-buffers.test.ts)检查参数边界、开播、非对齐跳转、预读范围和内存占用。[受阻的第四页](../../tests/conformance/audio-source-play.test.ts)检查短缓冲能否先播放前三页。[会话验收](../../tests/integration/wave-buffers.test.ts)用源码和字节码分别检查两个声道前 3840 帧、播放位置、两个标签、跳转与重建。[浏览器](../../tests/browser/wave-buffers.spec.ts)用模拟发行包里的 `Story.cf`、`data.xp3` 和游戏按钮，实录 AudioWorklet 输出并核对两块画布颜色。源码用 250 毫秒，字节码用 375 毫秒。三种配置的交叉验证在会话中完成。

## 前后台音量

第 225 批 Firefox 和 WebKit 各四份 `wave-focus-observations` 的前台振幅约为 0.499998。尝试切换标签后，八份记录均为页面可见且有焦点，焦点事件数、混音器调音请求数和观察丢失数都为零。这些记录只能说明未观察到失焦，不能判断后台音量。

[声音宿主](../../src/backends/audio/web/host.ts)现在与应用激活路径一样，收到窗口的焦点事件时采用事件指示的状态，收到可见性变化时再读取文档焦点。这样可以处理事件与焦点查询值不同步的情况。普通控件之间的焦点转移不改变游戏音量。没有任何焦点事件的标签切换仍须另查。

[浏览器场景](../../tests/helpers/wave-focus-browser.ts)保留原有标签页切换，另起用例让玩家在可见游戏和外侧笔记框之间点击。要求真实的窗口焦点事件、混音器确认、持续播放及实录音量。两个场景分别报告。[受控时序](../../tests/browser/audio-lifetime.spec.ts)单独检查焦点读数滞后、最小化策略、换音量和关闭之后的事件，不计入真实窗口结果。

## 第 225 批补收的五组结果

[第 225 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869)首次尝试，提交 `5dca226422100f8e264a62c30307d7ddb443b81c`。本次取回时整批仍在执行，第 226 至 238 批仍在排队。五份日志和五份结果归档的 SHA-256 均与 GitHub 摘要相符，五份作业记录中的提交、构建提交、运行、尝试、浏览器和分组相符。五组均在 75 分钟超时，没有完整的 `results.json`。按日志中逐项结束的记录计数，未报告数为计划数减去通过、失败及跳过数。

| 套件及结果归档 | 作业 | 计划 | 通过 | 失败 | 跳过 | 未报告 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| [Firefox 普通 2/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17166478077) · [日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17165339695) | [超时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/job/154641756774) | 395 | 280 | 10 | 0 | 105 |
| [Firefox 普通 4/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17167220695) · [日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17167155717) | [超时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/job/154641756731) | 386 | 259 | 64 | 0 | 63 |
| [Firefox 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17167681268) · [日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17167111389) | [超时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/job/154641756944) | 190 | 160 | 0 | 0 | 30 |
| [WebKit 普通 1/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17167047400) · [日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17168295445) | [超时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/job/154641756869) | 393 | 364 | 17 | 1 | 11 |
| [WebKit 普通 4/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17168008384) · [日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17168327805) | [超时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/job/154641756969) | 386 | 266 | 66 | 0 | 54 |
| 本次合计 | | 1750 | 1329 | 157 | 1 | 263 |

合并[上次取回的两组 Firefox](238-scaled-chapters-and-opening-frames.md)，Firefox 普通套件 1570 项中，1301 项通过、100 项失败、1 项跳过、168 项未报告。[WebKit 普通 3/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/job/154641756911)及[独立兼容性清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/job/154641756747)多次未能获得托管机，取消且未执行。上表没有计入这两项作业，仍待收取 WebKit 第 2 组和游戏库。

1. Firefox 第 2 组的四项 KAG 转场仍是初始空计数，四项 VC-1 仍为 25.1256281407035 帧每秒。另两项 JSPI 字节码的 `legacy-div3.avi` 与 `legacy-mjpeg.avi` 在准备播放后，暂停时钟均为零，图层源图像为第 0 帧，解码器图像为第 1 帧。两份记录的下一帧均始于 40 毫秒。后续变更见[第 228 批](228-boot-disc-patches-and-paused-video.md)与[第 235 批](235-recorded-chapters-and-vc1-timing.md)。
2. Firefox 第 4 组有 48 项影片、12 项 Wave、4 项窗口失败。其中 16 项换轨均未看到首个游戏就绪标记，10 项大型影片均未看到切轨后的暂停标记。`multitrack`、模式 2、Asyncify 源码中，第三个元素加载了独立参考影片，时钟到 6 秒，解码计数 72，宿主和独立观察者均没有收到画面回调。压缩 ZIP 大影片的第三个元素重播后计数 120，也缺少回调。这两种停顿与无法退回零时钟的空编辑段应分别追踪。参见[第 233 批](233-playing-seeks-and-movie-layers.md)的观察器变更。
3. WebKit 第 1 组的失败包含 IMA 光盘配乐 1 项、游戏库客户端 3 项、旋转字形 1 项、KAG 配乐 4 项、教程 4 项和图层顺序 4 项。跳过项为旧式文件系统入口。第 4 组有 52 项影片、10 项 Wave、4 项窗口失败。两个后端的原始 CUE 和压缩 ZIP 大影片均在取得首个打开记录之前出现存储错误。
4. 两个第 4 组的八项条件配乐都出现了 `branch-choice:3:middle` 与 `branch-paused:3`，随后检查唯一播放声音失败。后续的[声音身份检查](../../tests/browser/wave-conditional-unit.spec.ts)在旧声音销毁后单独确认关闭。八项焦点失败见上文。

第 239 批改动待 GitHub 托管验证。以上结果均来自第 225 批。
