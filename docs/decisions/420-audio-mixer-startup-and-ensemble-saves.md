# 第 420 批　启动游戏时的混音器故障和合奏存档

本批实现、浏览器用例和工作流修订均待 GitHub 托管验证。

## 合奏游戏没有进入第一段

[第 383 批 WebKit 第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17581733616)运行 Asyncify 和源码时，压缩 XP3 中的 MIDI 合奏游戏没有发出首条 `band-Together-play` 消息。终端摘要只显示了退出时页面未变回待机。[详细归档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17583545887)共 32,942,319 字节，分五段取回并核对 SHA-256。跟踪中能辨认出两个不同的失败。

- 页面请求混音模块，HTTP 状态 200。应用依次记录 `AudioWorklet processor failed`、`Execution cancelled` 和 `Audio cancellation failed`。首条播放消息等待了约 25 秒，尚未开始测量两声部的相位。
- 清理时点击停止，页面随后仍为「运行失败」，等待待机的断言又超时。跟踪中另有一次读取 1 × 1 画布失败的提示，无法确认它与音频故障有关。

同一提交的 WebKit 其余三个组合通过，Chromium 和 Firefox 分别通过四个组合。旧跟踪没有记录处理器在接收哪些命令前后出错，不能确定当时是否仍能安全更换混音器。

## 什么时候能更换处理器

[音频宿主](../../src/backends/audio/web/host.ts)原先把刚创建的节点立即交给其他操作。处理器报错会停用整个设备，关闭时再发送的暂停也会收到同一个错误。本次把收到设置确认前的节点单独保存。

1. 在已有 `AudioContext` 里加载一次模块，先安装错误和消息监听，再连接输出。新节点只能收到游戏与页面的合并暂停状态、总音量、Wave 后台音量。等待回复期间如有变更，重新同步最新值。创建声音、载入 PCM 和 MIDI 消息都等到设置确认完毕。
2. 仅当准备阶段收到 `processorerror`，才断开空节点、关闭端口，在同一设备上再建立一次混音器。两次尝试共用模块加载完毕后 15 秒的活动时间。页面冻结时暂停计时，收到回复时仍检查截止时间。旧端口迟到的回复、统计和回调不能进入新节点。
3. 控制命令明确返回错误时保留原错误。第二个节点也出错、超过时限或已经向游戏提供混音器后出错，都不能再自动替换。已经转交的音频数据、播放位置、流请求和脚本事件无法靠重发命令安全复原。
4. 永久失败时保留首要错误，结束等待，释放节点并清空正在使用的流计数。后续清理中的暂停、卸载和关闭声音可以结束，新的播放命令仍会失败。断开或关闭端口本身的异常会由宿主关闭报告。[页面音量表](../../src/app/app.ts)的 `data-mixer-startup-error` 保留第一次启动故障，恢复后也能取到。

[设备时序用例](../../tests/browser/audio-lifetime.spec.ts)通过[受控设备和真实消息通道](../../tests/helpers/web-audio-lifetime.ts)检查并发创建、关闭其中一个声音、旧回复与新序号相同、替换期间关机、连续故障、PCM 已移交、设置被拒绝以及 14999 和 15001 毫秒的边界。前一种计时另经过 60 秒模拟冻结。

[MIDI 游戏用例](../../tests/browser/midi-intervals.spec.ts)保留四种正常组合，另在 Asyncify 源码和 JSPI 字节码下各增加一次受控故障。首个真实混音节点第一次回复时，测试派发一个处理器错误事件。重开时不再注入。检查第二个节点的真实双声道输出、半周期错位、点击存档、刷新读档、源位置和导出的 `ensemble.kdt` 原始字节。启动、录音、停止和 Worker 退出分别保留错误。该场景不能复现浏览器内部产生错误的原因。

## 独立过场检查

[第 393 批过场转换](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/job/157931450167)在准备 FFmpeg 的步骤达到 12 分钟作业时限，尚未下载转换模块和影片，也没有运行后续画面、音频和字幕检查。已保留这次取消。

[工作流](../../.github/workflows/test.yml)的影片制样与独立读回现在共用[原先用于 Wave 的安装脚本](../../scripts/prepare-wave-reference.sh)。优先使用已有的 FFmpeg 和 ffprobe，缺少时分开限制索引与软件包下载时间，首次下载失败后改用 Ubuntu 归档源。准备步骤上限为六分钟，分别记录到 `movie-ffmpeg-setup.log` 和 `cutscene-ffmpeg-setup.log`。过场检查的作业时限和通过要求不变。

## 本次取回的托管结果

两批均为首次运行的中途快照。本批新增下载的归档均核对了 GitHub 发布的 SHA-256。浏览器逐组核对提交、构建、用例编号、计划和实际结束事件。较早记录见[第 419 批](419-window-menu-layout-and-chapter-paging.md)。

### [第 393 批 Tests 477](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750)　`90249151`

89 个作业中 50 个成功、8 个失败、1 个取消、12 个执行中、18 个排队。新增 21 份归档，累计 27 份。[生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17580158321)成功。

[原版与 Web 书签对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17580978305)源码、字节码各 262/262，原始日志字节未完全相同。[第 393 批](393-kag-branch-fields-and-chapter-returns.md)新增的 `live-scan-branch`、`live-scan-branch-eof`、`live-scan-branch-stop` 及三个 `routing-anchor` 场景两种模式均相符。选中分支后收到清理过的字段，重名标记插入后返回第三页，错位的无名标记报告 `lost-position`。返回对象 44/46。两次 `menu-construction` 中原版四个错误构造均为 `EAccessViolation`，Web 返回两个所有者错误和两个窗口错误。

| Node 报告 | 完整文件数 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| [一致性](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17583090100) | 317/317 | 3586 | 3 | 7 |
| [集成 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17582428001) | 74/74 | 490 | 0 | 0 |
| [集成 2 前半](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17583330122) | 37/37 | 310 | 0 | 0 |
| [集成 2 后半](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17581432623) | 37/37 | 348 | 0 | 0 |
| [集成 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17582746926) | 74/74 | 611 | 0 | 0 |

- 集成已收 222 个不同文件共 1759 项通过。此前多次中断的第 2 组这次两半齐全。前半 `midi-sustain` 2/2，后半 `text-stream-errors` 8/8。[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/job/157931451048)取回时仍在执行，完整覆盖清单待收。
- 一致性中 `kag-return-address` 3/3。三项失败均来自 `video-fragment-duration` 的开放音频剪辑和两种编辑表。[加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17583580587)的 40 份 TAP 共 3791 项通过，同三项失败。[独立诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17580513526)的 16 份 TAP 为 251/251，单列。
- [运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17580288984) 6/6，[Chromium 窗口活动](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17581736507) 31/31。[Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17582850708) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17579889547) 兼容清单各 32/32，两项作业仍在类型检查失败。[Firefox 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17583190439) 24/24。
- [JPEG](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17581032414) 43/43，[Wine 声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17581557365) 83/83，缓冲配置 8/8。[原版启动盘](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17580573719)六行齐全，[卷名查找](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17580938180)五行相符，[原版读回 Web 存档](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17581696903)六行齐全。[独立 UDF 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17582191678)中原始 VAT 1.50 在 Linux 挂载时无法读取超级块，Web 和补齐后的检查完成。

### [第 383 批 Tests 467](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779)　`c9eb4de3`

89 个作业中 49 个成功、23 个失败、4 个取消、2 个跳过、4 个执行中、7 个排队。新增 8 份分组日志和一份详细跟踪，累计核对 42 份归档。

| 新收分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [Chromium 普通 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17581987719) | 538 | 0 | 0 |
| [Chromium 普通 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17580023306) | 617 | 12 | 0 |
| [Firefox 普通 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17582900768) | 353 | 8 | 0 |
| [Firefox 普通 7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17579998209) | 170 | 1 | 0 |
| [WebKit 普通 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17581733616) | 266 | 1 | 0 |
| [Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17582271107) | 265 | 0 | 0 |
| [Firefox 游戏库 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17581084231) | 134 | 0 | 0 |
| [Firefox 游戏库 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17580618602) | 131 | 0 | 0 |

普通浏览器已收 10/20 组，3431 项通过、35 项失败、7 项跳过。游戏库 3/5 组 530/530，离线应用仍为 2/3 组 48/48。新增取消的 WebKit [普通 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/job/157903091110) 和[游戏库 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/job/157903091428) 均未执行步骤。

Chromium 新增四项列车读档等待 `reopened` 超时。两种浏览器各八项分片影片检查失败，Chromium 记录到首个可定位时刻相差约 0.167 秒。Firefox 独立校准的六个 `inherited` 视频元素都没有报告首帧。WebKit 的合奏游戏见本文开头。

[第 419 批 Tests 503](https://github.com/fenghengzhi/krkr2-web/actions/runs/51142151124)取回时仍在排队。
