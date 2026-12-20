# 第 308 批　KAG 自定义存档列表与剧情进度复制

本批改动待 GitHub 托管机验证。旧提交的复测结果单列在下文。

## 连续返回两个章节

脚本可以自行提供 `macroArgs` 和 `callStack`，例如用一个对象根据当前返回深度给出不同的章节。[原版 Restore](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L739-L853) 先取列表的 `count`，再逐项按数字下标取值。同一列表从长度到最后一项复用一个临时值。每个返回点的 13 个字段另用一个临时值。

[内核](../../native/tjs2/bridge.cpp)现在按原闭包取长度和下标，保留绑定的接收者。[脚本绑定](../../src/engine/tvp/kag.ts)在每次调用自己的局部变量中保存上次读出的原值。每一项仍单独复制宏字典，或在上一个返回点入栈后重新读取各字段。递归进入解析器不会共用这个临时值。

| 脚本提供的数据 | 恢复方式 |
| --- | --- |
| 省略整个 `callStack` | 保留原调用栈 |
| 已提供列表，长度缺失、只写、为 `void` 或转为负数 | 循环执行零次，清空该列表。宏参数数量仍须与声明深度一致 |
| 类缺少某个下标或该项只写，读取没有写入值 | 继续使用上一次读到的对象。第一项之前保留长度的原始类型 |
| 字典缺键、数组元素为 `void` 或类成员显式为 `void` | 本次读取覆盖旧值，按实际类型执行对象转换 |
| 获取长度或元素的脚本抛出异常 | 在当次读取处中止。获取调用栈长度时旧栈仍在，第二个返回点失败时已装入第一项 |

循环次数按有符号 32 位处理，正数超过 4096 仍会被拒绝。宏参数里的剧情标志和票号继续保留 64 位。结构检查仍会拒绝深度不匹配和无效的返回点。这个改动不处理所有损坏存档，也没有更改书签文件格式。

## 复制进度时确认两个解析器

[原版 assign](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L2326-L2349)从传入闭包的对象取得解析器，再[复制当前状态](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L404-L477)。Web 以前先检查脚本类名，再按脚本成员 `__kagId` 取宿主状态。脚本改写编号时，宿主的章节位置与脚本的宏字典可能来自不同对象。

- [解析器服务](../../src/engine/kag/service.ts)在现有的最多 256 个存活解析器中查找来源和目标。新增的[虚拟机比较](../../src/backends/script/tjs-wasm/runtime.ts)在原有弱引用与借用的参数之间核对同一个对象，忽略重新绑定的 `ObjThis`。比较不会调用脚本、升级弱引用或返回指针。已撤销、已失效或已释放的值不能命中。来源无效使用 `TVPKAGSpecifyKAGParser`，目标未初始化使用 `TJSNativeClassCrash`。
- [构建清单](../../scripts/build-wasm.mjs)增加 `nativeOwnerComparison`，沿用 ABI 5。[播放器](../../src/player/create-session.ts)与运行时分别检查清单和实际导出 `krkr_owner_matches`。需一起部署新脚本和内核。旧资源混用会在启动时报告缺少支持。
- 这次的身份核对限定在 `assign`。其他解析器方法和保存宏参数的脚本成员仍沿用现有绑定。两个解析器复制后的宏字典独立，内含对象仍按原版浅复制。

## 本批托管检查

1. [原版和 Web 共用场景](../../tests/helpers/kag-return-frames.ts)新增五项。检查缺失下标、只写下标、六种空列表长度、第二项抛错后重试、重新绑定接收者后复制两条路线。同一对象要分别给出车站和山丘的返回位置，读取顺序为 `args,calls,s0,p0,s1,p1`。两层宏参数只修改顶层后应读到 `WEST,TEMP`。
2. [集成用例](../../tests/integration/kag-return-lifetime.test.ts)检查两种列表的长度异常、首项缺失、字典缺键、显式空元素和重试后的资源计数。另以三个解析器检查脚本编号被改写、改为属性、继承但未初始化和来源失效。[对象比较](../../tests/helpers/native-brand.ts)与[跨虚拟机检查](../../tests/helpers/owner-observation.ts)覆盖句柄别名、撤销、释放与虚拟机隔离。
3. [XP3 菜单](../../tests/browser/kag-return-frames.spec.ts)在原有三次操作后再读一次存档。每站由单独点击推进，核对票号 `9007199254741029`、码头到山丘再到车站的画面、返回栈深 2、1、0、Web 备份原件和关闭时的释放。原版导入继续核对同一提交的文件摘要。另用缺少能力声明的清单启动，核对拒绝启动、Worker 退出和恢复原清单后两条独立路线。[内核用例](../../tests/conformance/tjs.test.ts)另查实际导出缺失。

## 本次取回的旧提交结果

沿用[上批](307-midi-scale-tuning-and-seek.md)的归档口径，保留各次运行和分组的原始状态。以下新归档已按 GitHub 公布的 SHA-256 核对。浏览器分组按提交、运行号、构建、计划和开始结束记录核对，不将缺报、跳过、取消或中断计为通过。

### [第 274 批 Tests 358](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301)

提交 `339fecab` 最终失败。80 个作业中 44 个成功、33 个失败、3 个跳过。[最后一组日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17392725351)和[详细报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17392081930)补齐 WebKit 普通第 2 组，205 项中通过 195、失败 10。

- 四次条件分支读档在 `branch.ks` 第 15 行 `stackrestore` 处报告整数 0 转对象异常。四次控制属性读档到达 `*load` 后，在 `control-game-chapter.ks` 第 17 行 `load` 处报告整数 1 转对象异常。
- 两项字体失败分别为重新读取字宽期望 18、实际 13，以及字号 24、45 度、样式 1、无阴影时装饰线平移的透明度差异。后续分别对照字体注销与旋转装饰线的改动。
- 收齐普通 20 组，5280 项中通过 5117、失败 157、跳过 6。游戏库 5 组，705 项中通过 680、失败 25。离线应用通过 68/68。

### [第 275 批 Tests 359](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728)

提交 `e51d73b5` 取回时未结束。79 个作业中 38 个成功、8 个失败、3 个跳过、30 个没有结论。

- [生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/job/156419704755)成功。[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17391784457)在五个文件中有七个错误。[Chromium 兼容清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17392407698)本身通过 32/32，所属作业在类型检查步骤失败。离线应用已收 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17392648311) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17392113619) 各 23/23。
- [游戏加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17392018876)的 34 份 TAP 各有完整汇总。按文件计 1855 项，通过 1790、失败 65。八份有失败的报告分别涉及光盘会话 20、加载播放 10、寄存器生命周期 8、路线标志 4、JSPI 文本 10、普通文本 9、Vorbis 2、ZIP 2。这里没有把不同文件中的同名用例去重。
- [原版与 Web 书签](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17393110595)中 Windows 原版匹配 181/181。Web 源码、字节码各 147/181 匹配。共 68 条差异，其中 28 条报整数 0 转对象，40 条报整数 1 转对象。两种模式另在导入第一份原版书签时中断，不能把缺少的结果计入上述 362 条。Chromium 宏书签和船票各失败 4 项。
- [Windows 声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17392102226)匹配 55/72，另 17 项设备初始化返回 `DirectSoundCreate failed./HR=88780078`。[Wine 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17392122355)匹配 72/72，不能代替 Windows 设备结果。

### [第 294 批 Tests 378](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806)

提交 `a55206de`。按模式和用例标识回查第 275 批的 68 条差异，每条均在[第 294 批同提交的书签对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17389770674)中找到唯一记录。原版值和期望值均未改变，68 条全部匹配。该批共匹配 390/390 条，浏览器原版导入 12 项通过。相关布尔转换已在[第 286 批](286-kag-bookmark-returns.md)修正。[第 304 批记录](304-console-errors-and-registers.md)中的日志段差异另计。

[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/job/156392232957)成功。普通组中的条件栈、控制属性和原版存档在 Chromium 和 Firefox 各通过 12/12。新增 [WebKit 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17392860565)通过 22/22，三种浏览器合计 68/68。普通浏览器累计 13/20 组，3905 项通过、9 项失败、5 项跳过。游戏库 3/5 组，已收 488/488。取回时仍缺 WebKit 普通第 1 至 7 组和两组游戏库。保留 Node 集成取消和其他已记录失败。

[第 307 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50692483092)提交 `551274cb` 取回时尚未开始。第 276 至 283 批和第 295 至 306 批继续待收。本次不实时轮询。
