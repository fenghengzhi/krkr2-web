# 第 212 批　旧过场的开片、颜色和资源名

## WMV1 开片与 VC-1 跳转

第 200 批的四种 WebKit 组合都完成了同一部 WMV1 影片的转换。转出的 MP4 长 4.043 秒，共 100 帧。浏览器在 43 毫秒处提交了首幅画面，静音预播放随后停止。播放器把时钟调回 43 毫秒时，浏览器报告定位结束，却没有再次提交同一幅画面。游戏脚本的开片调用最终超时。[第 200 批 WebKit 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323880548)

本批修订首开时恢复第一幅画面的路径。在预播放已经提交首个样本、时钟还需退回时，播放器可以先在私有显示区域定位到另一幅画面，再回到首幅画面。两次定位均等待实际的画面通知。原有的 WMV1 游玩用例继续检查开片时钟、整幅图像和游戏绑定的两张图层。该修订等待托管运行。[播放实现](../../src/backends/video/browser/host.ts) · [首开回归](../../tests/conformance/video-first-frame-recovery.test.ts) · [原有游玩路线](../../tests/browser/legacy-video.spec.ts)

VC-1 的四种组合完成了开片和初始双图层验收。玩家第一次跳到第 25 帧时，浏览器在 70–90 毫秒内把时钟定位到 1 秒，独立画面观察仍停在 0.04 秒。该报告没有记录目标图像，后续剧情操作尚未执行，问题仍待解决。[历史报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323880548)

## QuickTime 位图过场的颜色

第 200 批 WebKit 的 24 项偏色失败均发生在第 50 帧。以 QuickTime Animation 为例，作者绘制的绿色是 `[25,210,35]`，独立解码同一份转档 MP4 得到 `[24,210,36]`，WebKit 读回 `[59,212,37]`。视频元素、引擎取帧和两张游戏图层的整幅图像一致。该 MP4 的容器及 H.264 码流均没有指定完整的颜色解释。[WebKit 游玩报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323880548) · [同批影片转换作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323878414)

本批对无色彩声明的 QuickTime Animation 和 RPZA 位图采用一项兼容假设，将作者的 RGB 颜色按 sRGB 解释。转换器仅在确认实际使用有限范围的 BT.601 矩阵时将其与色彩原色、传递函数一起写入输出。带颜色描述或伽马声明的轨道继续沿用原有处理。历史报告中有 8 项属于这两种格式，另 16 项旧影片偏色仍待处理。现有的游戏截图和颜色阈值继续用于判断结果。[转换器改动](../../native/legacy-media/rgb-bitmap-colors.patch) · [托管转换验收](../../tests/conformance/legacy-media.test.ts)

## 影片路径中的井号与文件头填充

原版 `VideoOverlay.open` 把第一个问号之后的内容作为播放参数。目录或文件名里的井号属于资源名。Web 版现在能为 `disc#1.xp3>movies#2/end#1.avi?route=2` 这样的名称选对解码器，并在浏览器中使用相应的媒体类型。集成用例从实际 XP3 条目打开改名的 MP4，检查原始字节、媒体类型和画面时间表。[原版打开流程](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/VideoOvlImpl.cpp#L224) · [影片格式选择](../../src/backends/video/legacy/format.ts) · [XP3 游玩入口验收](../../tests/integration/video-resource-source.test.ts)

读取器现在也识别以 `skip` 填充块开头的 MP4 系列影片，供剧情按帧定位。验收移动样本文件已有的八个填充字节，在媒体数据和样本偏移均相同的情况下，用内存和分段文件读取两次原片时钟。[读取实现](../../src/formats/video/mp4-source.ts) · [容器回归](../../tests/conformance/video-mp4-blob.test.ts)
