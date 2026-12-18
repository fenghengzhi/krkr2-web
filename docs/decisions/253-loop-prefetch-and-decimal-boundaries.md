# 第 253 批　循环配乐与 TJS 实数边界

## 第 241 批最终结果

[第一次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363)对应 `606696a4b9b99de6d8d6ac6d2d70ff6cfa595fa2`，最终失败。本次补收的八份归档均已核对 GitHub 发布的 SHA-256。保留[此前的构建及普通浏览器结果](250-route-shifts-and-saves.md)、[Chromium 游戏库结果](251-mp4-timed-text.md)和[两组影片的原始现场](252-legacy-zip-games.md)。

| 游戏库分组 | 计划 | 开始 | 结束 | 通过 | 失败 |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Firefox 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17187096475) | 110 | 110 | 110 | 110 | 0 |
| [WebKit 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17187205802) | 110 | 110 | 110 | 109 | 1 |

三种浏览器的游戏库各执行 209 项。Chromium 通过 205 项，Firefox 通过 204 项，WebKit 通过 203 项。合计 612 项通过，15 项失败。其中 12 项未进入追加光盘的启动菜单，2 项过场影片未到达目标画面，1 项光盘音频录音开头出现静音。

另有 [JPEG 43/43](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17181877138)、[PNG 调色板 30/30](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17180634946)、[PNG 数据流 30/30](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17180704420)、[低位深图像 8/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17182450876)及 [Wave 扬声器 12/12](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17182430450)通过。

## 循环点的声音

[WebKit 游戏库现场](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17187216680)中，Asyncify 源码模式第一次选 D 盘第 1 曲时，`import-disc-d.wav` 的 SHA-256 为 `64c94503f2a9e013e41bd5117c638e218d1e18bb9f98c8be3e8f5b41117dfc6e`，与同名 JSON 相符。录音采样率 48 kHz，从设备第 390656 帧开始，到第 414656 帧前结束。两声道首次超过检测阈值都在相对第 12928 帧，最后一次在 23999 帧。主频 440 Hz，均方根约 0.120026。剔除前后保护区后只剩 4351 帧，原检查要求 8192 帧。

曲目有 88200 个源采样帧。第 20 次读取从 86016 开始，取到最后 2184 帧。第 21 和 22 次读取取回下一轮的前两页。到音频上下文的 7.973333 秒，页面接到从 8192、12288、16384、20480 开始的四个请求。此后统计记录出现四个未完成请求及零峰值，下一条回复在 8.448 秒。两次页面观察相隔约 475 毫秒，包含消息调度，无法据此单独计算解码耗时。

[混音器](../../src/engine/media/mixer.ts)此前到曲尾只预读两页曲首，44.1 kHz 下约 186 毫秒。现在按实际播放位置计算剩余时间。整曲循环时，把越过曲尾的预读时间分给曲首。Wave 采用游戏设置的 L2 时长，默认 8 个 125 毫秒单元。虚拟 CD 使用默认值。单个无条件的 SLI 硬回跳及生效中的 WAVE 采样器循环也能预读下一轮，扣除目标页里位于循环点以前的部分。读取只准备物理样本，不提前执行标签或改变脚本的播放位置。

- 每页 4096 帧。曲尾的残页、插值所需邻居和曲首共用每声部 16 页，最多四个在途请求。初次播放、定位和未命中当前页时保留原有的较短预读。高采样率下，实际可预读的时间受页数限制。
- 有多条链接、条件选择、平滑过渡或滤镜的音源继续按原有控制路径读取。取消 WAVE 采样器循环后，已发出的曲首读取不得替代尾奏。此改动无法保证任意长的设备或解码停顿都不造成断音。

[混音回归](../../tests/conformance/loop-prefetch.test.ts)以 44.1、48、96 kHz 输出播放四种循环形式。每次从循环前约 40 毫秒到循环后约 475 毫秒扣住全部解码回复，连续两轮核对常驻音频与流式音频的每个采样、位置和标签。另测短预读、384 kHz、非循环曲尾及解除循环后的尾奏。报告在 `game-cd-speaker-layout.tap`。

[游戏库验收](../../tests/library-browser/cdda-discs.spec.ts)保留原有七段半秒录音、双声道均方根、8192 帧频谱和频差限制。刷新游戏库后额外录制两秒音轨的 2.25 秒连续输出。检查每声道的最长连续零值少于 16 帧、播放身份、位置和缓存统计。留存 `library-disc-d-loop.wav`、对应 JSON 和游戏内换盘记录。

## 原版实数对照与输入转换

[第 242 批原版与 Web 的数值对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17188180566)中，原有 21 个输入、12 个上限附近输入共 18 组 Web 结果全部匹配，396 个扩展输入也有 8 组匹配。新增 340 个输入的原版字面量、字符串转换和再次保存结果完全一致，其中 115 个与常规最近双精度值不同。Web 直接导入这份原版存档的两组都匹配。自行解析的源码与字节码各有三份存档，每份都在同样 22 个位置与原版相差一个相邻值。

| 十进制输入 | 2.32r2 存档 | 第 242 批 Web |
| --- | --- | --- |
| `4.494232837155791266e307` | `7fd0000000000002` | `7fd0000000000001` |
| `8.988465674311581035e307` | `7fe0000000000000` | `7fe0000000000001` |
| `9.550244778956053259e307` | `7fe0ffffffffffff` | `7fe1000000000000` |
| `9.999999999999998113e307` | `7fe1ccf385ebc89e` | `7fe1ccf385ebc89f` |

[归档样本](../../tests/fixtures/native-reference/decimal-frontier-232r2.tsv)逐行保留 `decimal/inputs.json` 的原始输入和 `frontier-native.json` 记录的原版位模式。原版 `frontier.tjs` 的 SHA-256 是 `2f759022e17376ddf25045d970b7ec037a2a6621223586b999b307b6fc7b4825`。三份原版输出的 SHA-256 均为 `ab6927a8388fa60f8a12f16525369abec1b5194309835e57f31b97c6943b2f8d`。

[修订后的输入转换](../../third_party/tjs2/tjsDecimal.h)采用以下候选规则。十进制指数 307 和 308 都会进入这个范围。保留 19 位有效数字，按位数乘以规范化的 `10^289` 或 `10^290`。用整数计算乘积，再舍入到 64 位有效数字。到二进制指数 1023 时舍去尾部 11 位，其下按最近值舍入，中点取偶。超出最高指数返回带符号无穷。十进制前缀仍由 `strtod` 确定，普通大小的数、十六进制存档和整数读取不变。

这是根据存档归纳的模型，尚未确认原版运行库的内部实现。64 位有效数字的表示可参阅 [Oracle 对 x86 扩展格式的说明](https://docs.oracle.com/cd/E60778_01/html/E60763/z4000ac019878.html)。两个十进制幂的高低位可查 [Go 的十进制幂表](https://github.com/golang/go/blob/go1.24.1/src/strconv/eisel_lemire.go#L811-L812)。这里只取该精度下的幂值，Web 代码不依赖宿主机的 `long double`。

本批安排四类托管检查。

1. [Linux 算术对照](../../tests/native/tjs-decimals.cpp)在 x86-64 上使用 64 位有效数字的 `long double` 计算中间值，覆盖固定种子的输入、正负号、第二十位、边界和范围外的控制值。启用未定义行为检查。`game-decimal-native.log` 只检验整数算法是否实现了上述规则。
2. [游戏会话](../../tests/integration/decimal-reals.test.ts)核对两份归档的脚本摘要及 396 和 340 行输入。逐值检查源码执行和编译后执行的字面量、字符串转换、存档读回。查 `game-split-saves-and-disc-audio.tap`。
3. [真实浏览器](../../tests/browser/decimal-reals.spec.ts)用表中四个输入决定剧情条件，分别读取三种存档。原有图层坐标、屏幕像素和上限判断仍须通过。
4. [独立原版对照](../../tests/probes/decimal-sdk.ts)用[整数生成](../../tests/helpers/decimal-scale.ts)的 288 个新输入覆盖二进制指数 1020、1022 和 1023。每处选六个位置，分别调整第十九位、符号、小数点与第二十位。新增 `rounding-native.json` 和 `rounding-web.json`，原有文件继续独立记录。最终以原版实际保存的值为准。

## 第 242 批已发布的其他结果

[第一次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968)对应 `93d75963b2ec8f469e9cfc4e511dd88d8224cb11`。本轮开始时工作流列表仍标为排队，部分作业已经发布归档。以下 15 份归档均已核对 SHA-256。没有整批终态。第 243 至 252 批在同一次快照中处于等待状态。

| 报告 | 观察 |
| --- | --- |
| [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17187247207)与[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17186971216) | 应用生成 85 项资源。三份类型检查日志未出现诊断。此前缺少的 `mixedCddaGame` 导出不再阻断检查。 |
| [Node](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17188177132) | 5024 项中 4995 项通过、25 项失败、4 项跳过。五份单独的 JSPI 报告合计 60 项通过。 |
| [游戏专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17188305844) | 30 份 TAP 合计 1523 项通过、17 项失败，与 Node 主套件有重叠。光盘扬声器组 34/34 通过。 |
| [扬声器及光盘布局](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17187910095) | Wave 12 项匹配。十种跨文件光盘布局各 32000 帧，切换点均为 25600，十份输出与参考的摘要相同。 |
| [原版 KAG、整数与实数](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17188180566) | KAG 原版 168/170，Web 338/346。东线与西线均未产生目标书签。普通字典释放在原版 4/4、Web 8/8 匹配，独立 Node 用例两项也通过。整数原版 2/6、Web 10/18，直接导入原版整数存档的六组匹配。参见[第 250 批修订](250-route-shifts-and-saves.md)。 |
| [浏览器直接运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17188191524) | 三个浏览器的两个后端共六组仍在菜单父子项的释放断言失败。与普通字典分开记录，参见[第 246 批](246-midi-clocks-and-object-release.md)。 |
| [原版 Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17187741795) | 72 项通过，三种 Wave 队列的计数与标签相符。 |
| [真实窗口切换](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17186398098)及离线应用 | 窗口切换 25 项通过。[Chromium 离线](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17187258879)和 [Firefox 离线](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17188510559)各 23 项通过。 |
| [影片转换](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17187747568) | 26 项通过。`legacy-media.test.ts` 文件级失败。另一组继承偏移检查 4 项通过。 |
| [追加光盘对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17188190834) | DVD 策略 4096、UDF 2.01 VAT 完成。1.02 WORM 制盘空间和 1.50 Linux 挂载检查失败。参见[第 245 批](245-standalone-video-cd.md)。 |
| 原版 KAG 与升级清单 | [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17188301121) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17187363114) 各 32 项通过，缺报和证据错误均为零。[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17186768594) 下载服务多次返回 HTTP 500，GitHub 直接下载接口返回限流 403，余下 32 项待取回。 |

Node 主套件失败分布为画面几何 4 项、旧影片 1 项、菜单 2 项、MIDI 主音量 3 项、对象复活 4 项、追加光盘 3 项、Wave 与其他声部增益 1 项、启动盘补丁 2 项、字体 1 项和 KAG 路线 4 项。仍需补收普通浏览器和游戏库执行清单。独立的 96 项兼容性检查与这两套浏览器检查分开统计。

从本批起，[兼容性工作流](../../.github/workflows/compatibility.yml)在原有完整归档之外发布 `inventory-compatibility-<浏览器>`。后续批次可先取构建信息、类型检查日志及逐项清单，按需再取完整现场。若工作流中断、缺失 `current-inventory.json`、提交不符或有项目未报，均不计为全部通过。

第 253 批的代码和新增验收等待 GitHub 托管运行。
