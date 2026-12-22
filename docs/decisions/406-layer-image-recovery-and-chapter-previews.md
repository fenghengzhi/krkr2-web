# 第 406 批　加载失败后的图层尺寸和章节预览

本批实现和新增用例待 GitHub 托管验证。下文的运行记录均来自较早提交。

## 为什么改宽度会影响点击区域

[第 349 批](349-layer-recovery-after-mask-errors.md)中的地图换图时，主图已经写完，伴随遮罩的尺寸检查失败。游戏捕获异常后仍保留上一次的显示区域、裁剪区和点击区域图。此时重新排版或调整图片大小会产生不同结果。

[原版显示尺寸处理](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L1835-L1871)只在宽高真的变化时调整位图。[单轴和双轴设置](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L2221-L2309)分别处理图片偏移和显示区域。如果显示区域缩小，原版先执行[显示尺寸变更](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L2312-L2337)，按宽、高依次补齐位图。每一步都可能裁掉一部分点击区域。举例时，旧显示区域和点击区域图为 5 × 3，失败后主图为 3 × 2，原来的点击区域图右下角值为 15。下表各行从同一状态独立开始。

| 操作 | 显示区域 | 主图 | 预期影响 |
| --- | --- | --- | --- |
| `setPos(9,11,5,3)` | 5 × 3 | 3 × 2 | 只移动图层，保留旧裁剪区和修改标志 |
| `imageWidth=6` | 5 × 3 | 6 × 2 | 高度和垂直偏移保持原值 |
| `imageHeight=4` | 5 × 3 | 3 × 4 | 宽度和水平偏移保持原值 |
| `imageWidth=4` | 4 × 3 | 4 × 3 | 先扩为 4 × 2，第三行热点清零 |
| `setSize(6,4)` | 6 × 4 | 6 × 4 | 中间经过 6 × 2，原右下角清零 |
| `setImageSize(6,4)` | 5 × 3 | 6 × 4 | 直接调整两轴，原右下角仍为 15 |
| `imageWidth=0` | 0 × 3 | 3 × 3 | 先补齐旧显示高度，随后抛出空图错误 |

[图层实现](../../src/engine/scene/layers.ts)先算出最终尺寸和第一次扩展保留的范围。[点击区域复制](../../src/engine/graphics/province.ts)只复制这部分数据，避免分配中间整图。主图与点击区域一起计入原有的 64 MiB 预算。[一致性用例](../../tests/conformance/image-recovery.test.ts)检查共享图层、未完成的解码、错误前后的位置和预算。四参数 `setPos` 的负宽高先触发 `TVPInvalidParam`，此时主图层尚未移动。

## 游戏读取图片信息和保存章节

[原版读取元数据](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/GraphicsLoaderIntf.cpp#L2518-L2547)每次生成新的字典，包括命中缓存时。[原版返回值](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L6898-L6917)直接接收对象指针。[原生绑定](../../native/tjs2/layer-drawing.inc)和[脚本兼容路径](../../src/engine/tvp/layer.ts)保留空的 `ObjThis`，无元数据时返回 `null`。

[图片保存](../../src/engine/storage/image-writer.ts)沿用 Web 支持的 BMP、PNG、TLG 格式。格式无效时，按照[原版错误顺序](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/GraphicsLoaderIntf.cpp#L580-L601)使用 `TVPInvalidImageSaveType` 和游戏提供的完整格式名。缺少可绘制主图时仍先报 `TVPNotDrawableLayerType`。[缓存检查](../../tests/integration/processed-image-cache.test.ts)要求错误格式保留旧文件和已预载的图片，并与打开后编码失败的情况分别检查。

[共用观察脚本](../../tests/helpers/image-recovery.ts)从 7 组增至 17 组，交给 [Windows 原版](../../tests/probes/transition-sdk.ts)和 [Web 集成测试](../../tests/integration/image-recovery.test.ts)。Web 覆盖原生绑定、旧脚本路径、源码、字节码以及 Asyncify 和 JSPI。

[浏览器场景](../../tests/browser/image-recovery.spec.ts)从压缩 XP3 打开地图。玩家点到海面时不产生章节存档，点中金色标记后保存东港书签和 96 × 32 的 BMP。随后用不支持的格式覆盖同一文件，要求游戏收到自定义错误。重新打开游戏后对比书签、预览文件、地图和预览像素。预览显示原来的金色标记，下方显示抵达东港的绿色图条。

## 本次取回的历史记录

[第 379 批 Tests 463](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046) 对应 `9132a4e1`。取回时 89 个作业中 54 个成功、14 个失败、1 个取消、10 个执行中、10 个排队。本次新增六份普通浏览器日志，均核对了归档摘要和提交。

| 浏览器和已取回分组 | 通过 | 失败 | 超时 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| Chromium [3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17557656351)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17555852793) | 1027 | 20 | 4 | 6 |
| Firefox [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17557542232)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17557100859)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17555743330)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17556278514) | 964 | 13 | 0 | 1 |
| 合计 6/20 组 | 1991 | 33 | 4 | 7 |

两个浏览器各有 4 项屏幕尺寸、4 项图片预载和 4 项长音频循环失败。Chromium 另有 8 项分片影片时长失败和 4 项文字装饰超时。Firefox 另有 1 项影片呈现校准失败。离线应用仍为 2/3 组 48/48。[集成文件覆盖](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/job/157714365556)失败，收到 222/296 个文件。第 2 组以 143 退出。[系统 WKWebView](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/job/157709104573)未获得托管机。

[第 390 批 Tests 474](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752) 对应 `cfaa2df2`。取回时 63 个作业成功、18 个失败、7 个取消、1 个执行中。Chromium 和 Firefox 各自通过屏幕尺寸 9/9、图片预载 8/8、文字装饰 5/5、旧地图场景 4/4。分片影片、长音频循环和 Firefox 的影片呈现校准仍有失败。

普通浏览器仍为 15/20 组，5010 项通过、31 项失败、9 项跳过。游戏库已收 4/5 组 664/664，离线应用已收 2/3 组 47/47。WebKit 普通[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/job/157645442514)也未获托管机，[第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/job/157645442357)当时仍在执行。第 380 至 387 批及第 391 至 [405 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51085235410)结果仍待取回，未将缺报或取消计为通过。
