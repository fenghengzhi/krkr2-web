# 第 383 批　同页多个游戏的全屏切换和选章菜单

本批实现与新增用例待 GitHub 托管验证。

## 两个游戏同时全屏

过去每个播放器都保存一份页面滚动设置，并各自处理 Escape。两个游戏先后进入全屏，先进入的游戏先退出时，网页可能提前恢复滚动。最后退出的游戏又可能把页面留在禁止滚动的状态。

- [页面全屏管理](../../src/app/window-fullscreen.ts)按文档登记播放器。第一个进入时分别保存横向、纵向滚动值和优先级，最后一个退出才释放。宿主页在这期间改过的轴保留新值。[窗口切换](../../src/app/game-windows.ts)让同一游戏的全屏窗口交接沿用一次登记。回到窗口模式后，旧的退出按钮事件失效。
- Escape 优先交给焦点所在游戏。焦点在窗口模式的游戏时保留该键。焦点在游戏外且有多个全屏游戏时，按视口中心的实际叠放顺序选取。前面的游戏正在移动窗口或受模态限制时，按键不会继续传给后面的游戏。[全屏遮挡](../../src/app/game-windows.css)防止被禁用的父窗口让点击穿透。忽略输入法组合、按住产生的重复键和已处理的按键。
- [两个独立的窗口宿主](../../tests/browser/modal-window-host.spec.ts)复用相同的窗口编号和代次，检查按键去向、过期按钮、遮挡、窗口交接和宿主页改动。[两个真实播放器](../../tests/browser/system-display.spec.ts)覆盖先后两种退出顺序，分别回到窗口模式或直接停止，核对最后一次清理后的滚动设置。

## 暂停时改变浏览器大小

[第 375 批](375-fullscreen-queries-and-modal-resize.md)为显示消息增加全屏候选宽高。[Firefox 第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364923164)四种运行组合在暂停期间收到 405 × 265 的窗口尺寸以及 1107 × 731 的视口。原断言只构造了六个窗口属性，遗漏了新增的两个字段。

[显示测试辅助代码](../../tests/helpers/web-system-display.ts)现在从 DOM 分别读取舞台与视口。仍严格比较整条消息的尺寸对象。暂停期间再单独把视口改到 1123 × 743，要求消息版本递增，六项窗口属性不变。恢复后，由两个游戏各自调用 `Window.findFullScreenCandidates`，读回日志里的尺寸。固定配置同时覆盖显式全屏尺寸、缺省回退、传入对象被修改、过期版本、其他会话的更新和后续有效更新。另加五个全屏尺寸非法的构造用例。

## 选章时的弹出方向

[原版菜单实现](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/MenuItemImpl.cpp#L221-L244)把脚本标志交给 [TrackPopupMenuEx](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-trackpopupmenuex)。[网页菜单](../../src/app/game-popup.ts)按正负方向水平或垂直展开，两个轴可同时使用。`tpmNoAnimation` 优先。没有指定方向时立即显示，同一轴两个方向冲突时忽略该轴。Web 端采用 140 毫秒的遮罩动画，遵守浏览器的减少动态效果偏好。Windows 桌面的动画开关、淡入设置和系统时长未模拟。

[新弹窗](../../src/app/game-menus.ts)定位并取得焦点后才开始展开。按钮从第一帧起就占据最终位置。按住鼠标拖入菜单时直接显示。按键、按下指针、切换焦点、打开子菜单或滚动时立即结束动画。原请求更新不会重播，撤销、替换、隐藏页面或改变视口会清理动画与监听器。

- [菜单宿主](../../tests/browser/menu-modal-host.spec.ts)在真实动画中点截取六种方向，统计四个区域的像素，检查六行按钮的命中及未展开区域的实际选择。另查禁用、冲突、替换和动态减少动画。
- [游戏脚本](../../tests/browser/menu-modal.spec.ts)从菜单栏打开选章弹窗，展开途中用方向键和 Enter 选择码头。在下一个免动画弹窗中检查上一次通知，再取回命令号和保存的路线。覆盖源码和字节码，分别使用 Asyncify 和支持 JSPI 的运行环境。

## 取回的历史结果

[第 375 批 Tests 459](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310) 的 `39debbc9` 首次尝试在取回时有 89 个作业，51 成功、17 失败、16 运行中、5 排队。以下为 GitHub 作业步骤和注解中的摘要。已列出的 113 份制品中沿用先前核验的 3 份，公开归档下载服务返回 HTTP 500，本次未能新增 ZIP 核验。保留[此前的构建、类型检查、独立兼容清单与中断记录](382-japanese-save-transfer-and-kag-resume.md)。

普通浏览器 20 组中已收到以下 4 组，合计 1114 项通过、19 项失败、7 项跳过。

| 作业 | 通过 | 失败 | 跳过 | 失败时的观察 |
| --- | ---: | ---: | ---: | --- |
| [Chromium 4/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364923403) | 423 | 4 | 6 | 窗口更新用例未等到海岸或山线的 `ticket-return`。 |
| [Firefox 1/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364923121) | 260 | 4 | 1 | FLAC 音轨用例未等到 `concert-saved:541545`。 |
| [Firefox 5/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364923164) | 261 | 10 | 0 | 两项脚本用例遇到重复的 `pool:ready`，四项画面用例未等到 `night-train-saved`，另四项是本批修正的显示断言。 |
| [Firefox 7/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364923652) | 170 | 1 | 0 | 浏览器直接播放的校准用例记录六个视频缺少首帧。单独保留这一结果，游戏内视频播放另行判断。 |

上述章节与脚本用例需分别对照[第 376 批](376-fragment-delays-and-chapter-resume.md)和[第 377 批](377-touch-capture-and-opening-replay.md)的改动复查。离线应用的 [WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364923459) 通过 23 项，连同 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364923461) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364923334) 各 24 项，合计 71/71。

[Node 集成覆盖汇总](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157366669396)计划 296 个文件，仅收到 221 个，缺 75 个，无重复或额外文件。已收到的记录中有六个失败文件，涉及图层控件、菜单模态、XP3 索引、FLAC 音轨、字体结果和图片恢复。[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364922472)的明朝字体进程收到 SIGABRT，[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364922552)以 143 退出且缺少文件清单。缺报文件与失败文件分别记账。

[第 358 批 Tests 442](https://github.com/fenghengzhi/krkr2-web/actions/runs/50894752696) 的 `d3e86dcc` 最终失败，32 成功、4 失败、18 跳过。失败作业为[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50894752696/job/157370817381)、[自制 ERI 原版对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50894752696/job/157370817390)、[构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50894752696/job/157379931217)和[汇总](https://github.com/fenghengzhi/krkr2-web/actions/runs/50894752696/job/157380251225)。声音对照摘要为 Windows 62/79、[Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50894752696/job/157370817261) 79/79。[第 359 批 Tests 443](https://github.com/fenghengzhi/krkr2-web/actions/runs/50897630141) 的 `eece3089` 有 4 个作业运行中、25 个排队。第 356 至 358 批未核验的归档仍待补收。

[第 376 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781)、[第 377 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494)、[第 378 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108)、[第 379 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046)、[第 380 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50972453241)、[第 381 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195)和[第 382 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50978365461)均待调度。第 382 批 Tests 466 的 `c81cb592` 首次尝试尚无作业。以上仅反映本次取回时的状态。
