# 第 364 批　光盘声道与演出书签

本批实现和新增用例待 GitHub 托管验证。

## 同一段录音可能需要不同的扬声器

此前导入 FLAC 光盘时只按声道数推断布局。例如，四声道录音默认采用前左、前右、后左、后右。如果作者实际存放的是前左、前右、中置对白和低频效果，第三路和第四路分别会从左、右侧传出。

- [FLAC 读取器](../../src/formats/audio/flac-source.ts)在打开音频时读取 [RFC 9639 §8.6.2](https://www.rfc-editor.org/rfc/rfc9639.html#section-8.6.2) 的 `WAVEFORMATEXTENSIBLE_CHANNEL_MASK` 字段。[注释读取](../../src/formats/audio/flac-comments.ts)支持大小写混用和十六进制前导零。逐项查看名称，不展开无关图片或长文本。仍限制为 32768 个字段，单次读取最多 64 KiB。
- 缺少布局、格式错误、保留位、互相矛盾的布局或重复注释块沿用 FLAC 默认声道顺序。有效的重复布局必须一致。明确写入 `0x0` 时，全部通道保留原始采样和播放进度，扬声器保持静音。底层读盘失败及取消仍向上报告。
- [光盘目录](../../src/formats/audio/flac-cuesheet.ts)与音频布局各自使用需要的字段。读取内嵌目录时仍优先采用二进制表并严格检查数据。用外部 CUE 选曲时，各段仍从自己的 FLAC 文件中读取声道信息。FLAC 继续走已有的虚拟光盘音频路径，普通 Wave 的格式选择保持不变。
- [立体声混音](../../src/engine/media/wave-speaker-mask.ts)按 [WAVEFORMATEXTENSIBLE](https://learn.microsoft.com/en-us/windows-hardware/drivers/ddi/ksmedia/ns-ksmedia-waveformatextensible) 的位序识别 18 种位置。每个输入仍最多 8 路。掩码给出过多位置时只使用低位对应的声道，多出的音频通道没有扬声器分配时不参与混音。旧式 WAV 的零掩码保留原有未指定布局行为，包括六声道重排。游戏明确要求 `i16m` 的 Wave 转换仍在扬声器分配前按物理声道求平均。
- 顶部左、右声道以一半振幅送到各自一侧，顶部中央送到两侧。保留原有 5.1.2 的顶部增益和低频效果通道处理。这些系数是 Web 立体声输出的选择。尚未比较物理声卡或多扬声器系统。

## 托管检查

[素材生成](../../scripts/generate-cdda-flac-fixtures.mjs)先写入四路 300、500、800、1100 Hz 的整数音频，再由 FFmpeg 编码一次。用 metaflac 生成三种布局，要求压缩音频主体完全相同，且 flac 解码所得每份原始音频与母带的 SHA-256 一致。[场景与参考采样](../../tests/helpers/flac-speakers.ts)检查本次提交、文件、音频数据和一个周期的母带。

| 文件 | 位置掩码 | 预期立体声 |
| --- | --- | --- |
| dialogue.flac | `0xF` | 前两路各在本侧，800 Hz 对白在两侧，1100 Hz 低频效果通道不混入 |
| balcony.flac | `0x5003` | 前两路各在本侧，800 Hz 在左上，1100 Hz 在右上，分别以半幅送往左右 |
| front.flac | `0x3` | 只渲染前两路，保留后两路的原始采样 |

1. [格式用例](../../tests/conformance/flac-source.test.ts)检查四路原始采样、倒序寻址、截短尾部、跨文件连续读取和混音，另测特殊掩码、冲突字段、跳过大段无关元数据、取消与介质读错。
2. [脚本集成](../../tests/integration/cdda-flac.test.ts)用 44.1 kHz 设备逐采样比较切换点前后的输出。第一曲包含第二个文件开头的 6 秒录音。第 529200 帧切换布局，在第 541545 帧暂停并写入二进制存档。全新会话读取存档，继续核对该段、循环回第一段和选择第三曲。
3. [浏览器演出菜单](../../tests/browser/cdda-flac.spec.ts)以源码和字节码分别运行 Asyncify、JSPI。实际点击按钮，持久化后关闭并重新载入同一 XP3。录下 AudioWorklet 的左右声道，按四个频率分别比较振幅，允许设备重采样和录音相位带来小于 0.005 的偏差。
4. [WAV 扬声器](../../tests/helpers/wave-speaker-mask.ts)原有十种布局另加四种顶部声道，进入 FFmpeg、普通播放、跨文件光盘和浏览器用例。Windows 原版检查打开结果及频率。另核对[不完整布局、立体声和可视化原始采样](../../tests/conformance/wave-speaker-mask.test.ts)。

## 取回的历史记录

[第 363 批 Tests 447](https://github.com/fenghengzhi/krkr2-web/actions/runs/50912472626) 对应 `59e84212`，本次取回时为等待状态，首次尝试尚无作业。以下统计来自旧提交，早于本批修改。

[第 283 批 Tests 367](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071) 对应 `0fdf7117`，取回时仍排队。新增 [WebKit 普通 8/8 日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17486321432)与[详细记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17486325706)均已核对 GitHub 公布的摘要。构建与运行编号、首次尝试、提交一致，计划和结束的 224 项编号一一对应。219 项通过、5 项失败。

- 四项切换标签页的配乐用例均在编译 Swift 程序时失败。`Reader` 直接捕获了外层的 `address`，尚未进入音频检查。[第 288 批](288-cutscene-clocks-and-font-changes.md)改为从构造函数传入。
- 环绕声用例的 Asyncify 字节码版失败。十次选曲的标记、暂停、恢复、寻址及停止录音均有记录。附件记有 7656 条已交付事件，包含 7406 个标签，页面报告 `Actual worklet event budget exceeded`。保留此次失败。[第 353 批](353-wave-device-frames-and-menu-input.md)已调整暂停和切歌的时机。本批保留页面 4096 条事件上限和标签核对。

| 批次 | 套件 | 已收分组 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: | ---: |
| 283 | 普通浏览器 | 15/20 | 4116 | 129 | 5 |
| 283 | 游戏库 | 3/5 | 456 | 16 | 0 |
| 283 | 离线应用 | 2/3 | 46 | 0 | 0 |
| 333 | 普通浏览器 | 19/20 | 5605 | 44 | 9 |
| 333 | 游戏库 | 4/5 | 636 | 0 | 0 |
| 333 | 离线应用 | 3/3 | 67 | 1 | 0 |

[第 333 批 Tests 417](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689) 对应 `a8c27886`，取回时仍排队。[系统 WKWebView](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070645073) 正在执行，仍缺 [WebKit 普通 1/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070645864) 和 [游戏库 2/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070646065)。先前的工具检查失败、Node 中断和缺报见[上次记录](363-private-video-replay-and-bookmark-regions.md)。
