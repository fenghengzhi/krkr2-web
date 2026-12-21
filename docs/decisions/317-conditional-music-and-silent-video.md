# 第 317 批　读档配乐的连续播放与过场首帧

本批改动待 GitHub 托管验证。下文的录音、画面和通过数均来自更早的提交。

## 从书签恢复配乐

[第 295 批 WebKit 游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17401641683)中，Asyncify 字节码重开后的录音在起音后 1.1 秒的检查窗口失败。左声道 375 Hz 振幅约 0.10010，参考值约 0.12114，差值超过 0.003。核对了四种配置共八段 48 kHz 双声道录音与各自附件中的 SHA-256。

- 出错用例首次和重开的 `music.ksd` 都是相同的 12 字节，存入第 47520 帧。重开后 `duet`、`bridge`、`hall` 分别出现在 48000、80000、96000。首次游玩在暂停期间指定第 95520 帧，后续解码跳过桥段，符合[原来的暂停规则](291-conditional-music-bookmarks.md)。
- 重开的录音共 105601 帧，帧号从零起算。第 13696 帧开始有声，双声道在区间 `[55696, 61696)` 同时为零，共 6000 帧，正好 125 毫秒。其余七段录音从起音后到结束没有双声道同时为零的帧。出错录音的 SHA-256 为 `14eb58d1a8f0a5dd55ea643535953ee47a89f8eeb82c7c4238c5b4afbe7ee95f`。
- 静音前已播出 42000 帧，下一次要从 89520 开始解码。需要的 90112、94208 两页在录音相对第 44032 帧发出请求，页面在第 63488 帧观察到回复。页面收信时刻不能精确代表音频线程收到数据的时刻。结束时读到的播放位置 133808 与少播一个单元相符。连续播出 92288 帧则应越过 139200，回到 100800 再前进 608 帧。

### 实现和检查

[混音器](../../src/engine/media/mixer.ts)在条件硬跳转的 Wave 开始和定位时仍预读两个单元。播放期间从下一次解码的位置按 L2 配置读取，默认八个单元。预读只选择可能用到的物理页，实际解码保留原有的分支选择、表达式执行、标签投递和暂停队列。

[流式缓存](../../src/engine/media/stream-pcm.ts)在滚动预读时最多占用四个读取名额中的三个，留一个给真正的解码和定位。一次最多规划 13 页，在原有 16 页中给较早发出的三次读取留空间。高采样率、复杂跳转和很长的 L2 配置仍受页数及 64 次条件检查限制。平滑跳转和滤镜继续使用原有路径。如果脚本临时改选乐段或读取停顿超过缓存时长，仍可能短暂缺少声音。

1. [混音器对照](../../tests/conformance/conditional-prefetch.test.ts)用 44.1、48、96 kHz 输出，从相同书签暂停启动。模拟源时间 26000 到 60000 帧期间暂存新回复，跨过原先断音的边界。逐块比较两个声道、标志、标签和位置，核对第 31、32、33 页的请求、循环后的游标及释放。另查短缓冲、默认和最大配置，以及预读占用三个名额时的暂停定位。
2. [真实 Ogg 会话](../../tests/integration/vorbis-chain.test.ts)读取 XP3 中三段格式不同的配乐。从原有的 48480 书签重新启动，给解码器 100 毫秒的正常交付机会，然后一次推进 960 毫秒，逐样本核对跨声道转换的声音。随后检查 800 毫秒内的条件回跳及累计标签。
3. [游戏库录音](../../tests/library-browser/vorbis-bookmark.spec.ts)保留两次导出、三个频谱窗口和标签检查。在两段录音起音后另记最长双声道全零区间。该连续音调素材出现 128 帧或更长的同时静音即报错。

## 混合影片的首帧

[第 295 批 WebKit 普通第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17401362523)有两次 Asyncify 字节码的混合模式启动超过 12 秒。失败附件里的日志最后都有就绪消息，三个视频都暂停在 1 秒，未进入后续选轨断言。

- 普通多轨影片的首个解码器到页面时刻 5929 毫秒才收到零秒回调。在此之前注册的刷新等待用了约 3 秒，原始记录没有静音预播采样。最后一路参考影片在 11979 毫秒收到 1 秒回调。
- 带文字轨的分片影片在 3754 至 8533 毫秒之间有 20 次预播观察。媒体时间从约 0.118 秒前进到 4.897 秒，页面可见，两个请求仍未返回，总画面数与丢帧数始终为零。直到 8631 毫秒才收到首次回调，报告画面时间为零，媒体时钟已接近 5 秒。最后一路参考影片在 11908 毫秒收到目标画面。
- 另一项 Asyncify 源码混合像素检查在 `(16,14)` 和 `(40,14)` 都读到预期的品红色。背景 `(100,60)` 应为红色，实测 `[1,0,255,255]`，与解码器中心相同。解码器停在 1.5 秒，记录的提交时间仍为零、计数为 1。附件缺少这次预播的完整时序，不能认定它与上述超时的原因相同。

[影片宿主](../../src/backends/video/browser/host.ts)在覆盖与混合模式的首次打开中也观察私下的静音预播。原有的解码器替换仍要求至少三幅未丢弃画面的计数增量。对于只允许在同一解码器上重新请求画面的路径，[观察器](../../src/backends/video/browser/first-frame-recovery.ts)还接受至少四个不同的递增时刻，跨度至少 750 毫秒，期间总数和丢帧数均为零。暂停、定位、等待、页面隐藏和时钟回退会打断积累。

先给原始请求一次刷新机会，仍无画面且继续满足私下播放条件时，重新注册一次。保持原有期限，必须取得真实画面并恢复片头才能完成打开。[时钟用例](../../tests/conformance/video-first-frame-recovery.test.ts)重放上述前四次观察，检查旧解码器不被撤销、重复时间和中断。[真实影片用例](../../tests/browser/video-host-lifetime.spec.ts)限制质量计数器并暂扣回调，在[覆盖与混合模式](../../tests/helpers/web-video-lifetime.ts)分别核对旧回调失效、移动时的实际呈现、首幅 12288 字节、零秒时钟、音量、地址及资源回收。原有多轨启动、选轨和混合像素断言保持不变。

## 历史验证

接续[第 316 批](316-paused-frame-boundary-and-resume.md)的记录。以下均为第一次尝试。归档按 GitHub 提供的 SHA-256 核对。新增的浏览器事件日志均已核对运行号和构建提交，计划、开始、结束的用例编号一致，无重试。表中普通浏览器按通过、失败、跳过排列，游戏库按通过、失败排列。未收齐的批次只统计已有的完整日志。

| 批次与运行 | 取回时状态 | 普通浏览器 | 游戏库 | 离线应用 |
| --- | --- | --- | --- | --- |
| [276 · Tests 360](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333) `e9dfeac7` | 最终失败 | 20/20 组，5132、169、6 | 5/5 组，679、26 | 68/68 |
| [277 · Tests 361](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284) `7f46492b` | 未结束 | 10/20 组，2971、81、5 | 尚未取得 | 46/46，2/3 组 |
| [295 · Tests 379](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532) `4fbd7c3a` | 最终失败 | 20/20 组，5512、22、10 | 5/5 组，730、2 | 68/68 |
| [296 · Tests 380](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842) `3fdfbbb0` | 未结束 | 14/20 组，4109、14、9 | 4/5 组，617、1 | 68/68 |

第 276 批 80 个作业中 43 个成功、34 个失败、3 个跳过。[汇总](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/job/156529810492)失败。第 277 批已收 Chromium 普通全部和 Firefox 普通第 1、3、5 至 8 组。三份独立兼容清单合计通过 96/96，[直接运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284/artifacts/17407147009)完成 6/6。[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284/artifacts/17406667822)有 7 条错误。

第 295 批 86 个作业中 67 个成功、19 个失败，含[汇总](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156506478401)。本次补齐 WebKit 普通 [7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17401661683) 和 [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17403337758)，游戏库 [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17400879055) 和 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17401918858)。普通第 2 组的旋转字形在字号 24、角度 450、样式 1、带阴影时仍不符，待核对[第 303 批](303-title-shadows-and-fallback-spacing.md)的等尺寸对照。

### 第 296 批的其他结果

- [游戏加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/artifacts/17403873280)的 39 份 TAP 汇总通过 2146/2146。补丁与条件配乐为 62/62，Vorbis 为 15/15，Wave 缓冲为 28/28，JSPI 标签为 10/10。[系统 WKWebView](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/artifacts/17405168712)六份记录各有四次切换、七段观察，无错误，结束时零会话。三份独立兼容清单通过 96/96，[直接运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/artifacts/17403684631)完成 6/6。三种浏览器的配乐读档共 12 种组合均通过当时的断言。这些成功记录没有覆盖本批新增的延迟交付和录音静音检查。
- [工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/artifacts/17404010767)报三条类型推断错误，均在[多层压缩包用例](../../tests/conformance/nested-distribution.test.ts)第 322、323 行。本批按 `ByteSource.read` 的返回类型标注读取结果，保留每段 64 字节比对。
- [Node 一致性](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/artifacts/17403991928)通过 3231 项、失败 2 项、跳过 6 项。Asyncify 与 [JSPI 诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/artifacts/17403259708)中源码和字节码都观察到控制台回调两次，预期一次。待对照[第 304 批](304-console-errors-and-registers.md)。[集成组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/job/156509624107)退出码 143，缺少完整结果。
- [Firefox 游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/artifacts/17406790695)的 JSPI 低内存字节码场景，自动启动的六次查询都有回复。指定可执行文件再启动时已显示第一行对白，提交 `combined-read-7:` 请求入口路径约 5020 毫秒后仍未取得回显。另有 [Firefox 普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/job/156509624550)等待 KAG 菜单图层顺序的回显超时。[WebKit 普通第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/job/156509624561)的两项环绕声检查均报告录音事件超过上限。
- [独立 UDF 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/artifacts/17404201133)中，原始内嵌 VAT 1.50 在 `7.0.0-1020-azure` 只读挂载仍失败，Web 和 `udfinfo` 读取成功。追加外置表的 VAT 1.50、VAT 2.01、策略 4096 的两张光盘及非零起点会话完成各自的读取检查。

取回时第 278 至 283 批、第 297 至[第 316 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50716462492)仍待调度。第 296 批还需补收 WebKit 普通第 1、2、3、4、6、7 组和游戏库第 1 组。第 317 批按应用与兼容性批次提交，后续取回结果。
