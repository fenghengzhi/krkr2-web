# 第 240 批　片头时钟与对白字形采样

## 首帧已经显示，怎样回到片头

[第 225 批 WebKit 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17166963012)的四次 WMV1 打开操作都在 43 毫秒收到真实首帧通知，暂停后还处在同一帧。播放器为了等一幅新画面，先跳到 83 毫秒，再跳回 43 毫秒。两次定位都结束了，后一次却始终没有画面通知。另一次 VC-1 停在去往第二帧的路上。

| 素材 | 首帧时间 | 暂停时钟 | 最后一次通知 | 最后一条定位完成记录 |
| --- | ---: | ---: | ---: | ---: |
| `legacy-wmv1.wmv`，四份记录 | 43 ms | 49.17、52.79、53.01、67.18 ms | 83 ms | 43 ms |
| `legacy-vc1.wmv`，一份记录 | 40 ms | 56.53 ms | 40 ms | 80 ms |

[首帧判断](../../src/backends/video/browser/first-frame-recovery.ts)现在区分两种情况。若播放器停在首帧内部、收到的确是这张图的提交时间，且原始时钟与暂停位置都在同一段可定位范围内，就可以直接回到首帧前的音频起点。若时钟已进入下一帧、紧贴帧边界、时间戳重复、仍在跳转或不能回到开头，就保留原有的取帧过程。

[媒体宿主](../../src/backends/video/browser/host.ts)仅在首次打开时采用这条路径。在私有播放器中先读取完整图像，再跳回原时钟。第二次读取前清空画布，避免解码器没有画出内容时误用旧图。只有恢复了时钟、尺寸和所有 RGBA 字节都相同才保留首帧。比较失败时继续原有流程。两份读回图像共用暂停换轨已有的 128 MiB 限额，空间不足时跳过优化。切换音轨、切换视频轨和游戏脚本主动定位的检查保持不变。

[时间定位](../../src/backends/video/browser/clock-seek.ts)同时补上遗漏的 `videoReportedFrameAt` 导入。它能识别浏览器报告的帧内时间。精确的帧时间戳仍由 `videoPresentedFrameAt` 判断。

## 游戏指定的文字抗锯齿

原版[选项读取](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/LayerBitmapImpl.cpp#L58-L82)在[首次取得字符](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/LayerBitmapImpl.cpp#L900-L918)时确定模式，早于查询缓存和预渲染字形。[黑白放大及原字号字距](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/LayerBitmapImpl.cpp#L999-L1116)与[缩小和阴影](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/LayerBitmapImpl.cpp#L1173-L1203)分开执行。Web 的[字体服务](../../src/engine/graphics/fonts.ts)沿用这个顺序。空串、零不透明度、单纯测量和字体对话框预览都不锁定设置。第一次实际绘字即使关闭抗锯齿或命中预渲染字体，也会确定后续的模式。脚本后来改参数或清理缓存不改变这个选择。

| `-aamethod` | 处理 |
| --- | --- |
| `res4` | 用四倍大小的黑白字形，每个 4 × 4 方块内覆盖一个样本就增加 4 级，最高 64。 |
| `res8` | 用八倍大小的黑白字形，每个 8 × 8 方块内覆盖一个样本就增加 1 级，最高 64。 |
| `api`、`auto`、省略及其他值 | 沿用当前字体后端的覆盖率。原版源码中 `rgb`、`bgr` 的子像素缩小调用被注释掉了，Web 也未实现这两种子像素效果。 |

[缩小](../../src/engine/graphics/glyph.ts)从字形实际外框起算，末行和末列不够的部分按未覆盖处理。字形原点按有符号除法向零截断。缩小后的覆盖值交给原有的 65 级阴影和合成过程。预渲染 TFT 的覆盖值和字距直接沿用文件。用户关闭抗锯齿时在原字号绘制黑白字形。

脚本字号上限仍为 256 像素。[浏览器](../../src/backends/text/browser/graphics.ts)与 [FreeType](../../native/fonts/font.c)为单字临时采样支持到 2048 像素。位图每轴上限 4096 像素，每次绘字至多处理 67,108,864 个额外源采样点。缓存保存缩小的字形，继续使用原有容量限制。字体轮廓和提示算法因系统和字体后端而异，不能据此断言逐像素等同于 Windows GDI。

## 验收

1. [片头时间](../../tests/conformance/video-first-frame-recovery.test.ts)覆盖五份原始暂停读数及越界、缺帧、时间戳歧义、可定位区间有缺口等情况。[影片生成器](../../scripts/generate-video-track-fixtures.mjs)制作独立的三幅编号图片，首帧在 43 毫秒，每幅延长到 1 秒，便于在托管环境稳定观察帧内暂停。[浏览器](../../tests/helpers/web-video-lifetime.ts)只推迟交付真实回调，核对恢复到零时钟、两次定位写入、12288 个图像字节和资源释放。原始 WMV1、VC-1 仍走独立转换与播放验收。
2. [Windows 原版](../../tests/probes/player-config-sdk.ts)读取程序配置和用户覆盖，观察两个字号的字形覆盖等级、原字号测量及关闭抗锯齿的结果。[字形测试](../../tests/conformance/glyph-resampling.test.ts)核对各档覆盖值、边缘残块、负偏移、竖排进位、阴影、缓存和预渲染字体。[会话](../../tests/integration/glyph-resampling.test.ts)用源码和字节码读取图层实际透明度。
3. [浏览器选章标题](../../tests/browser/glyph-resampling.spec.ts)使用系统字体，点击后换成打包在 XP3 里的合成字体。分别用同一页面上原字号和放大字号的黑白字形独立计算预期，逐像素核对两次字形位置和亮度。[字体后端](../../tests/browser/font-backend.spec.ts)另查最大字号和单字限制。托管专项记录为 `game-lettering-and-openings.tap`，浏览器保留 `glyph-coverage`、标题截图和 `video-host-ownership`。

本批实现和新验收均待 GitHub 托管运行。

## 补收第 225 至 227 批

本次按运行编号和提交归档。新增 13 份压缩包的 SHA-256 均与 GitHub 摘要相符。第 225 批和第 226 批的最终状态均为失败。取回时第 227 批还在执行，第 228 至 239 批排队中。

### 第 225 批

[运行 50111231869](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869)，提交 `5dca226422100f8e264a62c30307d7ddb443b81c` 第一次尝试。新增两份 WebKit 作业的运行、尝试、分组、提交和构建提交均相符。两份作业均在 75 分钟超时。按日志中逐项结束的记录统计，尚未结束的用例保留未报告状态。

| WebKit 套件 | 计划 | 通过 | 失败 | 跳过 | 未报告 |
| --- | ---: | ---: | ---: | ---: | ---: |
| [普通 2/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17166963012) · [日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17166678643) · [超时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/job/154641756714) | 395 | 309 | 40 | 0 | 46 |
| [游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17169456060) · [日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17168447915) · [超时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/job/154641756849) | 190 | 117 | 0 | 0 | 73 |
| 两组合计 | 585 | 426 | 40 | 0 | 119 |

加上[第 239 批已取回的记录](239-wave-buffers-and-focus.md)，WebKit 普通 1、2、4 组合计 939 项通过、123 项失败、1 项跳过、111 项未报告。第 3 组和 WebKit 独立兼容性清单均未获托管机，未执行。

普通第 2 组有 4 项 KAG 转场、4 项鼠标选择和 32 项旧影片失败。旧影片中，5 项为上文所述片头等待，3 项为 VC-1 帧率，3 项在准备播放后读到解码图像第 2 帧和图层源图像第 1 帧。另外 17 项在音量或音调检查失败，4 项在应静音时有信号。例如一份 Apple Video 记录在第一轮约 0.899 秒测得 445.31 Hz、峰值 0.181，第二轮约 0.894 秒峰值为零。分别对照[准备播放](228-boot-disc-patches-and-paused-video.md)、[片尾重载](229-movie-loops-and-label-delivery.md)和[帧率](235-recorded-chapters-and-vc1-timing.md)，本批的首帧处理只针对第一类。

### 第 226 与 227 批

| 批次与提交 | 构建及类型检查 | Windows 原版 | Wine |
| --- | --- | --- | --- |
| [226](https://github.com/fenghengzhi/krkr2-web/actions/runs/50115420820) `990d66a` | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50115420820/artifacts/17168937880)与[工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50115420820/artifacts/17169401356)失败 | [KAG 163/165](https://github.com/fenghengzhi/krkr2-web/actions/runs/50115420820/artifacts/17168777770) · [配置 5/5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50115420820/artifacts/17168463197) | [声音 72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50115420820/artifacts/17169705727) |
| [227](https://github.com/fenghengzhi/krkr2-web/actions/runs/50119872939) `3f00dfd` | [工具检查失败](https://github.com/fenghengzhi/krkr2-web/actions/runs/50119872939/artifacts/17168847931)，回收时没有构建报告 | [KAG 167/167](https://github.com/fenghengzhi/krkr2-web/actions/runs/50119872939/artifacts/17167194613) · [配置 5/5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50119872939/artifacts/17168868682) | [声音 72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50119872939/artifacts/17170080911) |

- 两次工具检查均有 TS2552 和 TS7022。前者是本批补上的定位函数导入，也使第 226 批的生产构建停止。后者是 UDF 读档用例的 `prepared` 推断失败，见[第 235 批](235-recorded-chapters-and-vc1-timing.md)。第 226 批没有发布应用构建和浏览器回归结果。
- 第 226 批的 `eof-finalize` 与 `live-condition` 未匹配。第 227 批调整这两项的原版预期，新增两项观察。原版全部 167 条 KAG 记录匹配，但两批的普通字典均缺少四项有效观察，整体对照都未通过。字典调用见[第 231 批](231-split-saves-and-mixed-disc-audio.md)。这里没有 Web 端终结器行为通过的证据。
- 两批 Windows 声音各有 55 项匹配，另 17 项报告没有声音驱动。Wine 使用独立音频设备，两次各 72 项匹配。两批的 Windows 配置报告未运行脚本模式对照。旧版十进制数的原版记录各完成 6 项。以上都不涵盖本批新增的字形用例。
