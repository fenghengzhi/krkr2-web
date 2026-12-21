# 第 320 批　Debug 原生类和输入测试中断

本批实现、原版播放器对照和新增回归检查待 GitHub 托管验证。下文历史结果接续[第 319 批](319-game-startup-and-audio-switch.md)，均取自首次运行。失败和中断的作业保留。

## 游戏调用 Debug 时的行为

原版 2.32stable 的 [DebugIntf.cpp](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/DebugIntf.cpp#L480-L625) 注册了同名构造器、空终结器、四个静态方法与三个静态属性。[Windows 实现](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/win32/DebugImpl.cpp#L174-L225)允许创建无需原生实例数据的对象。两个只读属性返回各自绑定到自身的面板类。此次读取的 `DebugIntf.cpp` SHA-256 为 `6303300403975a92e82792f1bcf14379064ba5f139a7f20aeb22bd8c3504fa77`，与[既有日志参考](../../tests/fixtures/debug/native.json)一致。

此前 Web 已有 Console 和 Controller 原生类，外层 Debug 仍使用字典。脚本检查类身份、构造对象、读取静态成员或者捕获参数错误时会遇到差异。

- [原生桥](../../native/tjs2/bridge.cpp)按未绑定的全局类安装 Debug。`new Debug()` 有构造器和终结器，实例不复制静态方法与属性。每个虚拟机保留自己的两个面板类。写入 `Debug.console` 或 `Debug.controller` 会抛出只读属性错误，面板的 `visible` 仍可写。
- `message` 和 `notice` 在游戏调用处按 TJS 的规则逐个转换并用逗号和空格连接。缺参使用当前 `TJSBadParamCount` 消息。保留 4096 个参数和 256 Ki UTF-16 单元上限。`startLogToFile`、`logAsError`、路径和两个开关继续访问同一个[日志服务](../../src/engine/diagnostics/service.ts)。
- 保留现有扩展 `getLastLog` 和两个日志观察者方法。历史数量在进入 JavaScript 前取低 32 位，保留省略与显式 `void` 的区别。观察者仍用对象和绑定接收者共同标识。[回调循环](../../src/engine/tvp/debug.ts)允许处理器执行另一个脚本并挂起等待文件。这里不宣称所引用的原版源码包含这些扩展。
- [构建清单](../../scripts/build-wasm.mjs)声明 `nativeDebug=1`。[播放器](../../src/player/create-session.ts)检查清单，[运行时](../../src/backends/script/tjs-wasm/runtime.ts)在返回类对象前核查工厂参数和实际 WASM 导出。旧内核需要与应用一起更新。

[共享脚本](../../tests/helpers/native-debug.ts)用于 [Windows 2.32r2](../../tests/probes/transition-sdk.ts)、[Asyncify 和 JSPI](../../tests/integration/debug-native.test.ts)及[浏览器编译章节](../../tests/browser/debug.spec.ts)。检查实例成员、面板绑定、三个缺参错误和两个只读错误。Web 另核对五次诊断的调用行、指令和导出的 UTF-16 日志。两次 KAG 选章和压缩回收后也检查 Debug 的绑定上下文。

## 恢复被捕获的异常记录

[第 297 批集成第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17411632179)有两条旧断言仅允许出现游戏消息。[第 294 批](294-kag-console-and-font-replacement.md)已恢复原版在脚本捕获原生错误前的诊断。两次面板赋值的 `spde` 分别位于启动脚本第 4、5 行，指令位置为 59、83。后台读脚本失败后，恢复时的 `calld` 位于第 1 行，位置为 10。

[恢复与取消](../../tests/integration/activity.test.ts)仍要求暂停时无日志、取消后无回调。[面板检查](../../tests/integration/debug-panels.test.ts)仍检查拒绝次数、面板身份、隐藏期间的消息和停止后释放。[共同检查](../../tests/helpers/caught-native-error.ts)逐段匹配位置、源码、最后一条指令、成员、寄存器和分隔线，再对余下的游戏消息作完整比较。

## 输入测试和统计

[第 297 批集成第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17411950258)中，`input.test.ts` 的子进程 5321 记录了启动，没有正常退出记录。九项已进入队列，只有前三项完成。Node 24.19.0 的故障输出是 `jit_page_->allocations_.erase(addr) == 1`，回溯包含 `UnregisterWasmAllocation`，进程收到 `SIGTRAP`。现有资料不足以确定崩溃原因。

父进程仍发出了文件完成事件。原 `node-files.json` 给出 `coverageComplete=true`，套件共计 538 项，其中 537 项通过、1 项失败。实际只有 68/69 份子进程摘要，合计 534 项。原报告不改写，缺失的六项不能算通过。

[分组统计](../../scripts/report-node-files.mjs)现在核对每份文件摘要、退出信号、取消数量、成功状态及六个计数的合计。[总表](../../scripts/report-integration-coverage.mjs)把异常中断的文件列为缺失，总覆盖不完整时不输出完整套件合计。[构造的事件测试](../../tests/conformance/node-reports.test.ts)分别检查断言失败、信号、摘要缺失或重复、计数不同和四组正常完成。

[托管诊断](../../.github/workflows/test.yml)分别在默认设置和关闭 Wasm 代码回收时独立运行九项输入场景，要求每组至少九项且全部通过，单独保留事件和 TAP。主套件继续使用默认设置，诊断结果不替代主套件。

## 第 296 批的影片轨道

[Tests 380](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842) `3fdfbbb0` 最终失败。83 个作业中 57 个成功、23 个失败、3 个跳过。[WebKit 普通第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/artifacts/17410687918)通过 226 项、失败 3 项、超时 1 项。四项都使用 Asyncify，均在等待启动消息时失败。[详细报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/artifacts/17411171853)里三个仍有媒体附件的场景均记录到三台暂停在 1 秒的解码器，收尾日志都有就绪消息，画面对比记录仍为空。

| 文件与脚本 | 观察 | 跟踪文件 SHA-256 |
| --- | --- | --- |
| interleaved 源码，混合模式 | 第二台解码器首次回调在 3178 毫秒，设置 1 秒目标在 8736 毫秒 | `a4b432a4ff88b39b82a5e88c61d9bf49829fa6d35a07717ec1e55eada4367729` |
| multitrack 字节码，混合模式 | 首帧呈现时间 2089 毫秒，回调在 8533 毫秒 | `5d8f196a581f5a9cb5f809d73f44059b920d36837a4fab09c176525ca8281928` |
| timed-text-fragments 字节码，图层模式 | 首帧呈现时间 3600 毫秒，回调在 9209 毫秒 | `66a9dbedf24500ef64a538e2b47599a06c05d3e368f64661c1f0e59a780fb9f3` |
| timed-text-fragments 源码，图层模式 | 故障采集等待临时解码器，直至 150 秒用例超时 | `11237a2fea76f7615a85a642d93e11b4a5dedf5e3f110a03b35eda2e66e7d495` |

[选轨检查](../../tests/browser/video-stream-selection.spec.ts)现在一次取得当时仍存在的候选元素，避免先计数再等待已经消失的元素。用页面时钟另记文件选择和就绪消息出现的时刻。保留 12 秒启动断言、完整画面和音调要求。上述记录不足以确认首次回调延迟的原因。

第 296 批普通浏览器 19/20 组的逐项日志共有 5267 项通过、22 项失败、1 项超时、10 项跳过。[WebKit 第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/job/156509624534)仅有 247 项通过的摘要，上传超时，另列。游戏库通过 742/744，离线应用通过 68/68。

## 其他托管结果

本轮新增分组事件日志均核对归档摘要、提交与首次尝试，计划、开始和结束的编号匹配，无重试。

- [第 277 批 Tests 361](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284) `7f46492b` 取回时有 42 个作业成功、27 个失败、3 个跳过、7 个未结束。新增 WebKit 普通[第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284/artifacts/17409899759)通过 172 项、失败 2 项，[第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284/artifacts/17411375013)通过 221 项、失败 7 项，[第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284/artifacts/17410969213)通过 205 项、失败 6 项，[离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284/artifacts/17411121533)通过 22/22。15 项失败按浏览器、套件、文件和完整名称对照，在第 296 批均有唯一同名通过记录。累计普通浏览器 15/20 组，4034 项通过、112 项失败、5 项跳过。游戏库 3/5 组，454 项通过、16 项失败。离线应用通过 68/68。
- [第 297 批 Tests 381](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514) `b9ae43f5` 取回时 43 个作业成功、11 个失败、3 个跳过、29 个未结束。[应用构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17411197625)成功。[工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17410853228)仍有多层分卷读取第 322、323 行的三条推断错误，该提交早于第 317 批的类型标注。[加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17411552066)的 39 份 TAP 合计通过 2149/2149，[直接运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17410584740)通过 6/6。已收 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17412215232) 与 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17412325482) 独立兼容清单各通过 32/32，相应作业仍因工具检查失败。两组离线应用合计通过 46/46。
- [一致性检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17410878868)通过 3233 项、失败 2 项、跳过 6 项。[JSPI 的 TVP 消息诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17410494438)通过 23 项、失败 2 项。均涉及控制台回调，等待[第 304 批](304-console-errors-and-registers.md)复核。集成第 1 组通过 437 项、失败 2 项。第 2 组中断情况见上文。[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17411691985)通过 582/582。[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/job/156568381360)退出码 143，未取得报告。
- [原版书签](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17411291963)匹配 191/191，Web 结果 390/390、处理函数 18/18、字典 8/8，控制台仅匹配 14/18。两种执行方式的 `trace-label-cache` 与 `trace-arguments` 有差异。[Windows 声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/job/156565457165)匹配 55/72，其余 17 项报告 `no-sound-driver`。[独立光盘](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/job/156568381162)原始内嵌 VAT 1.50 在 Linux 挂载失败，Web 与 `udfinfo` 读取成功。

取回时第 278 至 283 批、第 298 至[第 319 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50740922569)仍待调度。本批沿用完整托管验证，下次取回结果。
