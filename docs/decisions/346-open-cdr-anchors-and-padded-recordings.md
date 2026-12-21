# 第 346 批　未封盘 CD-R 的入口与补零镜像

本批等待 GitHub 托管验证。取回时[第 345 批 Tests 429](https://github.com/fenghengzhi/krkr2-web/actions/runs/50856018959) 对应 `39b706f9`，仍在排队。

## 光盘入口

一张尚未封盘的 CD-R 可能把唯一的卷描述符锚点放在第 512 扇区。旧读取器只尝试第 256 扇区和两处尾部位置，找不到这样的游戏目录。[UDF 1.50 第 2.2.3 节](https://ecma-international.org/wp-content/uploads/ECMA_TR-112-6_1st_edition_december_2023.pdf#page=24)和 [UDF 2.01 第 2.2.3 节](https://ecma-international.org/wp-content/uploads/ECMA_TR-112-4_1st_edition_december_2023.pdf#page=30)规定了这一例外。后者还规定在第 256 扇区已有单个锚点时忽略第 512 扇区的记录。

[卷读取器](../../src/formats/disc/udf-volume.ts)先尝试最后一次刻录起点加 256、最后扇区减 256 和最后扇区。都没有找到标签校验有效的锚点时，再检查本次刻录起点加 512。额外位置要求卷含有可读取的虚拟分区。已有正常锚点但主、备描述符序列损坏时，不能通过另一个过期入口读出旧章节。多区段镜像保留绝对扇区地址，使用与 [Linux 的锚点查找](https://github.com/torvalds/linux/blob/v6.12/fs/udf/super.c#L1824-L1869)及 [udfinfo 的候选位置](https://github.com/pali/udftools/blob/2.3/udfinfo/readdisc.c#L269-L278)相同的区段相对位置。

## 找到最后一次写入

[UDF 的 CD-R 规则](https://ecma-international.org/wp-content/uploads/ECMA_TR-112-4_1st_edition_december_2023.pdf#page=140)把虚拟分配表的文件条目放在最后一个已记录扇区。镜像文件可能继续用零填充到标称容量。Web 针对这种文件增加了有限的尾部查找。

- [虚拟分区读取](../../src/formats/disc/udf-vat.ts)保留末尾四个扇区的常规查找。四个扇区全为空白时才继续向前，每次最多读 64 KiB，最多跨过 4096 个连续零扇区，即 8 MiB。这个上限是 Web 的读取预算。扩展查找遇到第一个非零扇区便停止。不会跳过损坏的分配表继续寻找旧版本，也不会退到上个区段。
- 找到文件条目后，虚拟映射、物理文件和表本身的外置数据都按已记录长度检查边界。填充区不能作为章节文件的有效分配。保留原来的每张表 64 MiB 限制。来源的读取错误仍直接传回。
- 普通镜像没有逐扇区的刻录状态。只凭连续零字节无法区分镜像填充和一次全部写零的追加操作。此兼容处理不恢复任意损坏的记录。

## 新增验证

[制盘对照](../../tests/conformance/udf-vat-reference.test.ts)保留原来的六份报告和原始盘面，新增一份基于 `mkudffs` 的 UDF 1.50 派生镜像。在副本中移动锚点，重写位置和校验，把新分配表数据和文件条目写在第 599、600 扇区。Linux、`udfinfo` 和 Web 对照完全相同的副本。四张 VAT 镜像在 Web 上另外以补零到标称容量的形式读取，单独记录摘要、长度、卷名与根目录。[汇总](../../scripts/report-udf-comparisons.mjs)要求每种预定读取方式都有结果。

[格式用例](../../tests/conformance/udf-open-recording.test.ts)检查两种 VAT 布局、边界长度、旧入口、损坏记录、补零区越界与中断。[多区段用例](../../tests/conformance/udf-sessions.test.ts)在 CloneCD 和 Nero ETN2 的新旧区段分别设置第 512 扇区入口，删除新入口后必须拒绝退回旧卷。[会话](../../tests/integration/udf-vat-game.test.ts)和[浏览器游戏库](../../tests/library-browser/udf-vat.spec.ts)保留普通刻录盘路线，加入只有第 512 扇区入口并填充 321 个扇区的游戏盘，检查搜索卷名、进入第二章、保存、刷新和重开后的书签字节。

## 取回的托管结果

### 第 332 批

[Tests 416](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273) 对应 `47df7083`。本次作业快照有 49 个成功、13 个失败、27 个尚无结论。沿用[上次收集的 Node 集成和原版结果](345-indexed-chapter-preload-and-paused-audio.md)。以下为新增记录。

- [独立制盘](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17460181979)中，原始 UDF 1.50 CD-R 共 300 个扇区，内嵌分配表为 44 字节，前有 220 字节扩展属性。Web 和 `udfinfo` 都读到 `KRKR_VAT_150`，Web 列出空根目录。Linux `7.0.0-1020-azure` 读取超级块失败，挂载退出码 32，原图摘要未变。沿用[第 245 批的分项处理](245-standalone-video-cd.md)。追加外置分配表的 1.50、2.01、策略 4096 DVD 和 WORM、跨区段 2.01 其余五份对照均完成。本批新增的入口查找与上述 Linux 失败分开验证。
- [Node 格式套件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17459982087)计划 308 个文件，3379 项通过、4 项失败、6 项跳过。`flac-disc.test.ts` 变量重名，文件覆盖不完整。另三项为长 SLI 循环边界，实际 4032000、期望 4128000，查[第 337 批的调整](337-kag-containers-and-game-diagnostics.md)。[加载和播放组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17459817749)共 39 份 TAP，2917 项通过、65 项失败，无取消和跳过。[Node 集成第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/job/156952103937)测试步骤以 143 退出，后续报告与上传跳过，当时估计缺 71 个文件，后续[覆盖清单](347-fragment-edits-and-paused-first-picture.md)确认实际缺 72 个文件。第 4 组作业已确认失败。
- [直接运行时对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17460590636)六项均在导入模块时报错，Firefox 指向 `codec-parser-DA6m3Fob.js`，Chromium 指向入口 `runtime.mjs`。第 337 批已改为提供本次构建输出的所有脚本，仍待验证。[系统 WKWebView 标签页](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17460462370)六项通过。
- [Chromium 普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17461322337)通过 491/491。离线应用 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17460461504) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17460447990) 各通过 23/23。三份日志均核对下载摘要、构建提交、运行号、开始及结束的用例标识，无重试。尚未收齐其他分组。
- 独立兼容清单 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17460047224) 通过 32/32，[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17461045051) 缺 32 项。Firefox 在[安装浏览器与依赖](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/job/156952104226)时失败，当时的附件没有安装输出，无法确定具体原因。WebKit 尚无清单。

[常规浏览器](../../.github/workflows/test.yml)与[独立兼容作业](../../.github/workflows/compatibility.yml)现在通过[托管安装脚本](../../scripts/ci-install-browser.sh)记录每次浏览器安装的开始时间、输出与退出码。安装失败最多重试两次，收到终止信号对应的退出码或日志写入失败会立即退出。应用测试、能力检查和清单生成都只按原计划执行。

### 第 281 与 282 批

[第 281 批 Tests 365](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609) 最终失败，43 个作业成功、31 个失败、5 个取消、3 个跳过。[汇总作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/job/156953258825)已结束。普通浏览器已收 18/20 组，4749 项通过、147 项失败、6 项跳过。游戏库已收 4/5 组，570 项通过、16 项失败。离线应用通过 68/68。WebKit 普通和游戏库分别缺 468 项和 122 项结论。[第 282 批 Tests 366](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957) 对应 `81de5bad`，取回时仅有 27 个排队中作业和 1 个跳过作业，尚无制品。
