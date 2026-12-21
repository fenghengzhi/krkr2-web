# 第 368 批　KAG 行回调、跨场景调用与读档

本批实现和新增检查待 GitHub 托管验证。

## 回调如何影响下一条指令

游戏可以保留 `getNextTag()` 返回的字典，在到达剧情标签时写入下一条指令的参数。例如 `onLabel` 写入 `storage`，`onScript` 再选定 `target`，原文只需写 `@call`。之前 Web 在连续回调之间清空字典，开始处理指令时又丢掉回调写入的内容，可能导致脚本进入错误的章节。

[原版解析循环](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1394-L1433)在每轮开始时清一次字典。[跳过注释、标签与脚本](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1077-L1197)的过程中，后面的回调能看到前面回调的写入和删除。到达文件末尾时，如果没有开始新一轮解析，回调留下的字段还在。[目的地](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1956-L1988)在 `onCall` 之前从同一字典读取，[返回现场](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1268-L1357)包含调用方的章节标签和行内位置。

- [TJS 包装](../../src/engine/tvp/kag.ts)在行回调与详细日志处理结束后检查字典是否还有成员。[原生入口](../../native/tjs2/bridge.cpp)直接取得成员数，避免触发名为 `count` 的脚本属性。只有最后还留有字段时才向解析器交付一次字段表。[旧内核](../../src/engine/kag/service.ts)没有这个入口，按可能非空处理，可能多一次空表传递。
- [解析器](../../src/engine/kag/parser.ts)继续使用当前 TJS 调用内的引用表，保留属性、对象、方法绑定、八位组和实数。Web 的 `taglist` 仍记录解析指令时写入的字段名。跳过条件不成立的指令或忽略空行后，下一轮清理临时字段。
- [原版写入文字和标签名的顺序](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1449-L1571)允许属性设置函数切换场景。写入 `ch` 后再从当前光标取字，写入指令名后再从当前光标[读取属性](../../src/engine/kag/lexer.ts)。这两种切换都应立即使用新文件。

## 托管验证内容

[九组原版与 Web 共用的对照](../../tests/helpers/kag-line-callbacks.ts)覆盖连续标签与内嵌脚本、文字和换行、跳过和文件末尾、宏转发、属性写入位置、指令和文字中途换场景、异常时的部分字段，以及回调选定的调用和返回。最后一组从 `scan-main.ks` 的 `*depart` 调用 `scan-platform.ks` 的 `*gate`，取得 7 号票后保存。读档应再次取得同一张票，再执行 `@return`，回到 `HARBOR`，调用深度从 1 降到 0。

[SDK 对照](../../tests/probes/kag-sdk.ts)记录 Windows 原版生成的该份存档的 SHA-256，Web 导入前核对文件。[集成检查](../../tests/integration/kag-live-tags.test.ts)在新虚拟机中连续两次读取 Web 生成的存档，并检查无写入、保留字段和删除最后一个字段时的交互次数。另有日志回调加载脚本，写入循环引用、负零和会抛错的属性，检查恢复执行后的值、字段顺序和资源释放。在 Asyncify 和 JSPI 下分别使用源码和字节码。

[浏览器检查](../../tests/browser/kag-live-tags.spec.ts)使用原版 KAG3 模板。玩家选择路线后，子剧情存档写入游戏变量。画面上的章节号由恢复子剧情后的票号决定。保存后改走夜班，画面应显示 99，磁盘上的调用方和目标章节应保持原样。读档及重启后再次读档都应显示 7，并逐字节比较导出的存档。

## 取回的历史结果

[第 367 批 Tests 451](https://github.com/fenghengzhi/krkr2-web/actions/runs/50923664745) 对应 `a5537b72`，取回时等待调度，首次尝试没有作业。下表两批仍在运行。

| 普通浏览器 | 已完成作业（全批） | 已收分组 | 通过 | 失败 | 跳过 | 本次补收 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| [第 283 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071) | 80/81 | 19/20 | 5022 | 170 | 6 | [WebKit 1/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17490207735) |
| [第 333 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689) | 88/89 | 20/20 | 5854 | 49 | 10 | 无新增制品 |

第 283 批新增日志和[结果附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17491275895)的 SHA-256 与 GitHub 记录相符，运行、提交、首次尝试和构建一致。计划中的 236 项均有唯一的结束记录，整组正常结束，无全局错误。235 项通过，0 项失败。`drop-capabilities.spec.ts` 第 200 行因 WebKit 缺少创建旧式 `FileSystemEntry` 的接口跳过。

按浏览器、套件、文件和完整标题在第 333 批[日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17489116744)和[附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17489181469)中找到这 236 项。231 项两次都通过，1 项两次都跳过。其余 4 项在第 283 批通过，在第 333 批失败，涉及 Asyncify、JSPI 与源码、字节码的四种组合。`custom-cursor-composition.spec.ts` 第 222 行设成 `crNone` 后仍有一个光标标记，后续改动见[第 338 批](338-stationary-cursors-and-smooth-choices.md)。第 333 批[旧版 KAG 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17474293378)中原版匹配 204/204，Web 匹配 416/416，未覆盖本批新增条件。

- 第 283 批缺 [WebKit 普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100313892)。游戏库 684 项通过、24 项失败，离线应用通过 68/68。工具类型检查失败，Node 集成以 143 退出，conformance 取消。
- 第 333 批缺 [WebKit 游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070646065)。游戏库已收四组，636 项通过。离线应用 67 项通过、1 项失败，系统 WKWebView 切页配乐通过 6/6。工具类型检查与 Node 失败仍保留。

两批独立兼容清单分别通过 96/96。之前的分组、失败和未完成项目见[第 367 批](367-window-actions-and-posted-choices.md)。
