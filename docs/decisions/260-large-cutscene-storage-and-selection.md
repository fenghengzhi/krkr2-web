# 第 260 批　大影片暂存、选轨与首帧恢复

## 第 243 批在哪一步失败

[第 243 批](243-temporary-movie-storage.md)对原始 CUE、压缩 ZIP、整文件、XP3 和 ISO 使用相同的 151,152,358 字节影片。媒体包和索引位于 144 MiB 之后。Chromium [18 项均通过](258-sound-and-video-controls.md)。本批取回了另外两种浏览器的游戏记录。

| 浏览器 | 条件 | 结果与停止位置 |
| --- | --- | --- |
| [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17196677524) | 普通文件、XP3、ISO、OPFS 和默认临时会话 | 14 项全部显示了第一条画面的 1 秒图像，随后切换了视频轨。再切到第二条配音时，第三个视频元素播放到 6 秒，统计 120 帧、丢帧 0，宿主和独立观察器均未收到首帧回调。 |
| Firefox | 强制 IndexedDB | 4 项均已提交 145 个分块，页面收到完整长度的 Blob，但没有媒体事件或画面请求。均报 `Video open timed out`。 |
| [WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17196637488) | 原始光盘、压缩包的默认临时会话 | 4 项在请求打开影片前被 IndexedDB 拒绝写入，均为 `UnknownError: Error preparing Blob/File data to be stored in object store`。 |
| WebKit | 强制 IndexedDB | ZIP 两项通过。原始光盘两项都已发出打开请求，验收读取数据库清单时发生 `AbortError`。当时还没有读到数据库里的分块清单，无法据此认定游戏解码失败。 |
| WebKit | 其他输入 | 9 项通过。Asyncify 的独立影片定位到 1 秒后没有收到正确的画面，绕到相邻样本再返回后收到约 0.833333 秒的通知，最终定位超时。见[第 259 批](259-paused-cutscenes-and-avi-color.md)。 |

Firefox 还有两项 HTTP XP3 启动失败。主页面收到 71,460,582 字节的内存 Blob，尚未创建播放地址就打开超时。[游戏库重开](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17195492823)则已记录 `opened`、`paused`、`selected`。第二台解码器的时钟到达 3 秒，重试后最后一张仍是零秒的图像通知，参见[第 248 批](248-library-cutscene-presentation.md)。

## 暂存文件

[临时存储](../../src/backends/files/temporary-movies.ts)继续优先使用 OPFS。每次打开需要暂存的影片都重新检查目录和闲置文件。原先缓存成功打开的目录后，同一会话不会再次扫描后来遗留的文件。回收前仍须取得对应文件的 Web Lock。其他会话正在使用的文件、存档和游戏库不参与删除。

[IndexedDB](../../src/backends/files/indexeddb-movies.ts)在读取片源前先提交一个只有 1 字节的 Blob 作为影片标记。小记录和 Blob 的存储能力可能不同，[WebKit 的历史报告](https://bugs.webkit.org/show_bug.cgi?id=188438)也记录过同名错误。这里只依据实际写入结果选择方式。

- 若标记成功，每块继续写入 Blob 并在提交后独立读回。最后用完整分块组成一个 File，替换本次标记，等写事务完成后再次打开，核对文件名和长度。游戏使用这个文件。原始分块和合并文件均保留到片源最后一次释放。这样会增加一次文件写入，浏览器若不共享底层数据，可能需要约两倍影片大小的临时空间。[Firefox 的多段 Blob 定位报告](https://bugzilla.mozilla.org/show_bug.cgi?id=2106628)描述了位置偏差，本项目遇到的打开超时是否与此有关仍未确定。
- 若标记因 `UnknownError`、`DataCloneError` 或 `NotSupportedError` 失败，改用普通标记，再逐块提交 ArrayBuffer。每个独立读回的块与输入副本逐字节核对后才进入文件。不会分配跨越整部影片的连续数组。因为这种文件可能完全驻留内存，为这些副本单独预留每会话合计 256 MiB，在第一次读取前检查，等删除事务结束后释放。此上限是本批的资源选择。数据库本身、解码器和浏览器缓存另计。
- 配额不足、已经开始的片源读取出错、分块或合并事务回滚都终止本次打开。不会重新解压或读盘。单次读取上限仍为 1 MiB，普通缓冲合计 128 MiB，暂存片源的逻辑总量仍限制在 2 GiB。

[WebKit 临时存储记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17198220340)中两项回收用例都留下了已终止 Worker 的第一个分块。预期在第二次写入时中止的用例均读完三块，且其中一项本应使用 IndexedDB 的新影片没有对应记录。旧用例只覆盖了一次取得的 `navigator.storage` 对象上的方法。现在在隔离 Worker 的原型上设置和恢复拒绝行为，核对每次实际拒绝与事务中止次数。原来的文件清理和跨块字节要求保留。

游戏在文件合并时停止或取消打开操作，会请求中止当前事务。若浏览器已在提交，等它结束后再删除标记与分块。整个过程持有该影片的锁，取消后不向游戏发布片源。

## 让选轨复用已读的 MP4 索引

在发送打开请求前，[Worker](../../src/backends/video/port-backend.ts)已读取完整的顶层索引并构造时间表。旧[浏览器播放器](../../src/backends/video/browser/encoded-source.ts)在生成第一个播放地址之前，还要跨线程接收 Blob 并从头读取同一份索引。Firefox 上述 4 项 IndexedDB 和 2 项 HTTP 的故障区间都包含这一步。现有记录不能证明具体哪一次读取阻塞了。

[时间表读取器](../../src/formats/video/mp4.ts)在成功解析多画面或多配音的 Blob 后，将原始索引缓冲区的所有权随打开请求交给页面。`mdat`、`free`、`skip`、`wide` 仅携带原始头，保留 64 位长度。原始媒体包留在影片中。[索引读取](../../src/formats/video/mp4-source.ts)检查每个区段的长度、实际持有的缓冲区大小、完整文件长度与 64 MiB 元数据上限。每次选择都用私有副本修改字段，原片和多轨索引可继续用于下次切换。

播放器把索引计入已有 256 MiB 编码数据限额。切换过程中共用同一份，最后一个地址和片源释放后归还。单画面单配音、直接传入字节和未提供索引的宿主仍走原来的路径。

## 换轨后重新请求画面

上述 14 项 Firefox 配音失败里，12 项发生了[第 258 批](258-sound-and-video-controls.md)记录的回调间清理，另 2 项在同一帧的两个通知之后才取消旧请求。Firefox 在另外 16 项视频流选择测试中也停在第三个视频元素。这次是打开第一份独立参考影片，统计 144 帧、丢帧 0，同样没有交付画面。该批尚未包含[第 244 批的播放器重建](244-cutscene-decoder-recovery.md)。

[影片宿主](../../src/backends/video/browser/host.ts)在重建后的元素上继续观察静音播放。如果再次连续前进至少 750 毫秒，扣除丢帧后至少新增 3 帧，仍未收到首帧，给原请求一次页面刷新机会。若原请求仍在等待，且播放器仍在前台静音播放，重新注册一次真实的 `requestVideoFrameCallback`。旧回调、播放时钟、刷新和质量计数均不能使影片打开成功。继续共用 15 秒首帧期限，最多重建一次。

[Firefox 刷新驱动](https://github.com/mozilla-firefox/firefox/blob/main/layout/base/nsRefreshDriver.cpp#L1934-L2095)分别交付视频与页面回调。[视频元素](https://github.com/mozilla-firefox/firefox/blob/main/dom/media/mediaelement/HTMLVideoElement.cpp#L764-L815)还会检查可提交的图像。上面的顺序是恢复策略，仍需验证对实际浏览器的效果。

## 托管验收

- [端口与选轨](../../tests/conformance/video-resource-source.test.ts)使用普通、交错和继承偏移的多轨影片，检查转移后原缓冲区已脱离、索引与文件相符、禁止再次读取原 Blob 索引时的五次选轨、完整文件逐字节比较、取消与归还额度。另测错误长度、越界、额外媒体数据和未计入的缓冲区。见 `game-chapter-and-media.tap`。
- [存储](../../tests/browser/temporary-movies.spec.ts)检查强制二进制存储、配额、单字节损坏、合并请求成功后中止事务、合并时停止游戏、关闭与恢复额度。主页面读取 Worker 传来的全部字节。另测同一会话再次打开时回收失效文件和保留三个活动文件。查看 `binary-movie-storage-result`、`indexed-movie-storage-result` 和 `temporary-movie-storage-result`。
- [光盘和压缩包](../../tests/browser/video-large-file.spec.ts)、[HTTP](../../tests/browser/video-range-fallback.spec.ts)和[游戏库](../../tests/library-browser/video-large-file.spec.ts)检查实际传递的三个顶层区段及 16 字节媒体头。保留原有时钟、画面、声音及释放断言。查看 `large-cutscene`、`range-video-fallback` 和 `library-cutscene-stages`。
- [宿主资源](../../tests/helpers/web-video-lifetime.ts)的 `refresh-rebuilt-layer` 在两台解码器上依次扣住初次请求，检查静音播放中再次注册、旧回调迟到、回到零秒后的 12,288 字节画面，以及音量、元素、连接和地址的释放。见 `video-host-ownership`。

第 260 批全部改动待 GitHub 托管执行。

## 第 243 批补收

[Tests 第 327 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140)首次尝试，提交 `55109331ab1a57318621b434d372a4714ab805f9`。第 244 至 259 批上次读取时均在等待。以下七份执行日志的 SHA-256 与 GitHub 公布值相符。作业、执行计划与构建身份相符。计划、开始和结束的用例编号逐一对应，无重试。保留[此前记录](259-paused-cutscenes-and-avi-color.md)。

| 补收组别 | 通过 | 失败 | 跳过 | 失败场景 |
| --- | ---: | ---: | ---: | --- |
| [Firefox 普通 3/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17197545806) | 227 | 4 | 0 | KAG 路线标志 |
| [WebKit 普通 1/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17196329516) | 206 | 1 | 1 | 24 像素字形旋转 45 度后的完整图像 |
| [WebKit 普通 2/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17196513997) | 200 | 0 | 0 | 无 |
| [WebKit 普通 6/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17197625692) | 188 | 14 | 0 | 临时存储 2 项、暂停换轨 1 项、双语影片 5 项、Video CD 6 项 |
| [Firefox 游戏库 1/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17196164284) | 110 | 0 | 0 | 无 |
| [WebKit 游戏库 2/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17197901615) | 95 | 4 | 0 | 追加光盘首屏 |
| [WebKit 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17196502653) | 22 | 0 | 0 | 无 |

另按 ZIP 目录和字节范围取回四份现场归档中的 `results.json`、`browser-events.jsonl`、`browser-job.json` 和 `build-info.json`。各文件通过解压时的 CRC 检查，提交、运行、尝试和构建一致，事件文件与对应完整执行日志逐字节相同。未下载其余截图和跟踪文件，未核对这四个 ZIP 整包的 SHA-256。下表为完整 `results.json` 的 SHA-256。

| 归档 | 结果文件 SHA-256 |
| --- | --- |
| [Firefox 普通 7/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17196677524) | `a0e436d8202d7b82647f6a1ff2f0576931f9290165ca8c903ede12a2988a7887` |
| [Firefox 游戏库 2/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17195492823) | `d73f08189339e27ee5b8a9418d2f84b9daba292dd8889507ff65a991d23709f0` |
| [WebKit 普通 6/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17198220340) | `5c1f430e2ec486801fcea07417762310c3f8842f783b87ca13aa2b87ef0be572` |
| [WebKit 普通 7/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17196637488) | `d0530c3d98a0fc005dd3e29ae2c9883433914616bc3f13ccdfe70c385250b298` |

累计普通浏览器已收 19/20 组，4656 项中 4522 项通过、128 项失败、6 项跳过。游戏库已收 4/5 组，517 项中 504 项通过、13 项失败。离线应用三组 68/68 通过。尚缺 WebKit 普通第 3 组、游戏库第 1 组和整批终态。
