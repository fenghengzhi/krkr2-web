# 第 384 批　选章菜单的键盘操作与返回标题确认

本批改动和新增用例待 GitHub 托管验证。

## 快捷键要交给哪个窗口

原来每个窗口都在浏览器窗口上监听按键。两个窗口都定义 Shift+F6 时，如果窗口 A 保持激活而窗口 B 的菜单弹出，先注册的 A 可能抢先处理 B 的快捷键。另一个问题出现在同页嵌入两个播放器时。它们都可能创建第 1 个窗口并同时弹出第 1 个菜单。挂到网页上的弹窗只有两个数字，两个播放器都会把它当成自己的菜单。

- [弹窗与画布的关联](../../src/player/menu-popup.ts)记录当前菜单实际来自哪一张画布。[播放器](../../src/player/create-player.ts)用自己的活动窗口检查画布，避免把其他游戏的菜单当成临时焦点或指针目标。关闭时浏览器仍可能把刚移走的弹窗列为鼠标进入画布前的位置，仅在处理这种位置关系时允许识别已移除的元素。重新插入网页的旧菜单不能再取得控制权。
- [网页菜单](../../src/app/game-menus.ts)先检查按键来自哪个弹窗或游戏。游戏之间的菜单叠放保留下层当前选项，同一个游戏内的窗口交接仍沿用最初的焦点。焦点在控制台时，Escape 按网页实际叠放顺序关闭最上方弹窗，保留控制台焦点。按住产生的重复 Escape 不继续关闭下层。
- [跨窗口用例](../../tests/browser/multiwindow-menus.spec.ts)在 A 打开 B 的菜单后按两边都注册过的快捷键，核对 A、B 的点击次数和焦点。[双播放器用例](../../tests/browser/menu-players.spec.ts)用两个独立的 Session Worker 分别运行源码与字节码。检查窗口号和请求号相同、同名快捷键只触发当前菜单、回到原选项、重复 Escape、实际命令的标题、脚本返回值、两个独立存档与停止清理。

## 返回标题前的确认

[第 375 批 Chromium 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17515215244)在 Asyncify 源码模式下重开 KAG 游戏并读档，Shift+Escape 打开确认框后，测试对画布调用 `press('Escape')`，12 秒内仍看到一个 Confirm 窗口。[该用例的浏览器跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17514007926)里，`call@55636` 在第 4 号确认框的画布上按 Escape。当时父窗口已被禁用，画布的 `tabindex` 为 -1，确认框仍隐藏。操作结束时刻为 2018316.886 毫秒，下一份显示出确认框的快照在 2018328.075 毫秒。上一次成功取消的 `call@55604` 找到的第 3 号画布已是 `tabindex=0`。旧跟踪未记录按键消息是否到达脚本。

[模态循环](../../src/engine/scheduler/modal-loop.ts)登记窗口时，父窗口的输入限制已经生效，但子窗口仍在等待显示。之前[会话](../../src/engine/session.ts)会在这一步发布一次窗口列表。现在由窗口进入逻辑在更新可见性、输入接收方和激活状态后一次发布，再通知页面转移焦点。退出时也先更新父窗口和对话框的状态，再请求焦点。系统对话框、菜单、编辑器与移动窗口仍保留各自原有的发布时间。

[引擎用例](../../tests/integration/window-modal.test.ts)检查主窗口、子窗口与嵌套对话框的消息顺序。[浏览器用例](../../tests/browser/window-modal.spec.ts)用 MutationObserver 记录父窗口首次禁用时子窗口的隐藏、激活、输入禁用和画布焦点属性。

[输入协调器](../../src/backends/input/coordinator.ts)跟踪已经被菜单消费、但还没有松开的按键。若菜单命令切换到另一个窗口，或窗口被阻塞、替换，重复按键和对应的松开不会交给新窗口。新的按下可正常操作。保留同一活动窗口原先的松开处理和物理键状态。该处理针对按住快捷键的场景，之前的失败使用了两次独立按键。

- [原版 KAG 场景](../../tests/browser/kag-menu-access.spec.ts)要求确认框自行取得输入焦点，在该焦点上按 Escape。在原有两次独立按键之外，加测按住打开命令、松开 Shift、重复 Escape、全部松开再按 Escape。保留原版确认脚本，记录真实按键目标和发往 Worker 的 Escape 按下消息。每个取消确认框只能收到一次新按下，最终继续点击“是”返回标题。
- [输入检查](../../tests/conformance/browser-input-coordinator.test.ts)覆盖被阻塞的父窗口与重新附着的同号窗口，分别检查 Escape 和 F10。F10 的按住重复也不能触发多余的弹窗隐藏消息。

## 字幕完整画面的传输

[Chromium 第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17513143050)有两个字幕用例超过 90 秒。[Firefox 第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17513982739)有四个，三个在等待最后一幅的脚本通知，一个在截屏。没有充分证据把这些超时记成像素错误。

每次完整比较传输游戏、页面和两个独立 Worker 参考画面。14 种字幕样式合计至少 19,267,584 个颜色分量。旧用例把它们作为单独的数值传给 Playwright。[画布读取](../../tests/helpers/canvas-pixels.ts)、[页面参考](../../tests/browser/text-decoration.spec.ts)和[独立 Worker 参考](../../tests/helpers/text-decoration-observation.ts)改为分块生成二进制串，编码后一次传送一幅。接收时检查完整长度及编码，再恢复原数组。保留原超时、真实点击、逐字节比较、截图、原始像素与差异记录。另以直接读取的数字数组核对分块边界、透明像素和末尾不足一块的内容，拒绝缺失和异常的编码。

## 第 375 批的实测记录

[Tests 459](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310) 首次尝试对应 `39debbc9`。取回时 89 个作业中 56 成功、23 失败、7 个仍在运行、3 个排队。公开归档已恢复部分访问。已核对 39 份制品的散列，另有六份较大归档下载超时，包括部分浏览器详细附件、菜单生命周期、Node 一致性完整输出和两个进程的原始转储。下文使用已取得的独立报告与回溯。以下 18 组浏览器事件归档通过 GitHub 提供的 SHA-256 校验，构建与作业记录的提交、运行号和尝试号一致。每组计划用例 ID 唯一且与结束记录完整对应。与[此前的四组摘要](383-fullscreen-players-and-menu-motion.md)相比，新增八组普通浏览器记录。六个字幕超时在本表中单列。

| 普通浏览器 | 取回的分组 | 通过 | 失败 | 超时 | 跳过 |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17515215244)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17514037557)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17513143050)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17512099096) | 2055 | 36 | 2 | 6 |
| Firefox | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17513256384)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17513542077)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17512927610)、[6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17513982739)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17511829729)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17514460062) | 1543 | 27 | 4 | 1 |
| WebKit | [4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17514127994)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17514226379) | 430 | 5 | 0 | 0 |
| 合计 | 12/20 组 | 4028 | 68 | 6 | 7 |

- 48 项失败涉及跨文件音乐书签、地图选路、预加载、明信片、分片影片、窗口检票和宏内调用目录。对应的用例文件分别为 `cdda-flac` 8 项、`layer-province` 4 项、`system-graphics` 8 项、`transition-options` 8 项、`video-fragment-duration` 8 项、`window-update` 8 项以及 `kag-macro-directory` 4 项。需对照[章节与片头](376-fragment-delays-and-chapter-resume.md)及[链接输入](377-touch-capture-and-opening-replay.md)的修订。另有重复就绪消息 4 项、[全屏显示消息](383-fullscreen-players-and-menu-motion.md) 8 项和上述确认框 1 项。
- 其余 7 项是 Chromium 的静音重播、Firefox 的直接视频首帧校准、WebKit 的热点像素、超大影片、混合层、视频切轨与双层视频。WebKit 混合层未拿到延迟释放记录，热点用例有像素差异。不能把所有视频问题都归因于首次定位。
- 游戏库 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17512873963) 265/265，Firefox [第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17514178000) 134/134、[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17513354746) 131/131，合计 530/530，仍缺 WebKit 两组。离线应用 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17511159819)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17510943953)、[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17512032553) 分别为 24、24、23 项通过。三份独立兼容清单各 32/32，均无缺报。
- [加载和播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17512630777)的 TAP 文件有 3639 条通过、51 条失败，含不同执行模式和套件中重复的场景。[Node 一致性](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17511308811)有 3508 项通过、4 项失败、7 项跳过。[集成文件清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17513596310)仍缺 75 个文件。第 2 组的测试步骤在 119 秒后以 143 退出，清单检查和上传步骤均被跳过。第 1 组 473 项通过、9 项失败，执行记录不完整。第 3 组 608/608。第 4 组 645 项通过、5 项失败。

### 两种进程中断

[集成第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17512605220)的进程 5386 只有 `font-localized-mincho.test.ts` 的启动记录，收到 SIGABRT。回溯在 `NativeModule::FreeCode` 取锁时进入 `absl::CheckForMutexCorruption`。[独立事件生命周期诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17511452156)的默认模式在 33 项通过后收到 SIGTRAP，进程 5297 的回溯经过 `WasmImportWrapperCache::Free` 和 `JitPageReference::UnregisterAllocation`，注销分配时检查失败。两份堆栈均含 `Runtime_TierUpWasmToJSWrapper` 和 `WasmEngine::FreeDeadCode`。事件生命周期在 `--no-wasm-code-gc` 下为 46/46。两个进程的触发路径和中断信号不同，暂不推断共同原因。仍待[第 382 批的字体独立复查](382-japanese-save-transfer-and-kag-resume.md)。

## 其他运行记录

本次补收[第 356 批构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50887683897/artifacts/17511022346)、[第 357 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50891495687)和[第 358 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50894752696)的构建、工具类型检查与原版对照。三次构建都记录 `transitions.ts` 第 297、352 行的 TS2355。第 357、358 批的 KAG 原版对照均为 224/225，未匹配的是 `return-frame-containers`。这两批 Wine 的跨句队列初读均为 4，暂停后为 12。

| 提交 | 本次取回时的状态 |
| --- | --- |
| [第 359 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50897630141) `eece3089` | 最终失败。31 成功、5 失败、18 跳过。[构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50897630141/artifacts/17514408268)、[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50897630141/artifacts/17514490139)、[原版对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50897630141/artifacts/17513951911)、[Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50897630141/artifacts/17513598551) 与汇总失败。 |
| [第 360 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50900834773) `e40a611f` | 最终失败。31 成功、5 失败、18 跳过。[构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50900834773/artifacts/17515146163)、[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50900834773/artifacts/17515070401)、[原版对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50900834773/artifacts/17514412602)、[Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50900834773/artifacts/17515025916) 与汇总失败。 |
| [第 361 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50904301920) `013a788e` | 10 成功、1 失败、14 运行中、5 排队。[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50904301920/artifacts/17514861447)失败。 |

第 359 至 361 批的工具检查还报告 `video-fragment-duration.test.ts` 的 TS7022。后续[第 375 批](381-paused-movie-start-and-clock-recovery.md)的通过结果只适用于该次提交。

第 359 和 360 批的原版返回对象各 18/18，KAG 各 230/231，转场及脚本接口各 264/267，透明转场各 102/102。Windows 声音 62/79，17 项无声音驱动。Wine 声音主表 79/79，但另一个缓冲比较步骤失败。`crossing-1000` 在两次运行中初读 5，期望 4，暂停后均为 12，位置 125。第 359 批实际标签 `RRRRHHHHHHHHR` 符合期望，第 360 批实际为 `RRRRRHHHHHHHR`，第五句不同。保留两次结果。

[第 376 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781)、[第 377 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494)、[第 378 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108)、[第 379 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046)、[第 380 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50972453241)、[第 381 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195)、[第 382 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50978365461)和[第 383 批 Tests 467](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779)仍待调度。`c9eb4de3` 首次尝试尚无作业。上述记录均为本次取回时的快照。
