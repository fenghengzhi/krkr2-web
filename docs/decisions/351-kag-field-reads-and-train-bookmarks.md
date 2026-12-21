# 第 351 批　KAG 宏参数、跳转目标和跨章车票

本批实现和用例等待 GitHub 托管验证。取回时，[第 350 批 Tests 434](https://github.com/fenghengzhi/krkr2-web/actions/runs/50871630660) 对应 `0fedcbe9`，仍在排队。

## 剧情中的只写属性

游戏可以在宏参数字典里安装只有写入函数的属性。例如，`[pass line=%line display=%denied|CLOSED]` 先拿到线路名，随后尝试读取只写的 `denied`。Web 原先按脚本中的普通下标访问处理，读取被拒绝就抛出异常，无法继续检票。

[原版 KAGParser](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L2180-L2235)调用字典的 `PropGet` 后直接使用结果。[属性读取](../../third_party/tjs2/tjsInterCodeExec.cpp#L2834-L2854)和[字典读取](../../third_party/tjs2/tjsDictionary.cpp#L733-L746)会产生不同的结果。

| 字典字段 | 应由宏收到的值 |
| --- | --- |
| 缺少同名字段，或读取函数主动返回 `void` | `void`，写了默认值时采用默认值 |
| 只有写入函数，读取被拒绝且未改写结果 | 沿用读取之前的值，原值为 `void` 时仍采用默认值 |
| 读取函数返回 `null`、整数、实数、字节串、对象或方法 | 保留原类型和对象绑定 |
| 读取函数抛出异常 | 传回游戏，保留标签上已写入的字段 |

[虚拟机](../../native/tjs2/bridge.cpp)在原字典上读取，使用该字典作为接收者，允许已绑定的属性保留原接收者。未捕获游戏异常。[播放器](../../src/player/create-session.ts)要求[构建清单](../../scripts/build-wasm.mjs)提供 `nativeKagDispatch=2`。部署时播放器与 WASM 需一同更新。

- [宏参数](../../src/engine/kag/parser.ts)沿用[每个解析器自己的临时值](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.h#L222-L237)。普通文本、表达式实体、宏参数和 `cond` 都会更新它。录制宏和跳过分支时沿用原版对 `elsif` 的例外。`clear`、`assign` 和书签恢复不从其他解析器或书签复制这个临时值。[脚本绑定](../../src/engine/tvp/kag.ts)把对象、实数和字节串保存在解析器内，下一次读取重新登记当前标签的引用。写入普通值时释放旧引用。
- [跳转、调用和返回](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1924-L2017)各用独立的局部变量。先读 `storage` 并转成文字，再用同一个变量读 `target`。如果转发的 `target` 是只写属性，可能沿用本标签的 `storage`。缺少 `target` 则清空该变量。条件、嵌入文字和宏名也分别从空值开始读取。

## 托管对照

1. [十四个共用场景](../../tests/helpers/kag-field-reads.ts)加入[Windows 2.32r2 与 Web 对照](../../tests/probes/kag-sdk.ts)。检查缺省值、条件与跳过的表达式、异常时只写完一半的标签、解析器复制和清空、当前章节与虚拟章节的转移。跨标签检查对象身份、绑定方法、`9007199254741029`、负零、字节串和 `null`。
2. 日班与夜班在 `*gate` 检票处分别存档，调用栈中有一层来自 `fields-depot.ks` 的宏。读档后再安装只写属性。南线应乘区间车，北线应乘卧铺车。两条路线都要返回原线路，释放宏参数且调用深度回到零。Windows 端生成的两份书签由 Web 端核对摘要后另行读入。
3. [集成测试](../../tests/integration/kag-field-reads.test.ts)在 Asyncify 和 JSPI 下分别运行源码与字节码。第二次会话从同一个存档存储中依次读取夜班、日班、夜班，检查字节不变和对象回收。
4. [浏览器](../../tests/browser/kag-field-reads.spec.ts)从压缩 XP3 启动，点击订票，重开后倒序读档，检查脚本结果、显示像素、截图、备份文件和 Worker 退出。另由 Chromium 通过原版存档导入界面读入同一提交的 Windows 书签。[清单检查](../../tests/browser/kag-dispatch.spec.ts)覆盖缺少能力字段、旧值 1 和恢复正常后启动。

## 此前运行的新增证据

接续[第 350 批](350-paused-video-before-warmup.md)。两份新增分组日志已核对 GitHub 公布的 SHA-256、运行、首次尝试、提交和应用构建来源。计划用例编号与开始、结束记录分别一致，没有重试。

- [第 332 批 Tests 416](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273) 对应 `47df7083`，89 个作业中 62 个成功、22 个失败、3 个取消、2 个尚无结论。新增 [WebKit 游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17467853564)通过 130/130，其中光盘启动 50 项，自选入口 32 项。游戏库累计 4/5 组通过 636/636。与 Chromium 和 Firefox 的游戏库清单比对，WebKit 已收的 130 项均可按文件、行号和完整标题对应，尚缺 123 项。普通浏览器仍为 17/20 组，5113 项通过、34 项失败、8 项跳过，离线应用通过 68/68。WebKit 普通第 8 组在运行，游戏库第 2 组在排队。普通第 5、7 组及独立兼容作业未获托管机，保留工具类型检查和集成失败记录。
- [第 282 批 Tests 366](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957) 对应 `81de5bad`，81 个作业中 39 个成功、25 个失败、2 个取消、3 个跳过、12 个尚无结论。新增 [Firefox 普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17467729685)通过 228 项、失败 20 项。剧情通知、跨章返回和分支标志各 4 项失败，文字单元 8 项失败。这 20 项在第 332 批按浏览器、套件、文件和完整标题对应的用例均通过。
- 第 282 批普通浏览器累计 11/20 组，3371 项中 3273 项通过、93 项失败、5 项跳过。游戏库 3/5 组，456 项通过、16 项失败。离线应用 2/3 组通过 46/46。普通浏览器和游戏库共 109 项失败，104 项在第 332 批通过，重复失败的五项仍为 Firefox 切页配乐四项和 `inherited` 影片时钟校准一项。保留第 282 批的中断及失败结论。
