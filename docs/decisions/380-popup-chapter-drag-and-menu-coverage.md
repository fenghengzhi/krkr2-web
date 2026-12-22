# 第 380 批　按住鼠标选择章节和菜单诊断

本批改动待 GitHub 托管运行器验证。目标仍是完成 KRKR2 Web 模拟器，优先实现插件以外的功能。

## 从游戏画面拖到章节

有些游戏在 `Window.onMouseDown` 中调用 `MenuItem.popup`。玩家按住左键时游戏已经挂起，菜单稍后才出现在画面上。此时按下和松开可能分别落在画布和菜单项上，浏览器不会可靠地把它当作菜单按钮的一次普通点击。此前[第 200 批](200-chapter-menus-imported-bookmarks-and-additive-drawing.md)已支持按住右键拖选。

- [按键跟踪](../../src/app/game-popup.ts)记住当前窗口画布上尚未松开的左键或右键和最新坐标。弹窗只接手一次。默认可用左键，`tpmRightButton` 额外允许右键。停在原处时，弹窗出现在鼠标下方不会自行触发选择。
- 拖过标题展开下一级，松开时重新检查实际命中的元素、所处面板和可用状态。普通左键点击保留浏览器行为，跨行拖选用已有的菜单命令入口。[菜单视图](../../src/app/game-menus.ts)仍按窗口、弹窗请求和菜单项标识核对事件。停止、模态遮挡、请求替换、页面隐藏或失焦会清理相应的跟踪。
- 章节列表比弹窗高时，拖到上下边缘停留 300 毫秒后，每 50 毫秒滚动 14 个 CSS 像素。滚动只作用于鼠标下方的列表。滚动后清除高亮，必须重新移到目标行才能拖选。这些时间和距离是 Web 操作设计，未与原版 Windows 系统参数逐项比较。
- 本批不改变 TJS 模态循环、命令号、`tpmReturnCmd` 和通知先后顺序。适用范围为游戏弹出菜单的鼠标操作。触屏拖选、多按钮组合及按系统设置调整滚动速度仍待单独处理。

[浏览器游戏](../../tests/browser/menu-modal.spec.ts)用 Asyncify、JSPI 各执行源码和字节码。从窗口按下左键，经过两层菜单选择东港，检查第一个弹窗先返回、第二个弹窗期间回调只执行一次、存档读回及物理按键释放。[页面交互](../../tests/browser/menu-modal-host.spec.ts)另查 32 章长列表、标题拖选、禁止右键、静止松开、禁用、重排和请求替换。保留此前的普通点击、键盘导航与右键拖选检查。

## 第 374 批补收的菜单记录

[Tests 458](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727) 的 `548db087` 首次尝试有两份独立菜单诊断。取回的归档均核对 GitHub 发布的 SHA-256。

| Node 24.19.0 运行方式 | 独立进程次数 | 每次已登记并开始 | 每次通过 | 每次失败 | 退出码 |
| --- | ---: | ---: | ---: | ---: | ---: |
| [默认](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17503012100) | 3 | 26 | 24 | 2 | 1 |
| [liftoff-only](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17502599825) | 3 | 26 | 24 | 2 | 1 |

六份 TAP 的第 3 项和第 16 项都失败，分别是源码与字节码的隐藏菜单及无所有者命令。除独立核对的命令号外，脚本还返回五个值，原断言只检查四个值。[第 376 批](376-fragment-delays-and-chapter-resume.md)已修订[这处断言](../../tests/integration/menu-modal.test.ts)。原记录无取消、跳过或待办。六次均已记录进程清理，没有记录到崩溃转储，不能据此排除更早的进程崩溃。

另一个问题出在[诊断脚本](../../scripts/run-menu-lifetime-diagnostic.mjs)。它仍固定要求 24 项，哪怕修订后的隐藏菜单全部通过，也会把 26 项的完整结果判为失败。本批采用[独立场景清单](../../tests/helpers/menu-lifetime-coverage.ts)，将 13 个场景的两种脚本形式与登记、开始、通过、TAP 各行名称和计划总数逐项比对。进程状态、模式、异常、输出上限、清理和转储检查全部保留。[报告检查](../../tests/conformance/node-reports.test.ts)另外覆盖旧的 24 项、重复项、换名、计划错误与互相矛盾的汇总。历史失败不重新计为通过。

## 此次取回的其他结果

[第 374 批 WebKit 游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17508482489)通过 131/131。计划、开始和结束的 131 个用例标识一致，工作流、提交与构建身份相符。游戏库已收齐 5 组，Chromium 与 Firefox 各 265/265，WebKit 264/265，合计 794/795。唯一失败是[第 379 批记录](379-storage-spelling-and-webkit-startup.md)的目录选择后 TJS 启动异常。

第 374 批快照中，89 个作业有 56 个成功、30 个失败、1 个取消、2 个运行中。普通浏览器仍为 18/20 组，5568 项通过、87 项失败、4 项超时、10 项跳过。[WebKit 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/job/157296881490)和[第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/job/157296881493)待收。WebKit 离线作业取消。Node 集成第 2 组退出码 143，74 个文件缺报。

[第 375 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310)、[第 376 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781)、[第 377 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494)、[第 378 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108)和[第 379 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046)在此次工作流列表中均等待调度。第 379 批 Tests 463 的 `9132a4e1` 首次尝试没有作业。未实时跟踪这些运行。

### 较早的运行

| 批次与提交 | 状态 | 构建与工具 | Windows 原版 KAG 与转场接口 | Wine 主比较与缓冲分组 |
| --- | --- | --- | --- | --- |
| [351](https://github.com/fenghengzhi/krkr2-web/actions/runs/50874546375) `0ef3e7c2` | 最终失败，31 成功、5 失败、18 跳过 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50874546375/artifacts/17509741310)、[工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50874546375/artifacts/17509390008) | [224/225，264/267](https://github.com/fenghengzhi/krkr2-web/actions/runs/50874546375/artifacts/17508372343) | [79/79，6/7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50874546375/artifacts/17509315919) |
| [352](https://github.com/fenghengzhi/krkr2-web/actions/runs/50877398270) `bd69236f` | 最终失败，32 成功、4 失败、18 跳过 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50877398270/artifacts/17508468691)、[工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50877398270/artifacts/17508553108) | [224/225，264/267](https://github.com/fenghengzhi/krkr2-web/actions/runs/50877398270/artifacts/17507734666) | [79/79，7/7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50877398270/artifacts/17509492087) |
| [353](https://github.com/fenghengzhi/krkr2-web/actions/runs/50879882115) `ae3f0e3d` | 最终失败，32 成功、4 失败、18 跳过 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50879882115/artifacts/17510730007)、[工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50879882115/artifacts/17509787916) | [224/225，264/267](https://github.com/fenghengzhi/krkr2-web/actions/runs/50879882115/artifacts/17509817306) | [79/79，7/7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50879882115/artifacts/17508999967) |
| [354](https://github.com/fenghengzhi/krkr2-web/actions/runs/50882182632) `e857b2e5` | 24 成功、2 失败、1 跳过、6 运行中 | [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50882182632/artifacts/17509448356) | [224/225，264/267](https://github.com/fenghengzhi/krkr2-web/actions/runs/50882182632/artifacts/17510850449) | [79/79，7/7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50882182632/artifacts/17510605534) |

四批工具检查均报告 `transitions.ts` 两处 TS2355 和 `video-fragment-duration.test.ts` 的 TS7022。第 351 至 353 批构建仍报告前两处错误。第 374 批的生产构建和类型检查已有各自的通过记录。四批 Windows 返回对象均匹配 15/16，声音均匹配 62/79，另 17 项缺少声音设备。第 351 至 353 批透明转场均匹配 102/102，第 354 批这份归档没有相应报告。
