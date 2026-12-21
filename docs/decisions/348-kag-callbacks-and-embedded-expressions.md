# 第 348 批　KAG 可选回调与剧情表达式

本批改动等待 GitHub 托管机验证。本次取回时，[第 347 批 Tests 431](https://github.com/fenghengzhi/krkr2-web/actions/runs/50861782399) 对应 `fa0d6676`，仍在排队。

## 从回调判断是否转场

[原版 KAGParser](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1936-L2020)在跳转、调用和返回之前，直接按名字调用当前解析器的成员。游戏可以只定义需要处理的回调，或通过 `Scripts.setCallMissing` 在运行时提供。Web 版为全部八个名字安装了脚本方法，挡住了动态查找。游戏清空方法后，普通脚本调用还会将缺少成员或类型错误转成异常。

[虚拟机桥接](../../native/tjs2/bridge.cpp)现在通过 `Owner->FuncCall` 的返回状态区分查找失败与脚本实际的返回值。[解析器绑定](../../src/engine/tvp/kag.ts)继续提供正在解析的那个标签字典，游戏可以保留它或在回调内再次读取剧情。

| 场景 | 处理 |
| --- | --- |
| `onJump`、`onCall`、`onReturn` 没有可用方法 | 继续原来的转场 |
| 回调调用成功 | 按 TJS 的布尔转换决定是否转场。返回 `void` 会取消 |
| [`onScenarioLoad`](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L911-L976) | 仅在调用成功且返回字符串时使用虚拟章节。其余情况继续读取存储 |
| `onScenarioLoaded`、[`onLabel`、`onScript`](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1077-L1184) 和 [`onAfterReturn`](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1356-L1369) | 传原版参数，调用时不申请返回值 |
| 游戏代码抛出异常 | 向脚本传播异常，撤销当前未完成的解析操作 |

## 游戏自定义的 Scripts 与读档

[原版分支和文本插入](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1716-L1835)、[实体和条件属性](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L2180-L2234)使用 [TVPExecuteExpression](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/ScriptMgnIntf.cpp#L589-L610)。[解析器](../../src/engine/kag/parser.ts)现在将表达式作为全局匿名脚本交给虚拟机。游戏可以替换 `Scripts` 或 `Scripts.eval`，只有剧情中显式使用这个名字的表达式才查找游戏定义。`onScript` 仍收到脚本内容、短文件名和起始行。求值期间暂时关闭虚拟机自身的控制台输出，成功或异常退出时恢复。游戏主动写入的 `Debug.message` 仍由日志处理器接收。

[匿名脚本缓存](../../third_party/tjs2/tjsScriptCache.cpp)的两个入口在命中时都为执行中的脚本保留一个引用。嵌套脚本读盘或查询其他表达式时可以替换原缓存项，当前指令及异常处理仍能读到原脚本。容量仍为 64 个脚本块。

上述内部操作依赖本批的虚拟机实现。[构建清单](../../scripts/build-wasm.mjs)公布 `nativeKagDispatch=1`，[播放器](../../src/player/create-session.ts)在创建会话前检查这一能力。切换到本版时需一起更新播放器和 WASM 资源。既有书签格式不变。

## 新增托管检查

- [六组共用场景](../../tests/helpers/kag-dispatch.ts)进入 [Windows 2.32r2 原版与 Web 对照](../../tests/probes/kag-sdk.ts)。检查八个回调名是否缺省、非函数值、绑定到另一对象的无返回值回调、动态提供虚拟章节与通知顺序、异常后删除回调重试，以及自定义 `Scripts` 后从同一市场标签读出两条分支。
- [Node 集成](../../tests/integration/kag-dispatch.test.ts)同时进入默认与 JSPI 专项。在源码及字节码模式检查表达式内外的异常日志、失败后的控制台恢复、解析器和未完成操作的回收。
- [售票场景](../../tests/helpers/kag-quote.ts)在子章节保存一层调用栈。每轮从另一名解析器读取当天价格，第二轮另外求值 80 个不同的表达式，转场由动态查找的回调控制。预期依次得到船票 13、巴士票 3263、船票 33，三次都回到 `HOME`。[浏览器](../../tests/browser/kag-dispatch.spec.ts)载入压缩 XP3，点击画面，检查状态、底色、存档内容与停止后的 Worker。另检查旧清单被拒绝和恢复完整清单后重新启动。

## 第 332 批新增结果

[Tests 416](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273) 对应 `47df7083`。快照中 89 个作业有 56 个成功、21 个失败、1 个取消、11 个尚无结论。以下四份日志的下载摘要、运行编号、提交、构建、预定测试和实际开始及结束记录均已核对。共通过 1104 项，没有重试、跳过或失败。

| 套件 | 新增通过 |
| --- | ---: |
| [Chromium 普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17464026818) | 485 |
| [Firefox 普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17464295254) | 243 |
| [Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17463161899) | 253 |
| [Firefox 游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17463836337) | 123 |

合并[此前结果](347-fragment-edits-and-paused-first-picture.md)后，普通浏览器已收 12/20 组，共 3938 项，3897 项通过、33 项失败、8 项跳过。Chromium 收齐 1963 项。Firefox 收到 1720 项，缺第 2 组。WebKit 收到 255 项，缺第 2 至 8 组。按路径、行号和完整标题比对，已收到的 Firefox 和 WebKit 清单均能在 Chromium 中找到。游戏库已收 2/5 组，共 376/376。离线应用已收 3/3 组，共 68/68。保留独立兼容、工具与 Node 分组此前的失败和缺项。

## 第 282 批增量

[Tests 366](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957) 对应 `81de5bad`，取回时 81 个作业有 37 个成功、12 个失败、1 个取消、3 个跳过、28 个尚无结论。以下均为该提交的结果，各专项有交叉，分开计数。

- [Chromium 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17461614683)和 [Firefox 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17464170546)各通过 23/23。[Chromium 独立兼容清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17462089201)和 [Firefox 独立兼容清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17462597960)各通过 32/32。两项兼容作业最终均失败，清单不能覆盖工具检查。
- [直接运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17463411344)收齐 6/6。[同一作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/job/156974624992)的 [Linux WebKit 软件窗口](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17462769660)通过 26/31。源码和字节码的两种内核都没在 15 秒内等到 `ferry-3-BOARD` 登船页。另一项存档回滚在 12 秒内未等到可用的执行按钮。[Chromium 原生活动](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17463626444)通过 25/25，[DCT 浏览器](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17463820660)通过 4/4。
- [游戏加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17463397630)的五份完整 TAP 共 229 项，190 项通过、39 项失败。光盘声道通过 48/48、录制章节通过 52/52、路线标志通过 6/10、文字默认通过 51/68、文字 JSPI 通过 33/51。四项路线错误均为整数 1 转对象失败。[作业取消](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/job/156974624725)时第六份字形与影片报告只有前 20 条成功记录，未生成汇总。
- [Node 诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17462578786)八份报告共 154/156。Asyncify 与 JSPI 间双向移位存档均通过，双向分支读档均只有 `Route transfer or cleanup failed`，无法由该消息判定具体失败步骤。[Node 集成](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/job/156974625180)执行步骤失败，仍缺逐项报告。
- [过场](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17463190917)主组通过 37/37，继承轨道通过 4/4。带字幕的四项均因独立制片阶段读回章节标记不符而失败，保留了四条分片选轨记录。[第 286 批](286-kag-bookmark-returns.md)已修订章节元数据映射、读档返回标志转换及跨内核错误记录。
- [原版启动项目](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17463052398)收齐六条记录，[卷搜索](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17463655919)五条记录与期望一致。[UDF 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17462996087)六组中五组完成。原始内嵌 VAT 1.50 在 Web 和 `udfinfo` 通过，Linux 挂载未能读取超级块，仍计失败。
- [原版书签与 Web 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17461819050)下载两次超时后续传，SHA-256 与制品清单一致。KAG 源码和字节码各 190 项，各有 147 项匹配，20 项整数 1 转对象失败、14 项整数 0 转对象失败，另有九项日志对照差异。两种模式都在原版书签导入时报告 `script exception : object`，缺少导入和字典释放结果。Chromium 书签 8 项全部失败。整数 20/24，差异为两种模式的 `shifts.tjs` 和 `shifts-restored.tjs`。十进制 18/18，返回对象 16/16。[第 331 批](337-kag-containers-and-game-diagnostics.md)较新的 KAG 对照记录为 416/416，不能替代本批新增场景的结果。
