# 第 298 批　对白字体、控制台等待与单音轨过场

本批实现待 GitHub 托管验证。延续[第 297 批收到的报告](297-cutscene-opening-and-final-cue.md)，下面的数字是抓取时可核对的结果，整批尚未结束。

## Firefox 低内存模式的第一行对白

[第 293 批游戏库追踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17384305126)中，`combined-launcher` 的两种 JSPI 低内存配置超时。原版 KAG 模板已打印 `combined-launcher-ready`。两份游戏日志都走到 `first.ks` 的 `[cm][hr][nowait]LAUNCHER READY[endnowait]`，记录中能看到页面提交的 `combinedPaths()`，没有对应回显。

| 观察脚本 | 出错阶段 | 启动到就绪 | 未收到结果的命令 | 等待时间 |
| --- | --- | ---: | --- | ---: |
| 源码 | 自动识别 | 1679.79 ms | 第 1 次 | 5019.90 ms |
| 字节码 | 多个游戏中选择入口 | 1514.39 ms | 第 18 次 | 5022.33 ms |

字节码版前 17 次回显耗时 3 到 92 毫秒。超时阶段尚未进行选路和书签操作。页面仍在前台，图形状态为就绪，显示 23 个图层。两份记录中的 WebGL 上下文丢失警告均在停止之后出现。现有数据无法确定 Worker 当时卡在哪一步，也没有证据表明字体是这两次超时的根因。保留[之前同一场景的失败](285-low-memory-scenes.md)。

- [字体服务](../../src/engine/graphics/fonts.ts)缓存已选中的系统字体和样式，以最近使用顺序保留 16 组，低内存模式保留 4 组。命中需核对原始字号、实际高度、竖排、采样倍率、字形缓存与系统字体的版本。游戏字体注册、映射与清理仍优先。没有完整版本信息的后端仍需在完整测量和绘制时选字。
- [浏览器字体后端](../../src/backends/text/browser/graphics.ts)对同一家族并行查询英日名称，整条候选列表的新 `local()` 查询共用 1 秒。超时会记录提示，继续检查已知的系统字体、游戏字体和通用字体。较慢的可用系统字体可能暂时被跳过。迟到的结果不改写已选字体，清理缓存后允许重新查询。此限制不适用于读取游戏字体文件。
- [控制台](../../src/app/console-progress.ts)提交命令 500 毫秒后仍未完成才显示等待状态。协议 86 增加[会话进度](../../src/engine/session.ts)，读取 JavaScript 中的队列、执行阶段、未结束事件、字体状态、宿主调用和让出次数。无需排入 TJS 队列，不读取原生 VM 或脚本参数。一次最多发出一个状态请求，保留最近四次回复。全部命令完成或停止时清理。状态文字不进入 Debug 和运行记录。
- [场景观察](../../tests/helpers/kag-game-controls.ts)在原来的截止时间保存等待状态。仍要求页面收到并显示编号匹配的结果。Worker 连进度请求也未答复时可以看到“等待引擎响应”。已完成请求但页面仍未出现结果时需另查事件传送。

## 单音轨影片的分片地址

[Firefox 的独立校准](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17383578030)使用未改动的 `inherited.mp4`。六个直接加载文件的播放器均在 `loadedmetadata` 后、`readyState=1` 时报错，错误码均为 3，消息指向 `FFmpegAudioDecoder<60>` 的音频解码错误。没有首帧，六个元素全部释放，文件 URL 已撤销。与之对照，[Firefox 第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17382987517)中通过模拟器切换同一文件两条音轨的四个场景都通过了。直接播放的失败仍独立计数。

这份原始样本有两条音轨。检查代码时发现只有一条视频轨和一条音轨的过场会绕过已有的分片地址处理，因此单独增加一组验证。

[时间轴读取器](../../src/formats/video/mp4.ts)按每个 `moof` 重新计算 `traf` 的顺序。后续轨道既没有绝对基址、也没有指定以 `moof` 为基址时，数据位置可继承前一轨道的末尾。只有各轨道首个 `trun` 都有可改写的偏移字段时，单音轨文件才进入这条路径。[播放源](../../src/backends/video/browser/encoded-source.ts)核对流数量和视频轨道身份，复用[已校验的分片地址处理](../../src/formats/video/mp4-audio.ts)。保留音视频轨、备用组、启用位和时长，允许修正随机访问表中指错轨道的序号。Blob 只传递稀疏元数据，保留原媒体切片。此路径仍受已有 MP4 选轨器的容器和大小限制。

## 回收的托管报告

本次新增十份分组日志和三份失败详情包，核对了下载归档的 SHA-256。每份分组日志的计划与实跑用例 ID 集合相同，未见重复，且有结束记录。下表只列本次新增的分组。

| 批次与套件 | GitHub Actions 附件 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: |
| 293 Chromium 普通 | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17382979562)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17384401914) | 950 | 1 | 0 |
| 293 Firefox 普通 | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17383861655)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17383667924)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17383946660) | 705 | 1 | 1 |
| 293 WebKit 普通 | [5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17383304589) | 204 | 0 | 0 |
| 293 Firefox 游戏库 | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17383439687)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17384300461) | 242 | 2 | 0 |
| 273 WebKit 普通 | [8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17384535896) | 211 | 5 | 0 |
| 273 WebKit 游戏库 | [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17383209796) | 113 | 0 | 0 |

- [第 293 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676)累计普通浏览器 12/20 组，3653 项通过、7 项失败、5 项跳过。已收到 Chromium 全部、Firefox 除第 2 组外的各组以及 WebKit 第 5 组。[Chromium 第 1 组详情](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17383657500)中相同数量的字体替换后宽度异常，早于[第 294 批修订](294-kag-console-and-font-replacement.md)。另有延迟片头 1 项、Firefox 音频焦点 4 项和上述独立校准 1 项失败。游戏库已收 3/5 组，486 项通过、2 项失败。离线应用已收 2/3 组，46/46 通过。尚缺 WebKit 游戏库和离线应用。
- [第 273 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971)累计普通浏览器 19/20 组，4891 项通过、124 项失败、6 项跳过。新增的 5 项失败为 `wave-focus` 4 项、`wave-speaker-mask` 1 项。游戏库已收 4/5 组，567 项通过、16 项失败。离线应用三组共 68/68 通过。尚缺 WebKit 普通第 3 组及游戏库第 1 组。
- 上批记录的 KAG 日志差异、Windows 缺少声音驱动、Linux 光盘挂载问题和未跑完的 Node 集成测试仍单独保留。取回时第 274 至 283 批、[第 294 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806)、[第 295 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532)、[第 296 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842)、[第 297 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)仍在等待调度。

本次分析的内层 `trace.zip` 的 SHA-256 如下。

| 第 293 批追踪 | SHA-256 |
| --- | --- |
| Firefox 游戏库源码 | `61b2356d43022ab3a6eaf362fe2bceb105bbf5b24dd0d1e9d29bbc34c109b694` |
| Firefox 游戏库字节码 | `52b5e9a850ed83ed3a1eb761ff83ca50b8d15b500d054b0d93d11be22318e400` |
| Firefox 独立影片校准 | `85900286ff03ef51ba64c4c79089599718efee52e39fb7fb9090de1a0fd6cf4d` |

## 第 298 批待检查

1. 对照[样式选择](../../tests/conformance/font-candidates.test.ts)、[Worker 迟到响应](../../tests/browser/font-backend.spec.ts)、[挂起时排队](../../tests/integration/vm-console.test.ts)和[对话框中的控制台](../../tests/browser/vm-console.spec.ts)。检查停止、重试和连续命令的先后次序。
2. [低内存翻页](../../tests/browser/kag-text-units.spec.ts)在第二页挂起可选系统字体，要求 5 秒内返回页码、三行正文区域逐像素一致、只发起一次查询并能停止。继续核对真实[游戏库分支回读](../../tests/library-browser/combined-launcher.spec.ts)的八种配置和书签内容。
3. [托管夹具](../../scripts/generate-video-track-fixtures.mjs)用相同来源生成继承基址和显式基址的单音轨电影。[分片校验](../../tests/conformance/video-audio-track.test.ts)比较包地址、全部采样和 FFmpeg 解码结果，检查字节输入及 Blob 补丁输出。[浏览器过场](../../tests/browser/video-audio-tracks.spec.ts)核对原文件和压缩 XP3，读取 440 Hz 配音、暂停第 10 帧的整幅图层、恢复声音和停止后的资源。独立播放器校准沿用原文件与原判定。
