# 第 258 批　开启游戏声音与影片切换配音

## 声音刚开启就被静音

[第 243 批 Firefox 第 1 组现场](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17195331898)留下了混合采样率游戏光盘的操作轨迹。Asyncify 字节码版读到了 `disc-loop-menu-ready`。在 `call@5665` 中，浏览器在 270366.275 毫秒把点击目标解析成“开启声音”。到 270400.348 毫秒的输入快照里，声音已经开启，原位置的同一个按钮改成了“静音”。点击后的快照是“声音已静音。”和“取消静音”。后续 12 秒检查了 28 次，仍然静音。用例还没执行到第一段音乐。

[页面](../../src/app/app.ts)把“开启声音”和“静音”分成两个独立按钮。设备可以在点击前或按住按钮时自行就绪。此时授权按钮隐藏并禁用，同一位置显示声音状态。静音按钮始终在另一列。[播放器](../../src/player/create-player.ts)只在授权操作时请求启动设备并重试游戏仍要求播放的影片。静音按钮只改变[输出增益](../../src/backends/audio/web/host.ts)，同时作用于混音器和影片。玩家在设备挂起或混音器创建前选择的静音会保留。用户暂停、后台音量和脚本音量各自独立。

- [浏览器共用的授权操作](../../tests/helpers/enable-game-sound.ts)只向授权按钮发送真实点击或回车。如果自动播放在点击到达前已经隐藏该按钮，仍检查已开启、授权按钮禁用、游戏没有静音。不会自动取消意料之外的静音。CD、Wave、MIDI、影片、离线应用和游戏库原有的输出检查保留。
- [游戏测试](../../tests/browser/sound-activation.spec.ts)实际播放循环 Wave，在按住鼠标或空格键时恢复同一个 AudioContext。检查真实输入、最终增益、输出增益后的采样峰值和停止清理。再挂起一次，先选择静音，授权后要求设备时钟前进、输出为零，手动取消后声音恢复。附件为 `sound-activation`。这能检查 Web Audio 中的信号，无法确认物理扬声器音量。
- [受控设备测试](../../tests/helpers/web-audio-lifetime.ts)还检查输出节点创建前的静音、挂起中取消静音、过期的首次自动播放回复、重复授权和关闭后的操作。[真实窗口场景](../../tests/activity-native-browser/media.spec.ts)继续检查设备中断前后的暂停、静音和播放位置。

## 换配音时的画面回调

[Firefox 第 6 组现场](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17194749700)中 16 项失败的停止位置不同。

- 八项编号影片用例暂停在片头，已换到音轨 1。第二个视频元素收到播放器的首帧回调，接着第一个元素的独立观察请求被取消，随后第二个元素才收到同一帧的独立观察回调。八份记录中的这三步顺序一致。切回音轨 0 时第三个元素都没有收到首帧。普通 MP4 四项的时钟到 6 秒，播放两轮计数 144、丢帧 0。交错 MP4 四项保持在 0 秒，计数 0。仅记录播放器回调的两项对照均通过，分别完成五次读图。
- 另八项分别使用带继承偏移的分片 MP4 和双语 MPEG。游戏已经通过按钮换到第二种语言并恢复音量。下次请求在暂停、定位第 6 帧、切回第一种语言的同一个表达式中没有返回。两种片源都只记录到前两个元素。MP4 第二个元素的时钟先后到 0.5、约 0.417、0.5 秒，MPEG 到 0.24、约 0.165、0.24 秒，都有 `seeked`。最后的画面通知仍在约 2 秒处。等待表达式的 12 秒短于播放器 15 秒的等待上限，未取得该请求最终报错。此组单独对照[第 248 批暂停定位](248-library-cutscene-presentation.md)。

Firefox 的[刷新驱动](https://github.com/mozilla-firefox/firefox/blob/main/layout/base/nsRefreshDriver.cpp#L1934-L1999)逐个交付同一视频元素的画面回调，[视频元素](https://github.com/mozilla-firefox/firefox/blob/main/dom/media/mediaelement/HTMLVideoElement.cpp#L904-L932)会根据待交付的请求更新解码器活动状态。上述归档能证明交付期间发生了另一台播放器的清理。尚不能确定这是否导致后续通知缺失。

[影片宿主](../../src/backends/video/browser/host.ts)等候选影片收到所需的真实画面通知、定位结束后，在下一次浏览器任务中切换播放器。这个间隔允许同一轮的其他回调完成，不依赖再播放一帧。两个元素都保持暂停。提交时再次检查操作仍有效、候选影片无错误、已经停止定位、有画面数据、时钟与冻结位置之差至多一微秒。暂停换配音还要对照旧图像，逐字节检查完整画面。关闭或另一操作可取消等待。保留[第 244 批](244-cutscene-decoder-recovery.md)的首帧期限和回退条件。

[实际换轨](../../tests/browser/video-audio-handoff.spec.ts)记录同一帧的两个回调间是否出现旧请求取消。保留独立观察、仅宿主观察、逐像素截图、图层、时钟、两条语言和资源释放检查。[双语影片](../../tests/browser/video-audio-tracks.spec.ts)补记画面请求、刷新和定位。[受控宿主](../../tests/helpers/web-video-lifetime.ts)在同一帧注册第二个真实回调，核对旧画面和两套资源仍然存在。三项 `switch-batch` 用例分别检查成功提交、阻塞新任务时关闭，以及把候选时钟移到第 1 秒后拒绝切换并保留原画面。查看 `video-host-ownership`。

本批全部改动待 GitHub 托管执行。不能用以前的对照通过推断缺失的回调已恢复。

## 第 243 批补收记录

[Tests 第 327 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140)首次尝试，提交 `55109331ab1a57318621b434d372a4714ab805f9`。本次补收十份浏览器日志、三份浏览器结果和一份 Node 归档，SHA-256 与 GitHub 公布值相符。运行、尝试、提交及构建身份与对应记录一致。浏览器日志的计划、开始、结束编号逐一核对，无重试。普通浏览器仅收到下列 9/20 组，整批终态未收。第 244 至 257 批上次记录均在等待。

| 普通浏览器日志 | 已结束 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| [Chromium 1/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17194669929) | 408 | 408 | 0 | 0 |
| [Chromium 3/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17195347600) | 410 | 410 | 0 | 0 |
| [Chromium 4/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17193979679) | 404 | 400 | 0 | 4 |
| [Firefox 1/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17194204929) | 208 | 206 | 1 | 1 |
| [Firefox 4/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17194629277) | 180 | 180 | 0 | 0 |
| [Firefox 5/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17194797759) | 204 | 204 | 0 | 0 |
| [Firefox 6/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17194489994) | 202 | 186 | 16 | 0 |
| [Firefox 8/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17194428929) | 200 | 199 | 1 | 0 |
| [WebKit 8/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17194942672) | 200 | 200 | 0 | 0 |
| 已收普通组 | 2416 | 2393 | 18 | 5 |

- [大影片](243-temporary-movie-storage.md)在 Chromium 第 4 组 18 项均通过。Chromium 第 3 组和 Firefox 第 6 组各三项临时影片回收通过。另两种浏览器的大影片结果待收。Firefox 第 8 组多声道音乐录音报 `Actual worklet event budget exceeded`，参见[第 254 批](254-multisession-game-discs.md)。Chromium 跳过四项另测的窗口切换，Firefox 跳过一项旧式目录入口。
- [Firefox 离线应用日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17194217160)与[结果](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17194766289)均为 23/23 通过。与[上批收取的 Chromium](257-linked-music-playback.md)合计 46/46，WebKit 待收。
- [Node 主套件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17193918842)5025 项中 4996 项通过、25 项失败、4 项跳过。图层和几何 4 项，菜单 2 项，旧影片文件级失败 1 项，MIDI 主音量 3 项，独立增益 1 项，对象复活 4 项，追加光盘 3 项，启动盘补丁 2 项，字形 1 项，KAG 和路线标志 4 项。另五份 JSPI 报告共 60/60 通过。各专项与主套件有重叠，分别计数。
