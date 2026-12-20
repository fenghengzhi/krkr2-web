# 第 304 批　控制台异常与 KAG 调用现场

本批尚待 GitHub 托管验证。第 294 批已经通过了构建和类型检查，但有两类和 TJS 异常有关的失败。本次保留原有的回调次数和寄存器比较要求。

## 控制台输出失败时只交付一次

[第 294 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806)首次运行的提交为 `a55206def1e154b2eed41870906a1d6c536b0696`。[Asyncify 报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17389102390)和 [JSPI 报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17389950317)中，源码与字节码均在 `tvp-messages.test.ts` 第 410 行记录两次回调。脚本已捕获 `console-current`，预期仅有一次输出。触发点在主动输出 `text` 时，之前的终结器异常已经按要求被捕获。

[上次改变异常转储](294-kag-console-and-font-replacement.md)后，控制台返回的错误和普通宿主错误都会进入反汇编输出。失败的输出端会立即收到一条报告自身异常的消息。打开调试模式时还有一个报告源码位置的入口。

[宿主桥接](../../native/tjs2/bridge.cpp)在解析错误回复时按操作名和长度识别 `Runtime.console`。普通文本、TVP 和 TJS 三种回复仍在原位置转换消息。[TJS 执行器](../../third_party/tjs2/tjsInterCodeExec.cpp)给这类错误附上脚本块和出错位置，直接交给脚本异常处理。其他操作即使抛出一样的文字仍走原有转储流程。普通异常转储期间的输出失败仍不能替换原始错误。

## 原版与 Web 的两个寄存器差异

[同批原版与 Web 的书签报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17389770674)中 Windows 原版返回 191/191。Web 的源码和字节码合计 390/390 项结果相同，交互日志回调 18/18、字典 8/8 匹配，清理错误为空。浏览器书签另有 12 项通过，没有跳过、重试后通过或意外结果。完整控制台对照只有 14/18 段匹配。

逐帧核对剩余四段，`trace-label-cache` 每种模式有 2 帧，`trace-arguments` 各 9 帧。共 22 帧的源码或字节码位置与指令均匹配，八个寄存器中只有以下差异。

| 寄存器 | 原版记录 | Web 记录 | 影响 |
| --- | --- | --- | ---: |
| `%-3` | 首次进入错误处理前仍是构造时的场景名 | `(void)` | 4 帧 |
| `%4` | 对象有值，接收者为空 | 对象和接收者是同一个对象 | 22 帧 |

第二次及后续错误的 `%-3` 都已经由脚本的 `catch` 写为异常对象，原版与 Web 一致。没有把比较范围缩小到已匹配的寄存器。

### 全局类的接收者

[原版类注册](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/ScriptMgnIntf.cpp#L454-L483)把全局类设置为接收者为空的闭包。Web 原先为 `System`、`Storages`、`Clipboard` 额外绑定了类自身。现在与原版注册方式一致。在脚本中，`===` 同时检查对象和接收者。取出类、存入字典、解除或改绑上下文时均能观察到差别。调试面板的两个对象保持原有绑定。原版对照和浏览器用例会继续检验此次变动是否解释了全部 `%4` 差异。

### 未写入局部变量的诊断记录

[原版函数返回](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/tjs2/tjsInterCodeExec.cpp#L884-L906)清除栈上代理并归还寄存器。[参数复制](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/tjs2/tjsInterCodeExec.cpp#L817-L858)会覆盖实参位置并清空缺省位置，其他未赋值的局部位置还可能保留上次调用的内容。[Web 寄存器池](../../third_party/tjs2/tjsVariantArrayStack.inc)仍要让脚本在复用前看到空值。

- 成功返回的嵌套游戏调用在有控制台时，保留最近 64 个局部变量或形参的标量记录。只保留整数、实数和不超过 256 个 UTF-16 单元的字符串。对象沿用既有回收流程，二进制数据和栈代理不进入记录。分配记录失败时继续正常清理。
- [变量实现](../../third_party/tjs2/tjsVariant.cpp)将已回收的位置标记为 `void`，只在空值内部使用序号，脚本操作不读取它。复制空值不会传播序号，写入和显式清空均使标记失效。转储只在同一个寄存器池内、同一序号仍有效时查找。既有对象终结器即使抛错，原位置也应在回调前处于空值状态。
- 宿主请求结束、异常清理、显式回收和记录被覆盖后，旧序号均不能再次指向以前的内容。内置 TVP 绑定继续使用独立寄存器池。这里保留的是受限的诊断信息，不能保证任意旧寄存器内容都与 Windows 相同。

## 下一轮核对

1. [控制台](../../tests/conformance/tvp-messages.test.ts)用三类错误测试延迟回调、调试开关、脚本捕获与未捕获、同文的普通异常及后续输出。检查 `game-register-lifetime.tap` 和 `tvp-messages-jspi.tap`。原来的单次调用断言继续执行。
2. [脚本寄存器测试](../../tests/conformance/variant-stack.test.ts)用条件声明跳过局部变量初始化，验证脚本读取 `void` 和控制台记录上次标量可以同时成立。覆盖重写、清空、整理、替换超过容量的记录、长文本、对象、二进制数据和下一次独立调用。核查 [C++ 检查](../../tests/native/variant-stack.cpp)的九组场景，包括分配失败、重用和释放。原生检查使用带计数的模拟值，真实 TJS 的赋值和终结器还需核查两种 WASM。
3. [全局类](../../tests/helpers/native-class-context.ts)对每个类做六次严格比较。核对 [Windows 运行](../../tests/probes/transition-sdk.ts)的 `classContext` 三项和[会话](../../tests/conformance/system-core.test.ts)的脚本结果、静态成员与面板状态。
4. [两次点击](../../tests/helpers/kag-error-scene.ts)使用第 294 批相同的脚本字节，检查清理前后的剧情、三个全局类、画面和保存的控制台。对照[会话](../../tests/integration/kag-console.test.ts)和[浏览器导出](../../tests/browser/vm-console.spec.ts)的 `kag-register-journal`。每次必须有 11 个异常帧，两个场景只出现一次且次序正确。保留[原版异常记录](../../tests/fixtures/native-reference/kag-errors-232r2.json)。原版归档、原版 `comparison.json`、Web `web-comparison.json` 的 SHA-256 分别为 `bd3bd1ec0fba6d139a50c55b9a948febdbe66db0fc75aa6ef09c804b93e9d7fe`、`c64cf627fb986c339fd749ab2c31564ae75e0bd9099257058b7078729b63ae4b`、`32565830262820cbf7aad7c7e12c570e4fc60230621bba82abe84d95224e3583`。本批仍需核对[新的 SDK 实测](../../tests/probes/kag-sdk.ts)，包括完整日志、全部指令和寄存器关系、交互回调、读档、字典与清理结果。

## 托管进度

**[第 294 批 Tests 378](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806)** 取回时没有整批结论。[构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/job/156393550650)通过。核对下列报告的运行号、尝试编号与提交，新增归档均已核对 GitHub 发布的 SHA-256。

- Node 一致性检查的 299 个文件计划与逐文件结束记录一致。共 3223 项，3215 项通过、2 项失败、6 项跳过。失败均为前述控制台回调。诊断作业的 TAP 合计 154 项通过、2 项失败，其中 JSPI 消息检查 23/25。Node 集成作业仍在执行。
- [游戏加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17389566378)的 39 份 TAP 合计通过 2098/2098。`game-text-units.tap` 和 `game-text-units-jspi.tap` 分别为 85/85 和 63/63。原有的嵌套 KAG 调用位置用例均通过，但没有覆盖此次两个寄存器的差异。
- 独立兼容作业 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17389752091)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17388993411)、[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17389787986) 均成功，各自清单 32/32。离线应用已收 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17389795897) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17390191053)，各 23/23。普通浏览器、游戏库和 WebKit 离线应用尚缺结果。
- [光盘报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17389860616)仍记录 Linux 内核 `7.0.0-1020-azure` 挂载内嵌 VAT 1.50 时无法读取超级块，退出码 32。`udfinfo` 和 Web 读取成功，外置 VAT 1.50 的 Linux 挂载也成功。另保留[上次取回的 Windows 与 Wine 声音差异](303-title-shadows-and-fallback-spacing.md)。

**[第 274 批 Tests 358](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301)** 提交 `339fecab`。[WebKit 普通第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17389186991)计划、开始和结束均为 220 项，无重试，214 项通过、6 项失败。[详细报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17389271584)中 4 项在 Swift 编译时无法捕获外部的 `address`，未到切换标签页。其余 2 项为 Asyncify 的多声道用例，均报告 `Actual worklet event budget exceeded`。分别核对后续的[标签页宿主](../../tests/probes/wave-tabs.swift)和[音频事件记录](../../tests/browser/wave-speaker-mask.spec.ts)。普通浏览器累计 15/20 组，4062 项通过、118 项失败、5 项跳过。游戏库 3/5 组，453 项通过、17 项失败。离线应用通过 68/68。

取回时[第 303 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50685193658)提交 `f8428eca` 仍在排队，第 275 至 283 批、第 295 至 302 批也仍待调度。未执行、中断、缺报告和跳过的项目均不计为通过。
