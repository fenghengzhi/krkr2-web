# 第 249 批　同一首 Ogg 配乐中的采样率和声道变化

## 游戏看到的时间线

一首曲子可以依次包含独立编码的片头、二重奏和大厅配乐。[Xiph 的解码说明](https://xiph.org/vorbis/doc/vorbisfile/ov_read.html)允许连续的逻辑流改变声道数和采样率。[时长接口](https://xiph.org/vorbis/doc/vorbisfile/ov_time_total.html)分别提供整份文件和单段的秒数。此前播放器只接受所有段同采样率、同声道数的 Vorbis 文件。

`WaveSoundBuffer` 对脚本提供一个频率、一套声道和一个 `samplePosition`。Web 端采用以下约定，尚无原版 Windows 在变格式配乐上采用同样约定的对照。

- 每段独立校准起点，按自己的页位置裁去头尾。整首取非空段中的最高采样率，避免低采样率片头限制后续声部。空段不改变输出格式。全部为空时打开失败。
- [时长计算](../../src/formats/audio/vorbis-clock.ts)把各段长度转为共同的整数时间单位。段末等于累计秒数乘输出采样率后向上取整。下一段从该输出时刻对应的输入位置开始，保留不足一帧的偏移。分段数量上限仍为 256。
- 各段声道布局一致时保留原声道和扬声器信息。布局改变时输出立体声，单声道复制到左右，环绕声按每段自己的扬声器位置混合。
- `samplePosition`、SLI 标签、循环与游戏保存的位置都使用整首的输出采样点。按原始各段样本数直接相加制作的标记可能错位。实现只支持前段结束后开始下一段的 Vorbis。交错复用、混合编码和给浏览器直接解码的多段文件仍不支持。

例如，32 kHz 单声道一秒、44.1 kHz 立体声一秒、48 kHz 五声道两秒，游戏读到 48 kHz、立体声、4000 毫秒。两个交界点在 48000 和 96000，总计 192000 帧。

## 解码和资源

[流式读取](../../src/formats/audio/vorbis-source.ts)先找到输出位置所属的段，再以该段的原始采样率定位到压缩页，重新预热重叠区。采样率转换和 CD 音轨共用[窗口滤波器](../../src/formats/audio/pcm-rate.ts)。边界只延用段内的端点，转换器只保留当前段的重叠样本和最多 256 KiB 系数。每次外部读取仍限 65536 帧。借用文件的读取失败、取消与关闭均走原有串行队列。完整字节解码使用相同分段处理，按输出格式限制整曲 PCM 为 128 MiB。

## 托管验收范围

第 249 批等待 GitHub 托管机结论。以下是检查项。

| 记录 | 需要核对的内容 |
| --- | --- |
| `vorbis-speaker-reference` | `reference.json` 保留原有多声道对照。`chain.json` 另存前两段的 FFmpeg 命令、起止位置、独立重采样结果及三段拼接后的散列。 |
| `game-loading-and-playback.tap` | 变速后对齐的样本、前段裁剪后留下的半帧、256 段累计时长、越界采样率、交错流、混合编码、校验和与内存限制。 |
| `game-vorbis-speakers.tap` 和 `vorbis-speakers/chain-comparison.json` | 每个重采样段的中央 0.9 秒与 FFmpeg 独立结果比较，最大绝对误差小于 0.001，均方根误差小于 0.0001。五声道段按独立立体声对照检查，跳过其未解出的前缀。另核对整曲和随机分块逐样本一致、后段损坏后的恢复、关闭未完成读取和 96 秒长曲的远跳。 |
| [游戏会话](../../tests/integration/vorbis-chain.test.ts) | 源码和字节码从压缩 XP3 打开配乐及 SLI。暂停保存第 95520 帧，在新会话读档并跨过第二个交界点，再从第 168000 帧跳回第 24000 帧。核对两声道、三个剧情标签与退出时的资源。 |
| [浏览器录音](../../tests/browser/vorbis-chain.spec.ts) | 点击游戏按钮，分别循环三个片段。用实际 AudioWorklet 录音对照七个频率的左右声道振幅，检查暂停、恢复、静音和退出。 |

## 补收第 240 批终态

[第 240 批第一次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359)对应 `ee0565a7458a04174df19df340ce99510131fced`，最终失败。下表只计游戏库。按浏览器、测试文件和用例名称核对结束记录，每种浏览器各有 209 项。新收的两份第 1 组执行记录均为 110 项全部通过，SHA-256 与托管平台记录一致。

| 游戏库 | 实际结束 | 通过 | 失败 | 执行记录 |
| --- | ---: | ---: | ---: | --- |
| Chromium | 209 | 205 | 4 | [全组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17180690131) |
| Firefox | 209 | 204 | 5 | [第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17182056029) · [第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17179058663) |
| WebKit | 209 | 204 | 5 | [第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17182030869) · [第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17180797067) |
| 合计 | 627 | 613 | 14 | |

其中 12 项是[追加写入光盘启动](247-zip-game-editions.md)，2 项是[影片首次打开与换轨定位](248-library-cutscene-presentation.md)。普通浏览器 20 个分组实际执行零项。工具类型检查失败。[Node 主报告](246-midi-clocks-and-object-release.md)有 4973 项通过、23 项失败、4 项跳过，独立兼容性清单共缺 96 项。各套件有重叠，分开记录。第 241 至 248 批的结果按后续取回的对应提交报告再记。

另核对了以下八份归档的 SHA-256。两种 Windows 环境的窗口尺寸观察各 24 项、移动各 7 项，均记录了窗口类清理。退出各 8 项，其中各 7 项无干预，另 1 项由驱动关闭所属对话框后取得观察。

| 托管环境 | 窗口尺寸 | 移动 | 退出 |
| --- | --- | --- | --- |
| Windows 2022 | [24/24](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17176987350) | [7/7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17175228712) | [8/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17176892517) |
| Windows 2025 | [24/24](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177067194) | [7/7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17176201680) | [8/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17176036622) |

[WAVE 扬声器对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17175742527)匹配 12/12。[Vorbis 独立参考](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17175868264)的 5.0、6.1、7.1 各有 96000 帧，采样率均为 48 kHz，实际解码起点均为 0。上述观察仅对应第 240 批，当时还没有第 249 批的变格式测试曲。
