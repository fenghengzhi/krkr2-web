# 第 202 批　键盘选章、立绘透明色与配乐起点

## 用键盘输入姓名和选择章节

原版窗口按下 Tab 时先发送按键事件，随后发送制表符。默认按键处理可在两者之间移动图层焦点，因此新选中的控件可以收到制表符。Shift+Tab 则向前一个控件移动。浏览器实现沿用游戏窗口的输入队列，测试在两个图层上核对制表符的接收者、输入的正文以及反向移动后的焦点。[原版窗口](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L2060-L2073) · [浏览器输入验收](../../tests/browser/input.spec.ts)

游戏可以通过 `System.getKeyState` 查询左右 Shift、Ctrl 和 Alt。浏览器能识别按键方位时，现在分别记录两侧，任一侧按住时通用键也处于按下状态。游戏按键回调继续使用通用键码。KAG 验收用原版姓名输入控件、存档和读档菜单走完一章，再通过左 Ctrl+F8 更换角色、右 Ctrl+F8 读回同一份书签，逐字节核对存档。[Windows 键盘状态](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getasynckeystate) · [浏览器按键方位](https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent/location) · [原版 KAG 验收](../../tests/browser/kag-name-focus.spec.ts)

## 保留立绘的透明区域

游戏以 `clAdapt` 载入图片时，原版从首行排序后的颜色中选择透明色。首行颜色各不相同时取黑色。存在多组重复颜色时，原版只在选出新的最大值时重置计数，此前按出现频次选取颜色会让立绘的某些部分消失。新增用例检查整张画布，并在外置遮罩覆盖透明度后保存、重新载入同一立绘。四组首行样本也加入原版 SDK 对照，运行结果待取回。[原版图像加载器](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/GraphicsLoaderIntf.cpp#L1961-L2013) · [立绘验收](../../tests/browser/image-adaptive-key.spec.ts)

## 从作者指定的乐句播放

同一份 SLI 配乐文件可以重复使用标签名。原版 KAG 在首次播放前解析 `[playbgm start=chorus]`，此时按文件顺序读取标签，后写的同名标签决定起点。播放开始后才首次查询时，原版已经按采样位置排过序。此次保留两种读取时机，并让已交给游戏的标签字典在重新打开配乐前保持一致。验收从游戏菜单实际暂停、恢复和停止播放，录取两声道并区分两个同名乐句。此外，多声道 FLAC 现将扬声器布局写入音频读取器约定的字段。[原版循环管理器](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/WaveLoopManager.cpp) · [KAG 配乐验收](../../tests/browser/kag-bgm-label-order.spec.ts) · [FLAC 读取验收](../../tests/conformance/flac-source.test.ts)

## 已取回的托管结果

第 190 批 Firefox 游戏库报告共 138 项，133 项通过、5 项失败。四项停在本应隐藏的存档格式按钮，第 193 批有对应改动，仍待验证。另一项已从保存的 144 MiB 游戏包刷新并重返游戏菜单，随后点击影片按钮时报告画面定位超时。现有报告不足以确定是哪一次定位超时。光盘启动的 28 项、章节的 8 项、换盘的 4 项均通过。[Firefox 游戏库报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/48195012058/job/147973735464)

第 191 批工具类型检查报告 3 条 TS2339 错误。音频定位测试对空数组作深度相等断言后，类型检查器将后续事件推断为 `never`。本批改为断言事件数为零，保留后续的 PCM 和标签断言。取回时第 191 批仍在运行，第 192 至 201 批仍在排队。[类型检查原始作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48197036028/job/148012952967)

第 202 批实现提交 `ca4d0e3` 于 2026-12-09 03:25 UTC 登记，初始状态为 `Waiting`。下次运行时取回结果。[第 202 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48220679911)
