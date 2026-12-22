# 第 377 批 触摸捕获、选章链接与过场开头

本批实现与检查待 GitHub 托管验证。以下运行记录均来自更早的提交。

## 拖动过程中触点转交给页面

游戏画布主动捕获手指输入。如果页面上的另一个元素在抬手前接管了触点，之后的移动和抬手会发往新元素。原来画布只在 `pointerup` 和 `pointercancel` 时结束触摸，可能留下一个持续按住的左键，而且下一指无法再成为模拟鼠标的主触点。

- [浏览器输入](../../src/backends/input/browser.ts)保存每个触点最后一次送到游戏的坐标与接触面积。捕获意外丢失时按原编号送出一次 `touchUp`，仍负责模拟鼠标的触点另送一次没有单击的 `up`。其余手指、焦点和键盘保持原状。真实鼠标仍由窗口接收松开事件。
- 已经正常抬起、已经取消、同一编号已重新捕获，以及暂停或切换窗口时主动清理的触点都不再补发。迟到的移动和抬手也不能再改变光标。
- [输入调度检查](../../tests/conformance/browser-input-coordinator.test.ts)覆盖上述顺序和第二指继续移动的情况。[Chromium 触摸检查](../../tests/browser/input.spec.ts)从按钮 A 拖至 B，由画布父元素接管真实触点。抬手前就要在 A 收到触摸与鼠标的松开回调。实际抬手到达父元素后核对次数、位置、无误选，再轻触 B 验证点击与焦点。

## KAG 链接与普通按钮的触发时点

[第 358 批](358-paintbox-release-and-choice-bookmarks.md)把拖出后取消普通单击的预期也用于选章和存档链接。[第 374 批 Chromium 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17504518205)四个组合都已进入第七章，访问次数为 2，调用深度为 1。

[原版模板](../../tests/fixtures/compatibility/kag3_template.zip)的 `system/MessageLayer.tjs` 第 2112 至 2158 行在左键按下时检查两个选择锁、查找链接并调用 `processLink`。第 1977 至 2000 行会执行表达式或跳转，松开时只结束拖动并调用父类。这个文件的 [SHA-256 记录](075-layer-script-cursor.md)为 `322022ef5ed50dd945519c33f16c93fea5d578d30c66252f3695571e5e9b9f36`。

1. [选章游戏](../../tests/browser/kag-macro-directory.spec.ts)分别用正常点击和按住后拖出画布两种方式走完选章、存档、更改、读档、重开和返回。拖出前通过[不抢焦点的控制台读取](../../tests/helpers/kag-game-controls.ts)核对真实左键仍按住、只跳转一次和存档文件是否存在。松开后先查键状态再核对章节、调用栈、书签内容和访问次数。重开前附上原日志并清屏，避免读取上一次的就绪通知。
2. 普通按钮仍须在绘图区内按下和松开才产生单击。[第 374 批 Windows 原版](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17502123978)的 `mouse-click/comparison.json` 记录受控输入已完成，原版退出码 0，鼠标捕获与七组边界操作的 32 行均匹配。
3. [连续启动脚本检查](../../tests/browser/scripts.spec.ts)原先在第二轮遇到两个 `pool:ready`，Chromium 和 Firefox 共四项失败。保留跨轮日志，逐轮核对初始常量、编译后常量和就绪消息的内容、数量与顺序。三轮都要另查章节表和导出的字节码操作数。

## 半速静音回看片头

[第 374 批 Chromium 第 3 组的详细记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17505142171)中，图层和普通叠加模式完成了回看片头，混合模式的 `edit-return-stalled-replay-mixer` 在恢复后超时。`opening-clock-and-submissions` 附件有以下记录。

| 距开始时间 | 事件 |
| ---: | --- |
| 4184 毫秒 | 第 10 次注册在媒体时钟 21.799 毫秒处撤销。 |
| 4186 毫秒 | 第 11 次注册，重新写入 20 毫秒。定位期间暂存了显示时间为 43 毫秒、计数为 10 的画面回调。 |
| 4198 毫秒 | 媒体时钟为 22.553 毫秒。交还回调后立即出现第 12 次注册。 |
| 6186 毫秒 | 媒体时钟为 996.392 毫秒。第 12 次注册没有收到画面。下一幅在 1043 毫秒。 |

第 11 次注册的回调没有被采用。旧记录给出相对耗时与浏览器的绝对呈现时间，不能直接相减来判定回调是否过期。[浏览器记录](../../tests/helpers/web-video-lifetime.ts)现同时记下同一时间基准的 `performance.now()`，以便复核。可以确定的是，从 20 毫秒以半速等到下一幅需要 2046 毫秒，已超过两秒的私有播放限时。

[暂停定位](../../src/backends/video/browser/paused-seek.ts)区分两种情况。

- 计数增加且呈现时间属于本次请求的第一幅画面，可以等同一次音频起点定位完成后再读。仍需真正的画面回调，并等到媒体时钟进入对应区间。
- 计数增加但呈现时间早于本次注册时，只提高后续回调必须超过的计数。如果解码器仍在首幅前的音频区间，且正常播放来不及到达下一幅，允许在原来的限时内进入第二幅再回到音频起点。只允许一次，要求画面仍由播放器遮住、静音、页面可见，且往返位于同一可定位区间。途中收到的画面只用于更新计数。回到开头后仍需新的首幅画面，暂停后恢复原时钟并逐字节比较。

[模拟解码器检查](../../tests/conformance/video-private-opening.test.ts)使用 43、1043、2043 毫秒的显示时间，核对 20、1053、20、543 毫秒的定位顺序与原有超时。另查迟到的通知、重复计数、定位中再次暂停、取消、区间缩短、错帧、读回像素变化及无回调的超时。真实浏览器继续检查定位前画面的保留、声音设置、混合位图、反色光标和 12288 字节的最终画面。

## 历史托管结果

[第 374 批 Tests 458](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727) 对应 `548db087`。取回时 89 个作业中 51 个成功、20 个失败、12 个执行中、6 个排队。以下为普通浏览器，已收 9/20 组。逐组核对制品 SHA-256、日志的运行号、尝试、提交与构建来源。计划与结束的用例编号逐项匹配，未见重复结束和全局错误。

| 引擎及已收组号 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| Chromium [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17504518205)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17504673282)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17503713340) | 1536 | 27 | 6 |
| Firefox [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17504802036)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17503794646)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17503534328)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17504723954)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17504472713) | 1201 | 15 | 1 |
| WebKit [4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17505755926) | 264 | 0 | 0 |
| 已收到的 3050 项 | 3001 | 42 | 7 |

- 演奏会光盘、列车图像、跨窗口车票各 8 项失败，明信片与带起始偏移的分片影片各 4 项失败。这 32 项是[第 376 批](376-fragment-delays-and-chapter-resume.md)修改之前的运行。另有上述 KAG 选章与重复启动各 4 项以及两项影片失败。6 项声音焦点和 1 项文件拖入跳过。
- [Firefox 直接播放原始文件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17505605362)时，`inherited.mp4` 的六个解码器都在首帧前报告错误码 3 和 `FFmpeg audio error`。文件 SHA-256 为 `45e379856342897ee70f5931c720488ece09f72bca7ef785346358c642833d80`。六个实例均已释放，URL 已撤销，未丢失事件，校准保留失败。播放器处理了媒体地址和选轨的 `inherited`、`implicit`、`compact` 另行统计，已收 Chromium 24/24，Firefox 待收。
- [Node 集成覆盖清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17503623908)列出 296 个计划文件，已收 222 个，无重复与额外文件。第 2 组的 74 个文件缺报。离线应用沿用上批记录的 Chromium 和 Firefox 共 48/48，WebKit 和游戏库待收。

[第 375 批 Tests 459](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310) 的 `39debbc9` 和[第 376 批 Tests 460](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781) 的 `e4b6cc68` 取回时都在等待调度，尚无作业。

[第 343 批 Tests 427](https://github.com/fenghengzhi/krkr2-web/actions/runs/50848252960) 和[第 344 批 Tests 428](https://github.com/fenghengzhi/krkr2-web/actions/runs/50852502496) 均最终失败。各有 32 个作业成功、4 个失败、18 个跳过。失败的是类型检查、生产构建、Windows 原版对照作业与汇总。

- 第 343 批 `3e27caea` 的[构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50848252960/artifacts/17504807560)在 `transitions.ts` 第 297、352 行报告 TS2355。[Wine 声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50848252960/artifacts/17503641364)匹配 77/77，退出码 0。
- 第 344 批 `0eef74f5` 的[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50852502496/artifacts/17505670394)与[构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50852502496/artifacts/17505059539)均为同两处 TS2355。[Windows 原版](https://github.com/fenghengzhi/krkr2-web/actions/runs/50852502496/artifacts/17505815586)的 KAG 204/205，返回对象 15/16，转场及脚本接口 251/256，透明转场 102/102。差异在 `return-frame-containers`、`menu-construction`、`movie-action-globals`、两项影片参数和两项触摸参数。声音 62/79，另 17 项无声音设备。
- [第 345 批 Tests 429](https://github.com/fenghengzhi/krkr2-web/actions/runs/50856018959) 对应 `39b706f9`，已收 2 个作业成功、1 个失败、7 个执行中、19 个排队。[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50856018959/artifacts/17505197860)同样报告两处 TS2355。第 374 批已取得生产构建与类型检查成功的独立记录。
