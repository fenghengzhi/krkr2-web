# 第 242 批　光盘上的对白与脚本实数上界

## 同一曲目在两份文件中使用不同扬声器

虚拟光盘从本曲的 `INDEX 01` 播放到下一曲的 `INDEX 01`。下一份文件中间隔内录下的声音也属于这一段。以前读取器会丢掉声道掩码，四声道的中置对白可能被当成左后方的声音。遇到声道数不同且其中一份超过两声道，开曲时就会报错。

[光盘读取器](../../src/formats/audio/cdda-source.ts)现在根据实际有样本的区段选择输出方式。

- 所有区段的声道数和掩码都相同时，保留原有声道和掩码，交给[混音器](../../src/engine/media/mixer.ts)处理。单独播放下一首歌时重新按那一曲的布局选择。
- 布局变化时，播放器分别按各段的扬声器位置合成立体声，脚本读到两个声道。单声道和双声道无标记时保留复制和直接读取路径。采样率不同时仍在各段内部换算到 44100 Hz。先处理采样率，再合成立体声，最后沿连续的播放时间执行 `PRE` 去加重。换声道时不借用邻曲的样本。
- [声道系数](../../src/engine/media/wave-speaker-mask.ts)与 Wave 共用。前置中央信号分给左右两边，后置中央各取一半，已标明的独立低频通道不送入双声道。未标识或不能映射的布局沿用原有规则。每次需要额外混音时最多转换 8192 帧，两份双精度临时缓冲合计上限 128 KiB。

这是浏览器立体声输出的映射。没有测量特定 Windows 驱动器的混音，也没有增加物理四声道 CD 的 `FLAGS 4CH` 解码。相关背景见[第 167 批](167-packaged-game-discs-fonts-and-speakers.md)和[第 231 批](231-split-saves-and-mixed-disc-audio.md)。

### 验收

1. [读取与混音](../../tests/conformance/cdda-speaker-layout.test.ts)对照十种布局，另查同为四声道的两种不同含义、左右单声道、含静音间隔的去加重和重新定位。[逐样本对照](../../tests/probes/cdda-speaker-reference.ts)取同一作业内已记录摘要的 FFmpeg 立体声文件，分别从两份文件选取部分样本，组成十条参考音轨。每条 32000 帧，切换点为第 25600 帧。保留 `wave-speaker-mask-reference/disc-layout.json` 和各条输出。
2. [游戏](../../tests/helpers/cdda-disc.ts)的第一曲是后置中央声道。第二曲从 32 kHz 四声道的中置对白接到 48 kHz 三声道文件的前奏，第三曲在同一文件中另起。[源码和字节码](../../tests/integration/cdda-speaker-layout.test.ts)核对各次定位、循环和换曲后的全部输出样本。[浏览器](../../tests/browser/cdda-speaker-layout.spec.ts)点击 XP3 中的音乐按钮，测量循环前后的立体声，另录两首独立曲目。报告见 `game-cd-speaker-layout.tap`、`disc-center-and-pregap`、`disc-speakers-3` 及 `disc-speakers-1`。
3. 第 231 批的 `mixedCddaGame` 被写进了内嵌 TJS 文本，导致 TypeScript 无法导入，原有游戏脚本也混入了另一种语言的代码。本批把辅助函数移回模块作用域。原有混合采样率、单声道、静音扇区和立体声验收保留。

## 十进制文本接近双精度上限时

第 231、232、233 批 Windows 原版的 396 个样本各有三份存档。九个文件的 SHA-256 均为 `822d1e58c269f26e562fa2c356e2fb0973b110976c6873a1163e355fc41a5795`。在原版中，以下差异已经出现在字面量和字符串转换阶段，读回十六进制存档后没有再改变。

| 输入 | 原版二进制位模式 |
| --- | --- |
| `1.797693134862315708e308` | `7feffffffffffffe` |
| `1.7976931348623157083e308` | `7feffffffffffffe` |
| `1.797693134862315709e308` | `7fefffffffffffff` |
| `1.7976931348623159e308` | `7fefffffffffffff` |
| `1.797693134862316e308` | `7ff0000000000000` |

[实数转换](../../third_party/tjs2/tjsConfig.cpp)仍用 `strtod` 确定有效前缀。对于规范化后十进制指数为 308 的数，[候选算法](../../third_party/tjs2/tjsDecimal.h)保留前 19 位有效数字，不足时补零。若得到的整数为 `m`，数值的大小就是 `m × 10^290`。这个范围内相邻的有限双精度数相差 `2^971`，所以用整数计算 `⌊m × 5^290 / 2^681⌋`，超过可表示的单位数时返回无穷。负数沿用原符号处理。整数、十六进制存档、普通十进制数和字节码常量格式不变。

**适用边界仍待验证。** 上述规则来自最大有限值附近的样本。距离上限较远、同样处在十进制指数 308 的数也会走这条路径，可能与原版不同。没有确认旧运行库的内部算法。

- [存档回归](../../tests/integration/decimal-reals.test.ts)按原版位模式检查原有 21 个样本和 12 个邻近值。原先测试里的 `Number.MAX_VALUE` 作为最近双精度的对照保留，游戏兼容性判据改用已归档的 `7feffffffffffffe`。另用[原版参考文件](../../tests/fixtures/native-reference/decimal-232r2.tsv)核对扩展的 396 个输入、全部位模式以及输入脚本的摘要。历史差异见[第 225 批对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17161635258)。
- [新的 340 个输入](../../tests/helpers/decimal-scale.ts)取自两个最高的二进制指数区间、十进制指数改变处和第二十位数字变化处。使用精确整数生成四分之一间隔与中点。[原版和 Web 报告](../../tests/probes/decimal-sdk.ts)保留 `native.json`、`web.json`、`scale-native.json`、`scale-web.json`，新结果单独写入 `frontier-native.json` 和 `frontier-web.json`。先核对运行、提交、脚本与文件摘要，再比较源码、字节码、重新保存和原版存档导入。原版侧另列出与常规最近双精度数的差异。

## 补收第 230 至 233 批

本次取回 16 份压缩包，SHA-256 均与 GitHub 摘要相符。第 230 至 232 批的最终结论为失败。取回时第 233 批仍在执行，构建与工具检查已经失败，第 234 至 241 批还在排队。没有这些批次的 Web 应用回归通过证据。

| 批次与提交 | 构建、类型检查 | Windows 原版 | Wine |
| --- | --- | --- | --- |
| [230](https://github.com/fenghengzhi/krkr2-web/actions/runs/50134058625) `24e42a3` | [补收构建失败](https://github.com/fenghengzhi/krkr2-web/actions/runs/50134058625/artifacts/17171247436) | [上次取回](241-integer-flags-and-conditional-scripts.md) | 同左 |
| [231](https://github.com/fenghengzhi/krkr2-web/actions/runs/50138995335) `7f436c0` | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50138995335/artifacts/17170648664)和[工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50138995335/artifacts/17171288114)失败 | [KAG、声音与实数](https://github.com/fenghengzhi/krkr2-web/actions/runs/50138995335/artifacts/17169864345) · [配置 7/7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50138995335/artifacts/17172335072) | [声音 72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50138995335/artifacts/17171053466) |
| [232](https://github.com/fenghengzhi/krkr2-web/actions/runs/50143035606) `c2da0d3` | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50143035606/artifacts/17172482303)和[工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50143035606/artifacts/17171094216)失败 | [KAG、声音与实数](https://github.com/fenghengzhi/krkr2-web/actions/runs/50143035606/artifacts/17170564720) · [配置 8/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50143035606/artifacts/17172955653) | [声音 72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50143035606/artifacts/17172706162) |
| [233](https://github.com/fenghengzhi/krkr2-web/actions/runs/50147138661) `791f90a` | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50147138661/artifacts/17173550831)和[工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50147138661/artifacts/17173620329)失败 | [KAG、声音与实数](https://github.com/fenghengzhi/krkr2-web/actions/runs/50147138661/artifacts/17173515312) · [配置 8/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50147138661/artifacts/17172292468) | [声音 72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50147138661/artifacts/17173361558) |

- 四次构建均缺 `videoReportedFrameAt` 的导入，修订见[第 240 批](240-opening-clocks-and-glyph-sampling.md)。第 231 至 233 批工具报告还包含 UDF 读档变量 `prepared` 的推断失败及三处 `mixedCddaGame` 缺少导出。前者在[第 235 批](235-recorded-chapters-and-vc1-timing.md)修订，后者本批修订。
- 第 231 至 233 批的 Windows 原版各 167 条 KAG 剧情记录和四个普通字典观察均齐全。临时对象、局部变量、手动清除局部变量的记录均为 `0|0|1|1`，提前整理为 `0|1|1|1`。四个位置分别为清空前、清空后、再次调用辅助函数后、内存整理后。新增[独立 Web 回归](../../tests/integration/dictionary-release.test.ts)核对这些时点。
- 三批 Windows 声音各有 55 项匹配、17 项无声音驱动。Wine 有独立设备，结果分开记录。第 232 与 233 批的 `launcher-map` 观察均匹配，包含译文、自定义分隔符及可读取的归档内容。三批配置报告均未执行启动脚本模式对照。

本批实现和新增验收仍待 GitHub 托管运行。
