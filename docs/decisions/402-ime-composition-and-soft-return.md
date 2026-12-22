# 第 402 批　姓名输入、选字和软键盘确认

本批待 GitHub 托管的 Actions 验证。下文的运行统计均来自早先的提交。

## 谁决定输入方式

原版 2.32 的 [Window 属性](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L1529-L1547)先将赋值转为整数。[WindowImpl](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowImpl.cpp#L1478-L1502) 中向表单写入默认模式的调用已注释掉。[表单初始化](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L342)把默认值设为 `imDisable`。本批保留了脚本的转换及其异常，`Window.imeMode` 读回 0。同步修正[全屏测试](../../tests/integration/window-fullscreen.test.ts)中旧的读回预期，过去的运行仍按当时的版本解释。

[Layer](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L9407) 单独保存转换后的整数。[图层管理器](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerManager.cpp#L861-L876)和[表单](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L992-L1058)根据焦点、接管按键的窗口以及 `-controlime` 应用模式。[未识别的值](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L96-L113)在应用时按 `imDisable` 处理，剧本仍可读回原值。

[引擎](../../src/engine/session.ts)和[浏览器输入](../../src/backends/input/browser.ts)按实际接收键盘事件的图层更新提示。另一窗口接管键盘时，网页焦点仍在原来的输入框。`imDontCare` 和 `-controlime=no` 都不设置 `inputmode` 或 `lang`。关闭控制后，改变图层的模式或移动光标保留正在输入的文字。切换焦点图层、接管窗口或停止游戏会让旧的输入失效。

| 有效模式 | 网页输入提示 | 语言提示 |
| --- | --- | --- |
| `imDisable` | `none` | 无 |
| `imClose`、`imOpen`、`imSAlpha`、`imAlpha` | `text` | 无 |
| `imHira`、`imSKata`、`imKata` | `text` | `ja` |
| `imChinese` | `text` | `zh` |
| `imSHanguel`、`imHanguel` | `text` | `ko` |

浏览器自行决定如何采用这些提示。输入框按原样提交字符，不改写假名、全角和半角。当前没有验证操作系统输入法开关、键盘布局、实际手机键盘或候选窗的位置。

## 一次选字和一次确认

部分键盘在 `compositionend` 后才发出普通回车松键。[输入协调器](../../src/backends/input/coordinator.ts)记住由输入法处理的按键，避免它的松键传给游戏或刚取得焦点的另一窗口。独立松键仍可传入。网页菜单、移动窗口和全屏退出也会检查[当前输入框的组合状态](../../src/backends/input/composition.ts)，覆盖键盘事件本身未带 `isComposing` 的情形。

软键盘可通过 `insertLineBreak` 或 `insertParagraph` 表示确认。网页将它转换成一次 `VK_RETURN` 按下、一个回车字符和一次松开。能取消的 `beforeinput` 直接接管。不能取消时，随后的 `input` 不再发送第二次。只收到 `input` 时也能确认。物理键已按下时避免重复，粘贴的多行文字保留换行。

## 托管检查安排

- [共用剧本](../../tests/helpers/ime-mode.ts)在 [Windows 原版](../../tests/probes/window-post-input-sdk.ts)与 [Web 集成](../../tests/integration/ime-mode.test.ts)中分别对照四行预期，检查两类属性、十二个常量、父子层切换、超范围整数及对象转换异常。原版保留此前的鼠标、计时器和本机代码页记录。Web 增加开关 IME 控制时的旧提交及焦点变更检查。
- [浏览器输入事件](../../tests/conformance/browser-input-coordinator.test.ts)检查语言提示、跨窗口松键、粘贴、只有编辑事件的键盘，以及普通输入紧跟回车时的去重。[窗口接管](../../tests/browser/window-trap-key.spec.ts)检查同一个网页输入框从中文提示切到日文提示，拒绝旧窗口的未完成输入。[关闭控制](../../tests/browser/wheel-message.spec.ts)后保留 `はな`，移动光标再提交 `花`。[KAG 菜单](../../tests/browser/kag-menu-access.spec.ts)检查选字期间的 Shift+F6。
- [原版 KAG 姓名框](../../tests/browser/kag-name-focus.spec.ts)输入“小”，构造从“ゆき”到“雪”的选字事件，确认没有提前交给游戏的回车。用真实 Tab 移到确认链接，再发送软键盘编辑事件。要求只出现一次按下、回车字符、松开，显示 `HELLO 小雪`，点击存档链接后检查 `hero0.kdt`，停止、刷新页面、重开并从链接读回同一章节。覆盖源码和字节码、Asyncify 和浏览器支持的 JSPI。

## 本次取回的旧批次结果

仅在准备本批时按提交检查。下表按已取回、核对摘要和用例结束记录的分组累计。归档计数包含报告和跟踪，未执行、未取回、取消及超时均不计通过。

### 第 378 批仍有作业在执行

[Tests 462](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108) 对应 `a4dbea31`。89 个作业中 62 个成功、20 个失败、2 个取消、2 个执行中、3 个排队。累计核对 56 份归档。新增 WebKit [第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17549750013)通过 264 项、跳过 1 项，[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17549186217)通过 264 项。

| 范围 | 已收分组 | 通过 | 失败 | 超时 | 跳过 | 已收用例 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2085 | 22 | 0 | 6 | 2113 |
| Firefox 普通 | 8/8 | 2091 | 21 | 0 | 1 | 2113 |
| WebKit 普通 | 5/8 | 1224 | 11 | 1 | 1 | 1237 |
| 普通合计 | 17/20 | 5400 | 54 | 1 | 8 | 5463 |
| 游戏库 | 3/5 | 530 | 0 | 0 | 0 | 530 |
| 离线应用 | 2/3 | 48 | 0 | 0 | 0 | 48 |

重读 [WebKit 第 3 组跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17546635790)时发现，`layer-province` 两次回车分别发生在 1628237.451 和 1628344.221 毫秒。1628731.151 毫秒时已读到预期的 `WVWVWYDWYU`。30 秒总时限耗尽时在等更晚的 `onKeyDown,1,1,convert,layer,1,3,3,0`。后续检查见[第 389 批](389-retained-chapter-panels-and-fragment-headers.md)。另一项 KAG 转场在等待 `transition-events-ready` 时页面崩溃，还没有点击首个链接，原因待查。

WebKit 普通第 2 组和游戏库第 1 组仍在执行，普通第 8 组、游戏库第 2 组和离线应用在排队。普通第 6 组未获托管机而取消。

### 第 390 批仍有作业在执行

[Tests 474](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752) 对应 `cfaa2df2`。89 个作业中 55 个成功、12 个失败、1 个取消、11 个执行中、10 个排队。新增 9 份归档，累计 26 份。早先已取回的工具检查、Windows 原版、Wine、UDF、一致性和播放结果见[第 401 批](401-cutscene-audio-tail-and-prepared-playback.md)。

- [集成覆盖汇总](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17547168626)作业成功，296 个计划文件全部报告，2411 项通过，缺失、重复和额外文件均为空。
- [系统 WKWebView 的 Wave 标签页检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17547966525)作业成功。Asyncify、JSPI 和自动选择各有源码、字节码两份。自动选择均使用 JSPI。六份最终 `report` 各记录四次切换，均回到待机，活动会话、错误和丢弃数均为零。
- [WebKit 独立兼容清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/job/157645441694)未获托管机而取消。该项与普通浏览器分组、系统 WKWebView 检查分开统计。

| 范围 | 已收分组 | 通过 | 失败 | 跳过 | 已收用例 |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium 普通 | 2/4 | 1063 | 12 | 6 | 1081 |
| Firefox 普通 | 4/8 | 975 | 2 | 1 | 978 |
| WebKit 普通 | 0/8 | — | — | — | — |
| 普通合计 | 6/20 | 2038 | 14 | 7 | 2059 |
| 游戏库 | 0/5 | — | — | — | — |
| 离线应用 | 1/3 | 24 | 0 | 0 | 24 |

Chromium [第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17548543519)通过 634 项，8 项分片视频失败，日志包含 0.021333 秒的时长差和等待目标日志超时。[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17547288582)通过 429 项，跳过 6 项，4 项长循环的 AudioWorklet 采集超时。

Firefox [第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17548884157)通过 271 项、跳过 1 项，[第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17548526922)通过 268 项。[第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17548112275)通过 168 项，有 1 项首帧校准失败，六路视频都未得到首帧。[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17549236403)通过 268 项，有 1 项长菜单拖选失败。[跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17547888149)记录鼠标先移到 (64, 166.5)，约 25 毫秒后按钮出现拖动标记。随后移到 (57, 470)，12 秒内未到达列表末尾。跟踪没有确定滚动未完成的原因。分片视频、长循环和长菜单的后续改动见[第 391 批](391-cutscene-audio-edits-and-chapter-scrolling.md)，尚待回收对应结果。

取回时，[第 379 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046)至[第 387 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50999503641)、[第 391 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769)至[第 401 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51063987590)仍在等待运行。
