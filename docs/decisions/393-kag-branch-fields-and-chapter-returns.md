# 第 393 批　条件选章、跨文件返回和集成测试分组

这批改动待 GitHub-hosted Actions 验证。文中的已收结果来自第 377 批和第 388 批的首次运行，不能作为本批通过的证据。

## 选中分支后清除条件标签的字段

[原版 KAGParser](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1394-L1430)复用一个标签字典。每次进入解析循环时先清除字段，再处理打断、文件末尾、标签和行内脚本。游戏可以保留上次收到的字典，在表达式和回调里检查或修改它。

[原版的 elsif](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1746-L1775)能在前一分支被排除时重新开启一段剧情。Web 版曾在读取属性后记下字典是否已交给 TJS。此时 `@elsif` 可能还未执行表达式。等表达式把字典交给脚本并选中了分支，之前记下的状态已经过期。下一行的 `onLabel` 或 `onScript` 可能读到条件里的 `target` 和表达式写入的 `storage`，从而沿用错误的章节地址。

[解析循环](../../src/engine/kag/parser.ts)现在保留本轮的标签状态，在下一轮开始时才决定是否清除 TJS 字段。仍允许同一轮的多个行回调共同填写即将发出的标签。表达式抛错时保留当时的字段供脚本处理。正常消耗最后一行后须清理。若调用前就已读到末尾，则不清除上次的结果。

- [原版与 Web 共用的场景](../../tests/helpers/kag-line-callbacks.ts)让条件先提供 `*night`，再写入 `rejected.ks` 和一个乘客对象。下一行的标签和行内脚本要能独立选择 `scan-platform.ks` 的 `*gate`。另查连续条件、只有行内脚本、条件在末行成立和抛错后恢复。
- [原版书签对照](../../tests/probes/kag-sdk.ts)增加 `live-scan-express.tjs`。Web 版直接读取原版文件，检查被调章节、回到调用者时的 `EXPRESS`、跳过未选中的 `else` 与最后的调用深度。[独立会话](../../tests/integration/kag-live-tags.test.ts)还要交替读取两条路线的 Web 书签。
- [原版 KAG 模板](../../tests/browser/kag-live-tags.spec.ts)保留之前的普通线路，新增条件线路。在 Asyncify、JSPI 的源码和字节码组合下点击链接、存档、改变分支、读档、重启再读档。保存时核对调用者、标签、嵌套层数和已命中分支，重启后核对导出的存档字节与画面上的章节。

## 跨文件调用的返回地址

[原版标签索引](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L176-L228)只给至少两个字符的标签建别名。`*|第二页` 可以沿用前面的名称。单独一行 `*` 没有可跳转的名字，但[保存返回位置](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1244-L1295)时仍在这一行停止向前查找。旧实现会越过空别名，导致返回位置和原版不一致。

[场景索引](../../src/engine/kag/scenario.ts)在建立别名时同时记录每个标记行。调用时二分查找严格早于返回行的最后一个标记。这样可以区分文件开头、没有名字的标记和重复页名，长章节的每次调用也无需再从光标逐行向前扫描。返回时仍按[原版的同步检查](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1312-L1339)比对原始行文。若书签与当前剧本错位，保留调用记录并报告 `TVPKAGReturnLostSync`。

[三条对照路线](../../tests/helpers/kag-routing.ts)检查首行调用、无名标记后的错位，以及同名页面前插入两行后返回第三页。[长章节检查](../../tests/conformance/kag-return-address.test.ts)在生成 128 组重复页名时独立记录每个预期地址，随后正向和逆向读取，包含末尾位置与首次省略名称的错误重试。

## Node 集成第 2 组的执行记录

[第 377 批第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/job/157509373591)运行测试约 91 秒后退出码为 143，后续清单、转储和上传步骤都跳过。[第 388 批第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/job/157469501505)也以 143 退出，末条进度记录启动 52 个文件、结束 50 个，`midi-sustain` 和 `text-stream-errors` 尚在运行。没有足够证据把中断归因于其中任一文件。[第 390 批](390-passthrough-layers-midi-controls-and-movie-clocks.md)已单独调整延音采样比较。

[工作流](../../.github/workflows/test.yml)保留完整清单和原先四组的轮流分配，第 2 组的前半和后半在两个独立的托管作业执行。按本次清单，两个文件分别是该组第 37 和 52 个，分属不同作业。两份报告各自保留原始 TAP、事件、进程和文件摘要。第 1、3、4 组的报告名不变。

[分组规则](../../scripts/node-integration-plan.mjs)与[汇总器](../../scripts/report-integration-coverage.mjs)使用检出的测试目录重建期望清单。核对提交、运行、组号、分段号和每个文件的位置。缺少半组时保留其他组已结束的文件，无法给出完整测试总数。工作流要收到五份一致的报告，所有文件恰好执行一次，且全部报告成功才算通过。[汇总测试](../../tests/conformance/node-reports.test.ts)包含奇数长度、缺少后半组、错用前半组身份、伪造一致的错组清单、重复目录、进程中断和普通断言失败。

## 本次取回的托管结果

浏览器分组按各自的运行号、尝试、提交和构建核对计划与唯一结束事件。制品累计数只含已与 GitHub 公布的 SHA-256 核对的归档，包含[上批](392-classic-avi-and-opening-recovery.md)已收记录。

### 第 377 批

[Tests 461](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494) 对应 `f869257c`。取回时 59 个作业成功、11 个失败、10 个执行中、9 个排队。新增 17 份归档，累计 27 份。

| 范围 | 已收分组 | 通过 | 失败 | 超时 | 跳过 | 已收用例 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 普通 | 2/4 | 1028 | 16 | 0 | 6 | 1050 |
| Firefox 普通 | 4/8 | 961 | 9 | 0 | 1 | 971 |
| 普通合计 | 6/20 | 1989 | 25 | 0 | 7 | 2021 |
| 离线应用 | 3/3 | 71 | 0 | 0 | 0 | 71 |

- [Chromium 第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17532731330)与[Firefox 第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17532108385)各有四项显示尺寸和四项列车读档失败。尺寸消息包含两个额外的全屏字段，读档等待 `reopened` 超时。后续分别见[第 383 批](383-fullscreen-players-and-menu-motion.md)和[第 388 批](388-streamed-wave-bookmarks-and-cutscene-duration.md)。Chromium 另有八项分片影片时长失败。[Firefox 第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17530922573)直接播放 `inherited` 时六次都未取得首帧。
- [Chromium 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17529687437)、[Firefox 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17530301570)、[WebKit 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17532710892)分别通过 24、24、23 项。普通 WebKit 和游戏库尚未收到分组报告。
- [Node 一致性](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17530226536)的 316 个文件完整，3520 项通过、1 项失败、7 项独立光盘对照跳过。[加载和播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17528039411)的配乐与补丁步骤通过 74/75。两处都在条件配乐第 2000 帧结束时读到 400，期望 1200。保留两次失败，修正见[第 388 批](388-streamed-wave-bookmarks-and-cutscene-duration.md)。
- 新收[集成第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17528019685)的 74 个文件，608 项通过。[集成汇总](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17531831544)收到 222/296 个文件，三组共 1740 项通过，缺第 2 组，无重复或额外文件。
- [影片报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17529486921)的 13 份转换比较均标记完成，包含 67 条观察。转换测试 38/38，选轨 57/57，字幕 4/4。三种浏览器的完整兼容归档下载超时，改用[Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17528024516)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17529971036)与 [WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17529439443)独立清单核对，各 32/32，无未报告项或证据错误。未完整下载的文件不计入归档数。

### 第 388 批

[Tests 472](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374) 对应 `b319aa20`。取回时 61 个作业成功、21 个失败、4 个取消、2 个执行中、1 个排队。补收三份 WebKit 分组日志，累计 47 份归档。

| 范围 | 已收分组 | 通过 | 失败 | 超时 | 跳过 | 已收用例 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2140 | 14 | 0 | 6 | 2160 |
| Firefox 普通 | 8/8 | 2144 | 15 | 0 | 1 | 2160 |
| WebKit 普通 | 3/8 | 820 | 0 | 0 | 1 | 821 |
| 普通合计 | 15/20 | 5104 | 29 | 0 | 8 | 5141 |
| 游戏库 | 4/5 | 661 | 0 | 0 | 0 | 661 |
| 离线应用 | 2/3 | 48 | 0 | 0 | 0 | 48 |

新增 WebKit 普通[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17529877719)通过 271 项，实际拖入旧文件系统条目一项跳过。[第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17529664921)通过 273 项，[游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17531108235)通过 131 项。

WebKit 普通[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/job/157469502784)、[第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/job/157469503008)、[游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/job/157469502909)与[离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/job/157469503022)的作业注解均为多次未能取得托管机。按文件、行号和标题核对，WebKit 已收的普通及游戏库 952 项均在同批 Firefox 对应分组中。取消的三个分组在 Firefox 计划内分别有 271、270 和 134 项，无法据此推断它们在 WebKit 上的执行结果。普通第 3、6、7 组取回时仍待完成。

分支快照中，[第 378 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108)至[第 387 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50999503641)、[第 389 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653)至[第 392 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033)仍在等待。后续按批取回。
