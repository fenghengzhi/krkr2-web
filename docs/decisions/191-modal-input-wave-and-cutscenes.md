# 模态面板、流式 WAVE 与旧过场

## 游戏中的变化

游戏可以先在可见但尚未启用的父图层里打开模态对话框。此时对话框外的按钮失去输入，父图层启用后，脚本可以把焦点交给对话框。若游戏随后禁用对话框的父层，外部按钮恢复可用。普通属性变化会保留等待中的模态状态。原版播放器没有公开 `Window.currentModalLayer`；跨播放器验收改为尝试聚焦外部按钮，检查焦点实际落点，并核对关闭面板后能否操作。新增用例覆盖禁用、隐藏和重复打开时游戏自定义的错误消息。[原版焦点实现](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerManager.cpp#L718) · [焦点验收](../../tests/helpers/layer-focus-result.ts)

流式 WAVE 在异步读取交还控制权后再次检查音源是否关闭。带声道转换或空间效果的配乐在定位和播放时会预取解码所需的相邻页，上批从采样点 8188 开始播放时，前 40 帧意外成为静音。新增验收核对起音样本、循环标签和缓存上限。[音源读取](../../src/formats/audio/pcm-source.ts) · [播放验收](../../tests/conformance/audio-source-seek.test.ts)

ASF 过场转码启用 FFmpeg 的 `+genpts`，用于补齐缺失的显示时间。上批 VC-1 末帧出现在 4000 毫秒，独立解码结果为 3980 毫秒。DivX 3 验收调整了测试影片编码时的量化参数，保留 I 帧和 P 帧，并继续逐帧辨认 100 幅画面的标记。章节淡出验收接入已有 FreeType 字体，让源码和字节码游戏都能画出 Continue 按钮，再核对点击和像素。[过场转码](../../src/backends/video/legacy/convert.ts) · [影片生成](../../scripts/generate-legacy-video-fixtures.mjs) · [按钮验收](../../tests/integration/layer-color-opacity.test.ts)

## 已取回的托管结果

第 187 至 189 批的生产构建通过。Chromium 和 Firefox 的离线验收各通过 22 项，Chromium 读取原版书签的 4 项验收全部通过。游戏加载与播放作业的 11 份完整 TAP 报告共 160 项，154 项通过、6 项失败。两个音源关闭用例文件产生了未处理的异步错误，另四项分别涉及空间音效起音和按钮文字。取回时仍有浏览器作业尚无结论。[生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/48192809837/job/147926902552) · [游戏加载与播放作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48192809837/job/147930468933) · [合并运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/48192809837)

WMV1、WMV2、两部 QuickTime 系列样片及 WMV9 的转码输出各有 100 幅画面的标记和时间通过独立对照，音频也通过 PCM 对照。Firefox 实际呈现 WMV1 的新增画面用例仍待浏览器报告。原版图层与焦点对照有 136/138 项匹配，余下两项访问了原版缺少的焦点属性。独立的原版透明转场作业记录了 1/81 项后因访问异常中止。应用批次改为在 Web 播放器上执行源码和字节码透明转场套件，保留原版记录，余下 80 项原版结果仍未知。[托管运行与验收附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/48192809837) · [Web 透明转场验收](../../tests/integration/transition-alpha.test.ts)

第 190 批取回时为 `pending`，尚无可下载结果。本批修订同样须凭后续托管报告确认。[第 190 批运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/48195012058)

第 191 批实现提交为 `53ade17b85fdd34782512992dc9d9e4924a8c8c6`，对应的托管运行登记时为 `pending`，结果留到下一批取回。[第 191 批运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/48197036028)
