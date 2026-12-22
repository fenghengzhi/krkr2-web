# 第 379 批　日文资源名、读档与 WebKit 启动记录

整体目标是完成 KRKR2 Web 模拟器，优先支持插件以外的功能。第 379 批实现和用例待 GitHub 托管运行器验证。下批按提交取回结果。

## 资源名与存档

游戏中的「ガ」既可以用一个字符表示，也可以用「カ」和组合浊点表示。脚本、导入目录和压缩包可能各自采用不同写法。只在 Web 资源查找时增加一次规范等价匹配。此项属于导入兼容处理，未把它列为 Windows 原版行为。

- [名称索引](../../src/engine/storage/spelling.ts)先查原名，再按原有小写规则查找。两者都没找到时，才按小写后的 NFC 查找。遇到多个同等级候选就报告歧义。索引只额外记录大小写或组合方式不同的键。半角片假名、全角拉丁字母仍和对应的普通字符分开。
- [存储解析](../../src/engine/storage/resolver.ts)和[归档索引](../../src/engine/storage/archives.ts)保留实际文件名、缓存标识和补丁注册次序。自动搜索目录保留原有 ASCII 大小写分组。列出目录和处理归档别名时，在实际存储名中的分隔符处截取目录。遇到只有组合方式不同的多个目录，精确命中一个目录只列出该目录的子项。只读导入范围和父目录保留相同的保护。
- [存档层](../../src/engine/storage/save-overlay.ts)用相同规则查找已存在的槽位。两个名称都在原游戏中存在时，保存其中一个不能遮住另一个。[文件选择器](../../src/engine/storage/selector.ts)和[对话框](../../src/app/storage-selector-view.ts)按规范等价名处理筛选和覆盖提示，确认时重新检查实际目录。游戏更新已有槽位时沿用原名。未迁移数据库、修改游戏标识或改写备份文件的键。
- [图像缓存](../../src/engine/storage/processed-image-cache.ts)仍分别保存不同请求的处理结果。失效检查需要考虑等价名，包括首次读取时不存在、随后写入的遮罩和区域图。
- 范围限于已经导入的资源、已打开归档中的成员、自动搜索和会话存档。`Storages.getFullPath` 仍保留调用方的写法，`getPlacedPath` 给出实际资源地址。项目发现、光盘文件系统、跨版本复制和 URL 解释规则未做统一变更。

[压缩 XP3 章节](../../tests/helpers/storage-spelling.ts)使用分解写法的包名、目录和成员，另有一个采用组合写法的拉丁文件名。[无界面检查](../../tests/conformance/storage-public-paths.test.ts)和[浏览器检查](../../tests/browser/storage-public-paths.spec.ts)从脚本读同一章，写入一个槽位，停止后重开，用另一种写法读出并更新。浏览器还核对游戏标识、导出内容与两个 Worker 的关闭状态。[搜索检查](../../tests/conformance/archive-search.test.ts)覆盖正反挂载顺序、补丁、目录歧义、只读边界和兼容别名。[选择器检查](../../tests/browser/storage-selector.spec.ts)使用真实窗口，检查日文筛选、手输文件名与确认覆盖。[缓存检查](../../tests/conformance/processed-image-cache.test.ts)分别核对两份图片的数据与补入遮罩后的失效。

## 第 374 批补收

[Tests 458](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727) 的 `548db087` 首次尝试在此次快照中有 89 个作业，55 个成功、30 个失败、1 个取消、3 个仍在运行。此前的[第 378 批记录](378-preroll-recovery-and-long-wave-queues.md)保留当时的统计。此次新增四份浏览器事件清单的计划、开始、结束标识分别相符，无重复结束项。已下载的日志、跟踪与系统报告按托管归档摘要核对。

| WebKit 新收分组 | 通过 | 失败 | 超时 | 跳过 | 记录 |
| --- | ---: | ---: | ---: | ---: | --- |
| [普通 1/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17506543649) | 260 | 4 | 0 | 1 | 演奏会光盘书签 |
| [普通 3/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17506989046) | 254 | 4 | 4 | 0 | 读档后返回分支和图层检查 |
| [普通 5/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17507682133) | 252 | 7 | 0 | 0 | 章节常量 2 项、发车画面 4 项、自定义存档路径 1 项 |
| [游戏库 1/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17507807709) | 133 | 1 | 0 | 0 | 目录选择后的原版 KAG 启动 |

普通浏览器已收 18/20 组，共 5669 项，5568 项通过、87 项失败、4 项超时、10 项跳过。Chromium 通过 2058 项，Firefox 通过 2063 项，WebKit 通过 1447 项。游戏库已收 4/5 组，663 项通过、1 项失败。WebKit 普通第 2、6 组与游戏库第 2 组待收。Chromium 和 Firefox 离线应用共 48/48，[WebKit 离线作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/job/157296881446)已取消，步骤为空，不计入通过数。[系统 WKWebView 切页配乐](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17508386602)通过 6/6，每份记录有四次切页，最终活动会话数为零，自动模式两次都选用 JSPI。

### 从 WebKit 原始记录定位

1. [普通第 3 组跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17507681457)的四个超时用例均已收到两次回车的 `WVWV` 和 `WVWVWYDWYU`。其后，同一 Worker 逐项执行 16 个图层检查。`2bb8c` 最后等待 `control-input-values`，另外三项最后等待 `control-input-receiver`。30 秒用例总限时已耗尽，其中一次停止按钮操作也超时。[该用例](../../tests/browser/layer-province.spec.ts)总限时改为 90 秒，保留每项 12 秒断言、输入、16 次独立求值及停止检查。新增逐项耗时，并同时保留正文和停止异常。尚无后三项全部执行完的 WebKit 结果。
2. [游戏库第 1 组跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17507414256)的 `a8962` 先完成 301 个文件的两次导入和进度恢复，然后按预期拒绝错误包。之后选择原版 KAG 目录，可信的 `input` 和 `change` 都含五个预期文件。新会话创建并收到 WASM 响应，约 631 毫秒后关闭。页面状态为“运行失败”，日志为 `Specify an ID`。原记录没有给出脚本位置。[绑定安装](../../src/engine/session.ts)若收到脚本异常，会在消息中列出固定的内置脚本名，保留原异常和跟踪。[故障用例](../../tests/integration/native-trap.test.ts)检查消息、原因和停止。此次没有重选目录、忽略错误或断定异常发生在某一绑定。
3. [普通第 5 组跟踪和系统报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17507855851)的 `6a940` 在 JSPI 自定义存档目录首次执行时页面关闭，未返回一次完整读写结果。相同时段，系统报告进程 20686 在 `WebCore: Worker` 收到 `SIGILL`，调用栈含 `JSC::runWebAssemblyPromisingFunction`。没有足够证据把崩溃归因于目录解析。[嵌入页](../../tests/helpers/web-storage-paths.ts)现在将加载、状态切换、脚本就绪、读取和停止阶段发送给测试进程，同时记录 Worker 创建、关闭及页面崩溃。保留失败判定，不用重试替代原结果。

光盘书签、分支返回和发车画面见[第 376 批](376-fragment-delays-and-chapter-resume.md)，章节常量见[第 377 批](377-touch-capture-and-opening-replay.md)。第 374 批的记录不能验证后续修改。

## 其他托管运行

[第 375 批 Tests 459](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310) 的 `39debbc9`、[第 376 批 Tests 460](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781) 的 `e4b6cc68`、[第 377 批 Tests 461](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494) 的 `f869257c` 和[第 378 批 Tests 462](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108) 的 `a4dbea31` 在取回时仍在等待调度，首次尝试都没有作业。

| 批次和提交 | 状态 | 构建与工具 | Windows 原版 KAG 与转场接口 | Wine 主比较与缓冲分组 |
| --- | --- | --- | --- | --- |
| [349](https://github.com/fenghengzhi/krkr2-web/actions/runs/50869161945) `bc190d9b` | 最终失败 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50869161945/artifacts/17507586641)、[工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50869161945/artifacts/17506388752) | [210/211，265/267](https://github.com/fenghengzhi/krkr2-web/actions/runs/50869161945/artifacts/17505774752) | [79/79，7/7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50869161945/artifacts/17506967416) |
| [350](https://github.com/fenghengzhi/krkr2-web/actions/runs/50871630660) `0fedcbe9` | 最终失败 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50871630660/artifacts/17507692275)、[工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50871630660/artifacts/17506294821) | [210/211，264/267](https://github.com/fenghengzhi/krkr2-web/actions/runs/50871630660/artifacts/17507658250) | [79/79，7/7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50871630660/artifacts/17507683306) |
| [351](https://github.com/fenghengzhi/krkr2-web/actions/runs/50874546375) `0ef3e7c2` | 仍有 7 个作业运行 | [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50874546375/artifacts/17509390008) | [224/225，264/267](https://github.com/fenghengzhi/krkr2-web/actions/runs/50874546375/artifacts/17508372343) | [79/79，6/7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50874546375/artifacts/17509315919) |

第 349、350 批各有 32 个作业成功、4 个失败、18 个跳过。第 351 批已收 24 个成功、3 个失败。三个批次的工具检查都报告了 `transitions.ts` 两处 TS2355 和 `video-fragment-duration.test.ts` 的 TS7022。Windows 返回对象均为 15/16，透明转场均为 102/102，声音均为 62/79，17 项缺少声音设备。第 351 批 Wine 的 `crossing-1000` 首次队列计数为 5，预期为 4，暂停后计数为 12，位置 125，乐句为 `RRRRHHHHHHHHR`。继续保留这一差异。
