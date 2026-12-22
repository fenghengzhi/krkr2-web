# 第 382 批　跨版本复制日文存档和恢复 KAG 章节

本批改动和新增测试待 GitHub 托管验证。目标是让玩家从另一版游戏复制存档后，能在当前版本读到所选进度，保存下一章并在重开时继续。

## 为什么复制后可能读回旧进度

「セーブ」中的最后一个字既能写成单个「ブ」，也能由「フ」和组合浊点组成。第 379 批的[游戏内查找](379-storage-spelling-and-webkit-startup.md)已经支持等价写法。但旧的跨版本复制只按小写键查重。若现有文件用分解写法，来源用组合写法，旧实现可能再建一个文件。游戏按原名读时仍会打开原来的槽位。这是通过代码检查找到的路径，托管机还没有给出本批的重开结果。

- [目录匹配](../../src/engine/storage/native-save-paths.ts)先找原名，其次找原有的大小写分组，最后才用小写后的 NFC 查找唯一候选。根据实际分隔符取相对名，适用于小写转换和组合方式改变字符数的情况。遇到多个同等级候选，版本选择器要求玩家选目录，自动写入和按目录导出报错。已经选定的来源仍按实际目录和精确的数据库键取回。
- [存档事务](../../src/engine/storage/save-overlay.ts)在目标版本的写入事务里重新读取目录和文件名，保留另一个标签页已经提交的进度以及当前游戏尚未提交的写入。导入原版目录、ZIP 和跨版本复制只从目标目录匹配现有槽位。两个来源若指向同一个实际键，整批拒绝。能分别匹配的两份文件仍独立。也检查文件和目录通过等价写法发生的冲突。
- [脚本写入](../../src/engine/session.ts)在确认新文件尚不存在后，复用当前数据目录唯一的实际写法。[日志](../../src/engine/diagnostics/log.ts)也沿用该目录。日志位置有歧义时停止文件输出，脚本仍可读取日志历史。全量浏览器备份继续逐键保存和恢复。没有数据库迁移，也没有修改游戏标识。
- [跨版本选择器](../../src/app/save-transfer.ts)、[备份目录选择器](../../src/app/native-save-zip.ts)和[逐项选择](../../src/app/save-file-selection.ts)对显示相同的等价名增加序号和从首个差异处开始的至多两个 Unicode 编码。按另一种写法搜索也能找到它们。切换目录仍会清空选择和替换授权。

这些规则用于 Web 存档的兼容处理，未把等价名查找视为 Windows 的原生文件系统行为。Windows 式大小写分组维持原规则，半角和全角仍分开。未改动原版存档的字节内容、压缩包中的原始名称及版本来源的权限边界。

### 待验证的玩家路径

1. [KAG 集成](../../tests/integration/native-saves.test.ts)在宏调用章节时保存角色参数，向数据目录和文件名写法都不同的版本复制。先保留原进度再替换，拒绝过时的导出选择，检查恢复到一层调用、返回原场景、保存下一章和重新打开。分别执行源码与编译脚本。
2. [浏览器](../../tests/browser/save-transfer-selection.spec.ts)在 IndexedDB 放入旧版资料、两个显示相同的目录和一个无关的常用存档目录。检查歧义、筛选、逐项选择、撤销替换、实际读档、导出的键和字节，以及关闭后再次启动。未选中的无效文件不得影响复制。
3. [存档检查](../../tests/conformance/native-saves.test.ts)覆盖另一会话的更新、等价名冲突、两个独立物理目录、原游戏自带的进度、并发写入和存储失败。[选择测试](../../tests/conformance/save-file-selection.test.ts)覆盖顺序、字符数变化和过时选择。[日志测试](../../tests/conformance/debug-log.test.ts)检查日志不会另建目录或挤掉原有章节。

## 第 375 批的新增证据

[Tests 459](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310) 对应 `39debbc9`。首次尝试的快照有 89 个作业，50 个成功、12 个失败、18 个运行中、9 个排队。之前的[四组类型检查和原版对照](381-paused-movie-start-and-clock-recovery.md)保留。新增结论来自 GitHub 作业步骤和注解。公开制品下载服务返回 HTTP 500，部分请求先返回 503。本次未取得新增 ZIP 的完整内容，暂不作逐项日志和散列核验结论。

- [生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157361835284)成功。[Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364922714)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364922733)和 [WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364922732) 独立兼容清单各 32/32，注解均无未报告用例。离线应用的 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364923461) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364923334) 各通过 24 项。[系统 WKWebView](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364922190) 作业成功。WebKit 离线应用、普通浏览器和游戏库仍待取回。
- [脚本与书签对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364922426)的书签摘要为 508/508，作业中的注册、窗口和菜单生命周期对照失败。[运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364922392)的编译、转储、异常及取消检查步骤失败。[游戏加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364922145)、[Node 诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364922466)及[默认模式](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364922667)和 [liftoff-only](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364922723) 菜单诊断也失败。
- [独立光盘对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364922073)的 `vat-150` 在 Linux 挂载时报告无法读取超级块，`udfinfo`、Web 和填充版本的检查为真。另六种映像的注解均为完整。保留整个作业失败。

| Node 分组 | 计划文件数 | 通过 | 失败 | 跳过 | 覆盖情况 |
| --- | ---: | ---: | ---: | ---: | --- |
| [格式与行为](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364922607) | 316 | 3508 | 4 | 7 | 完整，分片影片时长与条件配乐有差异 |
| [集成 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364922472) | 74 | 473 | 9 | 0 | 不完整，含明朝字体进程中断。另有图层输入、菜单和 XP3 差异 |
| [集成 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364922552) | 见后续覆盖报告 | — | — | — | 退出码 143，无该组文件汇总 |
| [集成 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364922483) | 74 | 608 | 0 | 0 | 完整 |
| [集成 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364922641) | 74 | 645 | 5 | 0 | 完整，光盘配乐、字体旧接口及图像恢复有差异 |

### 字体进程中断

集成 1 的 `font-localized-mincho.test.ts` 收到 `SIGABRT`，文件没有正常结束。GitHub 列出[执行报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17510908960)和[进程转储](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17511731934)。目前没有定位到具体的字形、脚本阶段或底层异常。

本批在现有[托管诊断作业](../../.github/workflows/test.yml)的默认模式和 `--no-wasm-code-gc` 模式下各自运行完整的[日文明朝字体用例](../../tests/integration/font-localized-mincho.test.ts)。每个进程保存独立的[事件记录](../../scripts/record-node-test-events.mjs)、TAP 和阶段记录，核对源码与字节码两次结束。原来的六个画面、字宽、图像及资源释放检查都保留。额外的同步记录只在专项运行启用，复跑不能覆盖原始中断。

## 其他批次

| 批次和提交 | 取回时的结果 |
| --- | --- |
| [356](https://github.com/fenghengzhi/krkr2-web/actions/runs/50887683897) `d6d6c0f5` | 最终失败，32 成功、4 失败、18 跳过。[构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50887683897/job/157360673233)、类型检查、原版对照与汇总失败。保留[已收的原版比较](381-paused-movie-start-and-clock-recovery.md)。 |
| [357](https://github.com/fenghengzhi/krkr2-web/actions/runs/50891495687) `914ab66a` | 最终失败，32 成功、4 失败、18 跳过。[构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50891495687/job/157364654313)、[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50891495687/job/157362715867)、[原版对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50891495687/job/157362715989)与汇总失败。声音摘要为 Windows 62/79、[Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50891495687/job/157362715766) 79/79。 |
| [358](https://github.com/fenghengzhi/krkr2-web/actions/runs/50894752696) `d3e86dcc` | 已列出 29 个作业，均排队。 |

[第 376 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781)、[第 377 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494)、[第 378 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108)、[第 379 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046)、[第 380 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50972453241)和[第 381 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195)均待调度。第 381 批 Tests 465 的 `40eb58b9` 首次尝试尚无作业。上述状态仅为本次取回时的快照。
