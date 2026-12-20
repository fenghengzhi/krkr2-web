# 第 309 批　过场影片紧凑分片中的配音地址

新改动待 GitHub 托管验证。此次处理片头、剧情过场和语言切换共用的 MP4 选轨路径。下方旧提交的结果保留原来的判定。

## 支持范围

[第 305 批](305-implicit-mp4-sample-addresses.md)可以在首个 `trun` 未写偏移时按前一轨数据末尾寻找配音。如果该轨使用短时间戳、没有填充、前一轨又要保留，就可能没有空间写入独立地址。浏览器仍需自行解释原文件的继承规则。Firefox 在[直接校准](305-implicit-mp4-sample-addresses.md)中读到过音频解码错误。直接校准的原片有首组偏移，这次补充的紧凑布局是另外构造的输入。

[选轨器](../../src/formats/video/mp4-audio.ts)先验证原文件所有样本。能用有符号 32 位表示时，给首组补上相对 `moof` 的偏移，后续显式偏移也改用同一基准。这个布局参照 [W3C 对分片相对寻址的定义](https://www.w3.org/TR/mse-byte-stream-format-isobmff/#media-segments)。超出相对范围时可以写入 64 位绝对基址，原有的各组偏移保持不变。

- 按 [FFmpeg 5.1.9](https://github.com/FFmpeg/FFmpeg/blob/n5.1.9/libavformat/mov.c#L4552-L4562) 和 [MP4Box 2.4.1](https://github.com/gpac/mp4box.js/blob/v2.4.1/src/isofile.ts#L1759-L1797) 的字段优先级，`tfhd` 没有给出描述编号、时长、大小或标志时，由同一轨的 `trex` 提供。两处相同，或没有样本依赖这个字段时，才可省略。描述编号始终被引用。片段里明确写出的零字节大小能确定数据终点，`trex` 中的零不能单独证明这个终点。
- 读取每个 `trun` 时累计哪些默认值仍会用到。首样本单独声明的标志只覆盖本组第一项。当它等于本组默认标志时可以腾出四字节。若在首组原位替换，盒子长度不变。后续组已有偏移时，要越过该偏移才能取到首样本标志。
- 保留前一轨时，只有它没有其他移位操作、`tfdt` 的 64 位时间高半为零，才能改写成同值的 32 位时间。紧邻当前轨道之后的填充也能提供空间，至少留下完整的填充头。两次移动范围互不重叠。需要八字节绝对地址时，可以在同一个 `tfhd` 内省去两个不相邻的重复字段，其余字段按原顺序排列。
- 继续在同一个已加载的 `moof` 范围里修改元数据。文件、分片和媒体区的长度与起点保持不变，`mdat` 内容不动。原有地址链仍成立且没有可安全改写的空间时保留原布局，能否直接解码仍取决于浏览器。若删除轨道会破坏地址链且无法重新寻址，仍拒绝选轨。

## 托管检查

1. [紧凑样片](../../tests/helpers/mp4-implicit.ts)取托管 FFmpeg 生成的单配音和双配音文件。确认后续轨的首组偏移为零后，删去这个显式偏移和逐样本已指定的默认值，把可缩短的音轨时间换成 32 位。腾出的空间放在轨道外。原始样片、包清单和浏览器独立校准保持不变。
2. [内存和分段读取对照](../../tests/conformance/video-audio-track.test.ts)核对每个样本的描述、标志、时间、长度、位置和字节摘要。选轨后独立解码全部 RGBA 和浮点 PCM。两条相邻配音分别从前一轨与后方填充腾出空间，检查再次选轨时字节不变。另检查负偏移、跨过七字节间隙的第三组、首样本标志不同、首组含第二个样本、零字节、32 位最大时间、必须保留高位的时间，以及仅剩填充头的情况。
3. [稀疏文件](../../tests/conformance/video-mp4-blob.test.ts)在超过 4 GiB 的位置保留两条配音。检查两个不相邻字段、后方填充、空间不足时不改写和源文件少一个字节。仅验证地址、时钟与有限的元数据读取，没有实际解码 4 GiB 影片。
4. [游戏场景](../../tests/browser/video-audio-tracks.spec.ts)用压缩 XP3 播放两种配音，检查点击换轨、440/880 Hz、静音、暂停时钟及完整图像。单配音另检查普通文件和编译脚本 XP3。覆盖 Asyncify、JSPI 和三个浏览器。
5. [过场专项](../../.github/workflows/test.yml)原先按测试名包含 `inherited` 筛选，却没有给单配音测试传入 `single-inherited.mp4` 与包清单。本批补齐两个测试文件需要的输入，完整运行选轨与 Blob 测试。保留 `cutscene-inherited-tracks.tap` 和整份 `cutscene-conversion`，轻量 `cutscene-reports` 另收 `mp4-inherited/*.json`。旧提交是否实际缺失输入，以其托管报告为准。

## 本次取回的历史结果

沿用[上批记录](308-kag-bookmark-lists-and-parser-copies.md)。新增归档按 GitHub 提供的 SHA-256 核对。下列八组均为首次尝试，运行号、提交与构建相符，计划、开始、结束三份用例编号一致，没有重试。

| 批次和分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| 275 Chromium 普通 [3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17393178890) | 397 | 5 | 0 |
| 275 Firefox 普通 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17394210142) | 235 | 0 | 1 |
| 275 Firefox 普通 [5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17392828240) | 173 | 1 | 0 |
| 275 Firefox 普通 [6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17392609959) | 224 | 4 | 0 |
| 275 Firefox 普通 [7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17394110486) | 210 | 1 | 0 |
| 275 Firefox 普通 [8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17394225499) | 212 | 8 | 0 |
| 294 WebKit 普通 [6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17392348260) | 232 | 1 | 0 |
| 294 WebKit 游戏库 [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17393280820) | 118 | 0 | 0 |

[第 275 批 Tests 359](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728) 提交 `e51d73b5`。取回时作业成功 40、失败 15、取消 1、跳过 3、未结束 20。[Node 主套件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/job/156420937103)取消。[直接运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17392503140)六种浏览器及后端组合均完成，错误数和最终句柄数各为零。[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17392178945) 与 [WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17393211903) 兼容清单各通过 32/32，累计 96/96。所属作业在类型检查步骤失败。

- 已收普通 6/20 组，通过 1451、失败 19、跳过 1。离线应用已收 46/46，游戏库仍待收。两种浏览器各有 4 项章节字幕选轨在 `open` 时报告 `Invalid MP4 chapter reference`，另各有 1 项跨标签页存档等待数期望 2、实际 3。Firefox 还出现原片独立校准失败、原生标签页与嵌入页面焦点各 4 项失败。
- 按浏览器、用例文件和完整标题对照第 294 批，这 19 项中有 14 项通过。两次运行都失败的是 Firefox 原始 `inherited.mp4` 校准和四项原生标签页音量。嵌入页面四项已经通过。第 294 批中的 `video-audio-tracks` 原有六类影片每种浏览器 24/24，未包含本批新增布局。

[第 294 批 Tests 378](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806) 提交 `a55206de`。取回时作业成功 59、失败 11、取消 1、跳过 3、未结束 7。普通累计 14/20 组，通过 4137、失败 10、跳过 5。游戏库 4/5 组，已收 606/606。离线应用通过 68/68。缺少 WebKit 普通第 1 至 5、7 组和游戏库第 1 组。

- [WebKit 第 6 组附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17392836976)中的 `video-delayed-opening` 在 Asyncify 字节码的停止场景失败。旧用例放行时真实位置为 2.109375 秒，对外读数为零。独立读取的原画和后续画面各有 12288 字节。后续画面七个红通道采样为 `242,14,14,14,14,14,14`，画面编号 1，预期 2。私有播放器随后从 2.112228 秒定位到 1 秒再回到零，撤销 1 个回调，待处理 0 个。
- 该文件的旧版用例在 Chromium 与 Firefox 各通过 12/12，WebKit 通过 11/12。[第 297 批](297-cutscene-opening-and-final-cue.md)已将实际画面编号加入放行条件。[第 302 批](302-private-opening-recovery.md)另有返回片头时的恢复检查。两批新场景都需要自己的运行证据。

[第 308 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50694555538) 提交 `e9b0c65c` 尚未开始。第 276 至 283 批和第 295 至 307 批仍待调度。未完成、缺报、跳过和取消均未计作成功。
