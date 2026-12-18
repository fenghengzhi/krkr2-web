# 第 291 批　条件配乐的跳转与读档

本批改动待 GitHub 托管验证。以下历史结果对应各自的提交。

## 暂停期间跳转

[第 249 批原版播放器记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17243197172)里，8 kHz 的条件配乐先暂停并开始播放，然后定位到第 1200 帧。定位前、定位后和刚恢复时，脚本读到的播放位置都是 0。收到的第一个标签为 `middle`，随后读到 400。72 项普通对照匹配，包含 4 项条件配乐对照。另测三组设备缓冲，250、375、1000 毫秒分别观察到 2、3、4 次预先解码，随后听到的标签分别为 `dusk,moon`、`dawn,moon` 和 `dawn,sun`。这些观察没有录制原版设备输出，也不能确定任意时刻原版解码线程已经填满多少缓冲。

[第 249 批加载和播放报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17244236239)中，`game-patches-and-conditional-music.tap` 通过 52/52，包含暂停定位后保留旧声音和标签的检查。`game-vorbis-speakers.tap` 通过 11/13，跨格式 Ogg 的源码和字节码会话都失败。旧报告只留下 `Chained Ogg playback or cleanup failed`，无法确定首先失败的断言。对照当时的代码，发现两处可独立检查的问题。

- 旧用例在播放到第 48480 帧后暂停，再指定第 95520 帧，随即要求存档中的位置为 95520。这个预期与条件配乐已实现的暂停规则冲突。现在分别检查两种操作顺序。先定位再暂停应存入 95520，先暂停再定位应存入 48480。两次都检查实际二进制存档和重开后的左右声道。
- 原有[混音器](../../src/engine/media/mixer.ts)沿正在播放的位置预读三页。条件配乐启动时可能已有四个单元在队列中，暂停定位还会让后续解码转到另一处。在测试曲中，从 47520 开始的四个单元共 24000 帧。播出 960 帧后还剩 23040 帧。新位置 95520 所在的 4096 帧页面结束于 98304，下一个 6000 帧单元还需要下一页。只取定位点和旧乐段附近的页，恢复时可能来不及取到这部分声音。

## 预读与实际解码

[流式缓存](../../src/engine/media/stream-pcm.ts)从下一次解码的位置预读两个单元。使用当时的标志和循环开关预估硬跳转，与[实际解码](../../src/engine/media/filtered-wave-source.ts)和插值共用[条件判断](../../src/formats/audio/sli.ts)。预读不执行表达式、不发送标签、不移动播放位置。真正解码时再决定走哪个分支。已开始等待数据的解码单元仍保留原选择。

每次预读最多检查 64 个候选条件，复用每声部 16 页缓存和 4 个在途请求。若只有预读需要的页失败，抑制该页的重复预读。最多保留 16 个失败页号。真正需要该页时发起正常读取。解码或定位已在等待的请求直接按正常读取处理，出错仍报告给游戏。清理缓冲会撤销旧记录。密集跳转、播放前最后一刻改选和长时间缺少解码回复仍可能造成停顿。平滑过渡和音频滤镜沿用原有路径。

## 本批验收

1. [混音器](../../tests/conformance/conditional-prefetch.test.ts)在 44.1、48 和 96 kHz 输出下分别检查 2、3、4 个启动单元。扣住跨越分支点时的回复，逐块比较流式与常驻音频的两个声道、位置、标志和事件。覆盖临时改选、被放弃分支的读取错误、等待中的预读转为必需读取、重复回复、缓冲释放、384 kHz 和密集链接。查看 `game-patches-and-conditional-music.tap`。
2. [游戏会话](../../tests/integration/vorbis-chain.test.ts)在 Asyncify 和 JSPI 下执行源码和字节码。暂停跳转时一次推进 500 毫秒，检查旧乐段末尾 23040 帧和新乐段开头 960 帧。重开后读取存档，再检查两次格式切换、回跳、停止后重播和清理。查看 `game-vorbis-speakers.tap`、`game-wave-labels-jspi.tap`，按阶段记录已比对帧数、脚本日志和缓存，单个失败保留原始错误。
3. [游戏库](../../tests/library-browser/vorbis-bookmark.spec.ts)从第 47520 帧暂停启动，指定下一段 95520 后保存。首次点击后应听到 `duet,hall`。刷新并重开，存档仅恢复第 47520 帧，应听到 `duet,bridge,hall`。检查两次导出的 `music.ksd`、播放前的静音、两次 2.2 秒录音的三个频谱窗口及标签位置。中间窗口从起音后 0.65 秒开始，首次应为五声道混音，重开后仍是双声道段。保存 `music-bookmark` 和两组 WAV、JSON。

## 第 249 批已取回的结果

[Tests 333](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127) 第一次运行对应 `acae5e66812e69ddb3c432dc542851af43ff9cbf`。取回时已有分组报告，整批尚无最终结论。[构建日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17244280676)记录应用、Worker 和引擎的类型检查，以及 85 项资源的构建结果。[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17242472444)失败，`tests/conformance/vorbis-chain.test.ts` 第 72、73 行报 TS7022。[第 285 批](285-low-memory-scenes.md)已为这两处加上显式类型，需另查新构建。[直接运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17245020566)在三个浏览器和两种后端共 6 项通过。

[独立参考](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17243297265)中的 `chain.ogg` 为 45467 字节，SHA-256 为 `48be3072103f2351a6a8ee1871ccea82a54251bbef0e52e9c434d6ff4c9f50c6`，与归档成员一致。折算为 48 kHz 共 192000 帧。以下是游戏专项报告 `chain-comparison.json` 中记录的解码误差。

| 原始片段 | 起点 | 比对帧数 | 最大绝对误差 | 均方根误差 |
| --- | ---: | ---: | ---: | ---: |
| 32 kHz 单声道 | 2400 | 43200 | 2.81632 × 10⁻⁶ | 1.60008 × 10⁻⁶ |
| 44.1 kHz 双声道 | 50400 | 43200 | 8.10623 × 10⁻⁶ | 2.96501 × 10⁻⁶ |
| 48 kHz 五声道 | 96000 | 96000 | 8.19564 × 10⁻⁸ | 1.89017 × 10⁻⁸ |

加载和播放共 30 份 TAP，1612 项通过、6 项失败，无取消、跳过或待办。除前述两项 Ogg 会话外，四项 KAG 失败都出现 `Expected flag tag choose`。[原版与 Web 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17244343672)中原版 KAG 匹配 168/170，Web 匹配 338/346。原版两条路线未生成书签，Web 两种模式各有两项路线失败和两项导入失败。独立的 Chromium 书签检查通过 4/4。另有返回对象 10/10、整数 10/18、十进制实数 18/18、缩放 8/8、边界 2/8 匹配。参见后续[路线和移位修订](250-route-shifts-and-saves.md)、[实数边界修订](253-loop-prefetch-and-decimal-boundaries.md)及[跨章返回](286-kag-bookmark-returns.md)。

[原版配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17243971067)匹配 12/12，未执行启动脚本模式。[原版读回 Web 存档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17242384529)的源码和字节码记录与预期相同。

| 普通浏览器已收组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| Chromium [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17245008188)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17245800843)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17246140778) | 1179 | 2 | 4 |
| Firefox [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17247160046)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17245990152)、[6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17245423594)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17244184614) | 761 | 16 | 1 |
| WebKit [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17245448573) | 206 | 1 | 1 |
| 共 8/20 组 | 2146 | 19 | 6 |

离线应用 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17243899602) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17244820176) 各通过 23/23。尚缺 WebKit 离线应用、12 个普通浏览器分组和全部游戏库分组。下表为四个有失败的分组，列出详细归档中 `results.log` 的成员 SHA-256。

| 日志 | 观察 | SHA-256 |
| --- | --- | --- |
| [Chromium 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17245955479) | JSPI 读到 `persistent-count=2` 后没有导入确认，后续[第 265 批](265-backup-restore-and-cutscene-stop.md)改用实际文件选择器 | `eeebaf689ebb27713794ee4d474adfdac849dedcb13d7eb748583add137cbb4f` |
| [Chromium 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17246455368) | 过场恢复只观察到一套音频连接，预期两套。另有 4 项 Ogg 按钮试听通过，未覆盖存读档 | `44cb6a737915ded53833605c1970b0fa9d04711c98186f77208ce307db62b067` |
| [Firefox 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17244898210) | 暂停换轨 8 项未见 `handoff-1:0,pause`，另 8 项换配音未见预期脚本结果 | `72429d2adcd7e403a15ba6d69c1c35a7e40c77a63176f0d6f265a0e606ffcb16` |
| [WebKit 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17247165609) | 旋转字形装饰像素不符，字号 24、角度 450、样式 1、无阴影 | `8c89322e18790accba2cd1730dc955fc9380f7fbd914b6453acabf286e3394b1` |

本次核对 19 份完整 ZIP 的发布 SHA-256。10 份浏览器事件包的计划、开始和结束用例标识相同，无重复或重试。四份详细归档仅按范围取回作业、构建、事件和日志成员，核对各自 CRC、运行、提交、尝试和构建信息，事件与完整事件包逐字节一致。未核对这四份详细归档的整包摘要。

[第 284 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702)第一次运行取回时仍在执行，未见额外报告，保留[上次统计](290-reloading-disc-chapters.md)。第 250 至 283、285 至 290 批仍待取回。未实时跟踪新的运行。
