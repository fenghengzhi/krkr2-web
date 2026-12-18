# 第 268 批　从追加录制的光盘播放过场

游戏在 `D:/MPEGAV/AVSEQ01.DAT` 打开影片时，最新目录可能指向第一次刻录的内容，也可能将一个文件分成两段，分散在两次刻录中。单次刻录的 Nero 光盘也会把目录和影片放在不同轨道。本批接通这些读取路径，仍需 GitHub 托管运行确认。挂载方式沿用[多区段游戏盘](254-multisession-game-discs.md)。

## 地址和文件内容

- [光盘目录](../../src/formats/disc/filesystem.ts)在所选 ISO 9660 或 Joliet 描述符带有 `CD-XA001`、文件记录声明 XA Form 2 时，按[原有的 RIFF/CDXA 规则](214-xa-game-disc-movies.md)提供一个 44 字节文件头和完整的 2352 字节扇区。普通 DAT 仍按目录长度读取。UDF 目录选择和 CDDA 曲号保持原样。
- [多次录制的镜像](../../src/formats/disc/session-volume.ts)保留每段记录的盘面地址和对应文件偏移。每个连续文件区段必须位于同一条已录制数据轨。只有目录给出多段记录，才能从一条轨跳到另一条轨。紧凑 IMG 省去的空隙和音轨不会作为影片内容。扰码只在读取数据扇区时解除。
- [Nero 单区段](../../src/formats/disc/nrg.ts)从第一条数据轨的 `INDEX 01` 开始计算目录地址。DAO 使用 CUES 或 CUEX 里的轨道位置，ETNF 和 ETN2 的扇区字段按[libcdio 的间隔规则](https://github.com/libcdio/libcdio/blob/0451033ae49d34810c8c54c9fa17d3614899e877/lib/driver/image/nrg.c#L650-L735)补回同表中每条先行轨道的 150 帧。没有完整且一致的起点时，保留既有的轨内读取，不从镜像文件的排列顺序推测跨轨地址。2448 字节扇区只取主通道。仅支持整文件读取的 NRG 共用一次受限的打开结果，音轨的独立缓存额度不变。
- [扇区读取](../../src/formats/disc/xa-sector-map.ts)与 CUE 共用，预先检查每段的顺序、容量和字节范围。底层每次读取至多 64 KiB。2336 字节版本按[绝对分秒帧](215-windows-saves-window-entry-and-disc-movies.md)补回前 16 字节。保留镜像内的子头、音视频和检错字节，检查两份子头一致且为 Form 2。没有实现纠错、解密、物理读盘或影碟菜单。

## 托管验收

[libcdio 的同版目录](https://github.com/libcdio/libcdio/blob/0451033ae49d34810c8c54c9fa17d3614899e877/test/videocd.right#L34-L41)列出四段 `MPEG2/AVSEQ0*.MPG`，分别从扇区 826、1051、1276、1501 开始。[独立 Nero 检查](../../tests/probes/nero-reference.ts)锁定原始 NRG 的 Git 对象编号，将每段的 75 个扇区与镜像中从 676、751、826、901 开始的实际字节相比较。另查合成的同步头、盘面时间、每段 174300 字节的载荷和轨间越界。摘要写入 `game-loading-and-playback/nero-reference/readback.json`。

[测试镜像](../../tests/helpers/vcd-sessions.ts)取自托管的两次独立 `vcdimager` 制盘。影片与 XA 目录属性来自制盘工具。追加目录、音轨、轨道表和子通道填充由测试构造，不能据此证明真实刻录软件必定生成相同结构。

1. [存储测试](../../tests/conformance/video-cd-sessions.test.ts)从盘符读取扰码紧凑 IMG、完整 IMG、DAOI、带子通道的 DAOX、ETNF、ETN2。逐扇区核对载荷、跨段位置和未移动的全部原始字节，检查非对齐短读、损坏子头、目录标志、普通文件及音轨隔离。两种单区段 NRG 各检查范围读取和整文件回退。结果随 Node 主套件和 `cutscene-reports` 的 `cutscene-comparison.log` 保存。Node 另查[音乐轨之后的 DAO 影片](../../tests/conformance/nero-disc.test.ts)，要求预间隙只计入一次，缺失、重复、重叠或帧号越界的轨道地址不能用于还原短扇区。
2. [浏览器](../../tests/browser/video-cd.spec.ts)用 Asyncify 源码、Asyncify 字节码、JSPI 字节码分别打开追加 CCD、单区段 ETNF、追加 ETN2。检查最新卷标与标记文件、开场画面、两秒位置的第 50 帧、回零、三段音调、继续剧情和停止后的释放。镜像摘要、区段位置、画面与媒体时钟随用例附件保留。

## 第 245 批后续发布的部分结果

[Tests 第 329 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120)首次尝试的提交是 `e46d280863c15678ee36160a88eddc422cebdd09`。继[上一份记录](267-rebuilding-chapter-menus.md)后，本轮补收 16 份归档，按 GitHub 公布的 SHA-256 核对。快照中第 329 次运行显示 `QUEUED`，尚无最终结论。第 246 批至[第 267 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50255697823)仍待运行。下列数据均属于旧提交。

### Node 中断和缺失的四项结果

[主报告及回溯](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17207476421)的 TAP 共 5025 项，4995 通过、25 失败、5 跳过。失败包括 24 项具体用例和 1 个文件进程。具体用例涉及图层几何与优先级 4 项、菜单 2 项、MIDI 3 项、对象复活 4 项、WORM 光盘 3 项、Wave 音量 1 项、启动盘补丁 2 项、字体 1 项、KAG 4 项。另五份 JSPI 专项合计通过 60/60。

[完整进程记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17206054971)中的主进程号为 5343。事件日志共 17701 行，记录 5566 次入队、5563 次出队、5562 次完成，包含 538 个文件级条目。扣除这些条目，5028 个用例中有 5024 个获得结果。`tests/integration/event-lifetime.test.ts` 的 46 项中，前 42 项通过。字节码下的替换 `onFire` 用例已出队，没有完成记录。其后的触发器自失效、暂停恢复和停止三项只有入队记录。文件被判失败不代表这四项产生了断言失败。

运行该文件的子进程 11931 只有开始记录。托管机的回溯显示，Node 24.19.0 在 V8 释放 Wasm 导入包装代码时触发 `jit_page_->allocations_.erase(addr) == 1` 检查，收到 SIGTRAP。[原始转储](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17207940692)中 `core.MainThread.11931` 的 SHA-256 为 `1c91c12a37ca5fb9b3c2d0e7dc777ed0e021441698fc3b7766824fa6ca2d2f4d`，与托管机记录相同。现有证据不能把进程中断归因于最后一条出队的测试。

本批保留原始主套件和失败状态，额外在两个新进程中分别使用默认设置和 `--no-wasm-code-gc` 执行[整份事件生命周期测试](../../tests/integration/event-lifetime.test.ts)。两次均要求进程正常退出、至少 46 项且全部通过。两份 `event-lifetime-*.tap`、独立事件日志、子进程参数标记和异常转储分开保存。关闭回收只用于定位问题。

### 其余归档

- [游戏加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17206444993)的 30 份 TAP 中，1526 项通过、17 项失败，与主套件有重叠。旧 Nero 检查读到五条轨、卷标和 2048 字节的 `INFO.SVD`。[直接运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17207710232)的三种浏览器与两种后端共六组均停在 `child must not retain parent`。[过场转换](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17207740261)主组通过 27/27，继承偏移组通过 4/4。没有覆盖本批新增光盘布局。
- 主套件跳过的五种光盘另有[独立 UDF 记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17206824935)。策略 4096 的 DVD 与 WORM、VAT 2.01、追加外置表的 VAT 1.50 均完成三方读回。原始 VAT 1.50 的 Web 与 udfinfo 读回成功，Linux 7.0.0-1020-azure 只读挂载报无法读取超级块，退出码 32。两种 VAT 1.50 的结果分别保留。
- [原版和 Web 的 KAG 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17207465556)分别匹配 168/170 和 338/346。原版两条路线都报告 `Expected flag tag choose`。Web 两种执行方式也遇到该错误，且无法导入缺失的原版书签。普通字典的四种释放时点均已观察。路线样本的后续调整见[第 250 批](250-route-shifts-and-saves.md)。
- [Web 导出](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17205584917)的源码与字节码存档 ZIP 摘要相同。[原版读档转移](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17206976409)收齐 4 条记录。[原版查找光盘](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17207162173)的 5 行匹配，[原版启动光盘](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17207306708)的 6 行完整。
- [Chromium 活动状态](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17205789531)通过 25/25。[Chromium 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17207800985)和[Firefox 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17205809554)各通过 23/23。[Firefox 普通第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17208361358)通过 204/204。已收的三份浏览器分组日志中，计划、开始和结束编号一致。其余分组待后续取回。
