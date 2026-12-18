# 第 283 批　窗口拖动时的按键和捕获

## 从游戏脚本返回

有些游戏从左键按下的回调里调用 `Window.beginMove()`。脚本在移动结束时读取窗口坐标和按键。浏览器在多个鼠标键一起按下时，可以用 `pointermove` 报告左键松开，等最后一个键松开才发出 `pointerup`。旧的页面处理会跟着剩余按键继续移动。在脚本请求到达前切换窗口，也可能让宿主把先前的按下当作仍有效。

[游戏窗口](../../src/app/game-windows.ts)和 [Pad](../../src/app/game-pads.ts) 共用[拖动处理](../../src/app/window-drag.ts)。

- 只有发起拖动的指针可以移动或结束该操作。左键明确松开时使用该事件的坐标提交一次。先松开其他键且左键仍按住时继续拖动。如果只看到左键已经不在按下状态，缺少相应的松开事件，就撤销预览。
- 页面失焦、隐藏、离开、指针取消或丢失本次捕获时撤销预览。页面内切换输入框焦点不结束拖动。画布把指针交给窗口时，只处理窗口自身的捕获丢失，忽略从画布冒泡的旧通知。捕获已经过期或浏览器没有实际接受捕获时，窗口不再无限期等待松键。
- 页面失去输入后，继续移动一枚仍按住的鼠标不会重新开始拖动。尚未建立拖动的脚本请求按未观察到左键按下处理，保持原坐标返回。已经开始的请求仍由[原有的模态调用](088-window-begin-move.md)撤销并恢复坐标。
- [输入协调器](../../src/backends/input/coordinator.ts)在回报移动结果之前更新 `System.getKeyState` 可见的鼠标状态。若结束时有其他键尚未松开，在后续指针事件中只补记这些键的释放。拖动不会为游戏生成额外的点击、松键或图层捕获回调。

## 第 248 批的 Windows 观察

在[Windows 2025](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17229103871)的 `caption-left-up.jsonl` 中，窗口与鼠标起初都已就位。

| 记录序号 | 经过时间 | 观察 |
| --- | ---: | --- |
| 17、18 | 32 毫秒 | 子窗口收到无按钮的指针消息，随后请求在同一位置移动并按下左键 |
| 23、24 | 63 毫秒 | 子窗口收到 `WM_CANCELMODE` 和 `WM_CAPTURECHANGED`。异步左键值为 −32768，窗口线程的队列值为 0 |
| 25 至 28 | 63 毫秒 | 系统报告插入一次输入，随后出现失活和失焦消息 |
| 29 | 1063 毫秒 | 子窗口没收到所需的左键按下，未调用移动命令 |

该场景的返回值与坐标没有比较意义。其余 6 项均有有效观察。无边框窗口从 (80,80) 移到 (117,103)，其余 5 项未按左键，均未进入移动循环。[Windows 2022](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17230004277) 的 7 项均有有效观察，两种按住左键的窗口都移动了 (37,23)。两端都记录了清理完成。上述观察只覆盖受控 User32 窗口，无法单凭该记录确定谁撤销了捕获，也不能推断浏览器实际交付的事件。

[托管作业](../../.github/workflows/native-window-move.yml)沿用当前控制台。[观察程序](../../tests/native/window-move.cpp)在子窗口确认无按钮的位置后，先让窗口线程继续处理消息，至少 125 毫秒后复查前台窗口、焦点、捕获、命中位置及两种左键状态。125 毫秒是本次观察选择的等待间隔。期间若捕获或焦点曾被撤销，保留失败。确认成功才单独发送一次左键按下，仍核对原有输入标签和子窗口实际收到的消息。没有重复注入或更改 `SC_MOVE + 2`。

旧 `observations.json` 的 `observedCases` 统计了全部 7 行。该次 Windows 2025 的 `status.json` 正确记录有效 6、失败 1，进程退出码为 2。新的汇总将记录数、有效数和失败数分别与各行状态核对，原始记录保持不变。

## 待托管验证

- `game-window-timer-volume.tap` 增加[指针顺序](../../tests/conformance/window-drag.test.ts)、[移动消息](../../tests/conformance/window-move.test.ts)和[脚本调用](../../tests/integration/window-move.test.ts)。[输入协调器](../../tests/conformance/browser-input-coordinator.test.ts)另查缺少兼容鼠标事件时的按键状态、取消及相邻操作的隔离。
- [脚本拖动](../../tests/browser/window-begin-move.spec.ts)用鼠标按住左键和中键，先松开左键。要求游戏在中键仍按住时读到 (107,66) 和按键值 0、1。随后移动鼠标再松开中键，检查最终坐标和游戏回调次数。源码、字节码分别走 Asyncify 与 JSPI。查 `begin-move-dom-observation`。
- [窗口宿主](../../tests/browser/modal-window-host.spec.ts)使用真实鼠标捕获，显式派发失焦和离开页面事件，检查撤回、下一次请求与下一次拖动。查 `window-press-retirement`。[Pad 编辑器](../../tests/browser/pad.spec.ts)在移动及缩放时显式派发另一指针的取消，核对原指针捕获、预览和脚本坐标。合成事件未覆盖真实切换应用或多点触控设备。

## 第 248 批其他结果

本轮从 [Tests 332](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149) 第 1 次尝试取回 15 份 ZIP，核对了 GitHub 发布的 SHA-256。提交为 `a48631a0db038ca2d74b788bd9ca142fa9c08992`。上次的[类型检查记录](282-cached-dialogue-drawing.md)仍保留。本次读取时没有整批终态。

| 范围 | 已取回的结果 |
| --- | --- |
| [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17229904373)、[游戏加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17231705257) | 构建成功。30 份 TAP 共 1606 项，1602 项通过、4 项失败，无取消或跳过。片头与绘字组通过 78/78，含暂停在第 3 秒的恢复逻辑。定时器、窗口与音量组通过 141/141。尚需查真实浏览器的画面提交 |
| [原版书签和数值](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17230473787) | 原版匹配 168/170，Web 匹配 338/346。东、西路线均停在 `Expected flag tag choose`，另有四项导入缺原版书签。上述游戏组的 4 项失败也报同一标签。整数两组直接计算各有 6、5 处差异。340 个十进制边界值中，Web 的字面量、转换及重存各差 22 个，导入原版无差异。分别待[第 250 批](250-route-shifts-and-saves.md)和[第 253 批](253-loop-prefetch-and-decimal-boundaries.md)验证 |
| 离线应用 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17230941707) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17230852946) | 各 23/23。两组均核对提交、运行、尝试和计划、开始、结束标识，无重试 |
| [直接运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17231312982)、[页面活动](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17231701127)、[过场转换](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17230967062) | 运行时 6/6，页面活动 25/25，过场主组 27/27，轨道继承 4/4 |
| [Windows 原版读档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17231655255)、[Wine 声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17230062999)、[ERI 编码器](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17230807042)、[ERI DCT](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17231090367) | 已匹配 4/4、72/72、10/10、15/15 |
| [独立 UDF](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17230996111) | DVD 和 WORM 策略 4096、VAT 2.01、外置表 VAT 1.50 三方读取完成。原始 VAT 1.50 由 Web 与 udfinfo 读回，Linux 挂载仍报无法读取超级块，退出码 32 |

第 248 批的普通浏览器、游戏库、WebKit 离线应用和 Node 主套件尚未取回。第 249 至[第 282 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957)仍待后续核对。本批未在本地运行任何探测或测试。
