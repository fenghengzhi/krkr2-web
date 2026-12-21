# 第 349 批　图像遮罩加载失败后的绘制和点击

本批实现及新增用例等待 GitHub 托管机验证。本次取回时，[第 348 批 Tests 432](https://github.com/fenghengzhi/krkr2-web/actions/runs/50865600657) 对应 `5ce8480f`，仍在排队。

## 失败后的图层可以继续使用

原版的[图像尺寸回调](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/GraphicsLoaderIntf.cpp#L1794-L1826)会先按主图尺寸重建位图，再检查同名 `_m` 遮罩。主图已经写入，遮罩尺寸错误时，[Layer.loadImages](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L2367-L2429)还没来得及重设裁剪区、显示矩形、图像偏移和点击区域图。游戏捕获异常后仍能操作这个图层。

举例来说，旧图宽 128，新图宽 96。游戏按旧裁剪区填充第一行，原来的 Web 实现会把余下的 32 个像素写到第二行。翻转同一图层时，左侧 24 像素宽的按钮应该移到第 72 至 95 列，原实现将点击区域移到了第 104 至 127 列。

- [绘图位图](../../src/engine/graphics/bitmap.ts)保留脚本可读的 `clip`，矩形填充、复制、仿射绘制、文字、灰度、伽马与[模糊处理](../../src/engine/session.ts)只写裁剪区与实际图像的交集。提交给渲染器的更新区域也受此限制。[原版范围检查](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerBitmapIntf.cpp#L226-L235)在位图一级执行。[单点写入](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerBitmapIntf.cpp#L322-L352)仍先检查图层裁剪区，点在区内但超出主图时报告 `TVPOutOfRectangle`，不会分离共享像素。
- [原版水平和垂直翻转](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L4664-L4699)给两张图传入同一主图矩形。[点击区域图](../../src/engine/graphics/province.ts)按自己的行距翻转矩形内的字节，保留边缘和共享副本。旧点击区域图太小时，[主图已翻转](../../src/engine/scene/layers.ts)，随后按[原版边界检查](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerBitmapIntf.cpp#L3843-L3917)抛出 `TVPSrcRectOutOfBitmap`，不进入成功时的 `imageModified` 赋值和重画。
- [快照和图层合成](../../src/engine/scene/completion.ts)在复制与混合前裁去主图实际范围外的源区域。旧偏移或旧显示矩形使局部没有图像时，[显示](../../src/engine/scene/composer.ts)使用图层合成，避免把纹理最外一列或一行重复到空白处。子图层仍可在自己的可见范围内作画。完整图像重新覆盖显示范围后可以恢复直接提交纹理。
- [模糊错误](../../src/engine/graphics/processing.ts)沿用[原版消息](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerBitmapIntf.cpp#L3784-L3818)，区分半径为 Win32 最小整数造成的中心点不在范围内、采样区达到 2²⁴ 个像素两种情况。裁剪后为空则不进行模糊。[图层加载绑定](../../src/engine/tvp/layer.ts)对省略和显式 `void` 的色键使用[原版默认值](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L6899-L6910)，避免误读游戏自行定义的 `layer.clNone`。

## 托管验证安排

1. [七个共用场景](../../tests/helpers/image-recovery.ts)使用独立生成的完整 BMP 和尺寸不符的遮罩，进入 [Windows 2.32r2 对照](../../tests/probes/transition-sdk.ts)与 [Web 集成](../../tests/integration/image-recovery.test.ts)。检查主图缩小、放大、存档缩略图、跨行写入、图像效果、空裁剪区和同名色键。实际观察需与预期逐条比对。
2. [位图和合成检查](../../tests/conformance/image-recovery.test.ts)比较十种写入的像素与更新区域，检查单点失败时的共享关系、翻转失败后的旧加载请求和模糊错误。在常规与低内存模式下保留负偏移，比较不透明和透明子图层的快照、软件帧与显示帧。
3. [浏览器场景](../../tests/browser/image-recovery.spec.ts)打包成压缩 XP3。点击旧按钮位置应落到海面，再点击金色标记进入 KAG 东线。检查显示区右侧及下方的底色、真实输入、修复图像后的点击区域释放，以及重开后的标签、截面像素和书签字节。源码和字节码各用 Asyncify、JSPI 运行。

## 第 332 批新增报告

[Tests 416](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273) 对应 `47df7083`。快照中 89 个作业有 60 个成功、21 个失败、1 个取消、7 个尚无结论。新增四组共 858 项通过，没有失败、跳过或重试。两批新增浏览器报告均核对了制品摘要、提交和构建来源、运行与尝试编号、计划、开始及结束标识。

| 分组 | 通过 |
| --- | ---: |
| [Firefox 普通 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17466340352) | 243 |
| [WebKit 普通 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17465801205) | 243 |
| [WebKit 普通 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17464363268) | 242 |
| [Firefox 游戏库 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17462704074) | 130 |

合并[此前结果](348-kag-callbacks-and-embedded-expressions.md)，普通浏览器收到 15/20 组，共 4666 项，4625 项通过、33 项失败、8 项跳过。Chromium 与 Firefox 各 1963 项，文件、行号和完整标题一致。WebKit 已收到的 740 项均在同一清单内。还缺 WebKit 普通第 2、5、6、7、8 组。游戏库收到 3/5 组，Chromium 和 Firefox 分别通过 253/253，WebKit 缺两组。离线应用通过 68/68。保留工具类型检查、独立兼容和 Node 集成的失败及缺项。

## 第 282 批新增报告

[Tests 366](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957) 对应 `81de5bad`。快照中 81 个作业有 37 个成功、18 个失败、2 个取消、3 个跳过、21 个尚无结论。新增普通浏览器 6/20 组，共 1706 项，1676 项通过、26 项失败、4 项跳过，没有重试。此前的离线应用为 46/46，尚缺 WebKit。

| 分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [Chromium 普通 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17463968889) | 410 | 6 | 0 |
| [Chromium 普通 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17465831315) | 432 | 1 | 4 |
| [Firefox 普通 5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17463248712) | 182 | 2 | 0 |
| [Firefox 普通 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17464939410) | 226 | 6 | 0 |
| [Firefox 普通 7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17466030585) | 212 | 1 | 0 |
| [Firefox 普通 8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17463819513) | 214 | 10 | 0 |

按浏览器、套件、文件和完整用例名比对，26 项失败中 21 项在第 332 批通过。仍然失败的五项均在 Firefox，包括四项切页配乐和一项 `inherited` 影片时钟校准。[第 338 批](338-stationary-cursors-and-smooth-choices.md)增加了真实单击计数和延长暂停录音的检查，仍待取回。

[Node conformance 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/job/156974625264)在执行中取消。[报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17464478032)列出 295 个文件，291 个文件成功，3 个失败，`video-clock-presentation.test.ts` 没有文件结束记录。TAP 只输出到第 2611 项，未产生汇总。独立事件日志保留 10993 条记录，排除文件级记录后，已结束的用例中 3121 项通过、20 项失败、6 项跳过。两份记录有重叠。

- 光盘多区段用例的 15 项失败均为缺少输入文件，9 项找不到 `source.iso`，6 项找不到 `bytecode.iso`。
- 4 项定时文字用例在独立制片后的章节标记检查处失败。另有一项变帧率暂停定位期望读取两次，实际只读一次，见[当批断言](https://github.com/fenghengzhi/krkr2-web/blob/81de5bad3b066d1563f95a8c5bd4842d4af0a2bc/tests/conformance/video-paused-seek.test.ts#L576)。
