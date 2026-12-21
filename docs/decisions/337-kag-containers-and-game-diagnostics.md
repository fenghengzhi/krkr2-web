# 第 337 批 · KAG 读档、原生调用错误和托管验证

## 游戏替换全局类后的读档

[编译器](../../third_party/tjs2/tjsInterCodeGen.cpp#L2634)生成的 `%[]` 和 `[]` 会查找当前全局 `Dictionary` 与 `Array`。游戏可以重定义它们。第 331 批在这种情况下连解析器内部的书签、宏参数和标签也会调用游戏的同名对象，无法继续原分支。

- [原生桥](../../native/tjs2/bridge.cpp)用虚拟机的字典和数组工厂创建这些容器。`KAG.packet` 和 `KAG.items` 直接复制 TJS 值，保留共享引用、宽整数及对象绑定。旧内核转发到[服务](../../src/engine/kag/service.ts)时保留原参数引用。
- [解析器](../../src/engine/tvp/kag.ts)在创建、读单字、回调、保存、恢复和复制宏参数时使用这两个内部操作。游戏脚本自己的字面量仍遵循原有规则，解析器也不临时替换全局类。
- [原版与 Web 共用场景](../../tests/helpers/kag-return-frames.ts)在两个名字都被占用时新建预览，读 A、保存、读 B、恢复，检查从 `*dock` 标签再次读到 A、返回的标签对象复用、字段列表和存档容器类型。[分支集成场景](../../tests/integration/kag-return-lifetime.test.ts)在替换之前备好游戏自己的参数，之后才读取场景。两条分支使用独立的宏参数字典，内部共享同一对象，保留 `9007199254741029` 和两级调用栈。中断的预览仍能继续。[浏览器](../../tests/browser/kag-return-frames.spec.ts)在 XP3 章节菜单保持打开时重复新建预览，覆盖重新载入。
- 原有的 11 条 KAG 错误记录包含脚本行号、指令位置和寄存器。随对照项增加而变化的脚本无法复现这些位置。[历史场景](../../tests/helpers/kag-error-scene.ts)改用[第 294 批原版制品](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17389530475)中的 `kag/game/kag-controls.tjs` 原始字节。保留 UTF-16LE 字节序标记、256722 字节长度与 SHA-256 `14554736d164e016744493fc51b1a0b6904f7b781a9a3713ab08e8be377a716e`。实时 Windows 对照继续使用当批生成的脚本。

## 错误定位和资源释放

[虚拟机](../../third_party/tjs2/tjsInterCodeExec.cpp#L738)在内置绑定中报告异常时，从暂停的游戏调用栈同时取得指令与寄存器。之前只有 KAG 走这条路径。脚本文件名不能启用它。文件拖入少传参数、事件源构造和接收者错误即使被脚本捕获也可能产生诊断。[逐条检查](../../tests/helpers/caught-native-calls.ts)要求错误对应游戏函数、行号、指令偏移、操作码和完整的寄存器段，拒绝多余输出。源码与字节码分别核对。

窗口释放组的 36 项失败都比基线多 25 个脚本对象。第 320 批之后 `Debug.getLastLog()` 不再经过可变参数包装，无法预先创建共享数组类。[窗口场景](../../tests/helpers/window-lifetime-script.ts)在基线前显式使用一次可变参数。仍要求关闭窗口后精确回到基线，等待托管机判断是否还有其他滞留。

计时器在动作内部使自身失效后，动作还能加载下一行并返回 `read`。第 331 批 Web 记录里调用方先读到返回值，随后记录 `released`。旧断言的顺序相反。[同一段脚本](../../tests/helpers/event-release.ts)现在交给 [Windows 2.32](../../tests/probes/event-actions-sdk.ts) 和 [Web](../../tests/integration/event-actions.test.ts) 运行。两端暂按 Web 观察顺序核对，原版结论待取回。还要求重复触发的事件只交付一次、两个动作各释放一次，400 毫秒后没有额外事件。Windows 的 `native-release.txt` 和原有计时记录分别保留。

## 声音和字体的边界

- [长音乐循环](../../tests/conformance/linked-playback.test.ts)逐样本检查左右声道。依照[第 322 批的播放位置](322-dialogue-fonts-and-chorus-cursor.md)，128 帧块恰好结束在 SLI 跳转点时，下一帧位于目标 4032000，源段终点为 4128000。检查标志与标签，目标首样本尚未播放时不得提前交付事件。
- [Vorbis 暂停跳转](../../tests/integration/vorbis-chain.test.ts)此前要求输出为空。第 331 批的失败记录显示设备在 100 毫秒中输出了左右各 4800 个零样本。现在逐个检查静音，同时核对暂停期间采样位置、标签、保存的位置和恢复后的声音。以上两项只改检查，未改播放实现。
- [字体旧接口](../../tests/integration/font-result-use.test.ts)区分第一次查询空文本之前是否实际测量过字宽。V1、V2 丢弃返回值时保留初始高度 0，旧包装器测量过则为 24。使用字宽结果后都必须得到高度 24。

## 第 331 批已取回的结果

[Tests 415](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933) 对应 `6f2ec897da6c4a74f7d1dbf2d265c013259c9df7`。本次记录来自已取得的托管制品，整批结论待取回。专项和 Node 分组有重复覆盖，分别计数。

- [应用构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17440962389)成功，85 个文件共 14640358 字节。[工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17439333296)仍有 FLAC 用例变量重名。修正在[第 336 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50812542219)，尚无通过结论。
- [加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17440348935)共 39 份 TAP，2969 项中 2904 项通过、65 项失败。出现失败的组为光盘与键盘 57/58、链接播放 18/21、加载与播放 196/200、寄存器生命周期 250/252、文字单元 JSPI 214/222 和默认 331/370、Vorbis 11/15、声音标签 JSPI 8/12。
- [Node conformance](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17440004457)记录 307 个文件、3372 项通过、5 项失败、6 项跳过，覆盖不完整。包括 FLAC 重名、3 项循环位置和 RandomGenerator 文件崩溃。Node 24.19.0 在 `UnregisterWasmAllocation` 报 `jit_page_->allocations_.erase(addr) == 1`，收到 SIGTRAP。崩溃前已通过的 14 项不能代表文件完成。[诊断组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17441871444)的 10 份 TAP 共 180/180，含 JSPI RandomGenerator 16/16。
- Node integration [第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17442095294)有 71 个文件，601/603，文件拖入两项失败。[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17441776259)有 71 个文件，478/522，窗口 36 项、事件 4 项、Vorbis 4 项失败。[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17442146072)零条执行记录，71 个文件都缺结果。[作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/job/156803045604)准备崩溃诊断时以 100 退出，测试步骤被跳过。第 1 组只有退出码 143 的摘要，未取得逐项结果。
- [运行时浏览器](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17441466096)的六组均未完成入口加载。入口第一行依赖 `./codec-parser-DA6m3Fob.js`，制品中有该文件，测试服务器未提供。[Linux WebKit 软件渲染](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17440074567)通过 35/35，[Chromium 原生活动](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17442215148)通过 27/27。[过场](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17440373115)继承轨道 55/55、定时文字 4/4。图层生命周期[默认](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17440668719)和[仅 Liftoff](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17441017494)各 20/20。
- 离线应用 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17440744282) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17441003580) 各 23/23。独立兼容清单 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17442106573)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17442191540)、[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17443056899) 各 32/32。普通浏览器和游戏库需另取报告。
- [原版书签对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17441427207)的 KAG 416/416、浏览器原版书签 12/12、整数 24/24、十进制 18/18。返回对象组仅 24/26，源码与字节码的 `menu-construction` 均不同。原版无效构造触发 `EAccessViolation`，Web 保持脚本错误，差异继续计为失败。[原版存档转入](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17440907727)通过 4/4，[光盘启动](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17440732350)原版记录 6 行完整。

## 托管工作流调整

[浏览器运行时验证](../../tests/probes/vm-runtime-browser.ts)从刚构建的文件清单提供所有 JS 模块，保留每个文件的大小、SHA-256 和每组实际请求状态。[汇总](../../tests/probes/vm-console-matrix.mjs)重新读取制品核对这些信息，旧报告保留原有入口检查。

[Node 分组](../../.github/workflows/test.yml)在安装调试工具前先准备崩溃文件目录，按需安装带重试的依赖。只要测试输入准备成功、工作流未被取消，就继续执行选中的测试。准备步骤的失败仍会保留。新增两次独立的 Asyncify RandomGenerator 整文件诊断，分别使用默认设置和 `--no-wasm-code-gc`，每次都需至少 16 项且全部成功。原有 JSPI 结果单列，诊断不覆盖主套件结论。

## 第 280 批补收

[Tests 364](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570) 对应 `a323270b`。在[上次记录](336-font-measurement-and-native-rectangles.md)基础上新增以下日志，已核对制品摘要及用例计划、开始和结束编号。

| 浏览器 | 新增普通组 | 新增游戏库 |
| --- | --- | --- |
| Chromium | [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17442906805) | [全部](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17442286223) |
| Firefox | [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17442280908)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17441114476) | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17439624803)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17440343683) |
| WebKit | [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17440224964)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17441387191)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17442360108) | 待取回 |

普通浏览器累计 17/20 组，4690 项中 4537 项通过、148 项失败、5 项跳过，缺 WebKit 第 1、3、5 组。游戏库已收 3/5 组，472 项中 456 项通过、16 项失败。离线应用 68/68。补收 [WebKit 独立兼容清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17441444343) 32/32，三种浏览器合计 96/96。

将已收的 164 项失败按浏览器、套件、文件与完整标题对照[第 297 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)，156 项同名通过，6 项仍失败，2 项 WebKit JSPI 焦点用例跳过。仍失败的项目包括 Firefox 继承影片时钟 1 项、标签页焦点 4 项及 WebKit 字体装饰 1 项。保留第 280 批的原结论。

[第 336 批 Tests 420](https://github.com/fenghengzhi/krkr2-web/actions/runs/50812542219) 取回时仍在等待。本批合并提交到 GitHub 托管机，后续再取回结果。等待、中断、跳过和缺少报告的项目均不计为通过。
