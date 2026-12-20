# 第 294 批　KAG 异常日志和同名字体替换

本批待 GitHub 托管验证。保留[上批记录](293-opening-clocks-and-zip-launch.md)及原始产物。新运行只登记，下次工作时取回已发布的结果。

## 从脚本捕获的错误回到调用位置

[第 292 批原版书签对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17303800437)中，原版记录了 191 个共同场景。Web 源码和字节码合计 390 个结果匹配，字典 8 项和日志处理函数 18 项也匹配。控制台日志只匹配 14/18，`web-comparison.json` 的 `complete` 为 `false`。

|用例|原版 2.32r2|该批 Web|
|---|---|---|
|`trace-label-cache`|在 `run` 第 2344 行的 `getNextTag`、2346 行的 `callLabel` 各一次|只记录一次，位置指向 `__kagRun`|
|`trace-arguments`|第 2360 至 2368 行，九次失败|也有九次，位置指向 Web 内部方法，带注释的操作码和地址丢失|

- [原版执行器](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/tjs2/tjsInterCodeExec.cpp#L1486-L1555)在原生错误进入脚本的 `catch` 之前输出诊断。[Web 执行器](../../third_party/tjs2/tjsInterCodeExec.cpp)恢复这项行为。脚本显式抛出的异常、取消和资源上限保持各自的处理方式。诊断处理函数自己抛错时，仍向调用者报告先发生的错误。
- 原版 `KAGParser` 是原生类。Web 的实现会经过数个 TJS 方法。游戏和内置绑定各自的[寄存器栈](../../third_party/tjs2/tjsInterCodeExec.h)只借用当前调用的上下文、寄存器和指令。进入嵌套脚本后会恢复上一层。只有来自绑定栈且脚本名是 `krkr2-web/kag.tjs` 的诊断才转到仍在执行的游戏调用。这里只调整控制台输出。其他内置类和脚本异常对象的调用链保持原有处理。
- [标题和分隔线](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/tjs2/tjsInterCodeExec.cpp#L922-L962)沿用原版的 `occured` 拼法。[汇编输出](../../third_party/tjs2/tjsDisassemble.cpp)按[原版格式](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/tjs2/tjsDisassemble.cpp#L566-L611)把八位地址、指令和注释放在同一行，保留 UTF-16 内容。[空值](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/tjs2/tjsUtils.cpp#L50-L68)显示为 `(void)`。没有源码行表的字节码仅显示 `Bytecode.` 和出错指令，不尝试按源码行查表。
- [SDK 对照](../../tests/probes/kag-sdk.ts)为两端装入同名的 `kag-controls.tjs`，编译产物名为 `kag-controls.cjs`。完整日志、摘要、各段 `messages`、逐字比较 `rawMatched` 和全组 `rawJournalMatch` 都保留。七种普通日志仍逐字逐行比较，含行尾空格。
- 仅上表两种故意触发错误的场景使用[分段比较](../../tests/helpers/kag-journal.ts)。每段核对回调、函数、源码行与内容、操作数、指令位置、全部八个寄存器和分隔线。以同一段中首次出现的顺序给对象地址编号，保留空指针和同一对象的重复引用，合并寄存器行宽引起的折行。字节码另要求第 1 行 `Bytecode.`、唯一出错指令和同一份寄存器内容。保留比较使用的 `expected` 和 `observed`。缺段、顺序变化、额外消息和寄存器值变化都会失败。
- [日志反例](../../tests/conformance/kag-journal.test.ts)、[嵌套调用](../../tests/integration/kag-console.test.ts)随 `game-text-units.tap` 提交。`game-text-units-jspi.tap` 重复嵌套调用。另看[控制台备份](../../tests/browser/vm-console.spec.ts)和[虚拟机文件转储](../../tests/conformance/tjs.test.ts)。

## 对白字宽与实际绘制

第 292 批 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17304079286) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17305335822) 都有 9 次冷测量和 0 次额外热测量。Chromium 初始文件字体的 A 宽 10 像素，换入同名字体后未达到 18，旧报告没有记录实际值。Firefox 依次得到回退 14、宽字体 18、窄字体 10，卸载后仍为 10，随后图像宽度比较失败。[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17305589340)另有带阴影的 45 度装饰文字像素差异，本批未调整该项。

[浏览器文字后端](../../src/backends/text/browser/graphics.ts)为同一 Worker 内的文件字体分配不同名称，避免两个绘图实例同时注册同一名称。发现已加载的外部字族时也能在游戏列出的候选位置选中它。字体集变化时更新字形和字宽缓存，同步检查可变轴、字形特性和高度覆盖等描述符。涉及已加载字族的 CSS 列表在通用回退之后附加一个未注册的名称，尝试让新画布重新选择字体。移除字族后恢复通常的候选列表。这个办法是否能消除跨画布的旧读数，需要三种浏览器的实际结果。

[Worker 用例](../../tests/browser/font-backend.spec.ts)在 `font-backend-result` 记录每次 A 的请求、实际 CSS、字号对应的宽度和上升部。保留更换、恢复、逐像素比较和缓存容量的断言。新增两个实例并行载入宽窄字体、关闭、重开、外部字体改名和注销的检查。

## 已取得的托管结果

- [第 293 批 Tests 377](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676) 对应 `3d5f9c07`，取回时没有最终结论。[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17380717097)的压缩包已核对 SHA-256。[影片用例](../../tests/conformance/video-first-frame-recovery.test.ts)第 311 行 `since` 类型推断失败，610、614 行的时钟只能接受两个初始字面量。本批显式标明可缺省的数字读数，并将模拟时钟初值拓宽为数字。原有时间和断言不变，修订待验证。
- [第 272 批 Tests 356](https://github.com/fenghengzhi/krkr2-web/actions/runs/50273478107) 首次尝试最终失败。[构建记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50273478107/artifacts/17376605114)对应 `7a5b8aa4e4d598447bd2bab3b5c957d5f8a1de52`。28 份浏览器事件包均核对整包摘要、提交、运行和尝试编号、计划及实际开始和结束的用例标识。

|浏览器|普通组|通过|失败|跳过|游戏库通过|离线应用通过|兼容清单通过|
|---|---:|---:|---:|---:|---:|---:|---:|
|[Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50273478107/artifacts/17377618080)|4/4|1710|40|4|[227/235](https://github.com/fenghengzhi/krkr2-web/actions/runs/50273478107/artifacts/17378040909)|[23/23](https://github.com/fenghengzhi/krkr2-web/actions/runs/50273478107/artifacts/17376561355)|[32/32](https://github.com/fenghengzhi/krkr2-web/actions/runs/50273478107/artifacts/17376242093)|
|[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50273478107/artifacts/17376893803)|8/8|1707|46|1|[227/235](https://github.com/fenghengzhi/krkr2-web/actions/runs/50273478107/artifacts/17377488775)|[23/23](https://github.com/fenghengzhi/krkr2-web/actions/runs/50273478107/artifacts/17376772095)|[32/32](https://github.com/fenghengzhi/krkr2-web/actions/runs/50273478107/artifacts/17376356490)|
|[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50273478107/artifacts/17379414370)|8/8|1689|64|1|[226/235](https://github.com/fenghengzhi/krkr2-web/actions/runs/50273478107/artifacts/17379902590)|[22/22](https://github.com/fenghengzhi/krkr2-web/actions/runs/50273478107/artifacts/17376470492)|[32/32](https://github.com/fenghengzhi/krkr2-web/actions/runs/50273478107/artifacts/17376525992)|
|合计|20/20|5106|150|6|680/705|68/68|96/96|

分组链接指向各系列第一份事件包。游戏库的光盘启动和自定义入口各失败 12 项，另有一项存档转移失败。[35 份游戏专项 TAP](https://github.com/fenghengzhi/krkr2-web/actions/runs/50273478107/artifacts/17375649697)合计通过 1770/1836。追加光盘失败 20 项，事件清理 1 项，加载与播放 10 项，寄存器生命周期 8 项，路线标志 4 项，文字两种模式 9、10 项，Vorbis 和 ZIP 各 2 项。[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50273478107/artifacts/17376025456)有 7 条错误。该批早于近期的读档、光盘及影片修订。

取回时[第 273 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971)仍在运行，第 274 至 283 批待调度。后续核对第 273 至 283 批以及第 293、294 批。
