# 第 256 批　逐字阅读与已读快进

## 为什么要改

原版 Introduction 在 Firefox 和 WebKit 上按 F 跳过已读路线后，出现过控制台收不到回复或等不到选择页的情况。脚本在一轮快进中反复读取下一个字、剧情位置和图层尺寸。以往即使本次读取只会返回一个整数，TJS 也需要挂起，等待宿主返回后再恢复。此次减少这些挂起以及重复的字宽测量。还需用托管结果判断收益和超时原因。

## 文字与脚本的顺序

[原版 KAGParser.cpp](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1393-L1530) 先检查入口处的文件末尾，再清空上次的字典，检查中断并读取一个 UTF-16 码元。脚本可以保留这个字典，字典里对象的终结器可以打断读取或让解析器改读另一份脚本。

[解析器](../../src/engine/kag/parser.ts)和[服务](../../src/engine/kag/service.ts)只为当前行内的普通文字尝试同步返回。第一次调用停在清理旧标签的步骤，保留原来的解析过程。[TJS 绑定](../../src/engine/tvp/kag.ts)在原调用栈中清空字典和字段列表。第二次调用重新读取当前状态，符合条件才推进一个位置。中断、命令、转义、行尾和需要脚本回调的操作可以从已清理的位置继续常规解析。标签和字段列表仍使用原来的对象。快进期间不会预读后面的文字，也没有改变脚本时钟、输入队列、自动等待和选项的停留条件。

[原生桥接](../../native/tjs2/bridge.cpp)只为两个已知类型的参数尝试这条路径。返回值须能精确表示为 JavaScript 安全整数。未启用、参数不符或结果不可用时，保留原始 TJS 参数交给常规处理。[运行时](../../src/backends/script/tjs-wasm/runtime.ts)还检查暂停、取消、待提交的写入与对象错误。待释放的句柄、依赖对象和释放期间的调用走常规处理。每次读取图层数值都查询当前图层，窗口坐标换算和字符串仍走原路径。长循环继续使用虚拟机的协作让出和取消检查。

[浏览器文字后端](../../src/backends/text/browser/graphics.ts)缓存最多 512 个 Canvas 单字或空串的度量值。键包含字体、绝对高度、粗体、斜体、纵排和文本。复用时返回副本。字体加载、释放、内存整理及关闭后丢弃旧值。Worker 存在额外注册的字体时绕过复用。FreeType 与位图自身的上次测量规则保持原样。

## 托管验收

- [五组共享脚本](../../tests/helpers/kag-text-units.ts)进入 Windows 2.32r2 和 Web 的 KAG 对照。核对代理对、双左括号、制表符、字典复用、终结器中断、清理时切换解析器、跨文件保存恢复、宏和嵌入表达式。
- [逐字测试](../../tests/integration/kag-text-units.test.ts)在 1024 个码元中途改动图层宽度。分别禁用同步读取、启用同步读取，以及只在清理后强制恢复常规处理。逐次检查字段和位置，核对总宽度、调用次数与退出清理。耗时只作观察。[桥接测试](../../tests/conformance/immediate-integer.test.ts)检查挂起的存档写入、不同整数范围、对象参数、异常回退及长循环的暂停与取消。两种脚本输入和两种内核的记录见 `game-text-units.tap` 与 `game-text-units-jspi.tap`。
- [浏览器逐页对照](../../tests/browser/kag-text-units.spec.ts)在同一浏览器加载两次相同的压缩 XP3。测试包装器校验构建清单中的模块摘要，分别关闭同步入口和统计实际返回的字数。读取三行文字，点击画布、清理缓存后读下一页。`platform-pages` 记录两次的剧情文本、行列、同步读取计数、各行着色像素及整幅 RGBA 摘要。每页另附截图。[字体测试](../../tests/browser/font-backend.spec.ts)记录 Canvas 的实际测量次数，检查样式区分、字体注册、外部字体、释放、整理和容量。
- [原版教程](../../tests/browser/kag-intro-reading-modes.spec.ts)继续运行未改动的 XP3。按 F 之后保留每次观察的发送编号、时间、回复内容及延迟，未收到回复的请求也留下记录。原来的单次回复 5 秒、选择页 15 秒、全程 180 秒限制和两次完整历史检查保持不变。

## 第 242 批补收的两组 WebKit 摘要

[Tests 第 326 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968)首次尝试，提交 `93d75963b2ec8f469e9cfc4e511dd88d8224cb11`。取回时仍在运行。第 243 至 255 批最近一次记录为排队。

| 普通浏览器作业 | 通过 | 失败 | 执行记录 |
| --- | ---: | ---: | --- |
| [WebKit 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/job/154846703373) | 197 | 3 | 上传结果与日志两次出现 `ENOTFOUND`，只有作业摘要和错误注解 |
| [WebKit 第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/job/154846703438) | 175 | 1 | 已发布[日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17192905644)和[结果](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17191338654)，本轮下载日志时镜像返回 HTTP 500 |

第 2 组的 JSPI 教程在按 F 后 15 秒未观察到原选择页。与[上次收到的 Firefox 记录](255-background-music-and-activation.md)发生在同一段剧情。WebKit 的注解没有给出缺失回复的编号，原因仍需分别核对。其余两项为 Asyncify 字节码的 JPEG 启动标记缺失、Asyncify 源码的 KAG 属性选章重开时没有画布，后者在读取日志和停止时另报 `Target crashed`。第 4 组的 Asyncify 源码长 Ogg 配乐在远处 SLI 循环录音的左声道第 5389 帧检测到连续 16 个零样本。录音起点和预读状态仍待核对。

与之前逐项核对过的 16 组合并，普通浏览器共收到 18/20 组的统计，4426 项中 4309 项通过、110 项失败、1 项超时、6 项跳过。只有此前 16 组的计划、开始和结束编号已逐项核对。WebKit 普通第 3、8 组和两组游戏库尚待补收。这些记录不代表本批的执行结果。
