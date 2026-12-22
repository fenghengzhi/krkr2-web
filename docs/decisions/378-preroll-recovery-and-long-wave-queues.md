# 第 378 批 过场开头的定位与分支配乐的暂停缓冲

本批改动和新增检查待 GitHub 托管验证。历史结果来自第 345 至 349 批和第 374 至 377 批的运行记录。

## 过场停在开头

[第 374 批 WebKit 第 7 组的详细记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17504533531)包含三个开场故障。播放器已经收到首幅画面，但静音预播放可能已经走到后面。打开过程中会先在隐藏的播放器上定位到相邻画面，要求真正提交该画面，再回到片头，以免把缓存的上一幅误当成开头。

| 场景与附件 | 请求的中间时钟 | 浏览器报告的定位结束时钟 |
| --- | ---: | ---: |
| 影片上的选择区域 `4868d` | 125 毫秒 | 约 0.001192 毫秒 |
| MF 模式 `5d097` | 125 毫秒 | 0 毫秒 |
| 交错轨道的混合模式 `ddebc` | 146.403 毫秒 | 0 毫秒 |

在第三个场景中，浏览器在第 5208 和 6210 毫秒先后收到相同的定位值。第 6211 毫秒，`seeked` 消息给出零。第 6955 毫秒又收到画面时间 104.736 毫秒、提交计数 2 的通知，此时浏览器的时钟仍为零。选择区域与交错轨道的游戏记录出现 `Video first frame timed out restoring its opening clock`。MF 用例等待启动标记超时，最后一条记录是 `seeked`，没有后续原始异常可供确认。

[第 372 批](372-mf-cutscenes-and-stalled-preroll.md)允许在浏览器停留于定位中时重新写入一次相同的时钟。[本批的定位逻辑](../../src/backends/video/browser/clock-seek.ts)还会检查相同请求是否回落到首幅画面。仅限首次打开时的内部定位，原请求必须仍然有效，解码器已暂停、可见页面未暂停、从第一幅到目标的区间仍可定位。因回落最多补一次。撤销旧注册后重新监听，再写入原值。即使回落期间收到目标画面也只保留其计数下限，仍需更高计数的新提交和正确的时钟。原截止时间与时钟误差范围保持不变。

- [定位检查](../../tests/conformance/video-private-opening.test.ts)覆盖零、微小非零时钟、回落期间收到邻帧、重复计数、无效区间、页面隐藏、请求被替换、取消和超时。
- [浏览器播放器检查](../../tests/helpers/web-video-lifetime.ts)在第二次写入时让实际媒体元素定位到零，检查下一次写入前确实停在片头。要求真实提交中间画面和新的开头、恢复零时钟并读回编号画面。保留原先只扣住首次定位的用例。

## 播放中切换画面

相同归档中，`6f80c` 的脚本检查返回 0。旧解码器暂停、新解码器定位及重新播放均记录为 1.014710959 秒。原脚本将播放状态、音轨与时钟范围合为一个布尔值，缺少分别读到的值，尚不能据此确定哪项不符。

[影片宿主](../../src/backends/video/browser/host.ts)记录本次连续播放期间游戏最后一次查询时的媒体时钟。重新播放、定位、暂停或换轨时清除。对[暂停时的时钟回退](../../src/backends/video/browser/first-frame-recovery.ts)增加一项保护。若暂停事件时已退回较早画面，只有游戏刚查询过的位置和暂停前的最后读数按顺序落在同一个较晚画面内部，且画面起点唯一，才允许跨画面恢复。经过原有的 32 毫秒确认后，仍要求暂停位置稳定、两端连续可定位、请求有效。先校正并核实旧播放器，再把未取整的时钟交给替换播放器。

[时钟用例](../../tests/conformance/video-first-frame-recovery.test.ts)覆盖正常恢复、时钟自行恢复、缺少先前读数、时间不一致、断开的区间和取消。[浏览器用例](../../tests/browser/video-host-lifetime.spec.ts)控制查询与暂停两侧的读数，使用真实暂停、定位、切换轨道和恢复播放。实际游戏也会单独打印换轨前后的位置、播放状态与音轨。

[多轨游戏](../../tests/browser/video-stream-selection.spec.ts)另有两项在等待所有解码器完成时超过单次标记检查时间。`528f0` 和 `42d43` 的页面从选择文件到观察到就绪分别用了 11688 和 12357 毫秒。后者在记录失败时仍在加载第三个视频。现在分开要求主影片打开、换配音、两段独立参考影片定位和最终就绪的可见通知。每步沿用原单次等待时间，保留整项上限和原有像素、频率、时钟及资源检查。

## 暂停期间预先解码的配乐

[原版的缓冲长度](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L1964-L1996)按 125 毫秒的单元计算。[启动时](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L2797-L2825)先尝试写入四段，暂停期间[后台解码线程](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L1794-L1838)仍可[填充二级缓冲](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L2353-L2421)。已经解码的分支配乐在玩家改变标志后仍要按原有顺序播放。

[第 327 批](327-kag-state-and-paused-music.md)为暂停队列设置了额外八个单元和每声道 48000 帧两项上限。前一项会截短游戏显式指定的大于一秒的 `-wsl2len`。现在[队列](../../src/engine/media/wave-buffers.ts)按实际配置和采样率计算可用单元，[音频缓冲分配](../../src/engine/media/audio-filter-chain.ts)按相同的帧数边界检查。未指定时仍为八个单元，额外每声道最多 48000 帧，含一级缓冲共不超过 192000 帧。活动队列和定位候选仍计入会话的 64 MiB 预算。高采样率或很长的配置仍可能受限。

- [配乐游戏](../../tests/helpers/wave-smooth.ts)在 1000 Hz 下每句 125 帧。一级队列先选四句河流曲，暂停中修改条件，让二级队列选山路曲。暂停定位后恢复原条件。二级缓冲为 1000 和 1500 毫秒时，预期分别听到八句和十二句山路曲，然后回到河流曲。
- [会话测试](../../tests/integration/wave-smooth.test.ts)和[浏览器游戏](../../tests/browser/wave-smooth.spec.ts)核对暂停时的位置和标志、恢复后的每个标签、两声道的实际样本和资源回收。[容量测试](../../tests/conformance/wave-buffers.test.ts)覆盖不同采样率与配置边界。[长暂停测试](../../tests/conformance/wave-smooth.test.ts)要求最大配置在额外 384 段后停止预读，并逐段检查恢复后的两个声道。
- [原版 Wine 对照](../../tests/probes/wave-buffers-sdk.ts)保留首次读取为 4、暂停后为 12 的原用例，增加暂停后为 16 的用例。另存 `held-queue.txt`，依次记录经过的毫秒数、已解码计数、播放位置和已交付的乐句数。Web 的暂停解码按设备时钟推进，原版的线程调度时点可能不同。

## 托管结果增量

[第 374 批 Tests 458](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727) 对应 `548db087`。本次取回时 89 个作业有 54 个成功、26 个失败、5 个执行中、4 个排队。新增归档核对了 GitHub 发布的 SHA-256。九份新增浏览器日志的计划、开始、结束编号逐项相同，未见重复结束或全局错误，提交、首次尝试、运行与构建来源一致。以下数字包含[前批已收的分组](377-touch-capture-and-opening-replay.md)。

| 范围 | 新收分组 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: |
| Chromium 普通 4/4 | [第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17504484110) | 2058 | 31 | 6 |
| Firefox 普通 8/8 | [第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17506786447)、[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17505668903)、[第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17505482328) | 2063 | 31 | 1 |
| WebKit 普通 3/8 | [第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17504972843)、[第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17504693370) | 681 | 10 | 2 |
| 普通浏览器 15/20 | 共 4883 项 | 4802 | 72 | 9 |
| Chromium 游戏库 | [全部](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17506496613) | 265 | 0 | 0 |
| Firefox 游戏库 | [第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17506955092)、[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17506103838) | 265 | 0 | 0 |

本次新增 30 项失败。路线点击与键盘选择 8 项，原版 KAG 选章、明信片、带偏移的分片过场、跨窗口车票各 4 项，以及前文所述 WebKit 影片 6 项。Firefox 播放器处理 `inherited`、`implicit` 和 `compact` 的音轨选择已收 24/24，Chromium 同为 24/24。保留 Firefox 直接播放原始文件的独立校准失败。WebKit 的游戏库与离线应用结果待收，此前已收离线应用 48/48。Node 集成第 2 组的 74 个文件仍缺报。

[第 375 批 Tests 459](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310) 的 `39debbc9`、[第 376 批 Tests 460](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781) 的 `e4b6cc68` 和[第 377 批 Tests 461](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494) 的 `f869257c` 取回时均为等待调度，首次尝试没有作业。

### 更早的运行

第 345 至 348 批最终均失败，类型检查、生产构建、Windows 原版对照与汇总均未通过，各有 18 个作业跳过。第 346、347 批的 Wine 声音作业也失败。四批均报告 `transitions.ts` 两处 TS2355，后两批工具检查另有 `video-fragment-duration.test.ts` 的 `edit` 变量 TS7022。较新的第 374 批已有单独的构建与类型检查通过记录。

| 批次和提交 | 构建及工具 | Windows 原版 KAG 与转场接口 | Wine 主比较与缓冲分组 |
| --- | --- | --- | --- |
| [345](https://github.com/fenghengzhi/krkr2-web/actions/runs/50856018959) `39b706f9` | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50856018959/artifacts/17505437771)、[工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50856018959/artifacts/17505197860) | [204/205，257/260](https://github.com/fenghengzhi/krkr2-web/actions/runs/50856018959/artifacts/17504809423) | [79/79，7/7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50856018959/artifacts/17505811343) |
| [346](https://github.com/fenghengzhi/krkr2-web/actions/runs/50858706926) `ecb51ce9` | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50858706926/artifacts/17504854416)、[工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50858706926/artifacts/17506440955) | [204/205，200/260](https://github.com/fenghengzhi/krkr2-web/actions/runs/50858706926/artifacts/17506641212) | [79/79，6/7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50858706926/artifacts/17506581909) |
| [347](https://github.com/fenghengzhi/krkr2-web/actions/runs/50861782399) `fa0d6676` | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50861782399/artifacts/17505334487)、[工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50861782399/artifacts/17506453000) | [204/205，257/260](https://github.com/fenghengzhi/krkr2-web/actions/runs/50861782399/artifacts/17505728134) | [79/79，6/7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50861782399/artifacts/17505629167) |
| [348](https://github.com/fenghengzhi/krkr2-web/actions/runs/50865600657) `5ce8480f` | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50865600657/artifacts/17507806024)、[工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50865600657/artifacts/17506931269) | [210/211，257/260](https://github.com/fenghengzhi/krkr2-web/actions/runs/50865600657/artifacts/17506956599) | [79/79，7/7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50865600657/artifacts/17506424899) |

四批的原版返回对象均为 15/16，透明转场 102/102，Windows 声音 62/79，另 17 项缺少声音设备。第 346 批的转场与脚本接口只报告了 229 项，最后一行为 `fatal|EAccessViolation`，即使进程退出码为零也保留失败。第 346、347 批 Wine 的 `crossing-1000` 首次计数为 5，预期 4。两批均在暂停后读到 12，位置保持 125，恢复后的 13 句均符合预期。旧记录无法确认多出的一个单元是何时解码的。

[第 349 批 Tests 433](https://github.com/fenghengzhi/krkr2-web/actions/runs/50869161945) 的 `bc190d9b` 取回时 15 个作业执行中，14 个排队。
