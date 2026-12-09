# 第 205 批　外置剧情补丁、本地化与配乐起播

## 游戏 ZIP 和补丁分开发行

在“游戏位置”选择自动识别或指定目录后，可以把游戏本体和外置 XP3 一起导入，在“外置 XP3 补丁”中每行填写一个已导入的文件路径，例如 `Updates/patch2.xp3`。补丁按原文件名挂在游戏程序所在目录。游戏包内已有同名补丁时，玩家选中的版本生效。这个入口支持已安装的游戏目录和 ZIP 发行包，光盘启动使用盘上的原始文件。[播放器入口](../../src/app/app.ts) · [项目准备](../../src/engine/storage/distribution.ts)

原版 KAG 初始化时先找 `patch.xp3`，再依次查找 `patch2.xp3`、`patch3.xp3` 等，从编号 2 起遇到缺号即结束。播放器只提供所选文件，顺序仍由游戏脚本决定。游戏库保存所选补丁的原始路径及文件。重开时按这份记录重新挂载。以同一组输入选择不同补丁时，存档分别保存。要从旧版进度继续，可以暂停目标版本后使用“从其他版本复制存档”。已有游戏库条目沿用原来的选择和存档。[KAG 原版依据](096-archive-cursor-and-video-state.md) · [外置补丁挂载](../../src/engine/storage/external-patches.ts) · [存档身份](../../src/player/game-identity.ts)

浏览器验收将一个含游戏和补丁的 ZIP 与三份外置 XP3 同时导入。第四号补丁存在，第三号缺失。玩家要看到外置第二号补丁的章节，点击选择并保存。验收随后改变界面上的补丁选项，刷新浏览器，从游戏库重开，并核对书签字节及读档后实际显示的章节。另有目录游戏、缺失补丁、同名选择和旧游戏库条目的验收。[原版 KAG 游戏库验收](../../tests/library-browser/kag-external-patches.spec.ts) · [项目与存档对照](../../tests/conformance/distribution.test.ts)

## 本地化发行包的剧情和文件名

玩家可以选择中欧 Windows-1250 或土耳其 Windows-1254，分别设置无 BOM 脚本与剧情、未标记的 ZIP 文件名、ISO 主目录名称及 CUE 文本。这样从外层游戏目录查找内部章节时，`Łódź` 和 `İğdır` 等名字能保持原有拼写。托管验收用已知字节分别检查文件名和无 BOM 的脚本与剧情。原版 KAG 游戏库路线另用带 BOM 的章节核对跳转、保存和重开。[微软代码页表](https://learn.microsoft.com/en-us/windows/win32/intl/code-page-identifiers) · [WHATWG 编码表](https://encoding.spec.whatwg.org/#names-and-labels) · [脚本与剧情验收](../../tests/integration/scripts.test.ts) · [游戏库验收](../../tests/library-browser/legacy-zip-names.spec.ts)

## 事件暂停期间读取转场时钟

第 204 批修订了暂缓完成通知的行为。静读输入分派时发现，脚本设置 `System.eventDisabled` 后显式重绘，计算末帧所需的自定义时钟也会被普通事件分派跳过。这里改为直接调用游戏传入的时钟函数，保留其绑定对象。末帧可以正常生成，恢复事件后才向 KAG 交付转场完成通知。验收覆盖绑定对象的时钟、全局函数和引擎自带的时钟。[原版转场取时](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L6779) · [转场验收](../../tests/integration/transition-events.test.ts)

## 带条件分支的配乐

普通 WAVE 配乐可通过 SLI 文件中的条件选择下一段乐句。原引擎在检查暂停状态前先填充播放缓冲，普通解码单元约为八分之一秒。Web 播放器在 `play()` 返回前预读四个单元，即使游戏要求暂停起播也是如此。预读会执行其中的标志位表达式。游戏恢复播放后，应先听到已选好的乐句，音频标签随实际播放交付。此次将预读接入原有播放队列，流式读取等待页面时从已有位置继续。[原版 StartPlay](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L2798) · [条件配乐验收](../../tests/integration/wave-conditional-unit.test.ts)

## 取回的历史结果

第 191 批 Chromium 游戏库报告有 138 项完整结果，134 项通过、4 项失败。四项都已拒绝外来游戏 ID，随后切换到备份格式时，带 `hidden` 属性的 ZIP 选择按钮仍然可见。拒绝前后的目标游戏备份哈希一致，原报告保存了失败位置。第 193 批已有针对该按钮的 CSS 修订，取回时仍待执行。同一 Chromium 报告中，从游戏库重开 144 MiB 影片、选择视频轨并定位的场景通过。第 192 至 204 批在此次取回时仍在队列中。[游戏库托管报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/48197036028/job/148015564880) · [第 193 批修订](193-recordable-discs-movie-choices-and-save-migration.md)

第 205 批实现提交 `3c9b02d` 已在 GitHub-hosted Actions 登记，初始状态为 `Waiting`。下次运行时取回结果。[第 205 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48227645117)
