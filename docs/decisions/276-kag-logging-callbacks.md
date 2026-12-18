# 第 276 批　KAG 日志回调与剧情进度

## 游戏脚本何时收到通知

游戏可以用 `Debug.addLoggingHandler` 观察剧本进度。此前 Web 端只记录章节加载消息，脚本要等当前操作结束才收到它。若游戏在跳转时读取路线、在返回时设置条件，下一条指令已经可能选错分支。

[原版 2.32stable 的加载和跳转](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L911-L1062)、[逐行选择](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1077-L1198)、[调用和返回](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1268-L1376)及[宏登记](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1643-L1666)分别规定了这些操作的顺序。[Web 解析器](../../src/engine/kag/parser.ts)按同样的时点发出消息。

| 事件 | 脚本可见的进度 |
| --- | --- |
| 加载章节 | 新文件已选中首行。分隔线和文件名一起决定是否输出。回调换章后，`onScenarioLoaded` 收到当前文件名。同章倒带只触发已加载回调。 |
| 跳转 | 已选中目标标签，列号归零。两条消息后才退出原条件和宏。 |
| 选择剧本行 | 详细模式在读取这一行的首个指令或文字前输出一次。排除分支内的行保留。注释、标签、内嵌脚本和宏展开结果不单独输出。 |
| 定义宏 | 详细模式先让脚本看到 `endmacro` 和原始宏体，再追加 `[macropop]` 并写入宏字典。 |
| 调用 | 详细模式先显示调用前的深度。剧本里的 `call` 已经越过指令结束符，此时才准备保存返回位置。 |
| 返回 | 普通返回已恢复调用方的行、列和条件，原调用仍在栈上。指定新目标的返回省略这条恢复消息。弹栈并执行 `onAfterReturn` 后，按当前级别决定是否报告新深度。 |

[解析服务](../../src/engine/kag/service.ts)和[会话](../../src/engine/session.ts)直接记录无人监听的消息。需要运行游戏代码时，[脚本绑定](../../src/engine/tvp/kag.ts)把同一解析操作停在通知处，交给[已有的日志处理器](../../src/engine/diagnostics/service.ts)。回调可以读取其他文件、保存书签或换章。回调中的新消息进入历史记录，避免递归调用监听器。处理器抛错时解除登记，取消原解析操作，并把异常还给游戏。

另按[原版方法入口](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L2280-L2385)检查五个方法的参数个数，区分缺参、参数无法转换成对象和指定了其他种类的对象。`assign` 取闭包中的解析器对象。[调试级别](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L2517-L2534)按有符号 32 位处理。首次选行和保存调用位置之前建立[章节标签索引](../../src/engine/kag/scenario.ts)，避免首个标签非法时先执行前面的指令。

## Web 边界

- 返回期间，若回调清空或替换调用栈，原返回操作报告 `TVPKAGReturnLostSync`，保留新调用。这是 Web 端的保护措施。
- 沿用[日志大小限制](../../src/engine/diagnostics/log.ts)。引擎生成的单条消息超过 256 Ki 个 UTF-16 码元时只截短消息。剧本文字和宏体仍参与完整解析。脚本直接调用 `Debug.message` 的超长检查不变。

## 本批等待 GitHub 托管验证

1. [九组共用脚本](../../tests/helpers/kag-notifications.ts)由 [SDK 对照程序](../../tests/probes/kag-sdk.ts)在 Windows 原版和 Web 的源码、字节码下执行。按 `trace-` 前缀对照 `kag/comparison.json` 和 `kag/web-comparison.json`。核对分隔线末尾空格、跨章返回、指定返回目标、宏、同章倒带、换章、异常参数和复制解析器。
2. [集成用例](../../tests/integration/kag-notifications.test.ts)在 Asyncify 和 JSPI 下核对监听器抛错、解析器失效、返回栈替换、长行和等待外部脚本时停止会话。用同一存档库重开游戏，比较书签字节和后续分支。见 `game-text-units.tap` 和 `game-text-units-jspi.tap`。
3. [浏览器用例](../../tests/browser/kag-notifications.spec.ts)从压缩 XP3 打开[渡船短篇](../../tests/helpers/kag-lantern.ts)，点击五页中的四次翻页。信号站跳转回调读脚本并保存当前调用。码头返回回调在条件判断前设置通行状态。换一个解析器读档，再次登船和返回。核对每页的状态及画布采样点、两张登船截图、日志次数及结束后的 Worker 释放。见 `ferry-pages`、`ferry-log`、`boarding`、`restored`。

## 第 246 批新增报告

取回时，[Tests 第 330 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629)第 1 次尝试仍在运行，对应提交 `593d427d4823a807b9c1ab4a47b0e5086829c97e`。本次新增 [Firefox 游戏库第 1 组事件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17219678028)和[完整报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17220935279)。两个 ZIP 的 SHA-256 均与发布值相符。`results.json` 的 SHA-256 为 `ce548d3aefc3867b1cf03438a9435dcfadb6a5ba5aa994df27667ab42a435933`。

- 第 1 组计划、开始、结束均为 110 项，编号逐一吻合，全部通过，无重试。与[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17217871669)合并得到 209 个不同编号，208 项通过，1 项失败。失败项为[第 275 批已记录的换轨后定位超时](275-cutscene-page-refresh.md)，仍需核对后续提交。
- 8 份 `external-patch-observations` 都从 `game://./Release/patch2.xp3>winner.tjs` 读到 `external-two`，重开读档后最终 `combinedState()` 均为 `7|PATCH TWO ROUTE 7|2|*checkpoint|3|0`，错误列表为空。
- 第 246 批还缺 Node 主套件、WebKit 普通第 2、3、6、7、8 组、游戏库第 1 组与离线应用。第 247 批至[第 275 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728)在本次取回时仍排队。尚未取得的结果均不计为通过。
