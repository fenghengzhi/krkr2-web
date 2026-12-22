# 第 403 批　静音过场、字幕和分片中的配音地址

本批待 GitHub 托管验证。文中的运行数字来自历史提交。

## 为什么 Firefox 会报告六次没有首帧

[第 390 批 Firefox 第 7 组日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17548112275)有一项独立校准失败。[跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17549111126)中 `inherited.mp4` 的 SHA-256 是 `45e379856342897ee70f5931c720488ece09f72bca7ef785346358c642833d80`。直接交给浏览器的六个播放器依次记录到 `emptied`、`loadstart`、`loadedmetadata` 和 `error`。六次都停在 `readyState=1`，媒体错误码 3，`FFmpegAudioDecoder` 报告音频解码错误。六个元素最终都已释放。没有观察到第一幅画面，也没有执行随后的跳转。

[独立校准](../../tests/browser/video-presentation-calibration.spec.ts)直接打开原始文件，保留其失败与断言。游戏打开同一类影片时先处理分片地址。该提交的 Firefox [第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17549347263)中 `video-audio-tracks` 的 44 项播放器检查全部通过。两项结果分别计数。原始文件的解码错误不能直接归因于本批补充的两种文件布局。

## 字幕排在画面前面

静音过场只有一条画面轨，仍可能在同一个 `moof` 中先放字幕，再让画面相对于字幕末尾寻址。之前的[时间轴读取器](../../src/formats/video/mp4.ts)只为多轨选择、单画面单配音的继承地址和特殊编辑表准备播放副本。静音影片可能原样交给浏览器。

本批使用有数量限制的轨道描述检查识别带定时文本的静音影片。存在跨轨道继承地址时，复用原有的[元数据选轨](../../src/formats/video/mp4-audio.ts)和[播放资源管理](../../src/backends/video/browser/encoded-source.ts)。保留轨道编号、启用标记、时长、媒体字节和文字。没有给影片加音轨，也没有增加网页字幕排版。

- [FFmpeg 样片](../../scripts/generate-mp4-text-fixtures.mjs)把两句字幕放在 72 幅编号图像之前，分别生成继承地址和明确指定分片基址的版本。
- [文件对照](../../tests/conformance/video-timed-text.test.ts)检查原文件整段解码结果、逐包地址、哈希、PTS、DTS、时长和字幕，比较内存、按区间读取的 Blob 和实际交给解码器的 URL。第二次解析不应再需要修正。显式基址的原片直接使用。
- [游戏用例](../../tests/browser/video-audio-tracks.spec.ts)按 ffprobe 的显示时间选择每幅画面区间内部的毫秒值。用画布点击从编号 9 跳到 49，保存 `ferry.kdt`，停止并刷新页面后读档，再点击继续。解码器与游戏图层须逐像素相同，七位条纹必须匹配，读档后还要与存档前整幅图像相同。覆盖源码文件、编译脚本与压缩 XP3，以及可用的两种 WebAssembly 后端。

## 配音片段本身没有位置记录地址

沿用[第 305 批](305-implicit-mp4-sample-addresses.md)和[第 309 批](309-compact-mp4-soundtracks.md)的校验。后续配音首组样本没有 `data_offset`，自身没有填充和冗余字段，前一轨道的解码时间也无法缩短时，本批再检查前一轨道的 `tfhd`。若存在和电影默认值相同或已被每组样本覆盖的字段，可用该字段腾出的四个字节明确记录配音位置。

保留已写入的分片基址标记及绝对地址。移动前检查每组样本使用的默认值，跳过已有移动或已重新打包绝对基址的片段。只在同一个已加载的 `moof` 内移动字段。保留仍有依赖的字段和高位非零的解码时间。原有地址链仍然有效但无法改写的情况保留原布局，浏览器兼容性仍需按具体影片检查。

[紧凑样片](../../tests/helpers/mp4-implicit.ts)把空余空间放到两条轨道之前，两个解码时间都采用 32 位。[选轨检查](../../tests/conformance/video-audio-track.test.ts)比对独立包清单、逐样本属性、随机访问入口、完整 RGBA 和 PCM，并核对前一条轨道确实缩短了四个字节。单独覆盖绝对基址、仍需保留的默认时长及负向偏移。[浏览器](../../tests/browser/video-audio-tracks.spec.ts)检查 440 Hz 配音、暂停定位、图层、恢复播放及停止后的资源。

## 配音结束后的半秒画面

[第 390 批 Firefox 第 6 组的四份跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17547954955)分别来自源码、字节码和两种后端。`fragment-delayed-edit.mp4` 的第一条配音从零开始，画面晚 0.5 秒进入。两者各有 6 秒内容。四份记录的时钟一致。

| 时刻 | 总时长 | 可定位起点 | 可定位终点 |
| --- | ---: | ---: | ---: |
| 收到元数据及首批数据 | 6.5 秒 | 0.5 秒 | 1.834667 秒 |
| 游戏打开返回 | 6.5 秒 | 0.5 秒 | 6 秒 |
| 断言超时 | 6.5 秒 | 0.5 秒 | 6 秒 |

第一幅画面的时间戳均为 0.5 秒，提交计数 1，游戏仍停在零秒。可定位范围恰好等于两轨交集。[Mozilla 的缓冲范围计算](https://github.com/mozilla-firefox/firefox/blob/main/dom/media/MediaFormatReader.cpp#L3233-L3250)采用音频与视频的交集，[可定位范围计算](https://github.com/mozilla-firefox/firefox/blob/main/dom/media/MediaDecoder.cpp#L1238-L1263)在部分条件下受缓冲范围限制。现有报告没有记录缓冲区或浏览器内部走过的判断分支。新增观察同时记录 `buffered`、`seekable`、总时长和解码器状态。

[选轨器](../../src/formats/video/mp4-audio.ts)只为连续的纯分片、原时长字段全零、选中一条声音和一条画面、无分段索引且以媒体数据和随机访问表收尾的影片考虑此修正。要求画面剪掉重排延迟，声音只去掉开头 1024 个采样，编辑后的有效长度逐刻度相等。画面延迟必须能准确表示为 48 kHz 采样，最多十秒。音频描述还要满足[双声道 AAC-LC](../../src/formats/video/mp4-silence.ts)的编码、采样率、声道配置和帧长限制。保留[第 391 批](391-cutscene-audio-edits-and-chapter-scrolling.md)针对另一条延迟配音的处理。

[视频宿主](../../src/backends/video/browser/host.ts)在原打开期限内短暂等待索引增长。只有总时长正确、唯一可定位区间的起点和终点分别精确命中首幅画面和较短配音末尾时，才尝试一次新解码器。[播放副本](../../src/backends/video/browser/encoded-source.ts)在原有随机访问表前插入一个独立的静音分片，更新该音轨的两个时长字段。原有媒体包、地址、显示时间、编辑表和游戏文件均保持不变。新解码器须重新交付画面，旧回调不能认证新画面。

[回归检查](../../tests/conformance/video-audio-track.test.ts)要求该片增加 24000 个采样，最后一包覆盖 448 个采样。检查源包、解码后整幅画面、前六秒的 PCM、末尾静音幅度、资源不足和重复修正。[真实浏览器](../../tests/browser/video-fragment-duration.spec.ts)先在短配音下到 6.35 秒保存、跳回前段、读档并核对两层蓝色画面，再执行原有的换轨、第二条配音片尾和刷新读档。保留 6.498999 秒的可定位下限。新解码器在托管浏览器上的实际结果待取回。

## 离线应用作业耗尽安装时间

[第 390 批 Firefox 离线应用作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/job/157645441982)超出 45 分钟。[安装日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17549794548)显示 APT 获取索引用了 8 秒，50.3 MB 系统包使用了 44 分 11 秒。Playwright 安装最终成功，虚拟显示与声音安装被取消，图形检查和测试步骤均跳过。

[Linux 准备脚本](../../scripts/prepare-browser-packages.sh)采用锁定版本 [Playwright 的依赖模拟](https://playwright.dev/docs/test-cli#install-deps-options)取得缺少或需要升级的软件包，核对名称与数量后交给 APT。单次获取索引限 60 秒、下载限 150 秒。失败时在 Ubuntu 24.04 的 amd64 托管机上临时使用 Ubuntu 官方源和系统签名密钥环。安装只使用已下载的包，不在运行 dpkg 时重试。浏览器依赖安装后再次检查。显示、图形和声音沿用各工作流的包清单。[浏览器套件](../../.github/workflows/test.yml)和[兼容清单](../../.github/workflows/compatibility.yml)保留安装日志，不增加游戏重试或延长作业时限。

## 本次取回的历史报告

本轮取回时，[第 378 批 Tests 462](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108)还在运行，和[上次记录](402-ime-composition-and-soft-return.md)相比没有新增完成分组。已核对 56 份归档，普通 17/20 组、游戏库 3/5 组、离线应用 2/3 组。WebKit 普通第 2 组和游戏库第 1 组在执行，普通第 8 组、游戏库第 2 组和离线应用在排队。

[第 390 批 Tests 474](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752) 的提交为 `cfaa2df2`。89 个作业中 60 个成功、15 个失败、2 个取消、4 个在执行、8 个排队。逐份核对新增归档的 SHA-256。下表只计有完整结束记录的分组，构建、提交、运行、尝试次数相符，计划与结束用例 ID 对应，累积用例身份无重复。

| 范围 | 已收分组 | 通过 | 失败 | 跳过 | 已收用例 |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2148 | 14 | 6 | 2168 |
| Firefox 普通 | 7/8 | 1886 | 10 | 1 | 1897 |
| WebKit 普通 | 0/8 | — | — | — | — |
| 普通合计 | 11/20 | 4034 | 24 | 7 | 4065 |
| 游戏库 | 3/5 | 530 | 0 | 0 | 530 |
| 离线应用 | 1/3 | 24 | 0 | 0 | 24 |

- Chromium [第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17549932625)通过 541 项，有 2 项触摸移动未报告 `canvas-move`。[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17548268968)通过 544 项。
- Firefox [第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17550491190)通过 275 项。[第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17549347263)通过 370 项，有 4 项带延迟的过场无法定位到片尾。[第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17550402148)通过 266 项，4 项长循环声音采集超时。触摸和长循环见[第 391 批](391-cutscene-audio-edits-and-chapter-scrolling.md)的后续改动。
- 游戏库 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17550272027) 265/265、Firefox [第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17550317392) 134/134、[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17551045418) 131/131。Firefox 离线应用没有用例结束记录，未并入离线统计。
- Firefox 普通第 2 组、WebKit 普通第 3、8 组和游戏库第 1 组仍在执行，其余 8 个 WebKit 作业在排队。WebKit 独立兼容清单此前已取消。

取回时，[第 379 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046)至[第 387 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50999503641)、[第 391 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769)至[第 402 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51068139050)仍在等待运行。
