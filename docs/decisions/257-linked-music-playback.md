# 第 257 批　长配乐定位和循环前的音频准备

## 从录音定位断点

[第 242 批 WebKit 第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/job/154846703438)中，Asyncify 源码运行的长 Ogg 游戏跳到第 84 秒。配乐文件长 96 秒，SLI 指定第 86 秒回到第 84 秒。[现场归档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17191338654)里首个失败的 `distant-sli-phrase-and-seam.wav` 的 SHA-256 为 `81b8c70f51e7e1441649e319d568a6161234e74899035178fb2e4d5564752a96`，与对应 JSON 相符。左右声道的主频都是 880 Hz，整段均方根分别为 0.24935 和 0.14961。平均值没有暴露中间的静音。

| 观察点 | 设备帧 | 源帧或记录 |
| --- | ---: | --- |
| 录音前同一混音器的查询 | 828928 | 4036864 |
| 三秒录音的起点 | 829440 | 距离查询 512 帧 |
| 第一段连续零值开始 | 834814 | 录音内第 5374 帧，按未停顿的时钟推算应播放源帧 4042750 |
| 声音恢复 | 835072 | 录音内第 5632 帧，两声道连续静音 258 帧 |
| 录音的结束位置和第二次查询 | 973440 | 4085118 |

两端都是 48 kHz，设备前进 144512 帧。扣除一次 96000 帧的回跳，源位置应为 4085376。实测少走 258 帧，恰好等于两声道约 5.4 毫秒的静音。

跳转提交时，第一个目标页从 4030464 开始，播放位置 4032000 距页尾只剩 2560 帧。后两页从 4034560、4038656 开始。混音器下一次需要源帧 4042750 时，逐样本预检还要确保能读到 4042752。页面在音频时钟 17.224 秒收到以 4042752 开始的请求，下一批回复在 17.397333 秒到达。断点与目标区第四页未及时到达相符，发生在第一次回跳以前。这些时点包含消息传输和任务调度，不能单独用来判断解码耗时。

## 改动

[第 253 批](253-loop-prefetch-and-decimal-boundaries.md)扩展了回跳附近的滚动预读。之前带 SLI 的长曲仍然只要目标采样附近的数据到达就能提交定位。本批让[混音器](../../src/engine/media/mixer.ts)在 Wave 起播和播放中定位时，沿可确定的播放路线准备游戏设置的 L1 音频，最多四个 125 毫秒单元。默认 48 kHz 的这首配乐需要 24000 帧，在第 84 秒处跨七页。滚动预读继续采用 L2 配置。虚拟 CD 播放中的定位仍采用半秒窗口。整曲循环时，曲尾不够的时间可由曲首补足。

[流式缓存](../../src/engine/media/stream-pcm.ts)按播放次序列出所需的不同物理页，支持连续前跳、回跳和受循环开关控制的硬切换。再次抵达同一跳转目标时停止重复扫描。页边界处的插值使用真正会播放的下一个样本。准备过程不执行标志表达式、不发标签，也不提前移动公开游标。旧乐句仍按当前播放顺序保留临近音频。新位置就绪前改变循环开关会重新选择待播页。新的暂停不会缩短已经开始的播放中定位，取消旧请求不影响新请求。

每声部仍最多缓存 16 页，每页 4096 帧，最多四个在途请求。播放中定位最多保留十个目标页，给旧声音和迟到回复留出空间。寻找第一段音频沿用混音器 4096 次跳转上限，已有音频后单次预读遍历最多 64 段。很高的采样率或密集跳转会缩短实际预读时间。条件分支、平滑衔接和变速滤镜仍由原有处理路径决定。若解码或调度停顿超过可用音频时长，仍可能断音。

## 托管验收

- [混音器](../../tests/conformance/linked-playback.test.ts)在原曲第 84 秒和第 86 秒前 37 帧发起定位。三种 L1 长度分别扣住后续 225、350、475 毫秒的解码回复，逐样本检查两声道、位置、标志和标签。另查 44.1 与 96 kHz 输出的连续跳转、16 位转换、旧乐句保护、解除循环、384 kHz 下的容量上限和整曲循环。原有[启动测试](../../tests/conformance/audio-source-play.test.ts)将确定的硬回跳与平滑过渡分开检查。
- [真实 Ogg 与游戏脚本](../../tests/integration/long-vorbis.test.ts)保留顺序解码作对照。暂扣第四页 174 毫秒，检查等待期间原曲开头的 8352 帧和实际定位提交前的读取顺序。再换用新的解码器，直接从回跳前 37 帧一次播放 22800 帧，期间不给后台读取交付的机会。源码和字节码共同检查。查看 `game-linked-playback.tap` 和 `game-loading-and-playback.tap`。
- [浏览器](../../tests/browser/long-vorbis.spec.ts)保留原有音量、频率、50 毫秒分段和连续 16 个零值的失败条件。通过游戏按钮实际打开两次循环曲目，检查提交前的页请求、录音、两次查询的设备帧和未取整的源位置。新增 `distant-sli-last-37-frames` 录音，`long-vorbis-game` 记录连续零值的范围和游标差。新结果等待 GitHub 托管执行。

## 第 242 批最终结果

[Tests 第 326 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968)首次尝试，提交 `93d75963b2ec8f469e9cfc4e511dd88d8224cb11`，最终失败。补收的五份执行日志和三份结果归档均与 GitHub 发布的 SHA-256 相符。运行编号、尝试号、提交和构建提交一致，计划、开始、结束编号逐一相同，无重试。

| 补收日志 | 已结束 | 通过 | 失败 | 失败分布 |
| --- | ---: | ---: | ---: | --- |
| [WebKit 普通 3/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17192863933) | 231 | 201 | 30 | 路线标志 4，旧影片 26 |
| [WebKit 普通 4/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17192905644) | 176 | 175 | 1 | 长 Ogg 定位，前次已有摘要，不重复累计 |
| [WebKit 普通 8/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17192482484) | 200 | 199 | 1 | 多声道测试录音器积压 |
| [WebKit 游戏库 1/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17192813445) | 110 | 110 | 0 | 无 |
| [WebKit 游戏库 2/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17192584266) | 99 | 95 | 4 | 更新光盘未进入启动菜单 |

合并[此前的 16 份逐项日志](255-background-music-and-activation.md)及[第 2 组的作业摘要](256-dialogue-and-fast-forward.md)，普通浏览器 20 组合计 4857 项，4709 项通过、141 项失败、1 项超时、6 项跳过。Chromium、Firefox、WebKit 各有 1619 项，分别通过 1611、1551 和 1547 项。其中 19 组共 4657 项有逐项日志。WebKit 第 2 组上传失败，200 项仅有摘要。游戏库 627 项全部结束，614 项通过、13 项失败。离线应用和独立兼容性清单另计。

[WebKit 多声道现场](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17191564208)的 `paused-center.json` 显示，前一段录音后至暂停采样前的日志恰好占满 4096 条，其中事件 4063 条，统计 33 条。记录的首尾时间约为 3.595 至 11.693 秒。页面报一次 `Actual worklet event budget exceeded`。这批不能确认所有标签都已送达。待核对[第 254 批分段传输](254-multisession-game-discs.md)。[WebKit 游戏库现场](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17193149077)四项都未等到 `launcher-ready:menu`，四份错误上下文均有 `UDF: inconsistent directory flag`，见[第 246 批制盘修订](246-midi-clocks-and-object-release.md)。

## 第 243 批部分结果

[Tests 第 327 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140)首次尝试，提交 `55109331ab1a57318621b434d372a4714ab805f9`。本次取回的归档均比对了 GitHub 发布的 SHA-256。没有整批终态。第 244 至 256 批最近一次记录仍在等待。

- [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17193816413)已生成应用，[三份类型检查记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17193282301)未见诊断。[Chromium 离线](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17194328555)23/23 通过，[真实窗口](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17193382517)25/25 通过。
- [游戏专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17193658915)30 份 TAP 共 1541 项，1524 项通过、17 项失败。失败包括 MIDI 主音量 3 项、独立声部增益 1 项、KAG 4 项、启动盘补丁 2 项、追加光盘 3 项、对象复活 4 项。`game-chapter-and-media.tap` 第 67 项通过，核对到大影片等待最后一次释放和删除事务期间继续占用配额。[第 243 批](243-temporary-movie-storage.md)的浏览器实际存储与换轨结果仍待补收。专项与 Node 主套件有重叠。
- [原版脚本对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17194046387)的 KAG 原版匹配 168/170，Web 匹配 338/346。缺东线和西线，以及 Web 导入，见[第 250 批](250-route-shifts-and-saves.md)。普通字典释放分别匹配 4/4 和 8/8。[浏览器直接运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17194103415)六组都报 `child must not retain parent`。
- [Wine 声音对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17193570933)匹配 72/72。250、375、1000 毫秒三档队列计数和路线都匹配。[Wave 扬声器](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17194055430)匹配 12 项。游戏专项的三种 Vorbis 声道布局与[独立参考](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17193626774)对照完成。[影片转换](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17193468845)26 项通过，`legacy-media.test.ts` 文件级失败，继承偏移另有 4 项通过。
