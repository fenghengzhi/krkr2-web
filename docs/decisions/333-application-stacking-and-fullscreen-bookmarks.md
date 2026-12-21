# 第 333 批 · 全屏存档确认、应用置顶与浮窗焦点

## 玩家路径

玩家从车站进入存档选择，按 B 打开第二层确认框，切走再返回，按 C 保存。剧情仍在车站、山丘两次 `@call` 之内。目标是只写一次存档，继续原来的脚本调用，随后从存档读出原有路线和整数车票号，再依次返回山丘与车站。本批已加入实现和用例，尚待 GitHub 托管验证。

## 窗口行为

- 原版 [System.stayOnTop](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/win32/SystemImpl.cpp#L949-L965) 调用[主窗体的应用级设置](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/environ/win32/MainFormUnit.cpp#L556-L565)。[应用失活](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/environ/win32/MainFormUnit.cpp#L594-L632)时再次设置层级。[原生属性](../../native/tjs2/system-graphics.inc)按 TJS 布尔规则转换写入值，[会话](../../src/engine/session.ts)保存独立状态，重新启动时恢复为关。`Window.stayOnTop` 只影响游戏内单个窗口。
- [播放器](../../src/player/create-player.ts)通过可选的 `PlayerWindowHost.setApplicationStayOnTop` 通知宿主，停止时清除状态。[内置宿主](../../src/app/game-windows.ts)在[同一页面的层叠上下文](../../src/app/game-windows.css)中提高整个游戏区域的层级，全屏仍使用自己的层级。Web 无法把标签页置于其他应用之上。自定义宿主可自行处理层级。新增事件后 Worker 协议为 88，`nativeSystem` 为 8，旧清单和旧内核均拒绝加载。
- 原版 [SetFocusable](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L1282-L1287) 保留当前焦点。[输入协调器](../../src/backends/input/coordinator.ts)让现有键盘输入继续，真实失焦后再限制重新获取焦点。原版 [SetVisible](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L1531-L1550) 对不可聚焦窗体检查旧的可见状态。[脚本属性](../../src/engine/scene/window.ts)在这一条件下每写一次就切换显示，重复赋相同值也会切换。关闭、模态进入和清理仍明确指定显示或隐藏。
- 原版 [BringToFront](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L1490-L1494) 交由窗体系统处理。Web 将不可聚焦浮窗移到同层前方并保留键盘归属。[窗口服务](../../src/engine/scene/windows.ts)分别记录层级、注册顺序和激活状态，按注册逆序寻找截获键盘输入的窗口。

## 切换应用

[原版全屏窗体](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L192-L235)在离开应用时隐藏模态列表，返回时按顺序显示并[提升窗口](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L2242-L2255)。[模态管理](../../src/engine/scene/window-modal.ts)按每次 `showModal` 的调用记录深度和隐藏状态。会话先检查激活序号，在投递 System 回调前更新显示，暂停时仍能立即通知宿主。隐藏时撤销临时输入、菜单和移动，拒收确认键，保留尚未返回的调用、父子阻塞关系和关闭答复。普通窗口模式保持原有显示。

两层弹窗都按全屏视口定位，最内层可以交互。切回时仅在原画布仍是同一代、确认框仍可交互且网页没有其他焦点时，恢复之前拥有键盘的游戏输入框。页面控件已获焦或对应窗口被销毁时放弃恢复。已隐藏的对话框即使在后台失去全屏宿主，也可在返回后继续。这是 Web 对宿主生命周期的处理。没有请求最小化浏览器，也没有实现 Win32 的周期性置顶计时器。

## 托管验证安排

- [模态状态测试](../../tests/conformance/window-modal.test.ts)覆盖已答复的外层窗口、全屏宿主提前退出全屏和取消后复用同一个窗口。改变可聚焦属性时核对键盘路由版本，防止正在组合的文字因焦点属性写入而失效。
- [原版和 Web 共用的属性对照](../../tests/helpers/window-option-booleans.ts)增加不可聚焦窗口的重复赋值、应用与单窗置顶的独立读写。原版播放器的实际输出须等本批制品。
- [集成场景](../../tests/integration/window-application-stack.test.ts)覆盖 Asyncify、JSPI 的源码与字节码。检查全屏与普通窗口、过期激活消息、后台按键、暂停中停止、二进制存档文件头和新会话读回。另检查浮窗提升不会改变键盘归属和注册顺序。无界面测试使用固定字形，浏览器运行真实文字后端。
- [常规浏览器](../../tests/browser/window-application-stack.spec.ts)使用构造的页面焦点事件，检查悬浮窗口实际点击目标、控件焦点和整个游戏区域相对同级元素的遮挡。[独立 Chromium](../../tests/activity-native-browser/window-application-stack.spec.ts)关闭可选的后台暂停，真正切换标签页，记录可信事件与发送给会话的激活序号，返回后不点击游戏直接按确认键。这项证据仅覆盖该浏览器的切页场景。
- [加载器](../../tests/browser/system-core.spec.ts)覆盖能力缺失、版本 1 至 7 被拒和版本 8 重新启动。所有测试和可执行探测仅在 [GitHub 托管工作流](../../.github/workflows/test.yml)执行。

## 本次取回的历史结果

第 317 至 319 批最终均失败。下表链接指向各提交对应的日志和比较制品。

| 运行和提交 | 构建及工具 | 原版转场与脚本接口 | 播放器配置 | Wine 声音 |
| --- | --- | --- | --- | --- |
| [Tests 401](https://github.com/fenghengzhi/krkr2-web/actions/runs/50733387181) `47df06f0` | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50733387181/artifacts/17432944383) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50733387181/artifacts/17433222490) | [205/208](https://github.com/fenghengzhi/krkr2-web/actions/runs/50733387181/artifacts/17432966944) | [12/12](https://github.com/fenghengzhi/krkr2-web/actions/runs/50733387181/artifacts/17433455492) | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50733387181/artifacts/17433256712) |
| [Tests 402](https://github.com/fenghengzhi/krkr2-web/actions/runs/50735943400) `0229d238` | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50735943400/artifacts/17433881474) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50735943400/artifacts/17433042481) | [211/214](https://github.com/fenghengzhi/krkr2-web/actions/runs/50735943400/artifacts/17433885776) | [0/12](https://github.com/fenghengzhi/krkr2-web/actions/runs/50735943400/artifacts/17432209006) | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50735943400/artifacts/17432438503) |
| [Tests 403](https://github.com/fenghengzhi/krkr2-web/actions/runs/50740922569) `cb0717c2` | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50740922569/artifacts/17434386423) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50740922569/artifacts/17434536510) | [211/214](https://github.com/fenghengzhi/krkr2-web/actions/runs/50740922569/artifacts/17434495826) | [12/12](https://github.com/fenghengzhi/krkr2-web/actions/runs/50740922569/artifacts/17433836725) | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50740922569/artifacts/17434452011) |

- 三份构建日志都记录了 `mp4.ts` 第 284 行展开非对象的 TS2698，工具日志还记录了 `flac-cuesheet.ts` 第 98 行缺少 `TextDecoder` 的 TS2304。工具日志已不再报告 `nested-distribution.test.ts` 的类型推断问题。MP4 和 FLAC 的修改见[第 326 批](326-video-receivers-and-low-memory-lookup.md)及[第 331 批](331-shared-province-drawers-and-flac-tags.md)，需按各自提交的结果确认。
- 三批原版 KAG 均匹配 196/196。第 318 批起增加的六项图层命中观察均匹配。三批的两个影片参数用例都找不到 `status`，`pixels-clip` 最后一个字节均为 35。第 318 批透明转场匹配 1/81，随后与 12 项配置一样记录 `EAccessViolation`。第 317、319 批没有透明转场报告。Windows 声音三次均匹配 55/72，各有 17 项报告无声卡驱动。Wine 三次退出码均为 0。
- [第 279 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285)这次仍为 132 份制品，沿用[上次汇总](332-indexed-preload-and-parallel-color.md)。普通浏览器 20 组中 5161 项通过、173 项失败、6 项跳过。游戏库收到 3/5 组，454 项通过、16 项失败，尚缺 WebKit 两组。离线应用通过 68/68。先前取消的作业保留取消记录。
- 取回时[第 320 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50744586205)仍在执行，[第 332 批 Tests 416](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273)待执行。本批推送后只确认登记。下一批取回上次的托管结果，未执行、取消、跳过或缺少报告的项目均不计为通过。
