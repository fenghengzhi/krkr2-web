# 第 293 批　片头、播放中换轨与 ZIP 入口

本批实现和回归用例待 GitHub 托管验证。以下报告均来自先前提交，保留[第 292 批](292-vertical-dialogue-and-pixel-reads.md)及更早的观察。

## 片头和换轨

- [第 249 批 WebKit 第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17247994568)在 `video-prepare` 的首次读图失败。游戏设置第 0 帧后尚未点击。页面第 2497 毫秒开始播放，8546 毫秒收到暂停，时钟和提交时间均为零，提交计数 1。8586 毫秒读到绿色，左右图层均为 [0,255,1,255]。随后解码器在 1 秒读出蓝色 [1,0,255,255]，期间没有定位事件。`trace.zip` 成员 SHA-256 为 `fe7cb27ac5d15f8cdbc4454bae7148c9e26347e1a7b98d6fd6e8d6ae7cda83af`。
- [静音预播](../../src/backends/video/browser/first-frame-recovery.ts)记录浏览器开始播放的时间。等待缓冲、定位、变速、结束、暂停或挂起会清除该段记录。主动停止预播时，先保存开始时间，等实际暂停事件后计算间隔。如果首幅唯一且始于零、经过的时间按播放速率折算已覆盖首幅、时钟却仍是零，[播放器](../../src/backends/video/browser/host.ts)要求重新提交片头。若旧通知也指向首幅且同一可定位区间允许，先取得另一幅的真实通知再回零。只有首段可定位时直接重新设置零。必须有新的提交计数和匹配的画面时间。沿用原来的打开期限与撤销流程。
- [第 292 批 WebKit 第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17307469429)里，`multitrack/mode2` 在 1.2656952083334545 秒暂停，新视频却定位到 1.007514124 秒。一次换配音在 1.163063666666858 秒暂停，新播放器从 1 秒恢复。两份追踪的 SHA-256 分别为 `48c47a83bc3df2a67ca2ec871e68fa1edfebdb25d1aae4e4ae04c5a275e4fc94`、`7a1514a67219223d29fac4252dbedbe5d03b6bd471d720c5bfbb95a040968b27`。这是两次具体观察，尚未证明所有换轨失败同因。
- 若仍在执行的换轨发现暂停事件之后时钟倒退，且两个时刻都在同一可定位区间内，先将原播放器恢复到事件时刻。检查已经暂停、定位完成、时钟吻合，再让新播放器使用未经取整的原始秒数。已撤销的请求无法发布这个时间。普通暂停保留原有处理。
- [受控检查](../../tests/conformance/video-first-frame-recovery.test.ts)涵盖活跃预播、帧间隔、撤回、倒退、取整和断开区间。核对 `game-lettering-and-openings.tap`。[双图层游戏](../../tests/browser/video-delayed-opening.spec.ts)在真实解码到第 2 帧时转交先前留住的第 0 帧通知，模拟过期的零秒读数、较短可定位区间和中途停止。逐字节核对原画、解码器、读图和两张图层。另查[混合模式](../../tests/browser/video-mixing.spec.ts)的红色首屏与品红色叠加图、[换轨](../../tests/browser/video-host-lifetime.spec.ts)的实际定位与恢复。保留未注入故障的原有游戏用例。

[第 292 批 Chromium 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17304507263)的 WMV1 在 0.093333 秒暂停，经 0.063 秒回到零。两张图层的条码均为 1，解码器及最后一次内部读图均为 0。[旧影片检查](../../tests/browser/legacy-video.spec.ts)在实际发往 Worker 的帧转移前复制数据，要求恰好一次准备帧、与该时刻的整幅 CPU 读图一致、两张图层全部匹配，另查回零后的解码器。WebKit 的 `opening-retry` 和 `opening-retry-drift` 均有额外一次 0.543 秒的首幅内部定位，现核对该次真实提交、计数及返回零秒前后的完整读图。4.027626 秒双语用例改用唯一时间戳匹配第 48 帧，另查切换前后的时刻属于该帧，保留原有微秒写入及全图断言。

## ZIP 入口和追加光盘

[Firefox 第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17304067845)和 [Linux WebKit 软件窗口](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17303349240)的四种低内存配置均报 `Resource not found: startup.tjs`。`Release/Game.exe` 里的启动脚本需要先确定项目。原先的文件集合模式仍使用原路径和存档标识。[导入页](../../src/app/app.ts)对单个本地 ZIP 或 ZIPX 缺少默认入口的情况，提供“自动识别并重试”。用户点击后才切换到自动识别，继续使用之前选的文件。改写入口、切换模式或另选文件会撤掉提示。[重试测试](../../tests/browser/zip-entry-retry.spec.ts)核对包内程序、补丁、配置、手动入口与换文件。[软件窗口测试](../../tests/browser/software-renderer.spec.ts)显式选用自动识别，再检查默认及 GDI 绘图、选路和读档。

[构建记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17303496937)显示原盘在两种读取下均完整，`isoinfo -T 12297 -i … -J -f` 却以 255 退出，报告没有指定镜像。[制盘脚本](../../scripts/generate-disc-sessions.py)按 [cdrkit 的描述符和文件区段寻址](https://github.com/Distrotech/cdrkit/blob/master/genisoimage/diag/isoinfo.c#L875-L1116)，把选中段的原始卷描述符复制到另一份完整镜像的第 16 扇区，供 `isoinfo -J` 列出并提取文件。保留全部文件的绝对扇区和继承自原盘的 XP3。Linux 继续在原始完整镜像上只读挂载，按 `sbsector` 指定目录。[独立校验](../../tests/conformance/disc-sessions.test.ts)从原始轨道重建两份输入并核对整盘摘要、描述符摘要及每个文件的双重读回。缺项仍报错。详见 `game-disc-sessions.tap` 与 `game-disc-sessions.json`。

[菜单回归](../../tests/browser/kag-menus.spec.ts)拦截控制台当前实际调用的 `evaluateForConsole`，保留鼠标按下期间送达更新的检查。[字体终结器](../../tests/conformance/layer-attention.test.ts)按[高度属性](../../src/engine/tvp/font.ts)同时检查两次 `Integer:0`、字体名称、斜体和对象释放。

## 第 292 批完整浏览器结果

[Tests 376](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267) 第一次尝试，提交 `f4d1aff9dff5123f0a307cd18ed5c35f5baf3529`，最终失败。应用产物已经生成，[类型日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17303033352)中没有诊断。[构建作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/job/155733805671)失败，不能据产物判作通过。

| 套件 | 托管组数 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4 | 1811 | 9 | 4 |
| Firefox 普通 | 8 | 1809 | 14 | 1 |
| WebKit 普通 | 8 | 1766 | 57 | 1 |
| 普通合计 | 20 | 5386 | 80 | 6 |
| 三种浏览器的游戏库 | 5 | 720 | 12 | 0 |
| 离线应用 | 3 | 68 | 0 | 0 |

- 28 份事件包均核对整包 SHA-256、提交、运行号、尝试号、计划与实际起止标识，无重复或重试。每种浏览器普通组和游戏库的文件、行号与用例名各有 1824、244 项，三者相同。游戏库每种通过 240 项，各 4 项失败均为追加光盘。`combined-launcher` 游戏库通过 24/24，`disc-swap` 通过 12/12。另有独立兼容清单 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17303571946)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17303353342)、[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17304536687) 各 32/32。
- 普通组通过 `vertical-decoration` 12/12、`jpeg-loading` 24/24、`kag-return-frames` 12/12、`kag-route-flags` 12/12、`kag-intro-reading-modes` 6/6、`wave-conditional-unit` 12/12、`video-first-frame-recovery` 36/36、`video-prepare` 12/12。三种浏览器各有四次软件窗口、两次菜单和一次字体失败。WebKit 另有 18 次切换视频流、11 次配音和 8 次播放中换配音失败。音量焦点、图形、转场、影片回调等仍需逐项跟进。
- [Chromium 字体](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17304079286)冷测 9 次，热缓存未增加测量，文件字宽 10，同名字体替换后未达到 18，缺少实际值。[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17305335822)测得原始回退 14、外部字体 18、替换后 10、删除后仍为 10，最终画面宽度不一致。[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17305589340)在字号 24、45 度、加阴影下划线时仅 (275,275) 红通道为 109，参考为 110。边缘和区域外没有差异。三项均保留失败。
- [游戏专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17304040238)共 39 份 TAP，按各文件末尾统计共 2068 项通过、21 项失败，均无取消和跳过。21 项失败全部来自追加光盘。`game-vertical-font.tap` 10/10，另有 40 个单字与 6 项上下文的 HarfBuzz 报告完整。`game-text-units.tap` 81/81、JSPI 61/61，`game-lettering-and-openings.tap` 122/122，`game-patches-and-conditional-music.tap` 61/61。不同套件可能重跑同一用例。
- [Node conformance](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17303660944) 3193 项通过、18 项失败、6 项跳过。失败为 16 项追加光盘与两项终结器。[Node integration](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/job/155735537266) 以 143 退出。[Linux WebKit 软件窗口](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17303349240) 31/35。
- [原版书签对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17303800437)中原版 191 项完整，Web 源码和字节码共 390 项匹配，含原版书签导入。字典 8 项、日志处理函数 18 项均匹配。完整日志仅 14/18 匹配。`trace-label-cache` 原版有两段虚拟机异常转储，Web 有一段。`trace-arguments` 各有九段，调用位置、字节码与寄存器输出不同。两种模式均未通过这两项，原报告的 `complete` 为 false。未移除诊断行。
- [Firefox 第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17304344630)、第 5 组和软件窗口详细包已核对整包 SHA-256。Chromium 普通第 1、2 组，Firefox 第 2 组及 WebKit 第 2、6、7 组详细包按范围读取，核对作业、构建信息、事件文件和所取成员 CRC，未核对六份详细包的整包摘要。

## 较早批次

[第 284 批 Tests 368](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702) 第一次尝试最终失败。普通组已收 18/20，4800 项通过、148 项失败、6 项跳过。游戏库 569/586 通过，离线应用 68/68 通过。WebKit [普通 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/job/155206335013)、[普通 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/job/155206335452)、[游戏库 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/job/155206334872) 均未获托管机。两种浏览器共有的七组按文件、行号和名称全部一致。以同提交 Firefox [普通 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17241311726)、[普通 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17237960626)、[游戏库 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17236944874) 的计划为参照，缺测范围分别为 244、232、122 项。未把后续批次的执行算入本次。

[第 249 批 Tests 333](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127) 第一次尝试最终失败。取回的六份事件包均核对整包摘要、提交和实际执行标识。普通组新增 [Firefox 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17249048729) 223/227、[WebKit 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17248872601) 198/227、[WebKit 7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17248633314) 180/203、[WebKit 5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17250897458) 166/166。普通组累计 17/20，4163 项通过、135 项失败、6 项跳过。WebKit 游戏库 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17250453107)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17252810792) 合计 213/213，游戏库共 638/639 通过。离线应用已收 46/46 通过。WebKit [普通 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/job/155272315483)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/job/155272315608)、[6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/job/155272315573) 及[离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/job/155272315877) 均未获托管机。

[Firefox 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17249816109) 与 [WebKit 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17249496661) 各有四项路线标志失败。后者另有 18 次颜色通道差 34，超过原上限 32，六次未见第一段影片的暂停结果，一次 MPEG 画面已回零但解码图为第 2 帧。WebKit 7 的 23 项失败含八项大影片、四项分片时长、四项 Wave 焦点。三份详细包只按区间读取，核对事件一致、作业、构建和成员 CRC。`results.log` 成员 SHA-256 按上述三组顺序为 `dce9857ddbd28871acec8cc4cdda025ee01ffba4d5fc45cdc80a620e3aecb572`、`2bf805dd3f9cd4d68bab596b8f21df409d533023312c5926b2edaf76e775fdfb`、`88041549178acb12afe6149d0f051478418138fcc92a85b553c193b1526589b6`。

恢复任务时从分支运行列表取回的结论还包括第 250 至 271 批、第 285 至 291 批最终失败。这些运行的单项结果仍待核对。第 272 批运行中，第 273 至 283 批等待中。本批不跟踪新运行的实时进度。
