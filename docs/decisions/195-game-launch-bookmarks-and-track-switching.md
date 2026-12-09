# 发行包启动、游戏库书签与播放定位

## 从发行包启动并重开书签

玩家填写 `Game.exe` 时，游戏本体可能在 ZIP 里，同一次导入还包含说明书或其他 ZIP。此前单独导入游戏 ZIP 可以启动，加入同目录的说明文件后却可能报告找不到程序。现在会先检查导入的独立程序，必要时才检查哪些包实际含有所选程序。两个包都匹配时，界面会给出包名供玩家选择。托管验收覆盖带补丁和配置文件的原版 KAG 游戏，从指定程序启动、保存章节、刷新后从库中读回书签。[发行包验收](../../tests/conformance/distribution.test.ts) · [启动与读档验收](../../tests/library-browser/combined-launcher.spec.ts)

进行中的游戏和下一次导入可以使用不同的启动脚本。例如玩家用 `boot.tjs` 启动游戏后，可以先填写下一款游戏的入口，再把当前游戏保存到库。现在库条目使用本次启动时的入口和后端偏好。验收在修改这两项设置后保存，刷新页面重开游戏，并比较书签文件的字节。[游戏库验收](../../tests/library-browser/custom-entry.spec.ts)

## 在分段影片中切换配音

上次取回的 Firefox 报告中，八个分段或交错 MP4 用例都在 2 秒处换轨。原影片已能定位到 6.166666 秒，新音轨刚加载时只到 1.510667 秒。此前播放器把这次读取当作最终范围，当场返回错误。浏览器的 `seekable` 属性反映读取时刻的可定位区间，加载中可能继续扩展。[Firefox 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48192809837/job/147930469563) · [MDN 对 seekable 的说明](https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/seekable)

本批在目标暂时不可定位时，保留原影片和暂停位置，等待新音轨公布目标时间，再执行原有的精确定位和画面检查。浏览器用例使第二条音轨先只公布部分区间，随后开放完整区间，核对恢复时的位置。用例还覆盖在等待中暂停，核对原画面、所选音轨以及解码器释放。[换轨实现](../../src/backends/video/browser/host.ts) · [浏览器验收](../../tests/helpers/web-video-lifetime.ts)

## 长配乐定位后的第一段声音

Chromium 报告中的长 Vorbis 配乐定位到第 192007 个采样点时，当前页只剩 505 个采样点。旧实现已经向游戏报告定位完成，下一页却还没到。三份 44.1 kHz 实际录音在两条声道上分别以 512、1024 或 1536 个静音采样点开头，约为 12 至 35 毫秒。原版在播放中定位时会重新填充四个八分之一秒的缓冲单元。此次为正在播放的普通流式 Wave 预读目标位置后的声音，验收检查实际 PCM 输出、停止操作和读取失败。浏览器的长 Vorbis 用例沿用原有的静音检测。[原版声音定位](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L2990) · [流式定位验收](../../tests/conformance/audio-source-seek.test.ts) · [Vorbis 浏览器验收](../../tests/browser/long-vorbis.spec.ts)

## 取回的托管结果

第 187 至 189 批合并运行的 Chromium 浏览器第 2 分片共 418 项，407 项通过、11 项失败。四项图层游戏用例在点击后没有收到章节回调，四项旧 AVI 用例未通过参考素材检查，三项长 Vorbis 配乐用例在定位后的录音开头读到了静音样本。取回时第 190 至 194 批均为 `pending`，尚无作业或产物。[Chromium 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48192809837/job/147930469542) · [第 194 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/48202887344)

旧报告保留了章节按钮点击前的正确画面。为定位点击停在哪一步，本批同时记录游戏脚本在该坐标命中的图层、按钮遮罩值以及鼠标点击处的网页元素。回调、剧情状态与像素仍由原有验收检查。[章节按钮验收](../../tests/browser/layer-color-opacity.spec.ts)

第 195 批实现提交为 `8358d9c8f9c3b2e374d43d11f0c8c936729930e9`。对应托管运行登记时为 `pending`，结果留到下批取回。[第 195 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48206158919)
