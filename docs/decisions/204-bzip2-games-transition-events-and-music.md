# 第 204 批　BZIP2 游戏包、转场等待与配乐循环

## 从游戏 ZIP 启动、保存与重开

游戏资源和桌面存档导入共用 ZIP 读取器。它现在能够打开使用 BZIP2（ZIP 方法 12）压缩的成员。播放器首次遇到这种成员时装入随应用发布的 libbz2 1.0.8。解码器以 64 KiB 为单位读写，逐个消费相连的 BZIP2 数据流。首次分段读取先核对整个 ZIP 成员的解压长度与 CRC32，再交付所选范围。大于 64 MiB 的文件可以走分段接口，取消读取后可以重试。[ZIP 规范，第 5.7 节](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT) · [libbz2 接口手册](https://sourceware.org/bzip2/manual/manual.html) · [ZIP 读取器](../../src/formats/zip/archive.ts) · [BZIP2 解码器](../../src/formats/zip/bzip2.ts)

托管制片使用 Python 的标准库压缩、独立回读原版 KAG 游戏资源和一份桌面 SDK 存档。验收要求从指定入口启动游戏、选择第七章、保存，刷新后从游戏库重开并恢复原书签。离线验收在关闭应用服务器后首次导入这份游戏并保存。分段验收另有一份 72 MiB 加 257 字节的多块资源，以及中途包含空数据流的独立样本。[ZIP 与存档验收](../../tests/conformance/zip-bzip2.test.ts) · [游戏库验收](../../tests/library-browser/custom-entry.spec.ts) · [离线验收](../../tests/pwa-browser/bzip2-game.spec.ts)

## 事件恢复后继续原版 KAG 的转场

脚本临时设置 `System.eventDisabled` 时，自动转场可能恰好到达末帧。此前 Web 播放器会在事件禁用期间交换图层，KAG 收不到完成通知，剧情可能停在 `[wt]`。现在末帧仍然可见，待事件恢复、转场再次更新时才完成图层交换并通知游戏。托管场景依次播放两个转场，要求原版 KAG 各收到一次完成通知、显示下一幕并接受下一次选择，另用原版 SDK 检查窗口重绘、快照和显式停止。[原版 Layer 实现](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L6536) · [转场实现](../../src/engine/scene/transitions.ts) · [原版 KAG 浏览器验收](../../tests/browser/kag-transition-events.spec.ts)

## MIDI 与光盘配乐循环

原版音频接口把 TJS 值直接转成布尔值。游戏把 MIDI 或光盘配乐的 `looping` 设为 `0.5` 或 `-0.5` 时都会启用循环。此前会先取整，导致音乐播一遍就停止。验收分别检查实际左右声道跨循环边界的采样，以及关闭循环后的停止事件和静音。原版 SDK 另行观察数值与字符串的转换。[TJS 绑定](../../src/engine/tvp/sound.ts) · [原版对照](../../tests/helpers/sound-looping.ts) · [MIDI 验收](../../tests/integration/midi-program-replay.test.ts) · [光盘音轨验收](../../tests/integration/cdda.test.ts)

## 取回的历史结果

第 191 批 Chromium 第 2 分片共 418 项，413 项通过、5 项失败。与第 190 批同分片相比，四项旧 AVI/ADPCM 验收和三项长 Vorbis 验收从失败转为通过。剩余的一项音频失败发生在跨页定位，录到的两个声道开头都有 512 个零样本。另四项在点击章节按钮后未进入下一阶段。第 191 批 Node 综合作业取消。取回时第 192 至 203 批仍待运行。[Chromium 分片](https://github.com/fenghengzhi/krkr2-web/actions/runs/48197036028/job/148015565124) · [Node 综合作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48197036028/job/148015564439)

历史附件保存了章节按钮的合成画面，缺少点击时各图层的遮罩值。第 204 批调整了验收场景中标签的绘制，使按钮保留自身的不透明命中区。验收在原坐标点击前读取按钮和覆盖层的遮罩值，并检查该点命中的图层及点击后的剧情状态。四项历史失败仍按原结果保留。[章节场景](../../tests/helpers/layer-color-opacity.ts) · [浏览器点击验收](../../tests/browser/layer-color-opacity.spec.ts)

第 204 批实现提交 `f6f4b74` 已在 GitHub-hosted Actions 登记，初始状态为 `Waiting`。下次运行时取回结果。[第 204 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48225888326)
