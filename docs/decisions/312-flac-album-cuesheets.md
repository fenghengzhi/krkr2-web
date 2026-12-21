# 第 312 批　整盘 FLAC 的内嵌曲目表

本批实现和新增用例待 GitHub 托管验证。

## 玩家如何使用

游戏配套的音乐 CD 如果保存在一个带曲目表的 FLAC 文件里，可以把它和游戏一起导入。在游戏光盘映射中填写 `D=album.flac`。如果脚本按卷标找盘，可以再写一行 `D.label=CONCERT`。游戏调用 `CDDASoundBuffer.open("D:2")` 时播放第二轨。没有另填卷标时，纯音频盘沿用 `Audio CD`。

[光盘设置](../../src/app/cdda-settings.ts)中的盘符和卷标随游戏库条目保存。[运行中换盘](../../src/app/live-disc.ts)也能选择一个整盘 FLAC，临时插入或弹出仅影响本次会话。一次选择多种文件时先采用明确填写的路径，否则优先使用 CUE 或 CCD，其次是 ISO 或 NRG，最后才考虑 FLAC。同类仍有多个候选时提示填写路径。

[游戏 ZIP 旁的音乐盘](../../src/engine/storage/distribution.ts)可以被光驱单独访问，不加入游戏脚本搜索路径。自动光盘识别与启动盘选择保持原样，不扫描游戏里的普通 FLAC 歌曲。整盘 FLAC 也不能提供数据轨或游戏启动文件。已有外置 CUE 时仍可沿用[第 201 批](201-disc-flac-localized-fonts-and-cutscene-audio.md)的用法，外置文件的轨道划分独立生效，`FILE` 类型现也接受 `FLAC`。

## 曲目表和音频

- [二进制表](../../src/formats/audio/flac-cuesheet.ts)按 [RFC 9639 第 8.7 节](https://www.rfc-editor.org/rfc/rfc9639.html#section-8.7)区分轨道相对于音频开头的位置和索引相对于轨道的位置。只接收标记为 CD-DA 的 44.1 kHz、16 位立体声音频盘。检查导入区长度、保留位、扇区对齐、曲目号、索引顺序和末尾的 170 号导出轨。导出位置须与实际采用的总样本数一致。每轨都要有 `INDEX 01`，首轨允许有更早的 `INDEX 00`。物理导入区的长度不加入播放时间。
- 缺少二进制表时，检查 [Vorbis 注释](https://www.rfc-editor.org/rfc/rfc9639.html#section-8.6)里的 `CUESHEET` 文本标签，字段名忽略大小写。允许省略 `FILE` 或声明一个 `WAVE` 或 `FLAC` 文件。文件名只描述原始音源，播放器始终从当前 FLAC 读取，不跟随标签里的外部路径。索引按每秒 75 帧换算到音源采样率。拒绝多文件、混合数据轨、重复标签、无效 UTF-8 和超出音源的索引。文件同时有两种表时以二进制表为准，二进制表损坏会报错。
- [元数据读取](../../src/formats/audio/flac-source.ts)只在请求整盘时提取索引。二进制表最多 122,796 字节，可容纳 99 轨各 100 个索引及导出轨。注释区按 4 KiB 窗口查看长度和字段名，最多 32,768 个字段，曲目表文本上限 1 MiB。可按范围读取的文件单次最多读 64 KiB，跳过图片块和填充。总样本数未知时沿用末帧校验和计数。只有整文件读取接口的资源沿用既有缓冲上限。换盘时先读曲目表，失败时保留当前盘和播放器。成功换入仍不保证后续每个音频帧都能解码。
- [虚拟光驱](../../src/engine/storage/cdda.ts)按资源身份缓存索引，同名替换盘独立解析。播放从本轨 `INDEX 01` 到下一轨 `INDEX 01` 或音源末尾。下一轨录入的 `INDEX 00` 间隙沿用下一轨的 `PRE` 标志。跨间隙仍只借用一份原文件，通过原有 CDDA 解码器处理定位、去加重和循环。普通 Wave 播放的格式范围保持原样。

## 本批托管验证

1. [生成独立参照](../../scripts/generate-cdda-flac-fixtures.mjs)时用 FFmpeg 截取整 96 秒。用 [metaflac 的导入、导出和标签命令](https://xiph.org/flac/documentation_tools_metaflac.html)制作两份音频字节相同的盘。核对二进制表导出的曲目、索引和标志，读回原始文本标签。逐一比较音频区、完整解码 SHA-256 与原始整数样本的归一化结果。保留两份 FLAC、制盘输入、导出文件、命令记录和五个双声道 PCM 片段。
2. [格式和光驱检查](../../tests/conformance/flac-disc.test.ts)覆盖未知长度、截断末帧、最大索引表、大封面、取消、损坏曲目、文本标签与内外两套索引的优先级。对照原始采样及独立计算的去加重输出，检查间隙两侧、跳转、末尾和资源释放。
3. [完整会话](../../tests/integration/cdda-flac.test.ts)分别用源码和字节码播放，换入损坏盘后检查原曲是否连续。再换入同名但轨号为 7 至 9 的盘，弹出并恢复，检查循环跨越末尾的 882 个采样帧。
4. [游戏库浏览器用例](../../tests/library-browser/flac-disc.spec.ts)保存并重开 `Game.zip` 及独立音乐盘，用界面的文件选择器换盘和还原。文本盘的第二轨起点比二进制盘晚 15 个 CD 帧，时长应由 32 秒变为 31.8 秒。即使误用了同名文件的旧索引，音调仍会一致，因此同时核对时长、采样数、左右声道频谱和播放位置。由 [Tests 工作流](../../.github/workflows/test.yml)在 GitHub 托管机上运行。

## 历史验证

[第 294 批 Tests 378](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806)提交 `a55206de`，**最终失败**。82 个作业中 62 个成功、16 个失败、1 个取消、3 个跳过。[汇总作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/job/156445049176)失败。下面将[已逐项核对的归档](310-opening-rewind-and-native-traps.md)与 GitHub 作业中的 Playwright 摘要区分开。

| 第 294 批范围 | 已逐项核对 | 尚只有作业摘要 | 合计 |
| --- | --- | --- | --- |
| 普通浏览器 | 18 组，5060 通过、16 失败、6 跳过 | 2 组，453 通过、3 失败 | 20/20 组，5513 通过、19 失败、6 跳过 |
| 游戏库 | 4 组，606 通过 | 1 组，126 通过 | 5/5 组，732 通过 |
| 离线应用 | 68 通过 | 无 | 68 通过 |

[第 311 批记录](311-layer-pixel-access.md)中四份日志仍待下载。本次新增三份，七份下载均未成功，公开附件服务返回 HTTP 500 或 503。下表的数字取自作业注解。归档的哈希、计划和逐项结束记录待核对。

| 作业 | 通过 | 失败 | 待取回日志 |
| --- | ---: | ---: | --- |
| [294 WebKit 普通 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/job/156395206831) | 225 | 1 | [日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17395003413) |
| [275 WebKit 普通 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/job/156420937837) | 236 | 4 | [日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17395014810) |
| [275 WebKit 普通 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/job/156420937811) | 216 | 12 | [日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17395906372) |

第 294 批 WebKit 第 2 组在 `font-backend.spec.ts:429` 核对旋转字形时失败。注解给出的字号为 24，角度值为 450，样式为 1，带阴影，边界为 `[-8,-29,60,62]`，基线为 26。[第 303 批](303-title-shadows-and-fallback-spacing.md)已对相同参数增加等尺寸参照。仍缺[此次的像素附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17394819265)，不能沿用前一次的像素值或原因。第 7 组两项影片失败也仍待[详细记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17395555251)。[此前的控制台回调、Windows 原版声音与 Linux 内嵌 VAT 挂载差异](304-console-errors-and-registers.md)和 [Node 集成作业取消](305-implicit-mp4-sample-addresses.md)保留原判。

[第 275 批 Tests 359](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728)提交 `e51d73b5`。取回时 41 个作业成功、25 个失败、1 个取消、3 个跳过、9 个未结束。WebKit 普通第 4 组的 4 项失败涉及原版存档，第 6 组的 12 项失败涉及影片音轨 6 项、时钟 5 项、首帧恢复 1 项。按浏览器、文件路径和完整标题查找，16 项各自在第 294 批有唯一的通过记录，旧批仍计失败。合并已有日志和摘要，普通浏览器收到 14/20 组，3891 项通过、102 项失败、5 项跳过。游戏库收到 3/5 组，454 项通过、16 项失败。离线应用已收到的 46 项通过。

取回时[第 295 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532)和[第 311 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50700719887)仍未结束。第 276 至 283 批及第 296 至 310 批仍待调度。未开始、取消、缺报和跳过的项目均不计为通过。
