# 第 296 批　从多层 ZIP 合集启动游戏和恢复分支

本批待 GitHub 托管验证。保留[第 247 批的双层发行包记录](247-zip-game-editions.md)。本批随应用与兼容性测试一起提交，下一批取已发布的结果。

## 选择游戏

在“游戏位置”选择“自动识别游戏目录、ZIP 或光盘”。找到两个可启动版本时，播放器停止搜索。本地导入可点击其中一条路径直接重试，无需重选文件。如果需要其他版本，可以在“游戏程序名或发行包”中填写完整路径，再点击“重新开始”。分卷使用拼接后的名称。

| 位置 | 示例 |
| --- | --- |
| 游戏程序名或发行包 | `Box.zip>Games.zip>Spring.zip>Full.zip` |
| 同一版本中指定一个启动程序 | `Box.zip>Games.zip>Spring.zip>Full.zip>Game/Play.exe` |
| 指定游戏目录或包时的包内根目录 | `Box.zip>Games.zip>Spring.zip>Full.zip>Game/Story.xp3>scenario/` |
| 指定光盘 | `Box.zip>Games.zip>Spring.zip>Full.zip>Media/boot.cue` |
| 游戏注册表 | `Box.zip>Games.zip>Spring.zip>Full.zip>Game/settings.reg` |
| 外置 XP3 补丁 | `Box.zip>Updates.zip>ZH.zipx>patch2.xp3` |

补丁和本体在同一个外包里时，要同时指定本体。只填 `Box.zip>Updates.zip>ZH.zipx` 会选中这个包目录树中按原版命名的补丁。其他 ZIP 中的补丁必须另选。游戏库存入实际文件名，保留各路径的拼写。播放器读取程序的归档、配置和启动信息，不执行本机 EXE。

## 实现范围

- [自动查找](../../src/engine/storage/distribution.ts)优先保留当前层的游戏、可启动光盘与先前存入游戏库的项目。包含最外层在内最多四层 ZIP 或 ZIPX，第一层也可以是自解压 ZIP。一次启动在第三、四层合计最多自动尝试 128 个候选，超过后提示输入完整路径。明确选择时按层查找，不打开旁支。
- [分卷选择](../../src/engine/storage/edition-archive.ts)根据文件名查找字节分卷或 PKZIP 物理卷。不同版本只差大小写时，要求准确拼写。游戏库重开时逐层要求实际包名，丢失、损坏或取消时不得改开其他版本。只把最终游戏的文件和目录挂载到脚本空间。沿用原来的存档标识计算，发行包全名区分版本。
- [补丁](../../src/engine/storage/external-patches.ts)只展开玩家选中的更新包，按父包合并查找。注册表和光盘选择会先核对发行包路径，剥去整段发行包名称，再定位安装目录内的资源。
- [Worker](../../src/workers/session.worker.ts) 在协议 85 的准备阶段分别返回两条候选路径。[播放器](../../src/app/app.ts)直接显示路径文本，避免从错误消息中拆分带有引号的名称。修改入口或项目选项、导入新文件后，旧选项失效。游戏库重开仍使用已保存的项目。
- [KRKR2 2.32 的存储实现](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/StorageIntf.cpp#L1242-L1272)在归档分隔符处分出归档和成员。多层选择是播放器的导入功能。TJS 的归档地址仍只有一道边界，禁止跨包遍历和归档写入。

## 验收

1. 查看 `game-loading-and-playback` 中的 `game-launcher-map.tap`。[路径与分卷](../../tests/conformance/nested-distribution.test.ts)覆盖同名版本、CRC、取消、路径上限和候选数量。四层压缩包内的压缩 XP3 带有超过 1 MiB 的数据，普通及低内存模式清缓存后分别并发读首尾和中段，逐字节对照原文。检查物理读取次数和最大读长。
2. 同一份报告中的[分支与书签](../../tests/integration/nested-distribution.test.ts)和[注册表](../../tests/integration/registry-imports.test.ts)检查正式版、体验版、外层同名文件和冷启动。`game-patches-and-conditional-music.tap` 中的[启动光盘](../../tests/integration/boot-disc-patches.test.ts)检查四层包内的 CUE 和三层更新包，包含换盘、恢复启动盘和盘符变化。
3. 复核普通浏览器的[重试](../../tests/browser/zip-entry-retry.spec.ts)，以及游戏库的[入口、分支和重开](../../tests/library-browser/launcher-map.spec.ts)。对照 Asyncify、JSPI、源码和字节码，确认实际执行到点击、写档、重开、读回不同分支与退出。未取得托管机和跳过的用例均不能计为通过。

## 已取得的作业结果

本次取回时[第 295 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532)和[第 294 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806)仍等待调度。第 293、273 批尚无整批终态。以下都是首次运行中已经结束的作业，保留[上次记录](295-wave-events-and-tab-activation.md)中的工具类型、声音和其他已知失败。

- [第 293 批 Tests 377](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676)，`3d5f9c07`。 [应用构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/job/156328288910)、[加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/job/156329326351)、[直接运行与软件窗口](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/job/156329326450)、[Node conformance](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/job/156329326500)、[Node diagnostics](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/job/156329326538)、[Chromium 离线](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/job/156329327208)及[Firefox 离线](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/job/156329326990)成功。第 292 批游戏专项的 21 项失败集中在追加光盘。第 293 批修订制盘后，游戏专项第 30 步的多次录制、直读音轨和更换章节盘已成功。第 22 步当时只验证已有的 ZIP 版本选择，不能覆盖本批新增层数。
- 第 293 批的 [Node integration](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/job/156329326548)在运行套件时失败。[独立镜像对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/job/156329326220)在 UDF 会话、VAT 和策略 4096 的组合步骤失败。[原版书签对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/job/156329326517)在 `kag-sdk.ts web` 失败，早于第 294 批的调整。缺少具体日志，不能由这三项直接推断故障原因或用例数量。
- [第 273 批 Tests 357](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971)，`6b2cd9ae`。 [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/job/156327379938)、[直接运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/job/156328595612)、[Chromium 离线](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/job/156328596775)、[Firefox 离线](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/job/156328596508)、[WebKit 离线](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/job/156328596592)成功。[Node 合并套件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/job/156328595491)和[独立光盘对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/job/156328595675)失败。

第 293 批的六份公开附件下载请求返回 HTTP 500。以上只按 GitHub 作业和步骤记录判定。下次补取原始报告并检查新加的作业注释。[Node 摘要](../../scripts/report-node-files.mjs)只使用套件最终统计作为用例计数，失败事件用于定位文件和行号。[UDF 摘要](../../scripts/report-udf-comparisons.mjs)逐一核对六份镜像报告的提交、运行、尝试编号和各读取结果。原始测试退出状态、镜像、报告和命令记录均保留。
