# 第 324 批　鼠标静止时的菜单切换

本批待 GitHub 托管验证。上次的统计见[第 323 批](323-layer-controls-and-audio-capture.md)。这次取回记录时，[第 323 批 Tests 407](https://github.com/fenghengzhi/krkr2-web/actions/runs/50756018320)仍在等待调度。

## 何时重新判断鼠标指向的图层

游戏可以先移动按钮，再调尺寸，最后启用新的命中规则。以前 Web 版执行 `setPos` 时不重新判断鼠标位置，逐项写入 `left`、`top` 等属性时却可能在布局尚未完成时调用游戏代码。游戏只改了 `onHitTest` 读取的变量时，静止的鼠标又可能一直停留在旧选项上。

原版[移动和调整图层](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L1851-L1962)时通知画面变化。[窗口定时器](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L2487-L2494)约每 50 毫秒运行一次。[上次检查已过去超过 1000 毫秒](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L2580-L2585)时，窗口经[绘图设备](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L569-L573)要求图层管理器[重新检查输入](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerManager.cpp#L972-L978)。管理器用[上次送达的主图层坐标](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerManager.cpp#L524-L527)和零修饰位执行[图层鼠标处理](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerManager.cpp#L413-L512)。鼠标捕获优先。位置未变时仍能产生进入、离开事件。

- [系统时钟](../../src/engine/system/maintenance.ts)复用已有的 50 毫秒定时器。[输入控制器](../../src/engine/input/controller.ts)按窗口保存上次检查时间，用无符号 32 位差值处理计时回绕。跳过长时间停顿后错过的周期。未送达的物理位置、后来的缩放变化和原始按键状态均不改写上次送达的主图层坐标。
- [会话](../../src/engine/session.ts)把检查放入原输入队列，每个窗口最多挂起一项。实际执行前再次核对窗口、输入代次和模态状态。指针离开、取消或暂停后，旧样本不能使菜单重新进入悬停。正在捕获时沿用原版的捕获规则。检查不产生新的窗口移动事件。
- 直接修改图层尺寸、位置、图像和透明度时保留画面更新。隐藏或禁用控件仍按[原版失焦处理](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerManager.cpp#L579-L597)立即让指针离开原控件。视频图层隐藏也走此流程。切换模态层时保留焦点和可用状态通知。
- [转场结束](../../src/engine/scene/transitions.ts)先检查两个图层能否交换，再按原版[分离双方](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L710-L722)和[释放捕获](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerManager.cpp#L169-L176)的顺序清理输入。离开回调能看到原来的坐标。每次回调返回后检查两个端点是否还存在，再交换位置和图像。已被销毁的端点不会收到过期的完成通知。

## 新增对照

[共享菜单](../../tests/helpers/stationary-pointer.ts)先将上层卡片移到静止指针下，再只改变命中回调读取的变量，使下层按钮重新接收输入。两个函数均应先返回，再依次收到旧图层离开、新图层进入。两个阶段合计八条记录。

- [Windows 原版](../../tests/probes/stationary-pointer-sdk.ts)用游戏自身的 `setCursorPos` 建立起始位置，要求实际收到按钮局部坐标 (20,10) 的移动。保留每次轮询的主图层坐标、当前按钮、各回调时间和进程退出结果。没有初始移动、观察期间偏离 (40,30)、记录缺失或超时均不算通过。原版计时相位由系统决定。
- [Web 检查](../../tests/conformance/mouse-event-order.test.ts)使用源码与字节码、Asyncify 与 JSPI 核对相同的菜单。测试时钟检查 1000 毫秒边界、迟到的检查合并、捕获、动态命中、禁用事件、暂停和转场回调内销毁。[多窗口检查](../../tests/conformance/multiwindow-input.test.ts)另查计时回绕和检查途中关闭窗口。
- [浏览器键盘场景](../../tests/browser/layer-set-pos.spec.ts)通过真实指针进入按钮，再用按键移动按钮。脚本返回时不应有离开回调，保持鼠标静止后必须收到一次离开，期间窗口移动计数应为零。最后用真实鼠标移动再次进入并在回调中调整布局。

## 补收的托管结果

本次下载并核对 18 份浏览器分组日志、1 份兼容性清单及 1 份完整 WebKit 附件。核对了 GitHub 归档摘要、运行和构建来源。新增分组均为第 1 次尝试，唯一计划、开始和结束编号一致，无重试。两批都还没有最终结论。

### [第 278 批 Tests 362](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573)

提交 `5698db68d5e3db05f6210f0c1b10434ad3fa24e6`。累计收到普通浏览器 11/20 组、游戏库 1/5 组、离线应用 2/3 组。

| 范围 | 本次新增报告 | 累计通过 | 累计失败 | 累计跳过 |
| --- | --- | ---: | ---: | ---: |
| Chromium 普通 | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17418206416)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17417018877)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17416672597)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17417975643) | 1722 | 48 | 4 |
| Firefox 普通 | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17417535988)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17417289673)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17416409609)、[6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17416956574)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17416139471)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17417341502) | 1492 | 30 | 1 |
| Chromium 游戏库 | [完整组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17418261372) | 227 | 8 | 0 |
| 离线应用 | [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17417165881) | 46 | 0 | 0 |

[WebKit 兼容性清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17418150203)通过 32/32，三种浏览器的清单合计 96/96。附件中的工具类型检查仍有 7 处错误。普通浏览器失败中包含 44 项 KAG 用例，游戏库的 8 项失败各有 4 项涉及选择入口和光盘启动。

按浏览器、套件、文件和完整标题对照第 297 批，累计 86 项失败中 81 项有同名通过。仍失败的是 Firefox 影片校准 1 项、切换标签页的背景音量 4 项。保留旧批次失败结果。

### [第 297 批 Tests 381](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)

提交 `b9ae43f50c0d96375e9981aa6254ed7836f4a13d`。新增六组均为 WebKit。

| 范围 | 已收 | 本次新增报告 | 累计通过 | 累计失败 | 累计跳过 |
| --- | ---: | --- | ---: | ---: | ---: |
| 普通浏览器 | 18/20 | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17416203541)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17416458926)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17416832501)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17416664862) | 5095 | 17 | 10 |
| 游戏库 | 4/5 | [WebKit 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17417962512) | 621 | 1 | 0 |
| 离线应用 | 3/3 | [WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17418530931) | 68 | 0 | 0 |

[WebKit 第 2 组详细附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17416764317)显示，字号 24、旋转 45 度、仅下划线且带阴影时，参考画布 (275,275) 为 `[110,132,154,209]`，实际为 `[109,132,154,209]`。整图只有这一处红色分量相差 1，透明度一致，边界及范围外没有遗漏。和[第 293 批观察](303-title-shadows-and-fallback-spacing.md)相同。无阴影时不同画布原点的两处透明度差异通过了颜色分离检查。

第 303 批已经增加等尺寸读回对照。本批让[装饰线检查](../../tests/browser/font-backend.spec.ts)在一组失败后继续记录其余组合，保留首个失败的旧字段和各组的独立记录。仍要求 80 个不同组合全部逐字节通过，40 个带阴影的组合全部完成读回对照。没有放宽颜色容差，也没有据此认定渲染已修复。

## 下一批

补收第 278 批 Firefox 普通第 3 组及尚缺的游戏库和 WebKit 报告，第 297 批 WebKit 普通第 3、6 组和游戏库第 2 组。继续核对第 279 至 283 批与第 298 至 324 批。第 324 批使用完整托管套件，后续取回原版输入、两套内核和三种浏览器的实际结果。
