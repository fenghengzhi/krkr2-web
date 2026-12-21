# 第 350 批　让已提交的影片首帧在静音试播前送达

本批实现和回归用例待 GitHub 托管验证。取回时，[第 349 批 Tests 433](https://github.com/fenghengzhi/krkr2-web/actions/runs/50869161945) 对应 `bc190d9b`，仍在排队。

## 启动时的两次定位

[第 332 批 WebKit 普通第 6 组附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17465473011)中，Asyncify 源码的双声道音量用例在等脚本就绪时超时。`video-control-handoff` 记录了以下顺序，时间取自同一页面。

| 页面时间（毫秒） | 事件 |
| ---: | --- |
| 1566 | 播放器注册首次画面回调 |
| 3331 | 收到 `loadeddata`，就绪状态为 4，位置为零 |
| 3436 | 浏览器记录首帧的 `presentationTime`，画面时间为零 |
| 4339 | 静音试播进入 `playing` |
| 4621 | 首次回调送达，比提交晚 1185 毫秒，画面和播放时钟均为零 |
| 4654 | 收到暂停事件，位置仍为零 |
| 4659 至 4780 | 定位到 125 毫秒，收到时间约 83.33 毫秒的第二幅画面 |
| 4782 至 10139 | 定位回零，9495 毫秒收到 `seeked`，随后收到首幅画面，提交计数为 3 |
| 10189 | 影片公开播放 |

最后的日志中可以看到 `window-attention-ready-57`。旧记录无法确定它何时变为可见。`video-stereo-attenuation` 的读数为空，音频连接创建和释放各一次，无法据此判断增益是否正确。同一提交的另 11 个浏览器、运行时和脚本格式组合通过了这一用例。

暂停到回调完成的往返耗时约 5.5 秒。此前[另一次零时钟观察](../../tests/conformance/video-first-frame-recovery.test.ts)中，浏览器在没有再次定位的情况下把暂停时的零改报为 1 秒。因此，保留已经试播后对可疑零时钟的重新取帧。当前记录没有表明两次定位是启动超时的唯一原因。

## 播放器与验证范围

- [首帧恢复](../../src/backends/video/browser/first-frame-recovery.ts)在原来的一秒检查满足条件后，先保持暂停状态以及原有的画面回调。[下一次页面绘制](../../src/backends/video/browser/presentation-refresh.ts)结束后再用一个任务复查，给同一次绘制中较晚送达的首帧留出机会。页面未刷新时由 350 毫秒定时器触发复查。两条路径均沿用原来的 15 秒准备期限。
- 如果此时已有首帧，撤销等待，不移动解码器、不试播也不定位。尚无首帧时，重新核对解码器归属、页面可见性、暂停状态、数据和画面计数。暂停会撤销待处理的绘制和定时器。只有恢复后仍符合条件的解码器才可继续。绘制和定时器本身都不能让影片打开成功。
- [受控时序检查](../../tests/conformance/video-first-frame-recovery.test.ts)覆盖画面回调在页面绘制前后到达、页面错过或拒绝刷新、暂停后旧回调到达、播放条件变化以及非零片头。由现有 `game-lettering-and-openings.tap` 和主套件收集。
- [浏览器检查](../../tests/browser/video-host-lifetime.spec.ts)在覆盖层、图层和混合器模式下使用带编号的双语 MP4。[用例](../../tests/helpers/web-video-lifetime.ts)控制试播检查、回退定时器、暂停画面计数和回调交付顺序，保留真实解码、时间戳、时钟和像素。要求零次播放和定位、完整 12288 字节一致、音量及声道平衡正确、旧定时器无法重新启动解码器。换轨取消用例等候新解码器真正交出画面后，才拦截提交任务。
- [双声道音量](../../tests/browser/video-audio-controls.spec.ts)与[视频换轨](../../tests/browser/video-stream-selection.spec.ts)共用[就绪时间记录](../../tests/helpers/web-window-attention.ts)。保留原来的 12 秒可见性断言和逐声道实测，同时记录页面刷新、文件选择、就绪标记出现和当时的可见性。

## 第 332 批新增报告

[Tests 416](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273) 对应 `47df7083`。89 个作业中 61 个成功、22 个失败、3 个取消、3 个尚无结论。本次两批新增浏览器日志均已核对制品摘要、提交、构建来源、运行与尝试编号，计划、开始和结束的用例编号一致，没有重试。

| 分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [WebKit 普通 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17466733969) | 243 | 0 | 0 |
| [WebKit 普通 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17466446722) | 245 | 1 | 0 |

合并[此前报告](349-layer-recovery-after-mask-errors.md)，普通浏览器收到 17/20 组，5155 项中 5113 项通过、34 项失败、8 项跳过。Chromium 和 Firefox 各 1963 项，文件、行号和完整标题一致。已收的 1229 项 WebKit 均在同一清单内，另缺 734 项。[普通第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/job/156952104561)和[第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/job/156952104657)的作业注解均表明多次请求未取得托管机，最终取消。第 8 组仍在排队。

游戏库收到 3/5 组，通过 506/506，两个 WebKit 分组尚无结论。离线应用通过 68/68。工具类型检查、独立兼容和 Node 集成的历史失败与缺项保留。

## 第 282 批新增报告

[Tests 366](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957) 对应 `81de5bad`。81 个作业中 39 个成功、24 个失败、2 个取消、3 个跳过、13 个尚无结论。

| 分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [Chromium 普通 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17464324758) | 432 | 17 | 0 |
| [Chromium 普通 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17467500865) | 466 | 26 | 0 |
| [Firefox 普通 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17466212325) | 235 | 0 | 1 |
| [Firefox 普通 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17466940414) | 236 | 4 | 0 |
| [Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17463959759) | 228 | 8 | 0 |
| [Firefox 游戏库 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17467490374) | 114 | 8 | 0 |
| [Firefox 游戏库 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17467076002) | 114 | 0 | 0 |

普通浏览器累计 10/20 组，3123 项中 3045 项通过、73 项失败、5 项跳过。游戏库累计 3/5 组，456 项通过、16 项失败。离线应用仍为 2/3 组，通过 46/46。[独立 WebKit 兼容清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17465338789)通过 32/32，三个浏览器合计 96/96。[同一作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/job/156974625674)中应用和工具类型检查失败。Node conformance 中断的记录保留。

按浏览器、套件、文件与完整用例名对照，89 项失败中有 84 项在第 332 批通过，包括全部 16 项游戏库用例，涉及 ZIP 自选入口、追加 CloneCD 章节和 Nero 音乐盘后续游戏区段。重复失败的五项都在 Firefox，四项涉及切换标签页后的配乐，另一项是 `inherited` 影片时钟校准。两批结论分别保留。
