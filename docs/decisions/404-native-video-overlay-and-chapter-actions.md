# 第 404 批　影片窗口、图层与章节菜单回调

本批待 GitHub 托管验证。下面的历史数字对应各自的提交。

## 窗口和回调可以分开绑定

原版 [VideoOvlIntf.cpp](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/VideoOvlIntf.cpp#L30-L61) 取传入对象的 Window 实例登记影片，同时保留完整的 TJS 闭包。[四个事件入口](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/VideoOvlIntf.cpp#L440-L506)通过这个闭包调用 `action`。例如游戏可以写 `new VideoOverlay(screen incontextof page)`。播放器归 `screen` 管理，`screen.action` 未另行绑定时以 `page` 作为 `this`，事件的 `target` 仍是影片。此前同时观察窗口与回调的弱引用无法表示这两个对象。

[原生类](../../native/tjs2/video-overlay.inc)把真正的窗口交给已有的播放器服务观察。不同的回调上下文随影片实例保存，在失效和虚拟机退出时释放。两个图层通道和混合源只读取图层对象，参照[原版 layer1](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/VideoOvlIntf.cpp#L789-L830)。图层读回时绑定到自身。

- 21 个方法和原版 48 个属性由 TJS 接收实际参数。读取或改写脚本字段 `__videoId` 不改变播放目标。游戏可自定义 `status`，`__videoStatus` 继续提供 Web 播放器状态。
- 先检查接收对象，再检查参数个数。`open` 在关掉旧影片前转换文件名。`position` 保留 64 位整数，帧号和颜色按 32 位处理。`setPeriodEvent()` 取消提示，单参数设帧号，多参数保留已有提示。
- 立即回调先于对应的画面提交。`prepare` 仍等实际画面，`onFrameUpdate` 中的重开、取消或重新设定提示仍会影响同一帧。内部帧回调在安装时保存处理函数，游戏可以使用同名全局函数 `__videoRun`。缺少新导出的旧内核继续使用[脚本类](../../src/engine/tvp/video.ts)，新类的跨上下文处理仅用于具备该导出的内核。

## 分开检查异常内容和后续游玩

[第 390 批原版报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17546470853)中，`menu-construction` 的四次错误构造均返回 `EAccessViolation`。两轮影片参数各 52 项，第一次有五个构造参数返回该异常，第二次为三个。第二轮中伪窗口与图层已返回自定义窗口错误。两轮中省略全部参数都能得到自定义参数个数错误。[菜单 Web 记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17547175619)的源码和字节码均返回两项所有者错误和两项窗口错误。两条原版比较仍失败。[旧影片 Web 用例](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17546897941)在 Asyncify、JSPI 各自的源码和字节码上通过。以上均为本批改动前的记录。

保留原有消息断言，另单独检查异常后的状态。

- [章节菜单](../../tests/helpers/menu-receivers.ts)在无效菜单与无效影片构造后，点击原有菜单项，将它作为章节事件参数传给影片，并检查子项缓存和释放顺序。
- [窗口与图层](../../tests/helpers/video-arguments.ts)对照原版，检查重绑后的回调、临时页面引用和两个图层通道。原版影片事件汇总现按用例清单计数，纳入此前只有明细的 `movie-collapsed-rectangle`。
- [窗口退出](../../tests/integration/video-window-routing.test.ts)让另一窗口接收回调，再检查关闭所属窗口只停止对应影片。[双影片](../../tests/integration/video-receiver.test.ts)覆盖普通查找、直接查找和旧内核。另有[首帧准备](../../tests/integration/video-prepare.test.ts)、[同帧提示](../../tests/integration/video-frame-cue.test.ts)和[浏览器的双图层播放](../../tests/browser/video.spec.ts)检查同名脚本函数不会被调用。

## 已取回的托管记录

新增归档已逐份核对 SHA-256。普通浏览器、游戏库和离线应用只累计已取得结束记录的分组。

[第 378 批 Tests 462](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108) 提交 `a4dbea31` 最终失败。90 个作业中 64 个成功、21 个失败、5 个取消。WebKit 新收[普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17552617301) 266/266 和[游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17553110675) 134/134。WebKit [普通第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/job/157587478035)、[第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/job/157587478395)、[游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/job/157587478223)和[离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/job/157587478283)均未获托管机。[Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/job/157577676608) 安装超时。

[第 379 批 Tests 463](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046) 提交 `9132a4e1` 取回时有 5 个作业成功、13 个在执行、11 个排队。原版退出观察在 [Windows 2022](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17552418835) 与 [Windows 2025](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17553237129) 各 8 个场景，其中 7 个自行完成，1 个关闭指定窗口后完成。[ERI 编码参考](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17553752011) 10/10，已收到 [IMAPI 制作的 UDF 2.50 光盘](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17552907593)。这些结果尚不能确认 Web 退出和挂载行为。

[第 390 批 Tests 474](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752) 提交 `cfaa2df2` 取回时 63 个作业成功、16 个失败、2 个取消、2 个在执行、6 个排队。新增 Firefox [普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17551777533) 271/271。WebKit [普通第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17552422746) 264 项通过、4 项失败、2 项跳过，失败均为长循环 L2 的 AudioWorklet 采集超时，[第 391 批](391-cutscene-audio-edits-and-chapter-scrolling.md)后续改动尚待托管报告。另收 WebKit [游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17553473226) 134/134、[离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17552563331) 23/23。

| 批次 | 范围 | 已收分组 | 通过 | 失败 | 超时 | 跳过 |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 378 | 普通浏览器 | 18/20 | 5666 | 54 | 1 | 8 |
| 378 | 游戏库 | 4/5 | 664 | 0 | 0 | 0 |
| 378 | 离线应用 | 2/3 | 48 | 0 | 0 | 0 |
| 390 | Chromium 普通 | 4/4 | 2148 | 14 | 0 | 6 |
| 390 | Firefox 普通 | 8/8 | 2157 | 10 | 0 | 1 |
| 390 | WebKit 普通 | 1/8 | 264 | 4 | 0 | 2 |
| 390 | 普通浏览器合计 | 13/20 | 4569 | 28 | 0 | 9 |
| 390 | 游戏库 | 4/5 | 664 | 0 | 0 | 0 |
| 390 | 离线应用 | 2/3 | 47 | 0 | 0 | 0 |

下次继续取回第 379 至 387 批和第 390 至 404 批的结果。未调度、被取消和没有收到用例记录的作业都未计为通过。
