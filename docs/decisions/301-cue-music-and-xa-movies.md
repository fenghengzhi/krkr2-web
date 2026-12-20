# 第 301 批　跨配乐轨读取游戏过场

本批实现待 GitHub 托管验证。此前的结果保留在[第 300 批记录](300-remote-game-cache.md)。

## 一张游戏盘里的目录、音乐和影片

使用拆分的光盘镜像时，请把 CUE、目录 BIN、音乐和影片 BIN 一起导入，保留 CUE 里写的相对路径。游戏可以从虚拟光驱打开配乐，再通过 `D:/MPEGAV/AVSEQ01.DAT` 这样的地址播放过场。未使用盘符的单文件影片继续走原有读取路径。

过去，[CUE 地址表](../../src/formats/disc/cue-sectors.ts)遇到单独编码的音乐文件就停止计算后续轨道的位置。即使目录中写有影片路径，播放器也可能读不到影片。配乐排在目录轨之前时，缺失的时长还会影响 2336 字节短扇区的绝对时间。

1. [光盘文件系统](../../src/formats/disc/filesystem.ts)先选择 UDF 或 ISO 目录。只在选中带 `CD-XA001` 的主卷或 Joliet 描述符后，才需要构造 XA 地址表。单独查询卷标不触发音乐解析。只有影响后续影片位置的音乐才参与计算。位于目录之前的音乐只在需要补全短扇区的时间头时参与。
2. [编码文件读取器](../../src/formats/audio/encoded-source.ts)和 CDDA 播放共用文件识别及采样计数。打开后只取音频信息，随即关闭，无需生成整首 PCM。WAVE 的数据长度或 ADPCM 有效样本数、AIFF 的 COMM、FLAC 的采样信息、MP3 的帧扫描和编码延迟、Vorbis 的播放起点与尾页都会影响结果。MP3 可能需要扫描整个压缩文件。单次读取不超过 64 KiB，仅能完整解包的来源沿用 64 MiB 回退上限。
3. 每条 `FILE` 按每秒 75 帧计算总长度。采样数乘 75 后除以采样率，文件尾部不足一帧向上取整。这里采用 [cdrdao 对不足一个记录块的输入补零的规则](https://manpages.debian.org/bookworm/cdrdao/cdrdao.1.en.html)。这是虚拟光盘的地址约定，其他读取器的处理可能不同，例如 [MAME 的 WAVE 长度计算](https://github.com/mamedev/mame/blob/master/src/lib/util/cdrom.cpp#L2472-L2476)会舍去不足一块的尾部。已有的音频实际样本数保持不变。不同的音轨可共用一个文件，录制在文件里的 `INDEX 00` 已在时长内。`PREGAP` 和 `POSTGAP` 分别附加一次。
4. [挂载和换盘](../../src/engine/storage/cdda.ts)按参与计算的各个文件的身份与大小复用地址表。即使目录和配乐文件大小没变，换成另一份配乐也会重新计算。无法确认时长时保留可确定的区间，不以压缩字节数估计位置。缺少时钟时不能还原 2336 字节扇区的绝对地址。读取失败后可重新挂载，取消仍会中断处理。

[原版 CDDAImpl](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/CDDAImpl.cpp#L495-L508)将播放起点设为选中曲目的零时刻。选中非末轨时，终点设在下一轨的零时刻。原先跟在配乐后的数据轨有录制间隙时，选曲就会报错。[虚拟光驱](../../src/formats/audio/cue.ts)现在把这段间隙记为等长静音，确保不会将数据扇区解码为音乐。下一轨也是音乐时，保留真实的预间隙内容。跨录制区段仍在本区段结束处截断。静音是 Web 端对数据轨间隙的处理选择，尚未在物理光驱上逐样本对照。

## 新增验收

- [音频长度](../../tests/conformance/cue-audio-lengths.test.ts)对照托管的恒定和可变码率 MP3、三种 FLAC、AIFF、AIFF-C、G.711 和 96 秒 Vorbis。还检查采样率不能整除 75、正好一帧、多一个样本和损坏的 `fact`。查看 `game-disc-and-keyboard.tap`。
- [轨道边界](../../tests/conformance/cue-sector-map.test.ts)检查缺失时长、短扇区的分秒帧时间、同样大小的配乐换成另一种采样率、取消、临时读取失败和普通 ISO 不扫描配乐。[CDDA 输出](../../tests/conformance/cdda.test.ts)用同一 BIN 和分开的文件，分别检查 2048、2336、2352 字节三种数据轨的边界，逐样本核对跨入间隙和跳到间隙后的静音。查看 `game-oem-disc.tap`。
- [拆分镜像](../../tests/helpers/vcd-music.ts)保留独立制盘工具生成的 300 个目录轨扇区和从第 450 扇区开始的影片，将间隔替换成两轨共用的 IMA ADPCM 音乐文件、14 帧生成间隙和 4 帧录制间隙。音乐有 77599 个有效采样，按 44100 Hz 占 132 个光盘帧。这个拆分由测试构造，目录和影片仍来自 `vcdimager`。
- [文件读取](../../tests/conformance/video-cd.test.ts)对两种扇区尺寸都核对完整 373 扇区以及跨读取边界的短片段，检查只取了配乐头部的 60 字节范围。[真实游戏播放](../../tests/browser/video-cd.spec.ts)增加 Asyncify 源码与 JSPI 字节码各一项。打开第二、第三轨时预期时长分别为 813、1146 毫秒。继续对照首帧、两秒定位、回零、三段声音、返回剧情的像素和停止后的释放。检查 `cutscene-comparison.log`、`video-cd-observations` 和画面附件。

## 本次取回的报告

新增七份浏览器事件归档。分别核对 GitHub 公布的 SHA-256、提交、构建、运行、尝试编号、套件和分组。计划、开始、结束三组 ID 相同，各用例只出现一次，没有重试。与同批以前的分组合并时，按浏览器、套件、文件和标题没有发现重复。

| 批次与套件 | 分组 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: |
| 293 普通 | [WebKit 8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17386444778) | 225 | 2 | 0 |
| 293 游戏库 | [WebKit 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17386158268) | 126 | 0 | 0 |
| 274 普通 | [Chromium 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17386592860) | 432 | 9 | 0 |
| 274 普通 | [Chromium 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17386369965) | 413 | 26 | 0 |
| 274 普通 | [Firefox 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17386553892) | 199 | 20 | 0 |
| 274 游戏库 | [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17386847060) | 227 | 8 | 0 |
| 274 游戏库 | [Firefox 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17387181443) | 113 | 0 | 0 |

[第 293 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676)提交 `3d5f9c07`。普通浏览器已收 16/20 组，4562 项通过、15 项失败、6 项跳过。仍缺 WebKit 第 2、3、4、6 组。游戏库 5/5 组已收齐，730 项通过、2 项失败，保留此前 Firefox 低内存自定义入口的两项失败。离线应用通过 68/68。

- [WebKit 第 8 组详情](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17386971572)的两条错误都是 `JSPI unavailable in the native tab host`。系统标签页宿主没能执行指定 JSPI 游戏，Asyncify 两项和页面内嵌四项通过。[Firefox 详情](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17383566197)的四项切页失败发生在前台录音后，见[第 297 批](297-cutscene-opening-and-final-cue.md)。两者都早于[第 295 批切页改动](295-wave-events-and-tab-activation.md)，仍要核对后续作业及系统 WebKit 的实际后端。
- [独立过场素材](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17380244714)中两种 VCD 都记录了 `INDEX 00` 为 300、`INDEX 01` 为 450，影片始于 450，共 373 扇区。该批[过场读取与转换检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17381688125)的 `cutscene-comparison.log` 通过 37/37。普通浏览器原有 `video-cd.spec.ts` 在 Chromium 和 Firefox 各通过 13/13。这些结果用于对照，未运行本批新增的拆分场景。
- 该批的类型检查、Windows 声音驱动、内嵌 VAT 1.50、KAG 日志和 Node 集成中断记录继续保留。

[第 274 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301)提交 `339fecab`。普通浏览器已收 10/20 组，3013 项通过、77 项失败、5 项跳过。新增失败包括 48 项 KAG 相关用例、4 项原版存档、字体、图层传输和旧影片各 1 项。游戏库已收 2/5 组，340 项通过、8 项失败，集中在 Chromium 的自定义入口和启动盘，各 4 项。离线应用已收两组通过 46/46。此前的游戏专项和类型错误见[第 299 批](299-video-arguments-and-loop-control.md)。

取回时[第 300 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50678982254)提交 `35e0357b` 仍在排队。第 275 至 283 批和第 294 至 299 批也仍待调度。计划下次取回已结束的分组，不把排队、中断、跳过或缺少证据计为通过。
