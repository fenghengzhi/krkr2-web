# 第 238 批　窗口缩放与暂停时切换配音

## 缩放整幅画面

原版[直通绘图设备](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/PassThroughDrawDevice.cpp#L73-L111)在构造时把绘图偏好复制给新设备，按[画面大小和双缓冲选项](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/PassThroughDrawDevice.cpp#L1850-L1892)选择绘制方式。[Direct3D 输出](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/PassThroughDrawDevice.cpp#L1576-L1617)对已经合成的画面做线性或点采样。[GDI 输出](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/PassThroughDrawDevice.cpp#L499-L520)则在两种拉伸模式之间选择。

过去 Web 会把每个图层单独放到缩放后的坐标上做最近邻采样。透明按钮、字形阴影、裁切边缘和相邻图块容易出现台阶。直接给各图层打开线性过滤还可能读到源矩形外的颜色。现在[会话](../../src/engine/session.ts)在发生缩放时按主图层原尺寸提交各层及其裁切区域，[WebGL](../../src/backends/render/webgl2/renderer.ts)在原尺寸上合成一次，再把整幅画面投到窗口内的绘图区。平移、滚动和全屏裁切保留原始绘图区的起点及尺寸，鼠标仍通过同一套几何换算回主图层。游戏脚本保存的图像和缩略图保持原有分辨率。

| 游戏设置 | 读取时间 | 效果 |
| --- | --- | --- |
| `-dbstyle=gdi`、`ddraw`、`d3d` | 每次创建 `Window.PassThroughDrawDevice` | `preferredDrawer` 分别为 2、3、4，其余值和省略时为 0。后改默认值不覆盖已有对象。 |
| `-usedb=yes` | 选择绘制方式时 | 在自动模式下，未缩放的主窗口也使用独立缓冲区。未缩放的辅助窗口仍可直接显示。 |
| `-smoothzoom=no` | 每次提交画面时 | 最近邻采样。默认值及其他值使用双线性采样。改变设置后可用原图重画，无需重载资源。 |

[绘图设备](../../src/engine/scene/draw-devices.ts)沿用[第 128 批](128-draw-device-eri-and-wave.md)的 Web 后端映射。`drawer` 在实际绘制时报告 CPU 合成路径 1 或 WebGL 路径 4。Web 没有运行 Win32 显卡测速，也没有重现 GDI HALFTONE 的驱动级抖色。

同一会话共用[一张中间纹理](../../src/backends/render/webgl2/primary-surface.ts)，按源尺寸分配，最大 4096 × 4096，RGBA8 图像数据至多 64 MiB。驱动的额外开销另计。原始纹理仍支持局部更新。不同窗口分别保留自己的最终图像和投影参数。最后一个需要缓冲的窗口退出或回到直接显示时释放中间纹理。上下文丢失后重新分配，再按保存的投影参数提交。

## 换配音时保留开头的停顿

[第 225 批 Firefox 第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17164344474)的 Asyncify 源码用例中，`numbered-interleaved.mp4` 第一台解码器在时间 0 已提交首幅画面。第二台在时间 0 收到 `loadeddata`，可定位范围从 0.166667 秒开始。宿主立即写入首幅画面的位置，随后收到 0.166667 秒的画面通知。可定位范围后来从 1.34 秒延伸到 6.166666 秒，起点始终晚于零。游戏启动标记在 12 秒内没有出现。该记录没有到达宿主 15 秒的超时结论。

[媒体宿主](../../src/backends/video/browser/host.ts)现在区分能显示首幅画面的初始时钟与可主动跳转的范围。首次打开时，如果跳转会失去原有零时钟，先留出一次 100 毫秒的索引检查，允许原生画面通知到达。换轨时，如果新播放器恰好停在必须保留的时钟、首幅画面还在后面且无法跳回原位置，就保留已注册的画面回调。索引扩展到包含原位置后可以继续原有的预热流程。等待沿用原有期限、暂停和取消机制。仍须收到真实画面通知，暂停切换配音还要逐字节比较整幅画面。

另外七个换轨用例完成了第一次图像采集。切回第一个音轨时，第三台解码器播放到片尾仍未返回画面通知。这是另一类问题。参见[第 227 批重新注册回调](227-returned-registers-and-cutscene-audio.md)和[第 229 批预热调整](229-movie-loops-and-label-delivery.md)，均待后续托管结果。

## 托管验收

- [原版与 Web 共用脚本](../../tests/helpers/draw-options.ts)对照默认配置、用户配置、大小写、重建和脚本修改后的新旧设备。[会话测试](../../tests/integration/draw-options.test.ts)检查四种绘制设置、图层坐标、负偏移和点击选择。[窗口重建](../../tests/conformance/window-surfaces.test.ts)和[共享显存](../../tests/conformance/window-gpu-pool.test.ts)分别检查回放和释放。
- [夜车选章](../../tests/browser/draw-options.spec.ts)以实际 96 × 60 图层画面为基准，独立计算 192 × 120 输出中的每个通道。按钮位图在显示范围外留有亮绿色边框。最近邻放大与恢复原尺寸要求逐字节相同，双线性放大、裁切和缩小允许每通道误差至多 2。另检查真实显卡上下文恢复、鼠标点击位置和局部更新。
- [影片换轨对照](../../tests/helpers/web-video-lifetime.ts)使用实际双音轨 MP4，控制候选元素报告的可定位范围和真实回调交付时间。核对原播放器实际停在零时刻、候选没有调用跳转、接收真实回调后 12288 个画面字节相同，关闭后没有残留资源。未修改定位范围的游戏用例继续独立运行。
- [滚轮阅读记录](../../tests/helpers/kag-wheel-axis.ts)在原版 KAG 历史面板尚未打开时读取 `currentLine`。面板打开后仍读取已提交的最后一行。两个分支保留各自的阅读位置和文本检查。

本批改动待 GitHub 托管验证。

## 第 225 批补收记录

[运行 50111231869](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869)第一次尝试，提交 `5dca226422100f8e264a62c30307d7ddb443b81c`。新增四份归档的 SHA-256 均与 GitHub 摘要一致，报告中提交、构建、运行、尝试、浏览器和分组相符。

| Firefox 普通套件 | 通过 | 失败 | 跳过 | 重试后通过 |
| --- | ---: | ---: | ---: | ---: |
| [第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17165936302)和[日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17165431775) | 382 | 10 | 1 | 0 |
| [第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17164344474)和[日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17165141192) | 380 | 16 | 0 | 0 |
| 两组合计 | 762 | 26 | 1 | 0 |

第 1 组的四项 KAG 配乐记录都显示用 MIDI 读取 WAVE 时缺少 `MThd`，随后访问了空对象。两项教程自动阅读缺当前行，四项菜单层级检查在首次转场前记录到空计数。跳过项为旧式文件系统入口。后续批次已调整配乐配置、当前行和初始计数检查。

第 3 组有一项 ZIP 存档导入未等到完成，八项暂停换配音失败，四项分片 MP4 在打开时收到 Firefox 的 FFmpeg 音频解码错误，三项双语 MPEG 在等待测试控制台按钮稳定时超时。上面的零时钟修订只针对其中一种换配音时序。

本次取回时第 225 批仍在执行。Firefox 第 2、4 组、WebKit 普通套件、两者的游戏库和 WebKit 独立兼容性清单仍待补收。第 226 至 237 批当时均在排队。
