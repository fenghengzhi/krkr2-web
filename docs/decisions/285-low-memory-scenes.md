# 第 285 批　低内存模式下的 KAG 画面与启动

## 第 248 批的游戏库启动

[Firefox 游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17233898108)中的 `combined-launcher` 有八种配置。七项完成了选路、保存、改走另一条路线、刷新、从游戏库重开和读档。每项重开前后比较的是同一份 23602 字节的书签。

JSPI 低内存源码版第一次自动启动失败。13:45:43 已记录 `combined-launcher-ready`、`first.ks` 和 `*choice`。页面显示运行中、23 个图层，已打印第 1 次 `combinedPaths()` 查询。5 秒内没有对应的结果行。没有页面异常记录。该次测试还未点击链接或保存，缺少 Worker 分段计时，无法确定延迟来自哪里。

## 画面合成

[场景合成器](../../src/engine/scene/composer.ts)处理软件绘图设备和需要先合并的图层组。原先逐层填充底色，再把主图覆盖上去。在低内存模式下，即使显示范围与位图完全重合、子图层没有变化，临时副本每次都有新编号，父图层也会重新合成。

- 没有子图像落入视口时，主图与视口原点、大小一致即可在合成期间只读使用。原始位图沿用自己的版本，已经向写入方交付可改视图的位图保留原处理。进入这个分支时释放先前的合成副本。画面转换仍使用独立像素，不会改写游戏遮罩。
- 需要叠加子图时，按实际覆盖范围复制主图。完整覆盖时不再先填充背景。源和目标均为不透明绘制面、子图层不透明度为 255 时，可以复制被父层裁剪后的行，保留包括遮罩在内的四个通道。半透明组仍只在组外应用一次整体透明度。
- 文字周围的大片空白在[原版透明混合行](../../src/engine/graphics/alpha-row.ts)中按原来的像素对判断。两个遮罩都为零时直接向前移动两个像素，保留奇数位置的开头、相邻不透明像素的权重和行尾处理。
- 无法使用 WebGL2 时，[Canvas 2D 输出](../../src/backends/render/software-frame.ts)对不缩放、地址对齐、取样都在图内且整体不透明度为 1 的图层按行读取。遮罩为 255 的普通透明和加法图像直接复制。普通透明图层跳过零遮罩。加法图层的零遮罩仍可带来颜色，只有四个通道全为零才跳过。仍会重画整帧。

## 待托管验证

1. [图层测试](../../tests/conformance/low-memory.test.ts)检查开启缓存的父层、未开启缓存的子层、嵌套裁剪、保留可写视图、视口滚动、转场、透明度和行首尾取整。查看 `game-low-memory-and-dialogue.tap`。[软件输出测试](../../tests/conformance/software-frame.test.ts)在同一图集上对照对齐和非对齐视图的所有像素，覆盖 256 个遮罩值、直通和加法透明度、滚动与缩放，查看 `game-drawing-options.tap`。
2. [游戏库](../../tests/library-browser/combined-launcher.spec.ts)在点击控制台按钮前监听带编号的结果，仍检查结果可见，保持 5 秒查询期限和 150 秒用例期限。`combined-launcher-observations` 分别记录自动选择、指定程序、指定目录、合集、重开五次启动，以及页面收到回复和测试读完回复的耗时。
3. [软件窗口](../../tests/browser/software-renderer.spec.ts)使用相同低内存源码版，在 Worker 无法取得 WebGL2 的条件下，分别测试 Asyncify 与 JSPI。默认配置保持原输入，另在 `Game.cf` 指定 `dbstyle=gdi`。两种配置分别核对绘图设备、640×480 的实际输出、鼠标点击选路、保存进度 7、切到 99 和同一会话内读回 7。记录四次画面摘要、截图和 `software-low-memory-route`。该组没有验证游戏库持久化，需另查第 2 项。以上改动尚无托管结果，实际耗时与首次查询能否恢复仍待核对。

## 第 284 批新报告

[Tests 368](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702) 第一次尝试，提交 `d43866e2bfafa3b4d316f6a38cc82859ad78f2dc`。以下两个 ZIP 均已核对发布的 SHA-256。

- [工具类型检查失败](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/job/155200882525)。[日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17234618067)中 `tsconfig.tools.json` 有 14 条错误，另外两份日志为空。影片定位用例 1 条、片头换配音 7 条、连续 Vorbis 和长音乐各 2 条、Nero 参考读取与跨后端存档各 1 条。本批把定位等待函数的参数限定到实际使用的播放器字段，去掉五个完整播放器的类型断言。模拟页面和区间分别使用 DOM 可见性、时间范围类型。为音频和光盘数据指定数组和缓冲类型，跨后端存档按实际后端名索引。检查配置和断言保持开启。
- [Windows 2022 窗口移动](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17235057057)记录 7 项、有效观察 7 项、失败 0 项，退出码 0。两个左键场景均确认中立位置，只注入一次左键按下，左上角从 (80,80) 移到 (117,103)。其余 5 项未进入移动循环。七个窗口线程和窗口类都完成清理。只覆盖受控 User32 窗口，仍需核对 Windows 2025 与 Web 输入，保留[第 248 批的失败](283-window-drag-release.md)。

## 第 248 批补收结果

[Tests 332](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149) 第一次尝试，提交 `a48631a0db038ca2d74b788bd9ca142fa9c08992`。新取回 10 份事件 ZIP，已核对 SHA-256、运行、提交、尝试、计划、开始与结束编号，均无重试。下表累计包括[前两轮的结果](284-frozen-opening-audio.md)，已收的每个浏览器和套件内没有重复编号。

| 套件 | 本次补收的组 | 累计已收 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium 普通 | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17232744780)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17233822580)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17233068160) | 1644 | 1631 | 9 | 4 |
| Firefox 普通 | [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17233892216)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17233101967)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17233599476) | 1417 | 1344 | 72 | 1 |
| WebKit 普通 | [4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17232869575) | 606 | 604 | 2 | 0 |
| 普通合计 | 14/20 组 | 3667 | 3579 | 83 | 5 |
| 游戏库 | [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17233916514)、[Firefox 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17234706612) | 323 | 322 | 1 | 0 |
| 离线应用 | [WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17235175778) | 68 | 68 | 0 | 0 |

- Chromium 新收的 9 项失败包括原版教程阅读 1 项、KAG 路线标记 4 项、影片恢复 4 项。4 项跳过均为真实标签页的配乐切换。Firefox 第 2 组另有 2 项原版教程阅读失败。
- [Firefox 第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17234001885)的 54 项失败中，大影片 18 项、HTTP 分段读取 2 项、选轨 16 项。14 项大影片和 16 项选轨均报首帧超时，最后一次静音播放的帧计数分别为 114 至 116 和 141 至 144，均未报告丢帧。另 4 项强制 IndexedDB 和 2 项 HTTP 都报打开超时，未记录到媒体事件。对照[大影片暂存](260-large-cutscene-storage-and-selection.md)与[页面刷新恢复](275-cutscene-page-refresh.md)。
- 另外 18 项中，4 项分片影片在零秒已有 0.166666 秒的首幅画面，可定位区间起点为 0.166667 秒。4 项首帧恢复在取消阶段只读到一套音频通路，游戏已打印 `cutscene-recovered:2:pause:10`。[Chromium 第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17232643776)也有 4 项只读到一套通路。另有 Firefox 影片声音开启 1 项、浏览器画面对照 1 项、配乐焦点 8 项。后续按[激活和音量](255-background-music-and-activation.md)、[声音与影片控件](258-sound-and-video-controls.md)、[停止影片](265-backup-restore-and-cutscene-stop.md)和[分片时长](271-fragmented-cutscene-duration.md)复核。

Firefox 游戏库详细报告已核对整包 SHA-256。两份普通浏览器详细报告按范围读取，核对了构建和作业身份、已取成员的 CRC-32。Firefox 第 7 组 `results.json` 解压后 SHA-256 为 `168c7a84e0ad585dc267986fa7a3f55ffd51e7a5482338fcd9c0c076d622d3b4`。Chromium 第 4 组完整归档下载遇到 TLS 连接错误，已取回 `results.log`，SHA-256 为 `2e3d640688fc2c535432c1b1588f4e77fb952f0b9c31cad9a8907e9e9207b6b1`。这两份详细报告均未核对整包。

读取时第 248、284 批尚无整批结论，第 249 至 283 批的 35 次推送仍在等待。本批沿用第 284 批的 `[checkpoint]` 共享队列，一次推送提交应用及兼容性验证。保留历史任务和缺测记录。没有在本地运行测试或探测。
