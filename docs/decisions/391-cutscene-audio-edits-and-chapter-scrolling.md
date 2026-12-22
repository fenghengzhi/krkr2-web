# 第 391 批　过场配音的编辑时间和长菜单拖选

本批代码、测试和浏览器修复效果待 GitHub 托管验证。以下运行数字仅属于注明的历史提交。

## 换配音后，片尾书签是否仍可到达

[第 388 批 Chromium 第 3 组跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17526620982)中，四种后端和脚本组合在两份 XP3 过场上都失败了。第一轮打开时，视频的两个重排帧都多算了一次。[第 388 批](388-streamed-wave-bookmarks-and-cutscene-duration.md)还原初始化头之后出现了新的差异。

| 过场 | 预期片长 | 首次加载 | 还原后的第一条配音 | 切换后的第二条配音 |
| --- | ---: | ---: | ---: | ---: |
| `fragment-open-edit` | 6 秒 | 6.166667 秒 | 6.021333 秒 | 时长断言失败，未进入切换 |
| `fragment-delayed-edit` | 6.5 秒 | 6.666667 秒 | 6.5 秒 | 6.022 秒 |

第二份过场中，旧影片暂停于 2.5 秒。候选解码器在 0.478 秒开始，首幅画面的时间戳为 0.5 秒，可定位上限只有 6.022 秒。这个上限加上首个时刻等于 6.5 秒。原来的等待条件无法满足，按钮步骤失败，后续 6.35 秒的片尾读档没有执行。

[FFmpeg 7.1 的分片读取逻辑](https://github.com/FFmpeg/FFmpeg/blob/n7.1/libavformat/mov.c#L5498-L5507)在包结束时间上加回轨道时间偏移。[合并流时间的实现](https://github.com/FFmpeg/FFmpeg/blob/master/libavformat/demux.c#L1825-L1891)会比较单轨长度与末端减去起点的跨度。[Chromium 的 FFmpeg 解复用器](https://github.com/chromium/chromium/blob/main/media/filters/ffmpeg_demuxer.cc#L1513-L1543)还会比较流和容器的长度。这些实现有助于解释读数，未确认托管 Chromium 使用哪个 FFmpeg 修订。

- [选轨器](../../src/formats/video/mp4-audio.ts)只在分片连续、原时长字段全零、只保留一条画面和一条配音、编辑只移除视频重排延迟且画面到达全片末端时提供额外的音轨信息。压缩包内容、媒体数据、编辑表和包时间戳均保留。
- 对第一份过场，音轨编码了 289024 个 48 kHz 采样，编辑起点正好跳过首包的 1024 个采样。若浏览器时长在一微秒内等于未裁切的音轨长度，[视频宿主](../../src/backends/video/browser/host.ts)按编辑后的总时长计算脚本帧数、时间和定位范围。到达末尾时，时钟和换轨目标不会进入被裁掉的部分。真正延长了影片的声音仍计入总时长。浏览器原始读数和结束事件由解码器提供，未改写媒体元素的属性。
- 对第二份过场，两条轨道都延后开始，声音先到，最后一个声音包与画面落在同一电影时基刻度。只有还原原始头后，新解码器的起始时间及短缺时间均与声音的空白编辑相符，才再试一次。[解码器资源管理](../../src/backends/video/browser/encoded-source.ts)在私有 Blob 中仅替换所选声音的零 `mdhd` 时长，按该轨时基写入可精确表示的电影末端，本例为 312000。重试仍受原开片期限与字节预算限制。替换前保留旧选轨，替换后注销旧 URL，清除旧首帧计数，重新等真实画面。浏览器若仍未提供完整范围，打开或切换仍会失败。
- [容器检查](../../tests/conformance/video-fragment-duration.test.ts)比对整份文件、两条配音、内存和 Blob、超出预算后重试、重复修正、首包差一个采样和较长音轨。[浏览器游戏](../../tests/browser/video-fragment-duration.spec.ts)单独核对原始读数与脚本时长。只有第一份的原始读数可以恰好等于完整编码音轨，脚本的两份时长固定检查 6000 和 6500 毫秒。换轨后检查可定位末端、存活的解码器和声音图、440 与 880 Hz、两个画面以及重开后读回的蓝色片尾。

[同批 Firefox 第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17526153517)在启动时读到 1.344 和 1.834666 秒，脚本报错。该提交尚无[第 389 批的分片时长头](389-retained-chapter-panels-and-fragment-headers.md)和[第 390 批的整段重复计时处理](390-passthrough-layers-midi-controls-and-movie-clocks.md)。本批没有将这些短读数当成延迟配音。

## 按住章节按钮后滚动列表

[Firefox 第 4 组跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17526337760)记录了在 `(64,166.5)` 按下、移至 `(57,470)` 和松开。弹窗底部在 480，按下时第一章曾高亮，移动后没有高亮，也未观察到向下滚动。现有跟踪未记录浏览器实际发出的每个指针事件，无法确认是在何处中断。

[弹出菜单](../../src/app/game-popup.ts)在捕获阶段接收鼠标的 `pointermove`，按相同的 CSS 像素去重，保留 `mousemove` 与松手时的真实命中检查。列表滚动导致原按钮离开指针时撤销高亮。若滚轮把该按钮移走再移回，玩家仍未移动鼠标，则拦下这次松手连带产生的原生点击。下一次重新按下和键盘操作不受影响。

[长菜单用例](../../tests/browser/menu-modal-host.spec.ts)在 32 章之间检查向下、向上和重新拖选，增加滚轮来回后再单击第二章的检查。若边缘滚动失败，会附上可信事件、按键、命中元素、滚动位置与边界。

[Chromium 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17527441483)的两次触摸捕获移交均没有记录到预期的画布移动。页面根节点滚动位置由 27 变到 3167，期间在控制台读了脚本状态。[触摸检查](../../tests/browser/input.spec.ts)在控制台操作之后重新把画布移进视口，重新测量按下、移动和松开坐标。仍要求画布失去真实捕获、宿主收到松开、原图层提前收到一次释放且没有点击，下一次触摸仍能选择第二个控件。

## 长循环的采集上限

[Chromium 第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17526702715)与 [Firefox 第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17526153213)各有四次 `long L2` 在启动声音采集时超时。`1500` 毫秒预取要求录制 3.25 秒，观察用 Worklet 超过 3 秒会在发出确认前抛错，页面仍在等回复。

[页面、Worklet](../../tests/helpers/phase-capture-page.ts)与[驱动解包](../../tests/helpers/phase-pcm.ts)共用 4 秒上限。越界在发送前拒绝，保留 Worklet 的独立保护。没有延长等待时间，也没有缩短[长循环](../../tests/browser/wave-smooth.spec.ts)或减少逐采样比较。[传输测试](../../tests/conformance/phase-event-blocks.test.ts)核对 3.25 秒、4 秒、越界一帧和无效时长。生产混音器没有改动。

## 本次取回的托管证据

两次均为首次尝试，按各自的提交和构建核对分组计划、结束事件及唯一用例数。累计制品数仅包含已核对 GitHub 发布的 SHA-256 的归档。下表为此次取回时的快照，未取得的分组不计入分母中的用例数。

### 第 388 批

[Tests 472](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374) 对应 `b319aa20`。54 个作业成功、20 个失败、7 个执行中、8 个排队。本次补收 12 份分组日志、4 份浏览器详细跟踪和 3 份专项制品，连同[上次记录](390-passthrough-layers-midi-controls-and-movie-clocks.md)共 38 份。

| 范围 | 已收分组 | 通过 | 失败 | 跳过 | 已收用例 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2140 | 14 | 6 | 2160 |
| Firefox 普通 | 6/8 | 1607 | 14 | 1 | 1622 |
| WebKit 普通 | 0/8 | — | — | — | — |
| 普通合计 | 10/20 | 3747 | 28 | 7 | 3782 |
| 游戏库 | 1/5 | 265 | 0 | 0 | 265 |
| 离线应用 | 2/3 | 48 | 0 | 0 | 48 |

- Firefox 普通缺第 2、3 组。[第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17526946129)直接打开 `inherited.mp4` 时六个解码器均未给出首帧，这一项独立观察失败。[第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17527890161)中由播放器处理继承地址的多配音和单配音用例通过 8/8。两项分开记录。另有 Chromium 的六项焦点测试与 Firefox 的一项拖入测试跳过。
- 新收 [Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17526514294)、[离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17524339263)与 [WebKit 独立兼容清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17525734367)。清单累计 96/96，所在作业仍因工具类型检查失败。[系统 WKWebView 声音分页](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17525938343)六种后端与脚本组合各有七次观察，报告均无错误、丢失事件和残留会话。
- [Node 集成覆盖报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17525548758)收录 222/296 个文件，没有重复或额外文件。缺少第 2 组共 74 个文件的报告，作业失败。

### 第 376 批

[Tests 460](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781) 对应 `e4b6cc68`。67 个作业成功、20 个失败、1 个取消、1 个仍在运行。累计 56 份归档。

- [WebKit 普通第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17527466122)新增 163 项通过和 8 项失败，分别涉及影片周期事件、准备、视频流切换及普通播放。普通浏览器已收 18/20 组，5685 项通过、84 项失败、4 项超时、9 项跳过，共 5782 项。
- [WebKit 普通第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/job/157430507415)的作业注释说明多次尝试后仍未取得 GitHub 托管机，作业取消。第 3 组取回时尚在运行。
- 补收 [WebKit 游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17526895246)的 134 项通过。游戏库五组已收齐，通过 795/795。离线应用保持 71/71。

分支快照中，[第 377 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494)至[第 387 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50999503641)、[第 389 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653)和[第 390 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752)仍在等待。后续按批取回。
