# 第 243 批　浏览器拒绝临时目录时播放大影片

[第 225 批 WebKit 第 4 组日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17168327805)中，原始 CUE 光盘和压缩 ZIP 的四次播放在 70 秒内都没有发出第一个打开请求。[当时的浏览器记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17168008384)包含存储错误。[第 229 批](229-movie-loops-and-label-delivery.md)补充了临时目录的提示和持久浏览器配置下的 OPFS 验收。另一个问题是 Firefox 在成功打开后切换配音时收不到画面通知，仍需单独核对。

## 存储选择

[影片后端](../../src/backends/video/port-backend.ts)继续直接借用原有文件和可用的归档切片。只能分段读取的影片在超过 128 MiB 时才进入[临时存储](../../src/backends/files/temporary-movies.ts)。每次读取最多 1 MiB，会话内临时影片合计最多 2 GiB。这里没有放宽游戏脚本读取文件、内存缓冲和转码的上限。

1. 先取得影片专用的 Web Lock，再尝试打开浏览器私有文件系统中的目录、文件和同步写入句柄。写入句柄打开失败时先删除刚创建的空文件。
2. 如果上述文件存储准备失败，[备用存储](../../src/backends/files/indexeddb-movies.ts)在独立的 IndexedDB 数据库中提交影片标记，再逐块提交 Blob。每块提交后，另开只读事务取回同一偏移处的 Blob，检查类型与长度。文件由这些句柄按读取顺序组成。读取网络数据和等待游戏继续时不持有数据库事务。全部写完并检查长度后才开始播放。
3. 一旦开始读取片源，遇到短读、校验失败、配额不足或事务回滚就终止本次打开。不会从头重新读盘或解压。若两种存储均无法准备，错误中保留两份原因，片源读取次数应为零。
4. [浏览器端](../../src/backends/video/browser/encoded-source.ts)最后一个画面或声音轨道释放片源后，Worker 删除文件，或在同一事务中删除标记和全部分块。取消和关闭会话也会清理未完成的写入。清理按随机文件名和偏移范围进行，保存进度与游戏库使用其他数据库。
5. 标签页异常退出后，下一次使用对应存储时会检查遗留影片。清理前以 `ifAvailable` 获取相同的锁，保留其他 Worker 正在写入或播放的影片。浏览器能列出现有数据库时，恢复 OPFS 后也会尝试清理上次遗留的 IndexedDB 记录。列举或清理失败时仍可使用 OPFS，后续再次使用备用存储时重试。

**限制**　仍需 Web Locks、足够的站点配额，以及可用的 OPFS 或支持存储 Blob 的 IndexedDB。浏览器可能在内存中缓存分块。2 GiB 是播放器对片源长度的限制，不保证设备有足够的内存或磁盘空间。私密窗口中两种存储均受限时，仍可能无法打开影片。整段影片需要先暂存，等待时间与片源大小、压缩方式和存储速度有关。

## 托管验收

- [独立 Worker](../../tests/browser/temporary-movies.spec.ts)保留原有 OPFS 检查，并覆盖同时拒绝两种存储后恢复、重复释放、短读、原始校验错误、请求成功但事务中止、取消挂起读取。三个 Worker 分别持有完整影片、正在写入的影片和下一次打开。终止写到一半的 Worker，检查另一个 Worker 能否在 IndexedDB 或已恢复的 OPFS 中重新打开，保留活动影片及无关记录。主页面从 Worker 传回的文件中抽取跨块字节。查看 `temporary-movie-storage-result` 和 `indexed-movie-storage-result`。
- [真实游戏](../../tests/browser/video-large-file.spec.ts)对 Asyncify 和 JSPI 分别保留原有五种输入，增加原始光盘和压缩 ZIP 的两组环境。`-indexed` 使用独立持久配置，仅在游戏 Worker 中分别拒绝临时目录和同步写入句柄。`-ephemeral` 使用未经修改的默认临时会话，记录实际选用的存储。两者都要求真正打开 144 MiB 之后的媒体包和索引，核对两条画面轨的解码像素与游戏画布、切换后的 880 Hz 声音和播放位置，关闭后确认没有遗留文件或分块。查看 `large-cutscene`、`first-track` 和 `second-track`。
- [视频端口](../../tests/conformance/video-resource-source.test.ts)通过两个播放器打开同一份临时影片，发送乱序、重复和无关的释放通知。模拟删除尚未完成时，请求一份会使总量超限的影片，确认它在到达存储前被拒绝。删除完成后重试必须到达存储。查看 `game-chapter-and-media.tap`。

## 补收第 233 至 236 批

[第 233 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50147138661)最终失败，已取回的分项见[第 242 批](242-disc-speakers-and-decimal-limits.md)。本轮另取回第 234 至 236 批的 18 份压缩包，SHA-256 均与 GitHub 摘要一致。以下状态以回收时保存的记录为准。第 237 至 242 批当时在排队。

| 批次与提交 | 运行状态 | 失败记录 | Windows 原版 | Wine 声音 |
| --- | --- | --- | --- | --- |
| [234](https://github.com/fenghengzhi/krkr2-web/actions/runs/50150916609) `0065010` | 失败 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50150916609/artifacts/17173741576) · [工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50150916609/artifacts/17172888420) | [图像、KAG、声音和实数](https://github.com/fenghengzhi/krkr2-web/actions/runs/50150916609/artifacts/17173018300) · [配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50150916609/artifacts/17172624208) | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50150916609/artifacts/17173701191) |
| [235](https://github.com/fenghengzhi/krkr2-web/actions/runs/50154435808) `1444bc6` | 失败 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50154435808/artifacts/17174912186) · [工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50154435808/artifacts/17173034945) | [图像、KAG、声音和实数](https://github.com/fenghengzhi/krkr2-web/actions/runs/50154435808/artifacts/17174805330) · [配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50154435808/artifacts/17173019725) | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50154435808/artifacts/17173317747) |
| [236](https://github.com/fenghengzhi/krkr2-web/actions/runs/50158021346) `a492130` | 回收时仍在执行 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50158021346/artifacts/17173234468) · [工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50158021346/artifacts/17174193080) | [图像、KAG、声音和实数](https://github.com/fenghengzhi/krkr2-web/actions/runs/50158021346/artifacts/17174417344) · [配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50158021346/artifacts/17173338328) | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50158021346/artifacts/17173538322) |

三个构建均缺少 `videoReportedFrameAt` 的导入，工具检查还发现三处用例无法导入 `mixedCddaGame`。两处问题分别在[第 240 批](240-opening-clocks-and-glyph-sampling.md)和[第 242 批](242-disc-speakers-and-decimal-limits.md)修订。第 234 批另有 UDF 用例中 `prepared` 的类型推断错误，第 235 和 236 批工具日志已无此项。三批都没有取得 Web 应用回归的通过结果。

- 三批 Windows 原版各有 49 个自制 ERI 图像对照和 167 条 KAG 记录匹配。普通字典各四项观察齐全，教程均到达最初的三个链接选项。原版配置各 8 项匹配，启动脚本模式未运行。各批实数扩展对照的三份结果均有 396 项，摘要与第 242 批记录的历史样本一致。
- 三批 Windows 声音均为 55 项匹配、17 项无声音驱动。Wine 各 72 项匹配，独立保留。
- 第 235 批的 [UDF 制盘](https://github.com/fenghengzhi/krkr2-web/actions/runs/50154435808/artifacts/17174910589)包含 UDF 2.50 元数据盘和桥接盘的完整清单。[声道参考](https://github.com/fenghengzhi/krkr2-web/actions/runs/50154435808/artifacts/17173803911)有 12 项匹配。[VC-1 原始输入](https://github.com/fenghengzhi/krkr2-web/actions/runs/50154435808/artifacts/17172464358)记录 96 × 64、每秒 25 帧、共 100 帧。这些文件不能证明 Web 端的读盘、光盘混音或影片转码结果。

第 243 批实现和新增验收均待 GitHub 托管运行。
