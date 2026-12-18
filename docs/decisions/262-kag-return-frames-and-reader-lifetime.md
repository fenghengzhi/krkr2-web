# 第 262 批　跨剧本读档和 KAG 解析器释放

## 书签里的两次返回

玩家从车站经过山路到达码头，存档中有两个待返回的剧本。读档时，游戏可以用自己的脚本类提供返回位置。类上的属性读取函数可能调用同一解析器的 `store()`，也可能在第二项抛出异常。

[原版 KAGParser::Restore](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L786-L850)每读一项都新建一个临时值，按顺序读取 13 个属性。项内重复使用该值。用普通脚本表达式逐个取字段会改变属性缺失时的行为。[Web 的 TJS 内核](../../native/tjs2/bridge.cpp)现在通过原对象闭包取值，每读一个字段就进行相应的字符串、整数或布尔转换。

- 普通类缺少 `lineBuffer` 或只有写入函数时，读取失败可能保留上一个字段 `orgLineStr` 的值。[普通对象](../../third_party/tjs2/tjsObject.cpp)和[字典](../../third_party/tjs2/tjsDictionary.cpp)行为有别。字典缺少键会写入 `void`，转成空字符串。
- [解析器](../../src/engine/kag/parser.ts)每次加入一项。第二项抛出异常时，首项仍能通过 `callStackDepth` 和 `store()` 观察。重新载入完整书签可从头重建调用栈。
- [脚本绑定](../../src/engine/tvp/kag.ts)对返回位置、条件、参数深度等控制数字按原版取 32 位。数量取低 32 位后仍受 4096 项限制。Web 继续拒绝非法位置、无效对象、损坏的条件栈和深度关系。故事参数中的整数保留 64 位，测试票号为 `9007199254741029`。

## 什么时候释放解析器

[原版的本机实例](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L386-L400)在失效时清掉剧本和参数。此前 Web 只靠基类的 `finalize()` 通知宿主。子类覆盖它以后，已退出的章节会一直占用解析器名额。反过来，脚本直接调用基类方法又可能提前释放正在阅读的章节。

[解析器服务](../../src/engine/kag/service.ts)现在向运行时登记弱引用。对象失效或销毁时，服务撤销这个解析器及其未完成的操作。脚本终结器抛错且对象仍有效时，可以继续阅读并重试退出。读取回调先让自身失效再抛错时，取消操作保留原异常。[会话](../../src/engine/session.ts)在停止时移除剩余登记，并分别统计解析器和待继续的操作。同时存活的解析器仍限 256 个。

## 本批要在托管机上核对的结果

1. [五项共用剧本](../../tests/helpers/kag-return-frames.ts)覆盖普通类、只写属性、字典缺键与显式空值、控制数字高位、异常重试和真实存档。[原版对照](../../tests/probes/kag-sdk.ts)记录 Windows 2.32r2 的返回记录和书签哈希。Web 源码、字节码分别读取原文件。
2. [集成用例](../../tests/integration/kag-return-lifetime.test.ts)保留 320 个已失效对象，填满再释放 256 个名额，复查终结异常、读取中停机、菜单释放、超长数量和文本及 KBAD 存档。Asyncify、JSPI 的记录分别在 `game-register-lifetime.tap`、`game-text-units-jspi.tap`。
3. [浏览器用例](../../tests/browser/kag-return-frames.spec.ts)用菜单持有解析器。保存、关闭、重开压缩 XP3 后，逐次点击返回，检查三处画面、票号、调用深度 2 → 1 → 0 和存档原文。另在 Chromium 中直接使用同一提交的原版书签。未执行或缺少原版文件均不能算通过。

## 收齐第 243 批的浏览器结果

[第 243 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140)最终失败。提交 `55109331ab1a57318621b434d372a4714ab805f9`，第 1 次运行。本次补收的两份 WebKit 日志已核对归档哈希、提交号、运行号和分组。每组的计划、开始和结束用例编号一致，均无重试。合并[第 260 批记录](260-large-cutscene-storage-and-selection.md)中的同次运行数据如下。

| 范围 | 分组 | 总数 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: | ---: |
| [WebKit 普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17199912624) | 1 | 231 | 202 | 29 | 0 |
| [WebKit 游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17199473675) | 1 | 110 | 110 | 0 | 0 |
| 普通浏览器合计 | 20 | 4887 | 4724 | 157 | 6 |
| 游戏库合计 | 5 | 627 | 614 | 13 | 0 |
| 离线应用合计 | 3 | 68 | 68 | 0 | 0 |

普通第 3 组中，四项东线选择都缺少 `saved-east` 日志。[同批原版对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17194046387)里原版匹配 168/170，Web 匹配 338/346。两种环境都在读取 `choose` 时失败。见[第 250 批的场景修订](250-route-shifts-and-saves.md)。另有一项 Asyncify 源码的转场测试在首个 `*menu` 画面等待颜色 `0xa04020` 超时，尚未点击蓝色场景。

余下 24 项为旧影片。19 项中心颜色某通道差 34，超过原有上限 32。4 项未等到第一段影片的 `legacy-action:0:1:pause`，1 项 QuickTime 组合读取来源帧时预期 0、实得 2。第 243 批[独立读回归档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17193906350)含 9 份完整参考清单和 23 个输入记录。[双语 MPEG 参考](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17194235969)中两轨开头均为静音，后三处采样分别为 440 和 880 Hz。这些是独立解码记录，浏览器播放结果需单独检查。

取回时第 244 批处于队列，第 245 至 261 批仍在等待。以上统计只适用于第 243 批。第 262 批的实现和新增用例待 GitHub 托管验证。
