# 第 415 批　按住游戏画布滑动选章

本批实现和用例等待 GitHub 托管验证。手指持续接触屏幕的操作属于网页播放器的输入适配。

## 从画布到章节菜单

[原版实现](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/MenuItemImpl.cpp#L221-L244)把窗口客户区位置转换为屏幕位置，再进入 `TrackPopupMenuEx`。游戏可以在 `Window.onMouseDown` 内调用 `MenuItem.popup`，等待玩家松开按键。网页端已有[按住鼠标选章](380-popup-chapter-drag-and-menu-coverage.md)和[长列表滚动](408-chapter-popup-edges-and-bookmark-selection.md)。

玩家用手指按下时，画布把第一个触点转换为 TJS 的左键按下，同时阻止浏览器再生成一次鼠标按下。此前菜单仅记录浏览器的鼠标按下，无法接手这次触摸。弹窗取得焦点时，游戏文字输入框还会在失焦处理中释放画布捕获。

- [弹窗](../../src/app/game-popup.ts)记录按在本窗口画布上的主触点。只允许下一个弹窗接手一次，接手时画布必须仍在页面内并持有同一个触点。开始拖选的位置取接手前最后一次触摸坐标。为容许手指轻微抖动，移动至少 8 个 CSS 像素才开始拖选。直接按已显示的菜单仍由浏览器处理点按和滚动。
- [菜单视图](../../src/app/game-menus.ts)在移动焦点前登记[所属画布和触点](../../src/player/menu-popup.ts)。[播放器](../../src/player/create-player.ts)和[窗口输入协调器](../../src/backends/input/coordinator.ts)核对游戏实例、当前窗口、画布及触点。[输入处理](../../src/backends/input/browser.ts)只为接手同一根手指的弹窗保留捕获。输入法和按键的清理仍执行。
- 滑动可以展开多级子菜单，也能停在长列表边缘滚动。滚动后需要再移动到目标项。松手时重新命中同一条仍可用的菜单项才执行。第二指按下、捕获转移、页面隐藏、触摸取消或弹窗更换会撤销拖选。
- 游戏保留原触点的 `onTouchUp` 和兼容鼠标的 `onMouseUp`。拖选期间的移动和由这次松手产生的点击不会落到下面的图层。菜单提前关闭也不会把这次手势转成游戏点击。脚本仍按原有顺序处理弹窗返回和菜单命令。

## 托管用例

| 范围 | 检查内容 |
| --- | --- |
| [输入事件](../../tests/conformance/browser-input-coordinator.test.ts) | 检查编辑框失焦、菜单关闭后才松手、后一次普通点按、其他窗口、过期窗口和不匹配的触点。核对捕获状态、移动、两个松手事件和点击次数 |
| [浏览器窗口](../../tests/browser/menu-modal-host.spec.ts) | 在手指下方弹出章节列表，原地松开后列表保持打开。Chromium 另检查禁用、重排、换弹窗、触摸取消、转移捕获、第二指及边缘滚动。最后一次独立点按只能选择一次 |
| [实际脚本](../../tests/browser/menu-modal.spec.ts) | Asyncify、JSPI 分别运行源码和字节码。经两级子菜单选择 `East harbor`，检查定时器、弹窗返回、回调、第二个命令菜单及 `savedata/itinerary.txt`。Chromium 保持同一根手指滑动，Firefox 和 WebKit 通过独立点按进入相同章节 |

连续触摸使用 Chromium 的浏览器驱动。其他两种浏览器的分步点按结果只能说明点按路径。手机真机的长按、手势取消和浏览器系统菜单仍需单独验证。

## 取回的历史结果

### [第 381 批 Tests 465](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195)　`40eb58b9`　最终失败

90 个作业全部结束，55 个成功、23 个失败、12 个取消。[上次取回](414-private-preroll-after-repeated-submission.md)之后新增四份报告，已核对归档摘要、运行编号、构建与提交，累计核对 39 份归档。

| 新增报告 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [WebKit 普通第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17574346608) | 268 | 0 | 1 |
| [Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17573886088) | 265 | 0 | 0 |
| [Firefox 游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17574320290) | 134 | 0 | 0 |
| [WebKit 游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17571184217) | 131 | 0 | 0 |

普通浏览器 13/20 组，4477 项通过、46 项失败、8 项跳过。游戏库 4/5 组，661 项通过。离线应用 2/3 组，48 项通过。已收各组的计划和结束用例编号一致。[WebKit 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/job/157815332282)未执行就被取消。此前的十一项取消和所有缺报继续保留。[汇总作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/job/157867839671)失败。

### [第 392 批 Tests 476](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033)　`da1f1393`　部分结果

取回时 89 个作业中 54 个成功、9 个失败、16 个执行中、10 个排队。本次新增九份摘要校验一致的归档，累计 28 份。

- [集成覆盖清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17573822914)确认 296/296 个文件完成，2411 项通过。[直接运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17573136649)三种浏览器各两个后端，六项通过。
- [加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17572727980)的 40 份 TAP 合计 3791 项通过、3 项失败。专项重复执行了部分主套件用例，三项失败与[上次记录的一致性失败](414-private-preroll-after-repeated-submission.md)相同，分别涉及一处随机访问索引和两种影片编辑表。
- [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17571199914)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17571264308)、[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17572164908)兼容清单均为 32/32，无漏报或证据错误。三份清单归档中的工具检查日志均指出 `modal-loop.test.ts` 第 55 行调用缺少一个参数。三项作业均失败，后续改动见[第 395 批](395-modal-cleanup-and-save-confirmation.md)。另外三个包含原始素材的完整归档下载中断，未计入已核对归档。
- 普通浏览器已收 [Firefox 第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17574696710) 264/264。离线应用已收 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17573391409) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17573431192)，各 24/24。

[第 382 批 Tests 466](https://github.com/fenghengzhi/krkr2-web/actions/runs/50978365461)取回时已创建 29 个作业，一个执行中、28 个排队，未收到报告。[第 414 批 Tests 498](https://github.com/fenghengzhi/krkr2-web/actions/runs/51123422562)仍在排队。
