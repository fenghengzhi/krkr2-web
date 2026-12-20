# 第 297 批　片头画面、片尾剧情事件与集成测试覆盖

第 297 批的实现待 GitHub 托管验证。保留[第 296 批未取回附件时的记录](296-multilevel-zip-releases.md)。本次补收了第 293 批和第 273 批的部分报告，没有将整批判为通过。

## 从静音预播返回片头

[第 293 批 Chromium 普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17382799149)的 JSPI 源码停止用例中，影片在 2485.1 毫秒开始播放。测试在 4586.1 毫秒放行了延迟的首帧通知。媒体时钟为 2.100647 秒，独立画布读出的编号却是 1。播放器随后从 2.102112 秒定位到 1 秒再回到零，停止时撤销一个通知，未留待处理的通知。失败发生在检查测试输入的帧号时。追踪文件 SHA-256 为 `5a7e859683a94d069d7f98678c09e0469ff863e73b48382fac6b2ab66afed8f4`。

- [浏览器用例](../../tests/helpers/video-delayed-opening.ts)在真实时钟到达后继续读取独立画布，记录每次帧号。只有取得指定编号或混合模式的蓝色画面才放行原通知。没有相应输入时仍会失败。保留对真实时钟、完整像素、两张图层、帧计数和停止清理的断言。
- [播放器](../../src/backends/video/browser/host.ts)在停止静音预播前记录正在播放的时钟。如果此前已进入后续画面，暂停却显示首帧区间内的时间，就不能复用旧首帧。即使时钟退到区间内部也需要新的浏览器画面通知与递增的提交计数。可以定位时，先在私有解码器内访问另一幅画面，避开暂停前后的两个采样位置。[判断条件](../../src/backends/video/browser/first-frame-recovery.ts)保留时钟始终为零时原来的连续播放时长检查。
- [新场景](../../tests/browser/video-delayed-opening.spec.ts)在解码到第 1 或 2 帧后让暂停读数退回 0.25 秒。要求先进入另一幅画面再回到第 0 帧，游戏只能看到恢复后的片头。适用 Asyncify、JSPI、源码和字节码。第 293 批的原始追踪并没有发生这次额外注入的非零回退。

## 片尾画面与场景切换

[第 292 批 WebKit 普通第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17307469429)的 `video-frame-cue` 在取消提示和改到第 8 帧时都收到了正确的回调。第三段在 11272 毫秒从零播放，14626 毫秒暂停并自然结束。被动观察的宿主画面计数始终为 23，最近一次画面时间始终为零，未收到 `frame-cue-done:tail:1:pause:-1`。这能确认播放器没收到需要的通知，不能据此推断浏览器内部是否完成解码。按范围取回 `trace.zip` 并读回成员，未核对 175 MiB 整包。该追踪的 SHA-256 为 `2e99e0f594b48d45c3a8f243821e254e02d03e866bceb9a20cedfda149e6cda4`。

[图层影片](../../src/backends/video/browser/layer-readback.ts)只对唯一的末帧时间戳、帧率换算与结束时间相符、脚本仍等待该帧的情况增加处理。排除循环播放、片段循环和准备播放。

1. 已经交付过播放画面，但时钟走过至少三幅画面和 250 毫秒而没有新通知时，如果尚未到最后一幅，重新请求一次真实画面。
2. 上一幅仍在等待窗口回执时，只暂存最后一幅的真实时间戳。回执到达后，若仍属于当前影片和当前播放，才读取图像。切换影片、定位和停止撤销旧请求。
3. 自然结束时如果还缺少末帧通知或回执，最多再给 350 毫秒。只允许真实提交触发画面回调。脚本先得到 `onFrameUpdate`，再按当时的设置决定 `onPeriod`。超时只结束影片。页面挂起后返回不得从头重播已结束的影片。

[实际剧情按钮](../../tests/browser/video-frame-cue.spec.ts)保留原始四轮场景，另将第 17 帧的真实通知延至浏览器报告结束后交付。检查脚本内两层颜色、完整像素、回调先后和次数。[宿主检查](../../tests/helpers/web-video-lifetime.ts)覆盖迟到的画面、迟到的回执、重新请求、缺失的画面、停止、切到后台和重新定位，复查旧通知和资源回收。

## Node 集成测试

[第 293 批 Node integration](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/job/156329326548#step:7:1111)的作业注释确认退出码为 143。测试步骤持续 133 秒，执行记录检查及报告上传均跳过。[第 273 批合并套件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/job/156328595491)也报告 143。均无法据此认定中断原因、完成的文件数或未上传的断言结果。

[Tests 工作流](../../.github/workflows/test.yml)一次推送仍发起一批。构建时保存完整清单，同时按原文件顺序轮流分配给四个独立的 GitHub 托管 Ubuntu 作业。每组保留原测试时限、进程记录、TAP、故障现场和[文件检查](../../scripts/report-node-files.mjs)。任意一组失败都不取消其余组。

[汇总](../../scripts/report-integration-coverage.mjs)独立读取当前提交的集成测试目录，要求四份报告对应同一提交和运行，记录各自尝试编号。每份报告中的文件必须与分组计划一致，每个文件都要有且仅有一套登记、开始、结束记录，且在全部分组中只出现一次。仅在覆盖完整时汇总 Node 的统计，缺失、重复、取消、失败分别保留。查看 `node-reports-integration-1-of-4` 至 `node-reports-integration-4-of-4` 及 `node-integration-coverage`。作业状态本身仍须成功。

## 第 293 批的已发布结果

[Tests 377](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676)，首次运行，`3d5f9c078cf2cecd0e75e0c3b22215356406cc71`。已下载下列报告，按 GitHub 公布的 SHA-256 核对归档。浏览器按计划与实际结束的用例 ID 比对。已收的 9 组均有结束记录，计划与实际 ID 一致，没有重复结束。

| 已收分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| Chromium 普通 [3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17382799156)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17383413458) | 887 | 1 | 4 |
| Firefox 普通 [4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17383237025)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17383287842)、[6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17382987517)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17382858309) | 907 | 4 | 0 |
| [Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17382654285) | 244 | 0 | 0 |
| [Chromium 离线](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17381199066)、[Firefox 离线](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17381674049) | 46 | 0 | 0 |

- 普通浏览器已收 6/20 组，1794 项通过、5 项失败、4 项跳过。延迟片头在 Chromium 通过 11/12，Firefox 通过 12/12。两者的 ZIP 重试均通过 3/3，软件窗口均通过 9/9。另有独立的 [Linux WebKit 软件窗口](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17382046959)通过 35/35。Chromium 游戏库包含 50 项光盘启动和 16 项入口与分支恢复。
- [Firefox 声音现场](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17383566197)四种配置都在前台录音后等待可信切页事件和混音器回执超时。Asyncify 源码场景只记录到 `focusin`，切换命令列表为空。该版早于[第 295 批的切页修订](295-wave-events-and-tab-activation.md)。
- [加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17381569043)的 39 份 TAP 合计 2092/2092 通过，无取消或跳过。多次录制光盘 22/22，入口与分支 56/56，排版与片头 125/125。[Node conformance](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17381678792)的 298 个文件记录完整，3214 项通过，6 项跳过。不能把不同作业中重复的用例相加作为独立覆盖数。
- [KAG](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17381557871)原版结果 191/191 匹配。Web 结果 390/390 匹配，日志只有 14/18 匹配。源码和字节码中的 `trace-label-cache`、`trace-arguments` 均有差异。此作业仍失败，等待第 294 批复查。
- [原版注册表](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17379904607)和[光盘查找](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17380114871)分别匹配 3 行、5 行。[光盘启动](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17380956694)、[启动配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17380592787)及[存档转移](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17380847771)的比较记录完整。它们没有验证第 296 批新增的多层发行包。
- [Windows 声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17380875734)为 55/72，17 项均标记 `no-sound-driver`，DirectSound 创建报告 `88780078`。进程退出码为零不代表声音对照通过。[Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17380433908)为 72/72。
- [独立 UDF](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17381499538)中非零起点会话、两张策略 4096、追加外置表的 VAT 1.50、VAT 2.01 均完成对照。仅原始内嵌 VAT 1.50 在 Linux `7.0.0-1020-azure` 的只读挂载报无法读取超级块，返回 32。`udfinfo` 和 Web 读回成功，独立作业仍失败。
- [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17381231111)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17381335937)、[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17380604357) 的兼容清单各 32/32，均无证据错误。工具类型检查仍有已记录的三条错误，见[第 294 批](294-kag-console-and-font-replacement.md)。

## 第 273 批补收

[Tests 357](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971)，首次运行，`6b2cd9aeaa1e500ffff4d09fd72c12d4514ac0bd`。已核对 24 份浏览器日志的归档 SHA-256，计划与结束 ID 对应，均有结束记录。

| 已收分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| Chromium 普通 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17382985011)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17383171417)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17381652185)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17381766731) | 1712 | 40 | 4 |
| Firefox 普通 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17381578197)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17382728474)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17382392940)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17382615816)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17381119244)、[6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17381593180)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17381927829)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17381448266) | 1707 | 48 | 1 |
| WebKit 普通 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17382578289)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17383262537)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17381049862)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17382012343)、[6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17381679479)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17382601090) | 1261 | 31 | 1 |
| [Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17382800636)和 Firefox 游戏库 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17383358865)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17382148763) | 454 | 16 | 0 |
| [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17380459684)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17381270837)、[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17382516508) 离线 | 68 | 0 | 0 |

普通浏览器已收 18/20 组，共 4680 项通过、119 项失败、6 项跳过。[游戏专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17380278596)共 1779 项通过、66 项失败。[Windows 声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17381080058)同样有 17 项缺少驱动，[Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17381025114)匹配 72/72。[独立 UDF](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17381250267)同样只有原始 VAT 1.50 缺少 Linux 挂载读回。三份兼容清单各通过 32 项，工具类型检查失败。

取回时第 273、293 批仍无整批终态。第 274 至 283 批以及[第 294 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806)、[第 295 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532)、[第 296 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842)等待调度。下次按实际发布的工作流报告补收，不以推送、排队或缺测作为通过依据。
