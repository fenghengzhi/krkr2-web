# 第 381 批　暂停打开影片与片头定位

本批改动待 GitHub 托管验证。下面的时间都来自[第 374 批 Tests 458](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727) 的 [WebKit 第 6 组附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17509718863)。影片尚在准备中，脚本等候 `VideoOverlay.open` 返回。

## 请求 125 毫秒后又回到两秒多

`0ce6f` 的 Asyncify 字节码场景用一段每秒 12 幅画面的双语影片。首次回调仍指向第 0 幅，暂停事件时浏览器已到 2.377987625 秒。随后请求 125 毫秒。第二次定位结束，时钟却是 2.383945125 秒。两次读数都在第 28 幅内。保留到测试退出时，尚未拿到所需的中间画面。[第 378 批](378-preroll-recovery-and-long-wave-queues.md)处理过退回第 0 幅的情况。

[私有定位](../../src/backends/video/browser/clock-seek.ts)在第一次离开暂停位置前，记住该位置所在的画面。仅当播放器在请求完成前回到这个更晚画面的内部，位置没有超出一微秒的后退误差，且起点、目标和返回位置在前后两次索引里都连续可达，才允许据此重试。首尾不明确、重复时间戳、已切换播放器、页面隐藏和已取消时都不能借此重试。原来停留在定位中可重写一次，实际退回后最多再写一次。每次先清理旧注册，再登记新回调。仍要看到更高的提交计数、正确的画面与目标时钟。

- [定位测试](../../tests/conformance/video-private-opening.test.ts)沿用附件中两个时间。另查迟到的旧回调、相同计数、偏离原位置、边界、索引断开、取消和超时。
- [浏览器检查](../../tests/browser/video-host-lifetime.spec.ts)让真实播放器在静音播放时先经过目标画面，把第二次定位转回实际暂停位置。检查后续 125 毫秒请求、中间画面与首帧回调、编号像素、游戏位置为零和退出后的资源。
- [影片宿主](../../src/backends/video/browser/host.ts)在超时取消前保留最后一步、媒体时钟、暂停与定位状态、画面时间及计数。原来的 15 秒准备期限不变。故意扣住中间画面的用例要求超时记录仍能识别这一步。

## 音频比画面早 43 毫秒

[五种暂停打开](../../tests/helpers/web-video-lifetime.ts)都没到达等待的步骤。只有两项旧用例保存了逐次定位与回调记录。`a2d99` 和 `24bc4` 分别于第 907 和 1129 毫秒完成 43 毫秒定位，都保持暂停，音量为零。测试分别到第 1952 和 2177 毫秒才截获第一幅画面的回调，画面时间均为 43 毫秒，播放器已经开始静音试播。两项都没有走到有意阻塞首次倒回的步骤。其他三项的停顿位置仍待确认。

[首帧恢复](../../src/backends/video/browser/first-frame-recovery.ts)为需要保留原解码器的窗口影片和混合模式增加一次暂停请求。文件加载前的注册先等原有的一秒和一次渲染更新。若定位已完成、仍停在首幅画面起点、播放器还在隐藏的准备区域且没有回调，就在同一时钟登记新请求，再等一次渲染更新。每次等待渲染均沿用 350 毫秒的上限。若仍无回调，保留静音预播及回到开头的流程。现有证据无法确定 WebKit 能否在第二次请求时给出暂停画面。

[恢复测试](../../tests/conformance/video-first-frame-recovery.test.ts)分别检查提交、没有提交、挂起、取消、时钟变化和登记异常。浏览器检查在真实回调与暂停定位均已到达时立即放行，以免在轮询间隔内错过状态变化。五项都必须完全没有播放调用。继续检查回到零、再次错帧时拒绝、取消后不重发、完整 12288 字节图像及资源回收。新增记录区分原生时钟、测试控制的时钟、页面状态和回调计数。

[首帧游戏](../../tests/browser/video-first-frame-recovery.spec.ts)的 `0ce6f` 和[影片设置游戏](../../tests/browser/video-graph-controls.spec.ts)的 `00b1c`、`44936` 都在等最终启动标记时超过 12 秒。`00b1c` 的 125 毫秒定位退回了零。`44936` 的清理附件中已经出现就绪标记，无法从该附件确定出现时间。本批逐步记录脚本进入打开、返回、暂停和就绪的时刻。对打开及首轮定位各允许 17 秒观察脚本标记，覆盖播放器自身的超时。其余标记和整项时限保持原值。

## 第 374 批最终结果

提交 `548db087` 有 90 个作业，56 成功、33 失败、1 取消，最终失败。新增归档核对了 GitHub 的 SHA-256。普通浏览器的 20 个分组均已收到，计划、开始和结束标识相符。

| 浏览器 | 通过 | 失败 | 超时 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| Chromium | 2058 | 31 | 0 | 6 |
| Firefox | 2063 | 31 | 0 | 1 |
| WebKit | 2043 | 45 | 4 | 3 |
| 合计 | 6164 | 107 | 4 | 10 |

- [WebKit 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17510008687)通过 258 项。原版 KAG 目录选章四项在等待选择时仍停在第七章书签。另见[第 377 批](377-touch-capture-and-opening-replay.md)。
- [WebKit 第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17509419514)通过 338 项，失败 16 项。除上述八项，明信片和分片影片偏移各四项，参见[第 376 批](376-fragment-delays-and-chapter-resume.md)。
- [游戏库](380-popup-chapter-drag-and-menu-coverage.md)通过 794/795。Chromium 与 Firefox 离线应用共 48/48。[WebKit 离线作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/job/157296881446)取消，没有运行步骤。系统 WKWebView 切页配乐 6/6，独立兼容清单 96/96。Node 集成第 2 组退出码 143，缺少 74 个文件的报告。保留历史失败、缺报和取消记录。

## 第 375 批及在途结果

[Tests 459](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310) 的 `39debbc9` 取回时有 29 个作业成功、1 个失败、4 个运行中。[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17510587847)中应用、引擎、Worker 和工具均通过。生产构建和浏览器测试尚无结果。

[Windows 原版](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17511875533)作业失败。KAG 匹配 245/245，透明转场 102/102，转场和脚本接口 295/297。后者仅两组影片参数有差异。`window-options-raw-screen` 和 `window-options-screen-mode` 均匹配。原版桌面 1024 × 768，候选的 32 位和 16 位两项都使用 16/5 缩放。Windows 声音匹配 66/83，另 17 项未获得声音设备。[Wine 软件音频](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17509884704)主比较 83/83，缓冲分组 7/7。

[菜单与返回对象](../../tests/probes/returned-objects-sdk.ts)匹配 15/20。进程退出码 0，日志到达 `done`，但 `recorded` 为假。`menu-construction` 的前三个错误参数观察到 `EAccessViolation`，第四个得到预期的 `window`。`menu-errors-initial`、`menu-errors-changed`、`menu-ownerless` 和 `menu-route` 均以同一异常退出。本批把后两项正常操作也放在错误构造之前各运行一次，原有序列及失败判定保留。原版与 Web 的源码、字节码都要核对。现有记录无法确定异常与顺序的关系。

[第 376 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781)、[第 377 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494)、[第 378 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108)、[第 379 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046)及[第 380 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50972453241)在本次取回时均待调度。第 380 批 Tests 464 的 `269c7962` 首次尝试尚无作业。未实时监控。

## 较早运行的补充证据

| 批次和提交 | 状态 | 构建与工具 | Windows 原版 KAG 和转场接口 | Wine 主比较和缓冲分组 |
| --- | --- | --- | --- | --- |
| [354](https://github.com/fenghengzhi/krkr2-web/actions/runs/50882182632) `e857b2e5` | 最终失败，30 成功、4 失败、19 跳过 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50882182632/artifacts/17510750618)、[工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50882182632/artifacts/17509448356) | [224/225，264/267](https://github.com/fenghengzhi/krkr2-web/actions/runs/50882182632/artifacts/17510850449) | [79/79，7/7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50882182632/artifacts/17510605534) |
| [355](https://github.com/fenghengzhi/krkr2-web/actions/runs/50884699759) `9bdd00c1` | 最终失败，31 成功、5 失败、18 跳过 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50884699759/artifacts/17510248243)、[工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50884699759/artifacts/17510701845) | [224/225，264/267](https://github.com/fenghengzhi/krkr2-web/actions/runs/50884699759/artifacts/17510921384) | [79/79，6/7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50884699759/artifacts/17510456798) |
| [356](https://github.com/fenghengzhi/krkr2-web/actions/runs/50887683897) `d6d6c0f5` | 32 成功、2 失败、构建运行中 | [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50887683897/artifacts/17510848145) | [224/225，264/267](https://github.com/fenghengzhi/krkr2-web/actions/runs/50887683897/artifacts/17511107550) | [79/79，7/7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50887683897/artifacts/17511595207) |

第 354、355 批构建继续报告 `transitions.ts` 两处 TS2355。三批工具检查另有 `video-fragment-duration.test.ts` 的 TS7022。第 355、356 批原版返回对象各 15/16，透明转场 102/102，声音各 62/79。第 355 批 `crossing-1000` 首次读取的队列长度为 5，期望为 4。暂停后为 12，位置 125 毫秒，标签顺序符合预期。较早记录见[第 380 批](380-popup-chapter-drag-and-menu-coverage.md)。
