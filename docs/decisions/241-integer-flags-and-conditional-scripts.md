# 第 241 批　剧情标志、条件编译与读档

## 同一条路线的三个数值环节

[选章场景](../../tests/helpers/kag-route-flags.ts)把是否解锁、高位章节标志和路线编号放进同一个 TJS 整数。东西两条路线分别用 37 和 38 作低八位，位 63 和位 53 都为 1。两者若经过 JavaScript 双精度数中转就会失去区别。脚本在宏内调用第二份剧情文件，保存到达渡口时的状态。重开后要能区分两条路线，读回原来的计数器和奖励，返回主剧情，最后退出宏。

1. **脚本整数**　[词法器](../../third_party/tjs2/tjsLex.cpp)按无符号 64 位累积十进制、十六进制、八进制和二进制整数，再恢复有符号值。[十进制读写](../../third_party/tjs2/tjsConfig.cpp)用无符号幅度处理两个整数宽度的最小值。[常量运算](../../third_party/tjs2/tjsVariant.h)与[运行时赋值](../../third_party/tjs2/tjsVariant.cpp)共用[整数计算](../../third_party/tjs2/tjsInteger.h)。加减乘、变号、递增递减保留低 64 位。最小值整除 −1 采用回绕结果，余数为零，避免 WebAssembly 的有符号除法在此处中断。普通整除、取余的零除数仍抛出脚本错误。数值复合赋值先读取两侧，再覆盖原值，兼顾左右引用同一变量及右侧转换失败。
2. **条件编译**　`@set` 和 `@if` 使用独立的[32 位表达式](../../third_party/tjs2/bison/tjspp.y)。先扩大运算宽度，每个子表达式结束时恢复有符号 32 位。除数为零时整除和取余都报告条件编译错误。词法器在活动和跳过的分支中使用同一段括号扫描，跳过时不计算表达式。缺少右括号或 `@endif` 报错。[读取数字](../../third_party/tjs2/tjsCompileControl.cpp)和计算条件时只转换 TJS 异常，允许宿主取消沿原调用栈退出。
3. **存档**　[字节码常量](../../third_party/tjs2/tjsConstArrayData.cpp)和 [KBAD 写入器](../../third_party/tjs2/tjsBinarySerializer.h)按实际 32 位字段的范围决定是否升为 64 位。KBAD 的单字节标记 `e0` 到 `ff` 对应 −32 到 −1，以前用正数 224 作下限，无法进入这条写入分支。读取器仍接受此前的 `d0` 加一字节写法。此处 KBAD 是 Web 内核支持的二进制格式，2.32r2 的对照使用文本存档。

## 还要对照的行为

原版[词法器](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/tjs2/tjsLex.cpp#L576-L626)和[运算实现](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/tjs2/tjsVariant.cpp#L895-L1013)使用固定宽度的整数。仅凭源代码无法确定旧编译器如何处理所有越界操作。Web 暂沿用移位计数低 6 位。大于 63、负数和最小整数整除 −1 的情况单独报告，待核对原版。

[第 225 批实数报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17161635258)中，两种脚本模式的原版存档导入和常量池均匹配，但 `1.7976931348623159e308` 在原版是最大有限值，在 Web 是正无穷。普通实数和边界实数分别有 1 个和 6 个字面量的位模式不同。整数改动没有改变十进制实数转换，继续等待[第 231 批扩展样本](231-split-saves-and-mixed-disc-audio.md)。

## GitHub 托管验收

- [原生整数对照](../../tests/native/tjs-integers.cpp)在启用未定义行为检查的 Linux 构建中用 128 位算术对照 256 组操作数和 1024 组移位。结果写入 `build-logs/tjs-integers-native.log`。
- [原版 SDK 与 Web](../../tests/probes/integer-sdk.ts)分别保存 [140 个整数样本、12 项条件编译和 9 项边界行为](../../tests/helpers/integer-saves.ts)。原版 `integer/native.json` 对照独立的整数预期。Web `integer/web.json` 对照同一运行的原版原值、文本重存及原版存档导入，分别记录源码和字节码结果。整数均以十进制字符串交接。条件脚本单独编译并记录错误。
- [会话](../../tests/integration/integer-saves.test.ts)核对新旧 KBAD 字节、文本和二进制冷启动读档、复合赋值、六种错误条件与后续脚本。已打开的编译输出在失败后应是空文件。[KAG 书签](../../tests/integration/kag-route-flags.test.ts)核对两个槽位重开后的完整字节和跨文件返回。专项结果见 `game-route-flags.tap`。
- [原版 KAG](../../tests/probes/kag-sdk.ts)增加 `flags-east` 和 `flags-west`，Web 另行读取两份原版书签。[浏览器](../../tests/browser/kag-route-flags.spec.ts)从压缩 XP3 启动，点击选择两条路线，刷新页面后重开，逆序读档，核对脚本状态和实际画面颜色。

本批新增实现和验收均待运行，未计为通过。

## 补收第 227 至 230 批

本次取回 15 份归档，SHA-256 均与运行页面相符。第 227 至 229 批终态为失败。取回时第 230 批仍在执行，第 231 至 240 批排队中。

| 批次与提交 | 构建与工具 | Windows 原版 | Wine |
| --- | --- | --- | --- |
| [227](https://github.com/fenghengzhi/krkr2-web/actions/runs/50119872939) `3f00dfd` | 补收[构建失败](https://github.com/fenghengzhi/krkr2-web/actions/runs/50119872939/artifacts/17169008298) | [上次取回](240-opening-clocks-and-glyph-sampling.md) | 同左 |
| [228](https://github.com/fenghengzhi/krkr2-web/actions/runs/50123405281) `e47e123` | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50123405281/artifacts/17171685635)和[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50123405281/artifacts/17169832035)失败 | [KAG 167/167](https://github.com/fenghengzhi/krkr2-web/actions/runs/50123405281/artifacts/17169449861) · [配置 5/5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50123405281/artifacts/17169604531) | [声音 72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50123405281/artifacts/17170026638) |
| [229](https://github.com/fenghengzhi/krkr2-web/actions/runs/50129443409) `5eda541` | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50129443409/artifacts/17171985246)和[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50129443409/artifacts/17169857923)失败 | [KAG 167/167](https://github.com/fenghengzhi/krkr2-web/actions/runs/50129443409/artifacts/17171466601) · [配置 5/5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50129443409/artifacts/17171521368) | [声音 72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50129443409/artifacts/17171825909) |
| [230](https://github.com/fenghengzhi/krkr2-web/actions/runs/50134058625) `24e42a3` | [类型检查失败](https://github.com/fenghengzhi/krkr2-web/actions/runs/50134058625/artifacts/17170033234)，未取到构建 | [KAG 167/167](https://github.com/fenghengzhi/krkr2-web/actions/runs/50134058625/artifacts/17171667568) · [配置 7/7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50134058625/artifacts/17171391784) | [声音 72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50134058625/artifacts/17170192713) |

第 227 至 229 批均在视频定位处报告 `videoReportedFrameAt` 缺少导入。第 228 至 230 批的工具检查同时报告此项和 UDF 读档用例 `prepared` 的类型推断失败。修订分别在[第 240 批](240-opening-clocks-and-glyph-sampling.md)和[第 235 批](235-recorded-chapters-and-vc1-timing.md)，尚无对应的通过证据。

第 228 至 230 批的 Windows 原版 KAG 剧情记录各 167 项匹配，普通字典各缺 4 项有效观察，整体对照未通过。声音各有 55 项匹配和 17 项缺声音驱动。原版十进制实数存档各有 6 份匹配。配置报告未运行启动脚本模式对照。第 230 批低内存自动档的缓存上限为 0，显式指定 1 MiB 的上限为 1048576 字节，小额请求读回 4096，超过 32 位的请求读回 1。以上结果都不能代替 Web 端回归。
