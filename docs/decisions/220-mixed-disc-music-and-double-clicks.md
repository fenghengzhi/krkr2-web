# 第 220 批　混合模式游戏光盘与双击选择

## 从同一个 BIN 读取游戏和配乐

一张光盘可以在同一个 BIN 文件里先存游戏数据，再存音乐。CUE 的 INDEX 以每秒 75 个扇区计数。若数据轨每扇区占 2048 字节，音乐轨每扇区占 2352 字节，直接把音乐的起点乘以 2352 就会偏移。此前播放器能启动 MODE1/2048 数据轨，但会拒绝播放后面的 CD 音轨。[GNU ccd2cue 手册的 TRACK 类型表](https://www.gnu.org/software/ccd2cue/manual/ccd2cue.pdf#page=48)

现在读取器按文件内各轨实际占用的字节计算音频起点。记录在 BIN 中的 INDEX 00 使用接下来那一轨的扇区宽度，CUE 单独声明的 PREGAP 和 POSTGAP 只占播放时间。游戏脚本打开第二轨时，解码器取得这段双声道音频的字节范围，后续定位和循环都以轨内采样为单位。还接入了以 MODE2/2048 保存的纯用户数据轨。[CUE 轨道位置](../../src/formats/audio/cue.ts) · [音轨读取](../../src/engine/storage/cdda.ts) · [采样及轨间间隔验收](../../tests/conformance/cdda.test.ts)

游戏库验收将独立制作并读回的原版 KAG 启动 ISO 放在 BIN 前段，再接上四秒音乐。首次启动和从游戏库重开后都要找到章节、打开同一盘的第二轨，录下左右声道并核对 440 Hz 和 660 Hz 的频率与电平。验收同时保留在进度 42 存档、推进到 99、刷新后读回 42，以及整份书签字节一致的要求。[制盘输入](../../tests/helpers/disc-boot.ts) · [浏览器游玩与录音验收](../../tests/library-browser/disc-boot.spec.ts)

## 剧情按钮的双击位置与回调顺序

第 206 批原版 SDK 的实际输入记录中，第一次按在 `(40,30)`，第二次按在 `(41,31)`，最后在另一按钮上的 `(240,90)` 松开。窗口和左侧图层先收到位于 `(40,30)` 的双击，再收到位于 `(41,31)` 的第二次按下，释放坐标则为 `(240,90)`。这个顺序会影响在双击回调中切换按钮或章节的游戏。[原版 SDK 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48229951649/job/148406890411) · [原版窗口鼠标处理](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L1779-L1798)

播放器现在在浏览器报告第二次主键按下时，先用上一次按下的位置分发双击，再用新位置分发带 `ssDouble` 的按下事件。若游戏还开着接收 `onPopupHide` 的浮窗，该通知排在双击和按下之间。松开时只发送释放事件。会话协议更新到 78，让页面和 Worker 对该输入取得一致解释。[浏览器鼠标输入](../../src/backends/input/browser.ts) · [会话入队顺序](../../src/engine/session.ts) · [窗口与浮窗验收](../../tests/integration/mouse-click-origin.test.ts) · [浏览器按钮验收](../../tests/browser/mouse-click-origin.spec.ts)

## 托管验证状态

最近一次远端运行仍是第 206 批，生产构建失败。原版 SDK 的独立输入观测已完成。第 200 批 Firefox 换配音后等待首帧的六项失败也保留原结论。第 207 至 220 批等待推送和托管验证。[第 206 批运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/48229951649) · [Firefox 换轨记录](219-zstandard-releases-window-focus-and-music-seeks.md)
