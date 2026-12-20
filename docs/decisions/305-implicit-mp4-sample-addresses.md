# 第 305 批　分片影片省略首组样本偏移时的选轨

本批待 GitHub 托管验证。目标是让播放器在切换过场对白、从压缩 XP3 打开影片时，仍能从正确的位置读取原来的每一个音视频包。之前的原始文件校准失败继续保留。

## 哪些文件会受影响

[第 298 批](298-dialogue-fonts-and-fragment-addresses.md)处理了后续轨道从前一轨道结尾计算地址的情况，要求各轨道首个 `trun` 都有 `data_offset`。实际选轨时遇到省略该字段的分片，旧代码会拒绝整个文件。单音轨播放器则会放弃修正这部影片的分片地址。

对照 [FFmpeg 的轨道基址](https://github.com/FFmpeg/FFmpeg/blob/n5.1.9/libavformat/mov.c#L4552-L4556)、[MP4Box 的首组地址](https://github.com/gpac/mp4box.js/blob/v2.4.1/src/isofile.ts#L1827-L1851)和 [W3C 的分片相对寻址条件](https://www.w3.org/TR/mse-byte-stream-format-isobmff/#media-segments)，[选轨器](../../src/formats/video/mp4-audio.ts)按以下顺序处理。

1. 按原轨道顺序确定基址。首组省略偏移时从本轨道的基址开始，后续省略偏移时从上一组样本结束处继续。后续显式偏移仍相对于本轨道的固定基址。前面即将被删除的轨道也必须经过检查。遇到未知的前一组长度、数据落入分片头、越过 `mdat` 边界或时间戳溢出时拒绝选轨。
2. 对保留的继承基址轨道，能用有符号 32 位偏移表达时，优先改为相对于 `moof` 的地址。缺少首组偏移字段时可复用填充、把高 32 位为零的 `tfdt` 等值写成版本 0，或借用即将移除的前一轨道的空间。还可以省去所有样本组都已单独指定的默认长度或默认时长。任何一组仍依赖该值，就保留它。
3. 移除轨道后如原始包距离过远，使用 64 位绝对基址，保留原有的各组偏移。原地址链有效且无空间改写时，保留原始寻址方式。这类输入能否直接解码仍取决于浏览器。源文件本来就有绝对基址时，直接校验它和实际样本的范围。
4. 在验证所有样本、索引和时长后才应用改动。[元数据视图](../../src/formats/video/mp4-source.ts)只在已加载的同一分片内移动字段，不扩大文件或分片，不移动 `mdat`、`sidx` 和 `tfra` 的目标位置。原始输入不可变。单音轨沿用原轨道标志、备用组和时长。[时间轴读取器](../../src/formats/video/mp4.ts)也会为省略首组偏移的后续继承轨道保留元数据。

## 托管回归

- [样片转换](../../tests/helpers/mp4-implicit.ts)使用托管 FFmpeg 已生成的单语和双语影片。先确认后续轨道的首组偏移确实为零，再生成省略该字段的等价输入。第一条配音保留 64 位解码时间，第二条用 32 位时间和没有可用载荷的填充头。原样片、数据包清单和浏览器独立校准不变。
- [选轨对照](../../tests/conformance/video-audio-track.test.ts)逐包比较位置、长度、哈希、解码及显示时间。用 FFmpeg 分别解码原片和选轨输出，比较完整 RGBA 和浮点 PCM。对照内存输出和仅含元数据的 Blob 补丁，核对随机访问轨道号与分段范围，覆盖负偏移、非连续的第三组样本、未使用和仍需使用的默认值。
- [大文件](../../tests/conformance/video-mp4-blob.test.ts)用稀疏元数据表示超过 4 GiB 的位置，移除首条语言后核对第二条的 64 位地址和时间。末尾短一个字节时要求拒绝。这里检查地址与读取预算，未构造或解码 4 GiB 媒体。
- [浏览器](../../tests/browser/video-audio-tracks.spec.ts)在 Asyncify、JSPI 下分别运行源码和字节码，核对播放中选语言、暂停切换时的完整画面与时钟。单音轨覆盖普通文件和压缩 XP3，检查 440 Hz 配音、暂停定位、恢复和停止清理。

## 上一轮之后新增的报告

[第 294 批 Tests 378](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806)首次运行的提交为 `a55206def1e154b2eed41870906a1d6c536b0696`。延续[第 304 批已收报告](304-console-errors-and-registers.md)，下列新日志的提交、构建、运行号码及尝试次数一致，计划、开始和结束的用例身份吻合，没有重试。

| 新收分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| Chromium 普通 [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17391046426)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17389959003)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17390416743) | 1378 | 0 | 4 |
| Firefox 普通 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17390024156)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17390341581)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17390575473) | 688 | 0 | 1 |
| Firefox 普通 [7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17390438650) | 229 | 1 | 0 |
| Firefox 普通 [8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17390231688) | 223 | 4 | 0 |
| [Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17391300195) | 244 | 0 | 0 |

- [Firefox 第 7 组附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17390039386)中，对原始 `inherited.mp4` 的独立校准创建了六个视频实例，六次都在 `readyState=1` 收到错误码 3，消息来自 `FFmpegAudioDecoder`。没有首帧，六个实例都已释放，源 URL 已撤销。追踪 SHA-256 为 `19bb8c693433baae3a0f546c7def3cdf628b902c7858ffb0f856970f26f369cb`，校准 JSON 为 `951d8173b52ae32409055fd9c3a97cf63df1b5b30ac208861b5fcc5186ddb8d1`。该输入原有显式偏移，校准直接播放原片。第 305 批构造的省略偏移输入不会替代这项失败。Chromium 四种脚本及后端组合的原始继承基址选轨均通过。
- [Firefox 第 8 组附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17389219917)中的四种 `wave-focus` 组合都超时，等不到可信标签页切换和混音器确认。继续对照[第 295 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532)的[标签页激活改动](295-wave-events-and-tab-activation.md)。
- [Node 集成作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/job/156395206266)于 2026-12-20 21:42:46 UTC 启动，22:12:46 UTC 取消，没有可用报告。待核对[第 297 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)起的分组运行。第 294 批普通浏览器累计收到 8/20 组，通过 2518、失败 5、跳过 5。游戏库收到 1/5 组。离线应用已收 46/46，仍缺 WebKit。先前的脚本异常、原版音频、光盘和 KAG 导出差异继续保留。

[第 274 批 Tests 358](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301)首次运行，提交 `339fecab`。新增两组的计划、开始和结束记录一致，无重试。

- [WebKit 普通第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17389359805)通过 206、失败 12。资源生命周期 3 项，播放控制、播放中切换配音和视频轨道选择各 2 项，分片时长、首次就绪及双图层播放各 1 项。
- [WebKit 游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17390282088)通过 114、失败 8。PKZIP 自选入口 4 项，CloneCD 与 Nero 光盘启动和读档各 2 项。
- 普通浏览器累计收到 16/20 组，通过 4268、失败 130、跳过 5。游戏库 4/5 组，通过 567、失败 25。离线应用 68/68 通过。仍缺 WebKit 普通第 1、2、4、6 组及游戏库第 2 组。

取回时[第 304 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50687773974)提交 `6738b5af` 仍在排队。第 275 至 283 批与第 295 至 303 批也尚待调度。按批次取回结果，不把排队、取消、未收报告或跳过的项目计为通过。
