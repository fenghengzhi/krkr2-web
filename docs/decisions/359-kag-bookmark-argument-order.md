# 第 359 批　读回带有游戏自定义字段的 KAG 宏书签

本批实现和新增用例待 GitHub 托管验证。

## 读档规则

[原版 KAGParser 保存](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L478-L531)每一层生效的宏参数字典。[恢复时](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L722-L790)读取 `macroArgs`、`macroArgStackDepth`，检查深度后继续恢复调用栈。游戏可以在书签字典中附上自己的路线表、对象和属性。

Web 版额外用 `macroArgNames` 记录同一属性在标签里出现的顺序。例如 `coach=first gate=A coach=night` 只有一个最终车厢值，转发参数时 `taglist` 仍应保留两次 `coach`。旧实现会直接读取游戏的同名字段，再把整个值交给宿主。这样会执行属性 getter，私有对象或循环引用也可能中断读档。

- [原生桥接](../../native/tjs2/bridge.cpp)只在有活动宏时检查普通字典自身的可见成员。枚举时跳过属性调用，避免在缺少字段时触发脚本的缺失成员处理函数。读取[实际数组内容](../../native/tjs2/action-events.inc)时不调用脚本下标和 `count`。外层数组长度须等于参数字典数。每行仅接受字符串，逐行独立复制。一次读档至多检查 100000 个名称，超过剩余额度的行使用字典字段顺序。
- [TJS 状态](../../src/engine/tvp/kag.ts)负责浅复制参数字典，并为每次存档生成独立的名称数组。有效的重复键保留，缺少排序信息或行内混入其他类型时，从该行对应的参数字典重新取得字段名。保留旧版交替键值数组的 `Dictionary.assign` 行为。缺少新接口的[旧内核](../../src/engine/kag/service.ts)也按字典顺序读取，无法从单个字典恢复重复键位置。
- [解析器](../../src/engine/kag/parser.ts)在这一步只接收实有字典数与声明深度，核对两者和最终安装的字典总数。沿用 4096 层上限，栈深度不一致仍报 `TVPKAGMalformedSaveData`。合法的游戏字段若恰好也叫 `macroArgNames` 且符合这一数组格式，会被视为排序提示。提示不能改变字段值。

## 托管验证场景

1. [共用场景](../../tests/helpers/kag-bookmark-order.ts)从出发页的两层宏进入另一份剧情文件，在码头存档。读回后检查夜班车、检票口、原值为 9007199254741029 的票号、返回原章节和外层宏的京都出发地。六个原版与 Web 共用用例覆盖抛错属性、私有解析器对象、循环引用、旧式交替键值、带路线索引的磁盘存档和空参数栈。
2. [源码和字节码](../../tests/integration/kag-native-bookmark.test.ts)覆盖修改输入书签或后续快照、只损坏内层顺序、深度报错后重试。检查两次转发都保留重复名称与新增票号。[浏览器](../../tests/browser/kag-macro-bookmark.spec.ts)在导出和重开游戏后读取文本及二进制两份书签。
3. [原版写入](../../tests/probes/kag-sdk.ts)的路线索引存档按 SHA-256 绑定，Web 单独载入原件。[Web 导出](../../tests/integration/native-saves.test.ts)在已有 BMP 缩略图的偏移 62 写入书签和嵌套的车票进度。[Windows 回读](../../tests/probes/native-save-transfer.ts)保留原有像素与 Alice 的检查，并对两种模式逐一核对车票路线。

## 历史托管记录

取回时，[第 358 批 Tests 442](https://github.com/fenghengzhi/krkr2-web/actions/runs/50894752696) 的 `d3e86dcc` 仍在等待调度。以下是旧提交的结果。本次下载制品时公共下载服务返回 HTTP 500，GitHub 直接下载需要登录。以下新增数字来自 GitHub 作业摘要，未将摘要当作已核对 SHA-256 的逐项日志。保留原有逐项记录和本次待补取的制品编号。

### 第 333 批

[Tests 417](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689) 对应 `a8c27886`，取回时显示排队，已登记 121 个制品。下表列出本次新增的八份浏览器作业摘要。

| 作业 | 通过 | 失败 | 跳过 | 待取日志 |
| --- | ---: | ---: | ---: | --- |
| [Chromium 普通 1/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070646147) | 494 | 4 | 0 | [17478171221](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17478171221) |
| [Chromium 普通 2/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070646162) | 492 | 0 | 0 | [17475944368](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17475944368) |
| [Chromium 普通 3/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070646355) | 568 | 0 | 0 | [17475789587](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17475789587) |
| [Chromium 普通 4/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070646253) | 400 | 7 | 6 | [17477236762](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17477236762) |
| [Firefox 普通 1/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070645902) | 250 | 4 | 1 | [17475209813](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17475209813) |
| [Firefox 普通 6/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070645766) | 318 | 0 | 0 | [17476759380](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17476759380) |
| [WebKit 普通 8/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070646132) | 243 | 1 | 2 | [17477788751](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17477788751) |
| [Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070646089) | 253 | 0 | 0 | [17478760000](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17478760000) |

- 加上[已核对的四组普通浏览器日志](358-paintbox-release-and-choice-bookmarks.md)，11/20 组共 3702 项，其中 3662 项通过、31 项失败、9 项跳过。逐项日志仍为 4/20 组，897 项通过、15 项失败。保留离线应用 46/46、两份独立兼容清单各 32/32、工具类型检查失败与 Node 集成第 1 组缺 72 个文件的记录。
- 新增失败包括 Chromium 和 Firefox 的八项自定义光标、Chromium 四项虚拟机控制台和三项条件配乐，以及 WebKit 一项环绕声。[第 337 批](337-kag-containers-and-game-diagnostics.md)和[第 338 批](338-stationary-cursors-and-smooth-choices.md)已分别调整控制脚本、光标和条件配乐。
- WebKit 的 Asyncify 源码用例记录 `queued=4096`、`suffix=0`、`base=4488`、`barrier=136`。采集工具等待发送的队列已满。该提交早于[第 353 批](353-wave-device-frames-and-menu-input.md)把暂停与切歌移到录音传输和频谱分析之前的调整。仍需后续日志确认。

### 第 282、283 批

[第 282 批 Tests 366](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957) 对应 `81de5bad`，最终失败。[WebKit 普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/job/156974626669)摘要有 226 项通过、22 项失败。通知、逐层返回、路线标志各失败 4 项，文字与下一页失败 8 项，旧影片失败 2 项。通知、返回和路线记录中可见等待目标文字超时。没有据此归因于本批处理的字段问题。待补取[逐项日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17477269304)和[详细归档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17478361326)。

- 结合[此前 19 组逐项结果](358-paintbox-release-and-choice-bookmarks.md)与最后一组摘要，20 组普通浏览器合计 5382 项，5193 项通过、182 项失败、1 项超时、6 项跳过。游戏库共 684 项通过、24 项失败，离线应用 68/68，独立兼容清单 96/96。保留工具类型检查失败、原版对照失败和 Node conformance 中断。

[第 283 批 Tests 367](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071) 对应 `0fdf7117`，取回时登记 58 个制品，尚未收到浏览器逐项日志。[应用构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157097677040)成功，[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157094292238)失败。GitHub 标注了七处错误，涉及影片时钟、两份 Vorbis 测试、Nero 参考读取和跨后端存档。[第 285 批](285-low-memory-scenes.md)修改了这些位置。待补取[构建日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17478981486)与[工具日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17476533802)。
