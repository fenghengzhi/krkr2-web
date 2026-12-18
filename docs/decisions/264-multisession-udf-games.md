# 第 264 批　多区段 UDF 游戏盘

## 玩家可以打开的内容

[第 254 批](254-multisession-game-discs.md)加入了多次刻录的 CloneCD 与 Nero 镜像，能按 ISO 9660 或 Joliet 目录访问早先录制的资源。这一批让 UDF 也能从最后一次刻录的目录启动游戏。新目录可以继续使用原有的 `data.xp3`，也可以把 `routes.xp3` 的开头和后续内容分别放在两次录制中。

需要完整的 CCD 和同名 IMG，或带区段和轨道位置的 NRG。仍使用只读光盘。只提供最后一个区段的文件无法还原早先的数据。本批没有增加跨区段 XA Form 2 影片、纠错、物理写盘、损坏轨道表推断或插件支持。

## 目录选择与错误处理

- [区段视图](../../src/formats/disc/session-volume.ts)保留每条数据轨在整张盘上的位置，区分轨道起点和镜像文件偏移。按 [UDF 2.50 第 6.10.3 节](https://ecma-international.org/wp-content/uploads/ECMA_TR-112-3_1st_edition_december_2023.pdf#page=149)，末区段必须以数据轨开头，卷识别序列从该轨起点 S 加 16 开始，并在该轨内结束。末尾追加纯音轨时，原有 ISO 读取规则仍适用。
- [卷读取器](../../src/formats/disc/udf-volume.ts)先找 S 加 256，再找最后一个数据扇区 N 减 256，保留单卷读取器原本对 N 的兼容探测。所有候选锚点都必须在末区段内。可对照 [Linux 的锚点查找](https://github.com/torvalds/linux/blob/v6.8/fs/udf/super.c#L1770-L1818)。卷描述符中的物理地址沿用全盘扇区号，文件集和文件记录使用分区内的块号。
- 只有新目录明确引用的旧记录和数据才参与读取。不会从旧区段自动选择锚点或[虚拟分配表](../../src/formats/disc/udf-vat.ts)。[分配描述符](../../src/formats/disc/udf-allocation.ts)映射到物理地址后，每段已录制内容都要完整落在一条数据轨内。音轨、预间隙、引出区和未录制间隔都不能当作文件读取。明确声明为未录制的稀疏区域继续按零读取。
- [卷标查询](../../src/formats/disc/volume-label.ts)和[目录挂载](../../src/formats/disc/filesystem.ts)选择同一个卷。桥接盘在识别或打开 UDF 根目录时遇到格式错误，可改用本次录制的 ISO 目录。读取取消或底层 I/O 失败仍向上传递。打开根目录后遇到损坏的子文件也不会改挂另一套目录。

## 托管验收

1. [独立制盘](../../tests/conformance/udf-session-reference.test.ts)仅在 GitHub 托管 Linux 上执行。使用 [mkudffs 的起始块参数](https://man7.org/linux/man-pages/man8/mkudffs.8.html)在已有空白镜像的第 11700 个扇区开始创建 UDF 2.01。Linux 写入游戏后只读回挂，用 [udfinfo](https://man7.org/linux/man-pages/man1/udfinfo.1.html)另读卷标。测试将同一段数据封装为带音乐的 CCD 和 ETN2，逐个文件比较原件、Linux 与 Web 的 SHA-256。镜像和结果保存在 `udf-vat-reference` 的 `session-201` 目录。这项对照只覆盖非零起点，音轨和轨道表由测试生成。
2. [跨区段样本](../../tests/helpers/udf-sessions.ts)另行编写目录和文件记录。[格式用例](../../tests/conformance/udf-sessions.test.ts)覆盖紧凑加扰 CCD、完整间隔 CCD、DAOI、DAOX、ETNF 和 ETN2。检查单个有效锚点、备用描述符、损坏的跨轨地址、跨区段文件片段、旧映射表、禁止跨轨识别和 ISO 桥接。测试自制的镜像与独立制盘分开计数。
3. [Node 游戏会话](../../tests/integration/udf-revisions.test.ts)用源码和字节码分别启动 WORM、CCD 和 ZIP 内的 DAOX 游戏，保存东线，转到西线，关闭后按原项目设置重开并读回东线。结果随 `game-recorded-chapters.tap` 上传。[浏览器游戏库](../../tests/library-browser/launcher-map.spec.ts)还检查点击选项、刷新后恢复盘符、卷标和启动路径，停机前把页面状态与日志存进 `launcher-map` 附件。

## 第 243 批的游戏库失败

[第 243 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140)第 1 次运行对应 `55109331ab1a57318621b434d372a4714ab805f9`，仍记失败。本次取回的三份结果归档均核对了 GitHub 发布的 SHA-256、提交号、运行号及浏览器分组。它们涉及[先前汇总](262-kag-return-frames-and-reader-lifetime.md)的全部 13 项游戏库失败。

| 报告 | WORM 首次启动失败 | 其他失败 |
| --- | ---: | --- |
| [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17196290553) | 4 | 无 |
| [Firefox 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17195492823) | 4 | 1 项大影片定位 |
| [WebKit 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17197413638) | 4 | 无 |

12 份 WORM 失败快照都显示 `UDF: inconsistent directory flag`。每种浏览器各含 Asyncify、JSPI 的源码和字节码四种组合，均在第一次等菜单时超时。附件中的游戏观察与页面异常数组均为空。[Node 主报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17193918842)另有 3 项同样报错。[第 246 批](246-midi-clocks-and-object-release.md)已修正测试盘上 `Release` 的目录位，仍要求生产读取器拒绝标志不一致的记录。这些历史结果无法证明修订后已通过。

Firefox 剩下的 144 MiB 影片用例已记录打开、暂停、选轨。第二个视频元素收到 `seeked`，位置 3 秒且暂停，画面通知只报告 0 秒。见[第 260 批的大影片记录](260-large-cutscene-storage-and-selection.md)。

本次回收时，第 244 批在队列中，第 245 至 [263 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50244058026)仍在等待。第 264 批改动待托管验证。
