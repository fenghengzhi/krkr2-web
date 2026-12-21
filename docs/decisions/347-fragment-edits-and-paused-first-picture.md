# 第 347 批　分片过场的媒体起点和暂停首帧

本批实现与新增用例等待 GitHub 托管机验证。取回时[第 346 批 Tests 430](https://github.com/fenghengzhi/krkr2-web/actions/runs/50858706926) 对应 `ecb51ce9`，仍在排队。

## 从片头偏移恢复整段影片

有些 MP4 在初始电影头中只记录从哪一刻开始展示，实际样本都在随后的分片里。此前读取编辑列表时，零时长会把有完整后续画面的影片裁成空时间轴。切换音轨时也会放弃所有缺失时长的补写。

[W3C 对 ISO BMFF 初始化段的定义](https://www.w3.org/TR/mse-byte-stream-format-isobmff/#initialization-segments)允许一条速率为 1 的编辑记录以零时长覆盖后续媒体。[FFmpeg 的分片写入](https://github.com/FFmpeg/FFmpeg/blob/n7.1/libavformat/movenc.c#L3643-L3732)能用这种方式表示解码所需的片头偏移。这里处理本地有限文件，不提供实时媒体流。

- [时间轴](../../src/formats/video/mp4.ts)从[编辑项](../../src/formats/video/mp4-source.ts)读取非负起点，先按轨道整数刻度扣除偏移，再转换为毫秒。结束位置恰好等于起点的旧画面不进入时间轴。跨越切点的画面从零开始，分片同步画面的解码和显示时间也使用相同原点。按帧定位仍沿用原来的名义帧率。
- [音视频轨道选择](../../src/formats/video/mp4-audio.ts)区分完整媒体时长与剪去片头后的展示时长。`mdhd` 保留编码媒体的末端，`tkhd` 和 `mvhd` 按展示区间向上取整到电影时基，避免丢失最后一帧。原有非零时长、编辑记录、数据位置和样本内容不变。只有所有相关时长原先均为零、分片连续且时间可确定时，才允许回退到原始时长字段。
- [浏览器资源管理](../../src/backends/video/browser/encoded-source.ts)在只有一条视频和至多一条音轨时也处理这类偏移，保留原始轨道启用状态和分组。只需要修复继承地址的影片继续使用原路径。多项编辑中的零时长、变速、停帧或负起点不适用本次推断。

## Firefox 暂停首帧

[第 332 批 Firefox 普通第 6 组完整附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17461414302)中，`video-fragment-duration` 的 Asyncify 源码用例在第二个文件 `interleaved.mp4` 上取得的首帧时间为 `NaN`。其余三种组合通过。这份影片没有新增场景里的偏移编辑。

跟踪文件中 `fragment-cutscene-observations` 的第 5 个视频实例在 13065 ms 注册回调，13101 ms 收到真实首帧。画面时间为 0.166666 秒，计数 1，媒体时钟为零。`loadedmetadata` 发生在 13103 ms，`loadeddata` 在 13104 ms。旧测试监听器到 13103 ms 才注册第二个请求，错过了暂停时唯一的首帧。事件记录未丢失。

[浏览器检查](../../tests/browser/video-fragment-duration.spec.ts)改为从播放器注册请求时就观察真实回调。现在还按当前影片 URL、显示时间和帧计数匹配独立事件记录。仍要求首帧像素、两块标题画面、暂停状态、首帧回调和第一次显式定位均符合预期。

## 待运行的验证

[托管生成脚本](../../scripts/generate-video-track-fixtures.mjs)用 FFmpeg 的 `delay_moov` 和 `use_editlist` 生成带片头偏移的 6 秒影片，包含 H.264 和两条不同频率的 AAC 音轨。保留生成命令和 ffprobe 的逐包时间戳、位置、长度与摘要。

- [容器测试](../../tests/conformance/video-fragment-duration.test.ts)核对 72 张画面、音频编码延迟、两种语言的时长和每个数据包。分别检查完整文件和仅提供元数据的 Blob 路径，恢复时长后要求原始字节一致。另行构造 32 位和 64 位编辑记录，覆盖恰好切到帧边界、从帧内开始、仅音频存在偏移、无效起点和非正常速率。
- 浏览器从 XP3 内打开新片段，使用真实鼠标点击切换语言，核对 440 Hz、880 Hz、暂停与播放状态和两块图层的整幅像素。在 5850 ms 保存当前配音和帧号，刷新后重开同一份资源，读回第 70 帧和片尾图像。未裁去片头的普通与交错分片继续单独执行。

## 第 332 批增量

[Tests 416](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273) 对应 `47df7083`。本次取回时 89 个作业中 52 个成功、21 个失败、1 个取消、15 个没有结论。新取得 10 份浏览器日志，下载摘要、运行与构建身份、计划及开始和结束标识都已核对，没有重试。

| 分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [Chromium 普通 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17461623523) | 494 | 4 | 0 |
| [Chromium 普通 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17462401135) | 479 | 4 | 6 |
| [Firefox 普通 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17463445389) | 250 | 4 | 1 |
| [Firefox 普通 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17462807150) | 242 | 0 | 0 |
| [Firefox 普通 5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17462795085) | 245 | 0 | 0 |
| [Firefox 普通 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17462523275) | 245 | 1 | 0 |
| [Firefox 普通 7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17460214875) | 238 | 9 | 0 |
| [Firefox 普通 8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17463080337) | 236 | 6 | 0 |
| [WebKit 普通 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17461528998) | 249 | 5 | 1 |
| [WebKit 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17461542688) | 22 | 0 | 0 |

合并[上次记录](346-open-cdr-anchors-and-padded-recordings.md)后，普通浏览器已收 10/20 组，3210 项中 3169 项通过、33 项失败、8 项跳过。离线应用已收齐，68/68。游戏库尚无可取回的分组日志。[WebKit 独立兼容作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/job/156952104222)没有分配到托管机，不能视为通过。

按浏览器、套件、路径和完整用例名对照[第 331 批](345-indexed-chapter-preload-and-paused-audio.md)，32 项同名失败涉及光标合成 12、KAG 控制台 8、背景音量 6、条件音乐 4、影片时钟校准和文字装饰各 1 项。另 1 项为上面的分片影片，在第 331 批通过。

[Node 集成覆盖清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17461376839)计划 285 个文件，取回 213 个。上次按第 2 至 4 组各 71 个文件估计了第 1 组的数量。实际缺 72 个文件。保留第 1 组的退出码 143，仍无逐项结论。

## 第 282 批增量

[Tests 366](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957) 对应 `81de5bad`。取回时 33 个作业成功、3 个失败、3 个跳过，42 个尚无结论。[应用构建成功](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/job/156972373636)。[工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17460314914)报告 7 项类型错误，分布于视频时钟、Vorbis 链、长 Vorbis、Nero 对照和分支存档脚本。

[Windows 原版附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17462097043)中，整数位移的直接与恢复脚本均有差异，KAG 190 项中有 9 项跟踪差异，音频 72 项中有 17 项发生 DirectSound 初始化错误。过渡和图层 191 项中两项树输出与一项过时调用日志不匹配。

窗口移动 [Windows 2022](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17463045979) 取得 7 项观察，[Windows 2025](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17459824558) 的 7 项中 `caption-left-up` 失败。已经发出一次左键按下，但未观察到受控左键状态，未调用移动命令。窗口清理和所属线程退出都已确认，不能用该项推断移动结果。
