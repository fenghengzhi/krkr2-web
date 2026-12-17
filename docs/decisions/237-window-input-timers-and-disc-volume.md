# 第 237 批　剧情计时、窗口输入与光盘音量

## 哪些启动参数影响游戏

游戏可能在启动时设置参数，或者在创建窗口和音频对象之间改动它们。本批按原版 2.32 源码中的读取时间处理。参数值区分大小写。同一游戏的多个窗口共用选择，退出再重开后会重新读取。

| 参数 | 生效时间 | Web 行为 |
| --- | --- | --- |
| `-laxtimer=yes` | 读取启动配置后，执行脚本前 | 每个定时器各保留一个待处理回调。已在执行的回调不占这个位置。 |
| `-wheel` | 首次创建 `Window` | 省略或填 `dinput` 时，在窗口有焦点且菜单关闭时接收滚轮。`message` 使用消息中的屏幕坐标。其余值包括空字符串都会关闭游戏滚轮。 |
| `-controlime=no` | 首次创建 `Window` | 移除文本输入框的 `inputmode` 提示。保留脚本的输入模式、插入点、字体、键盘转发和提交文本。 |
| `-cdvol` | 首次构造 `CDDASoundBuffer` 时尝试初始化 | 接受 `mixer` 和 `direct`，默认 `mixer`。无效值会抛出可翻译的异常，修正后可重试。成功初始化后保持原有选择。 |

后续 `System.setArgument` 仍可修改脚本通过 `System.getArgument` 读取的文本。手柄的重复延时和间隔保留原有的实时更新行为。

## 定时器与剧情推进

[原版定时器](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/TimerIntf.cpp#L72-L107)按对象统计队列，[容量和模式](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/TimerIntf.h#L58-L62)在赋值时直接保存。Web 将它们按有符号 32 位整数读回。常规模式下，负容量不再投递新回调，零表示原版的 65535。更大的正数保留脚本值，Web 每个对象仍最多排队 65535 项。`-laxtimer=yes` 覆盖以上排队数量，`AsyncTrigger` 继续独立处理缓存和优先级。

[Windows 定时线程](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/win32/TimerImpl.cpp#L116-L142)在一次唤醒中发现超过 40 个周期到期时，只触发一次，并从当前时刻重算下个周期。[调度器](../../src/engine/scheduler/events.ts)保留这个边界。修改 `Timer.mode` 只影响未来回调的优先级。再次赋值 `enabled=true` 重算下次触发时间，已排队的回调仍然有效。重新写入运行中定时器的 `interval` 会取消待处理回调，即使间隔数值相同。对应[原版设置过程](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/win32/TimerImpl.cpp#L265-L302)。Web 沿用浏览器时钟，不模拟 Windows 线程优先级。

## 输入与光盘

[窗口初始化](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L250-L304)在第一个窗口读取滚轮与输入法选项。[原版滚轮消息](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L2044-L2058)使用 [WM_MOUSEWHEEL 的有符号屏幕坐标](https://learn.microsoft.com/en-us/windows/win32/inputdev/wm-mousewheel)。[默认轮询](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L2520-L2544)会扣除绘图区原点。Web 使用浏览器提供的屏幕位置，另保留窗口内位置供脚本查询光标。消息送到窗口后才按当前绘制比例换算给焦点图层。缺少屏幕坐标的嵌入宿主可以传入捕获的回调坐标。Web 接收画布上的滚轮事件，不在网页外轮询鼠标。

[浏览器输入](../../src/backends/input/browser.ts)在游戏不接收滚轮时保留网页的默认滚动，清除未满一个单位的累积值。[原版输入法控制](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L1016-L1067)将模式设置与插入点定位分开。Web 只控制页面提示和文本输入框位置，无法设置操作系统的输入法或候选窗。会话协议升至 80，窗口和当前活动窗口都发布这两项设置。

[光盘音量选项](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/CDDAImpl.cpp#L26-L46)在初始化成功前可重试，错误由 `TVPCommandLineParamIgnoredAndDefaultUsed` 及参数名、错误值组成。虚拟光驱没有实体设备的注册表音量记录，`direct` 使用[原版混音回退](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/CDDAImpl.cpp#L660-L676)。游戏的两个音量控制分别转成 32 位有符号整数，限制到 0 至 100000，各自整除 10，相乘后整除 1000。[播放器](../../src/engine/media/mixer.ts)将结果按十万分之一用于该音轨，包括淡入淡出的音量更新。网页不读写系统混音器和注册表。

## 托管验收

- [控制时钟](../../tests/conformance/script-events.test.ts)检查累计周期、保留的回调和释放。[真实 TJS 会话](../../tests/integration/system-events.test.ts)覆盖 `.cfu` 覆盖 `.cf`、两个定时器和三个未缓存的异步触发。[原版和 Web 共用的属性脚本](../../tests/helpers/event-actions.ts)检查有符号容量与优先级读数。
- [窗口会话](../../tests/integration/window-input-options.test.ts)分别检查屏幕、画布、缩放后图层和光标位置。[原版 Windows](../../tests/probes/mouse-wheel-sdk.ts)在确认前台窗口和鼠标位置都属于自建项目后发送一次受控滚轮输入，保留系统光标位置、窗口和图层回调。[浏览器](../../tests/browser/wheel-message.spec.ts)对照同一游戏脚本中的坐标、插入点和文本。
- [原版 KAG](../../tests/browser/kag-wheel-axis.spec.ts)通过 `Override2.tjs` 在窗口创建前关闭滚轮，`AfterInit2.tjs` 随后重写选项。上下滚动后检查浏览器默认行为和阅读位置，再点击进入第二句。默认设置下继续检查历史、关闭历史和读到章末后的链接。
- [CD 音量脚本](../../tests/helpers/cd-volume-options.ts)在原版和 Web 上分别检查无效配置、当前消息译文、重试、宽整数和下一个对象。原版不打开媒体。[Web 虚拟光盘](../../tests/integration/cdda.test.ts)另检查两种模式下的实际输出采样。

以上均待 GitHub 托管运行。受控输入与虚拟设备不能证明实体鼠标、系统输入法或硬件光驱的效果。

## 第 225 批补收记录

[运行 50111231869](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869)第一次尝试，提交 `5dca226422100f8e264a62c30307d7ddb443b81c`。本次新增 [Chromium 游戏库报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17164545126)和[作业日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17164645024)，两份归档的 SHA-256 均与 GitHub 摘要一致。已核对构建、提交、运行、尝试、浏览器和套件。

Chromium 游戏库共 26 个文件，190 项通过，失败、跳过和重试后通过均为零。两个工作进程用时约 31 分钟。包括光盘启动 38 项、自定义入口 28 项、光盘剧情 8 项、外部 KAG 补丁 8 项、旧编码 ZIP 文件名 8 项、存档迁移与传输各 4 项、分卷发行包 4 项。

[第 236 批记录](236-selective-bookmarks-and-audio-return.md)中的 Chromium 普通套件 47 项失败及 Node 和游戏加载作业取消状态仍保留。本次取回时整批仍在执行，Firefox 和 WebKit 的普通套件及游戏库、WebKit 独立兼容性清单仍待补收。第 226 至 236 批当时在队列中。
