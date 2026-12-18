# 第 277 批　原版 KAG 快进时的字宽和定时器

原版 Introduction 的 `system/MainWindow.tjs` 在快进时把每个字符的等待时间设为零。`system/MessageLayer.tjs` 逐字取宽、绘制，`system/Conductor.tjs` 在收到零等待时写入 `timer.interval = 0`，继续处理下一条指令。第 256、270 批减少了读取文字和图层状态时的挂起。本次处理仍需为每个字往返的两项操作。

## 保留最后一次测量的结果

[原生桥接](../../native/tjs2/bridge.cpp)对单个非零 UTF-16 码元检查 Font 实例和字体字典。沿用普通字典快照的枚举规则，跳过隐藏成员，不执行属性读取函数。仅借用最多 16 对字符串或有符号 32 位整数成员，单个字符串最多 128 个码元。超出范围、接收者失效或上下文改变时走完整调用。

- [运行时](../../src/backends/script/tjs-wasm/runtime.ts)在游戏已暂停、取消、等待写入、清理对象或有未处理的观察错误时保留原调用顺序。原生状态与字宽读取都不持有新的脚本句柄。
- [位图](../../src/engine/graphics/font-metrics.ts)仍只记住最后一段文字的尺寸。必须已准备好同一字体、位图像素和映射版本。当前字与上次相同可直接返回。不同的字若命中[浏览器字宽缓存](../../src/backends/text/browser/graphics.ts)，会同时更新位图上的文字、宽和高，让随后查询字高的脚本能看到新状态。没有命中时保持原状态，交由正常测量处理。
- [字体服务](../../src/engine/graphics/fonts.ts)记住上次实际选用的系统字族。请求中排第一的字体可能不存在。重用浏览器缓存时检查字体候选、字号、方向、修饰和后端版本。字体目录和预渲染映射变化、清理缓存或光栅操作尚未结束时，不从浏览器复用该结果。直接文件和游戏字体仍按原流程解析。绘字继续使用原有光栅和合成流程。

## 定时器已经停在零间隔

[TimerIntf.cpp](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/TimerIntf.cpp#L185-L205)先将脚本数值转为定时器间隔。[TimerImpl.cpp](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/win32/TimerImpl.cpp#L285-L301)对启用的定时器撤销待发事件并重设时间，[调度循环](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/win32/TimerImpl.cpp#L110-L139)跳过零间隔。

[Web 调度器](../../src/engine/scheduler/events.ts)仅在新值为正零、当前间隔也是正零、对象是存活的 Timer 且没有待发事件时省去挂起。启用中的定时器仍更新事件版本，避免已取出但还没执行的旧回调继续生效。其他时钟的唤醒计划保持原样。从非零改成零仍需取消排队事件，恢复非零时重新计算期限。

## 本批待托管验证

- [定时器](../../tests/conformance/script-events.test.ts)检查第一次清零、连续 256 次清零、另一计时器按时触发和重新计时。[位图测量](../../tests/conformance/text-metric-cache.test.ts)与[字族选择](../../tests/conformance/font-candidates.test.ts)检查未准备、缓存失效、字族替换、同字和换字。
- [原生入口](../../tests/conformance/immediate-state.test.ts)在有未完成的存档写入时检查顺序，也覆盖混合字段、过宽整数、无效接收者及返回值。[会话](../../tests/integration/kag-text-units.test.ts)在 64 个字的中途改字号，核对总宽、字高、后续标签与定时器状态。Asyncify 与 JSPI 分别检查源码和字节码。见 `game-text-units.tap` 和 `game-text-units-jspi.tap`。
- [两页 XP3](../../tests/browser/kag-text-units.spec.ts)对比启用和关闭优化时的文本、位置和全部画布像素摘要。[原版教程](../../tests/browser/kag-intro-reading-modes.spec.ts)保留单次回复 5 秒、到达选项页 15 秒及完整历史检查。查看 `platform-pages` 和 `original-reading-modes` 中的 `widthRequests`、`widths`、`timerRequests`、`timerZeros`。前两项为单字查询尝试和命中次数，后两项为零间隔写入尝试与省去的宿主调用次数。计数用于定位耗时，游戏仍须到达原选项并正常退出。

## 第 246 批最终结果

[Tests 第 330 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629)第 1 次尝试最终失败，对应提交 `593d427d4823a807b9c1ab4a47b0e5086829c97e`。合并[第 273 批](273-selected-save-export.md)、[第 274 批](274-layer-transfers.md)、[第 275 批](275-cutscene-page-refresh.md)和[第 276 批](276-kag-logging-callbacks.md)取回的事件记录。本次新增的 [WebKit 普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17222057605)计划、开始和结束各 204 项，编号一一对应，无重试。202 项通过，2 项原版教程快进失败。

[完整报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17222781664)与事件日志两份 ZIP 均已核对发布的 SHA-256。`out/ci/results.json` 的 SHA-256 为 `aa59e5e4ba70e7531621e0482c4f8fae41993c35a2b9a42a5a245c9f7e7504fa`。两份 `original-reading-modes` 都完成第一次自动阅读、取消、手动继续、返回标题和重新进入已读路线。按 F 后，三次回复中 `skipMode` 均为 3，标签依次为 `*about_kirikiri`、`*about_kirikiri2` 与 `*about_kirikiri3`。

| 后端 | 第一页末回复耗时 | 第二页末 | 第三页末 | 最后可见的发送编号 |
| --- | ---: | ---: | ---: | ---: |
| Asyncify | 3357 毫秒 | 4328 毫秒 | 3347 毫秒 | 114 |
| JSPI | 3346 毫秒 | 4656 毫秒 | 2871 毫秒 | 116 |

两次最后收到的光标都是第 133 行第 48 列，按解析器从零开始的行列计，最后的标签均为 `p`。页面日志中第 114、116 次查询各有发送记录，未见对应回复。在 15 秒内没有观察到第四页选择，单次回复耗时包含宿主等待，尚不能确定瓶颈。该提交也没有包含[第 256 批](256-dialogue-and-fast-forward.md)和[第 270 批](270-kag-message-layer.md)的改进。

### 实际执行范围

| 套件 | 已收记录 | 通过 | 失败 | 跳过 | WebKit 缺测 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 普通浏览器 | 4082 | 3989 | 87 | 6 | 841 |
| 游戏库 | 517 | 516 | 1 | 0 | 110 |
| 离线应用 | 46 | 46 | 0 | 0 | 22 |

同一浏览器、同一套件已收编号均无重复。按文件、行号和去除项目名后的用例标题核对，Chromium 与 Firefox 普通用例各 1641 项、游戏库各 209 项，清单相同。WebKit 已收 800 项普通、99 项游戏库，均包含在上述清单中。离线应用按[当时的配置](https://github.com/fenghengzhi/krkr2-web/blob/593d427d4823a807b9c1ab4a47b0e5086829c97e/playwright.pwa.config.ts)排除 1 项网络模拟。

GitHub 作业注释明确记录了 7 个 WebKit 作业多次尝试后未取得托管机。包括普通浏览器第 [3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/job/155052103300)、[6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/job/155052103513)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/job/155052103534)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/job/155052103610) 组、[游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/job/155052103537)、[离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/job/155052103742)及另计的[独立兼容性清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/job/155052103124) 32 项。

[Node 主套件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/job/155052102750#step:7:4359)第 7 步运行 4 分 56 秒，退出码 143。第 8 至 16 步均跳过，包含诊断和报告上传。没有主套件执行清单，不能从专项报告推算其中多少项通过。作业页面未给出终止原因。

本次取回时第 247 批已排队，第 248 至[第 276 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333)仍待执行。以上历史数据未覆盖本次改动。
