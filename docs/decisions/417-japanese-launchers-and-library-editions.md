# 第 417 批　日文程序名、分卷发行包和游戏库重开

本批实现和新增检查待 GitHub 托管验证。

## 从选择版本到恢复书签

玩家输入 `Stories.zip>本編/ゲーム.zipx>Release/プレイヤー.exe` 时，文件目录里的「ゲ」可能由「ケ」和组合浊点组成，「プ」也可能由「フ」和组合半浊点组成。程序旁的 `プレイヤー.cf` 则可能使用单个字符。[第 379 批](379-storage-spelling-and-webkit-startup.md)已处理游戏运行期间的资源查找，[第 382 批](382-japanese-save-transfer-and-kag-resume.md)处理存档。检查启动代码时发现，选择发行包、XP3 或启动配置时仍有多处只比较了小写字符串。

### 查找顺序

- [选择程序和项目目录](../../src/engine/storage/project.ts)先找原有拼写，再按原有小写规则查找，最后才用小写后的 NFC 查找唯一候选。保留同一优先级的所有重名记录。出现歧义时报告错误。[匹配函数](../../src/engine/storage/spelling.ts)只用规范化结果查找，返回原始对象。半角假名仍为独立名称。
- [查找入口](../../src/engine/storage/distribution.ts)时，单文件名和带目录的自定义脚本都可以识别外层目录，原有拼写的匹配仍有优先权。按程序推断目录时，采用实际命中的文件路径。明确指定程序目录时，检查程序与该目录是否相符。查找 `data.xp3` 等原版默认文件仍限定在已确定的目录中。[单独命名的 XP3](../../src/engine/storage/named-xp3.ts)只查索引，保留多个候选、入口优先级和伴随资源包的限制。
- [分卷发行包](../../src/engine/storage/edition-archive.ts)和[外置补丁](../../src/engine/storage/external-patches.ts)根据完整归档或第一卷确定具体拼写。使用这个拼写对应的分卷组，缺了一卷时不能向仅有规范等价关系的另一套归档借卷。手动填写多层 `ZIP>XP3>目录/` 时保留输入来源，游戏库只保存已解析的实际路径。重开时逐层要求对应的 ZIP 仍然存在。
- [程序选择提示](../../src/player/launcher-configs.ts)与[运行时配置](../../src/engine/system/project-config.ts)在同一个安装目录内按相同规则匹配文件名。若 `.cf` 对应多个同级候选，不显示该配对，明确启动时报告歧义。已导入的 `.cfu` 仍从配置指定的用户目录读取。归档别名不会作为程序旁的配置生效。

这是 Web 导入时的兼容处理。游戏和存档标识仍使用导入文件和选定项目的实际路径，没有迁移旧存档。分别导入两套物理文件，即使名称显示相同，也可能得到不同的游戏标识。光盘内部的文件系统、解码旧文件名使用的代码页、分卷拼接规则均未修改。

### 检查内容

| 范围 | 要求 |
| --- | --- |
| [程序和入口](../../tests/conformance/distribution.test.ts) | 散装游戏、附说明文档的 ZIP、指定目录、自动识别和自定义脚本按同一规则选择。调换文件次序，检查精确命中、同名冲突和两个相似目录中的不同程序 |
| [版本与补丁](../../tests/conformance/nested-distribution.test.ts) | 原名能单独打开两个等价版本，第三种歧义写法报错。缺卷、重开时某层 ZIP 改名都应失败。多层分卷补丁重开后逐字节比对 |
| [配置](../../tests/conformance/project-config.test.ts) | 读取实际程序旁的 `.cf` 和用户目录的 `.cfu`。另外放入错误目录、归档别名和同名配置，检查提示与实际读取是否一致 |
| [源码和字节码](../../tests/integration/nested-distribution.test.ts) | [日文合集](../../tests/helpers/edition-story.ts)内的正式版和体验版都安装到 `Release/`。正式版两卷倒序存放，另有安装器和错误的外层配置。分别保存东、西两条路线，在全新会话中恢复，检查标识、剧情标签、书签字节和退出清理 |
| [游戏库](../../tests/library-browser/launcher-map.spec.ts) | Asyncify 和 JSPI 分别用源码及字节码运行。通过界面指定程序、点击游戏按钮、保存两个版本并刷新。启动框仍写着体验版时，从游戏库打开正式版，要求两次读档分别返回东、西路线 |

## 取回的历史结果

### [第 382 批 Tests 466](https://github.com/fenghengzhi/krkr2-web/actions/runs/50978365461)　`c81cb592`　最终失败

54 个作业全部结束，29 个成功、4 个失败、1 个取消、20 个跳过。在[上次记录](416-video-cues-and-chapter-redraw.md)的基础上新增两份已核对摘要的归档，累计八份。

[独立 IJG 输入作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50978365461/job/157875223103)达到 15 分钟上限，在准备固定输入时取消。[归档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50978365461/artifacts/17578455504)只有 7665 字节的 `toolchain.log`，末行仍在下载 Ubuntu 的编译工具包。[构建作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50978365461/job/157895893442)因缺少完整 JPEG 输入而失败。[构建日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50978365461/artifacts/17577401455)产生了部分清单，不能据此认定整项构建成功。原版 JPEG 对照、Node 主套件、浏览器与游戏库均未执行。该批跨版本存档复制仍需看后续提交的同名用例。[第 411 批](411-game-palette-recovery-and-image-fixtures.md)已增加独立输入作业的恢复路径。

### [第 383 批 Tests 467](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779)　`c9eb4de3`　部分结果

取回时 33 个作业中 24 个成功、3 个失败、6 个执行中。已核对七份归档的 SHA-256。

- [原版 Windows](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17575983600)的 ERI 49/49、KAG 245/245、转场与脚本 297/297、转场透明度 102/102。返回对象 22/23，`menu-construction` 里四种错误参数均得到 `EAccessViolation`。Windows 声音 66/83，其余 17 项没有声音驱动。
- [Wine 声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17578340252)为 83/83。独立缓冲观察 7/8，`crossing-long-1000` 的首次队列读数是 5，预期 4。暂停后的 16 个单元、位置 125、标签计数 0 和随后 `RRRRHHHHHHHHHHHHR` 的播放顺序均相符。保留队列差异。
- [JPEG](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17577731644)清单 43/43，报告确认来源与提交。[注册表](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17576862174)三条匹配，[启动配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17576228100) 12/12，[扬声器掩码](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17578530144) 16/16。
- [工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17575459346)有 18 条语法错误，起于 `menu-lifetime-coverage.ts` 第 11 行，后续改动见[第 389 批](389-retained-chapter-panels-and-fragment-headers.md)。生产构建和本批全屏、菜单功能尚未收到结果。

### [第 392 批 Tests 476](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033)　`da1f1393`　部分结果

取回时 89 个作业中 62 个成功、13 个失败、6 个取消、4 个执行中、4 个排队。新增六份报告和一份 Firefox 跟踪，累计核对 42 份归档。六份新增报告的运行、提交、构建、计划和结束编号相符。

| 新增分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [Chromium 普通第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17577192043) | 547 | 0 | 0 |
| [Chromium 普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17576119646) | 557 | 0 | 0 |
| [Firefox 普通第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17575504046) | 373 | 6 | 0 |
| [WebKit 普通第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17577770797) | 169 | 0 | 0 |
| [Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17578180206) | 265 | 0 | 0 |
| [Firefox 游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17576169757) | 131 | 0 | 0 |

普通浏览器累计 11/20 组，3997 项中 3976 项通过、14 项失败、7 项跳过。游戏库 2/5 组 396/396，离线应用 2/3 组 48/48。除先前记录的系统 WKWebView，WebKit 普通[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/job/157857840190)、[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/job/157857840706)、[第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/job/157857840148)、[第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/job/157857840676)和[离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/job/157857840857)也在执行任何步骤前取消。

[Firefox 第 6 组跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17576129580)归档长 19,729,022 字节。四个延迟配音场景均在片长 6.5 秒时得到时间为 0.5 秒的首帧。初次读取和失败时仅能在 0.5 至 6 秒之间定位，媒体记录丢失数都是零。该条件与[第 407 批](407-short-voice-and-fragment-index-clocks.md)的短音轨片尾处理相符。同组 `opening-retry` 和 `opening-retry-drift` 均在回零前后收到两次 0.043 秒画面，提交计数依次为 7 和 8，对应[第 416 批](416-video-cues-and-chapter-redraw.md)修改的判断。该提交中 Chromium 和 Firefox 的 `video-audio-tracks` 各 44 项通过，仍保留 Firefox 第 7 组直接打开原始分片影片的校准失败。

[第 416 批 Tests 500](https://github.com/fenghengzhi/krkr2-web/actions/runs/51130580379)取回时仍在排队。后续改动的结果与上述记录分开核对。
