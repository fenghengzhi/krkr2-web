# 第 269 批　从其他版本挑选存档与输出图层树

## 只迁移一份书签

暂停游戏，打开“存档与备份”中的“从其他版本复制存档”。选择来源版本和目录后，可以直接复制整个目录，也可以点“挑选要复制的文件”。例如只选 `portable0.kdt`，就能在新版读取旧版章节，同时保留新版的笔记和设置。某些游戏把缩略图与书签分开保存，需要一起选取。游戏本身仍要能读取这份存档的格式。

- [选择列表](../../src/app/save-file-selection.ts)每页 20 项。筛选只改变可见行，“全选匹配项”会加选全部匹配文件。清空、切换目录和改换来源不会保留旧选择。默认保留同名文件，改选后再次清除覆盖选项。确认前恢复游戏会关闭[版本选择界面](../../src/app/save-transfer.ts)。
- 目录沿用不区分大小写的规则。文件以来源版本的完整键区分。截去前缀时按原路径中的分隔符定位，支持大小写转换后长度改变的目录名。两行去掉目录后名字完全相同时，显示各自完整来源路径。一次向目标写入两个大小写冲突的名字或同名文件和目录时，[路径检查](../../src/engine/storage/native-save-paths.ts)会拒绝整批。
- [来源读取](../../src/backends/files/indexeddb-saves.ts)浏览时只列出键。确认后在一个只读事务中按原始键读取所选文件。后来新增的文件不会因排序改变被误选。已选键消失时取消全部复制。同一键的内容在复制前更新时，以读取事务看到的版本为准。来源与目标使用独立的读写事务。沿用每个版本 10000 个文件和 64 MiB 的存档限制。
- [会话](../../src/engine/session.ts)在读取来源前记录这一次暂停，读取结束和准备目标写入时再次确认。如果已恢复又重新暂停，旧请求不能开始写入。已交给数据库的事务沿用[原有的原子提交](../../src/engine/storage/save-overlay.ts)。页面与 Worker 的协议更新到 82，防止旧 Worker 忽略选择范围。原有的三参数复制仍可使用，空数组明确拒绝。

[原版 KAG 流程](../../tests/library-browser/save-transfer.spec.ts)保留整目录复制，在 Asyncify 旧版无元数据存档和 JSPI 有目录记录的存档中另测按文件选择。删掉旧版游戏资源后，只替换新版随附的书签，在游戏内读取进度 7，笔记保留 99。核对未选文件、来源字节与时间戳，刷新后从游戏库重开再读档。[浏览器](../../tests/browser/save-transfer-selection.spec.ts)另测翻页、筛选、同名、来源删除和未选文件损坏。[会话测试](../../tests/integration/native-saves.test.ts)在来源读取中途恢复再暂停。

## 图层树日志

原版的 [Layer.dump 入口](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L8036-L8042)调用 [DumpStructure](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L1267-L1306)。调用者从零层开始，每深入一层缩进两个空格。输出名称、对象与图层标识、相对父层的矩形、宽高、[自身可见性](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.h#L293-L328)、顺序、区域图标志以及[类型名](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L1636-L1674)。

[Web 版](../../src/engine/scene/layer-objects.ts)的两列十六进制标识分别来自会话内的弱引用编号和图层编号，不暴露进程地址。[遍历](../../src/engine/tvp/layer.ts)只在 TJS 栈中保存数字，先完成当前行的日志回调，再取得子层数。访问对应位置时读取活的子层，跳过已经移除的位置。一次调用最多访问 1024 项，与当前可存活的图层上限一致。原版没有这一遍历上限。

[Windows 原版和 Web 共用的脚本](../../tests/helpers/layer-order.ts)比较整棵树与指定子树，去掉时间和两列地址，保留缩进及其余字段。[集成测试](../../tests/integration/layer-dump.test.ts)检查 29 个类型、标识稳定性、回调挂起、递归日志和异常恢复。[浏览器](../../tests/browser/debug.spec.ts)实际点击选项，核对页面日志与导出日志，保留 `chapter-layer-log`。原版数据在 `native-eri/transition`，Web 对照在 `game-register-lifetime.tap`。以上改动待 GitHub 托管验证。

## 第 245 批的浏览器和原生归档

[Tests 第 329 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120)的提交为 `e46d280863c15678ee36160a88eddc422cebdd09`，第 1 次尝试。本轮取回 28 份归档并按发布的 SHA-256 核对，包括 11 份新分组日志和 4 份完整浏览器附件。取回时尚无最终结论。第 246 批至[第 268 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50258875331)仍在排队。以下结果不覆盖后续修订。

| 分组 | 计划 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| Chromium 普通 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17208238206)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17209188339)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17207507880)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17208517694) | 1641 | 1631 | 6 | 4 |
| [Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17209027757) | 209 | 203 | 6 | 0 |
| Firefox 普通 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17208572110)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17208876636)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17208361358)、[6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17208604378)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17208213727) | 1014 | 997 | 16 | 1 |
| WebKit 普通 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17209158331)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17208962661) | 412 | 410 | 1 | 1 |

表内各组的用例编号与开始、结束记录逐一相符，同一套件的已收组之间没有重复编号或重试。Firefox 第 5 组来自[上一轮归档](268-xa-movie-tracks.md)。Firefox、WebKit 这两行仅合计列出的组。Chromium 第 3 组和 Firefox 第 6 组中，各有 10 项 Video CD 用例通过。

- Chromium 普通套件中，4 项没有等到 KAG 东线的存档标记，参见[路线修订](250-route-shifts-and-saves.md)。[另两项过场附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17207594237)显示，两种后端的源码均进入取消轮次，记录了两次预热帧。检查静音时仅剩一路音频，日志已出现 `cutscene-recovered:2:pause:10`。参见[第 265 批的停止时机](265-backup-restore-and-cutscene-stop.md)。
- [Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17209327750)有 4 项 WORM 启动未等到菜单标记，另 2 项在换盘保存后读到第一次到访。Asyncify 源码和字节码均命中坐标 (92,72) 的 `*save`，点击后先读到 `*arrival|2|0|42` 和旧文本。JSPI 源码同样先读到这个状态，随后才读到第二次到访。这些记录无法证明两项失败已写入书签。[换盘](../../tests/library-browser/disc-swap.spec.ts)和[剧情光盘](../../tests/library-browser/disc-story.spec.ts)现在把到访次数与章节放在同一次脚本观察中。继续要求书签内容、画面和重开后的读档符合预期。
- [Firefox 第 6 组附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17207574296)有 8 项等待 `handoff-1:0,pause` 时报告首帧超时。另 8 项没有得到暂停定位后的脚本结果。四份继承偏移影片的位置都是 0.5 秒，四份双语 MPEG 都是 0.24 秒。视频元素均已暂停，`seeking` 为假，记录的呈现时间仍为 2 秒。后续对照见[片头与换配音](261-cutscene-rewind-and-language.md)和[暂停位置](266-video-pause-clock.md)。
- [WebKit 第 1 组附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17209027538)中字号 24、45 度、下划线、无阴影的文字有两个内部像素的透明度相差 1。没有边缘和范围外的像素差异。后续对照见[同原点与居中参考](254-multisession-game-discs.md)。

### 原生与图像专项

- Windows [2022](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17206596769)、[2025](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17205902571) 的几何观测各收齐 24 个场景。Windows [2022](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17206950200)、[2025](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17205523671) 的移动观测各收齐 7 个场景。四份均确认清理窗口类。Windows [2022](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17206567064)、[2025](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17206583528) 的退出检查各有 7 项直接观察、1 项在关闭测试持有的界面后观察，均未列出失败。
- [地址与未定义行为](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17205653066)和[线程](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17206797494)两份变体栈专项均报告 8 个场景完成，进程退出码为 0。
- [JPEG](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17206273639)收齐 43/43，[PNG 调色板](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17206792741)与[PNG 流式读取](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17206880761)各收齐 30/30，三份状态均为通过。[低位深 PNG](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17206278565)的 TAP 通过 8/8，[原版 DCT 样本的 Chromium 比较](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17207011748)通过 4/4。
