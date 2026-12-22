# 第 400 批　KAG 章节清理与两层调用的存读档

本批待 GitHub 托管的 Actions 验证。下方已取回的报告只覆盖先前提交。

## 章节结束时游戏脚本还能读到什么

剧本里的宏可以调用另一章。宏的参数字典里可以有游戏创建的对象，最后一个引用消失时，游戏会在终结器里执行脚本。例如在旅店结账时，脚本可以按来访路线的层数生成收据，也可以直接打开下一章。

原版 [Clear 与 ClearBuffer](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L976-L1012) 会先清掉当前文件和条件分支，把宏参数深度调回本章入口值。[ClearMacroArgs](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1228-L1244) 按入栈次序释放字典，包括已经弹出但仍被缓存的字典。最后才[清掉调用栈](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1377-L1382)。这期间脚本能读到旧标签和调用层数。复制和读档的时点也有差异，[赋值](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L404-L432)时可见原来的参数深度，[读档](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L730-L779)时深度已经归零。

- [解析器](../../src/engine/kag/parser.ts)原来先清空调用记录。现在保留这些记录到参数释放完毕。若游戏在终结器中另开章节并读到一个条件分支里，收尾时保留新章节的游标、条件栈和中断请求。
- [TJS 绑定](../../src/engine/tvp/kag.ts)通过[虚拟机](../../native/tjs2/bridge.cpp)逐个取出旧字典，先完成数组写入，再释放局部引用。这样外层对象可以观察仍在的内层参数，避免 TJS 临时寄存器额外保留被清理的字典。游戏自己持有的字典仍然有效。旧内核只能整批释放数组，逐个释放需要本批内核。
- [解析服务](../../src/engine/kag/service.ts)在脚本报错取消操作时也执行清理逻辑。另一个解析器传来的取消请求和已经过期的请求不能结束当前操作。

## 新增验证

[原版与 Web 共用的九个场景](../../tests/helpers/kag-macro-slots.ts)从车站经码头进入旅店。两次调用的参数分别为 `North` 和 `South`。读取内层参数时脚本自身可能暂时持有字典，因此将参数值与两个对象的释放次序分开观察。

| 场景 | 预期 |
| --- | --- |
| 正常清章，或在外层终结器里清掉调用栈 | 两个对象依次读到 2、2 层，或 2、0 层 |
| 先弹出两组参数，或预先清掉调用栈 | 前者清章时能读到 `South`，后者只剩缓存 |
| 游戏另持外层字典 | 内层先释放，仍能读到 `North`，游戏删除自己的字段后才释放外层对象 |
| 清理时改读清晨章节 | 内层对象看到清晨标签，当前条件层数为 1，接着读到早餐并退出条件分支 |
| 复制另一个解析器，或恢复空参数书签 | 释放旧对象时还能读到旅店文件名与两个调用者，所见参数分别为 `South` 和空 |
| 保存、读档、清章、再读档 | 先回到旅店，再经码头返回车站，最后调用与参数深度都为零 |

[解析服务用例](../../tests/conformance/kag-chapter-cleanup.test.ts)分别让清理继续和取消，检查同一解析器在新章节里依次读到首字、中断和第二个字。[集成测试](../../tests/integration/kag-rewind.test.ts)在 Asyncify 与 JSPI 中用源码和字节码检查全部 17 个参数场景。

[浏览器](../../tests/browser/kag-chapter-cleanup.spec.ts)在原版 KAG 模板的主剧情上点击入住、退房和读档，检查旅店、收据和到家后的文字，停止并刷新后再读一次。普通分组使用浏览器保存的书签。额外的 Chromium 对照从[同次 Windows 运行](../../tests/probes/kag-sdk.ts)取得书签，核对提交、运行编号、摘要和原版观察值，经页面导入，并比较导出的原始字节。

## 本轮取回的历史结果

两批原版对照作业均有其他项目失败。分开核对 KAG 数据，以下数字来自首次尝试的归档。每批的 Web 报告里都包含八项旧宏参数用例的源码与字节码结果，尚无本批九项新场景的观察值。

| 提交 | Windows 原版 KAG 匹配 | Web 对照匹配 |
| --- | --- | --- |
| 第 378 批 `a4dbea31` | [245/245](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17538286965) | [508/508](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17539538270) |
| 第 389 批 `a807c02a` | [245/245](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17533839987) | [508/508](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17535218314) |

### 第 378 批执行中

[Tests 462](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108) 取回时有 60 个作业成功、18 个失败、1 个取消、2 个执行中、8 个排队。新收 Firefox [普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17544881287) 266/266、[普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17543727505) 262/262 和[游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17543148440) 134/134。累计 51 份归档。WebKit 仅收到普通第 7 组。

| 范围 | 已收分组 | 通过 | 失败 | 跳过 | 已收用例 |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2085 | 22 | 6 | 2113 |
| Firefox 普通 | 8/8 | 2091 | 21 | 1 | 2113 |
| WebKit 普通 | 1/8 | 174 | 1 | 0 | 175 |
| 普通合计 | 13/20 | 4350 | 44 | 7 | 4401 |
| 游戏库 | 3/5 | 530 | 0 | 0 | 530 |
| 离线应用 | 2/3 | 48 | 0 | 0 | 48 |

### 第 389 批执行中

[Tests 473](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653) 取回时有 65 个作业成功、17 个失败、2 个取消、1 个执行中、4 个排队。新收 [WebKit 普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17545281731) 271/271，累计 55 份归档。[WebKit 普通第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/job/157562662327)多次未获托管机后取消，和[独立兼容清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/job/157562661425)一样缺报。普通第 3 组仍在执行，普通第 4、7 组和游戏库两组排队。

| 范围 | 已收分组 | 通过 | 失败 | 跳过 | 已收用例 |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2144 | 14 | 6 | 2164 |
| Firefox 普通 | 8/8 | 2152 | 11 | 1 | 2164 |
| WebKit 普通 | 4/8 | 1078 | 5 | 3 | 1086 |
| 普通合计 | 16/20 | 5374 | 30 | 10 | 5414 |
| 游戏库 | 3/5 | 530 | 0 | 0 | 530 |
| 离线应用 | 3/3 | 71 | 0 | 0 | 71 |

新收四份归档的 SHA-256 都与 GitHub 记录一致。原有失败见[上一批记录](399-session-loss-and-library-reconnection.md)。取消、中断和没有报告的分组均未计入通过数。取回时，[第 379 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046)至[第 387 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50999503641)和[第 390 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752)至[第 399 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51054711879)仍在排队。
