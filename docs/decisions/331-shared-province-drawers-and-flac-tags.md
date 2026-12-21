# 第 331 批　图层点击区域、窗口绘图设备与 FLAC 曲目表

选章界面可以从同一张图片生成多页。原版有时会把一次点击区域修改传给其他页，有时只修改一页。另一个差异出现在游戏为读档确认窗口重建绘图设备后立即查询绘图方式时。本批修改和新增用例等待 GitHub 托管验证。

## 图层共享

[第 311 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50700719887/artifacts/17428549543)、[第 312 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50706554091/artifacts/17430331400)和[第 313 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50708816783/artifacts/17430178041)的原版 `transition/comparison.json` 都记录了同一条 `pixels-clip` 差异。目的层写入颜色、遮罩和编号 `0x123` 后，源层读回 `1122867,73,35`，旧预期为 `1122867,73,41`。三批已有的 `shared-main-province`、`shared-independ`、`shared-reassign` 均匹配，不能把所有赋值都按相同方式处理。

- 原版 [AssignImages](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L2085-L2127) 通过[复制构造](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/LayerBitmapImpl.cpp#L1768-L1780)或[赋值](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/LayerBitmapImpl.cpp#L1857-L1897)共享底图。[8 位 SetPoint](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerBitmapIntf.cpp#L308-L351)直接写入扫描行。主图颜色、遮罩和[区域填充](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerBitmapIntf.cpp#L354-L380)使用可写扫描行，写前会分离。
- [InternalSetImageSize](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L2277-L2336) 先设宽再设高。两个尺寸都缩小时，[SetWidth](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L1924-L1951) 会让新图暂时扩到原来的高度，最后再缩回目标高度。[尺寸改变](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/LayerBitmapImpl.cpp#L1810-L1837)使两层具有独立副本。这解释了原有大显示区域接收小图和同尺寸赋值的不同结果。只缩一维、同尺寸重新赋值和区域填充的细分结果仍需新一轮 Windows 实测。
- [Web 图层](../../src/engine/scene/layers.ts)保留共享关系，[点击区域](../../src/engine/graphics/province.ts)用独立的存储对象表示缩放后的副本，等到实际修改才拆分字节。仅在可能存在副本时查找其他持有层。分配前检查 64 MiB 预算。共享点修改会更新图像版本，阻止同组其他层较早开始的加载覆盖新值。只给实际写入的层设置 `imageModified`。游戏可用 `independProvinceImage()` 主动分离。
- [原版与 Web 共用脚本](../../tests/helpers/layer-pixels.ts)保留原来的裁剪调用，按三次实测更新末字节，增加两条尺寸和写入对照。[内存用例](../../tests/conformance/shared-layer-images.test.ts)覆盖并发加载和超额分配后重试。[相册](../../tests/browser/shared-layer-images.spec.ts)用实际点击核对主动分离的一页和仍共享区域的另一页。

## 绘图设备

- 依据[原版构造、方法和属性](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/PassThroughDrawDevice.cpp#L2239-L2378)，把 `Window.PassThroughDrawDevice` 移入 [TJS 原生类](../../native/tjs2/draw-device.inc)。派生对象首次访问时登记实例，宿主使用弱引用管理释放。调用先检查实际接收者，再转换参数。`interface` 仍返回 Web 实例编号，不暴露内存地址。[宿主](../../src/engine/session.ts)逐次检查编号与对象。播放器和脚本运行时要求 `nativeDrawDevice` 版本 1。
- [选择绘图方式](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/PassThroughDrawDevice.cpp#L1849-L1889)与[重新选择的条件](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/PassThroughDrawDevice.cpp#L2060-L2105)分开处理。[实现](../../src/engine/scene/draw-devices.ts)在 `recreate()` 内按当前主层和目标尺寸立即选择。仅修改偏好、客户区大小或移动画面时保留已有选择。是否需要缩放发生变化时重新选择。缺少主层时返回 0。
- 脚本能区分原大 DrawDib、缩放时的 GDI、显式 GDI、DirectDraw 和 Direct3D。自动模式在无需双缓冲且没有缩放时报告 DrawDib。Windows 按驱动测速选择的场合，Web 固定报告 4。Web 的实际绘图仍由现有软件合成与加速后端完成，自动模式保留逐层提交。这个映射不能说明具体 Windows 显卡的测速结果。
- [Windows 配置对照](../../tests/probes/player-config-sdk.ts)保留旧记录，新增[未绑定设备的对象检查](../../tests/helpers/draw-options.ts)，只比较接口的相等性。[双窗口用例](../../tests/integration/window-draw-device.test.ts)在 Asyncify 和 JSPI 下用源脚本与字节码检查重建、跨对象调用、派生类、窗口销毁和实际提交图层数。[浏览器选章](../../tests/browser/draw-options.spec.ts)继续核对画面、纹理更新和真实点击。

## FLAC 曲目表

第 312、313 批工具类型检查在 `flac-cuesheet.ts` 第 98 行报告 `TS2304`。格式模块没有浏览器的 `TextDecoder` 声明。[标签读取](../../src/formats/audio/flac-cuesheet.ts)改用已有的[严格 UTF-8 解码器](../../src/formats/text/utf8.ts)，去掉一个开头的 BOM，解码期间允许取消。[测试](../../tests/conformance/flac-disc.test.ts)覆盖跨 64 KiB 读取边界的四字节字符、日文文件名、截断、过长编码、代理项和取消原因。标签里的文件名仍只作说明，播放使用实际打开的 FLAC。

## 已取回的历史记录

### 第 279 批

[Tests 363](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285) 对应 `fce1ddcc`，第 1 次运行。取回时 40 个作业成功，26 个失败，3 个取消，3 个跳过，9 个尚无结论。[游戏验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/job/156694105880)、[Node 集成](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/job/156694106258)和 [Node 一致性](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/job/156694106478)均取消。保留[上一批记录](330-native-menu-actions-and-resume.md)。这次新增以下 10 份浏览器报告。核对了制品摘要、提交、运行与尝试编号，各组计划数与结束数一致，均无重试。

| 日志 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [Chromium 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17430151522) | 431 | 14 | 0 |
| [Chromium 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17429727344) | 464 | 27 | 0 |
| [Chromium 第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17430620876) | 394 | 5 | 0 |
| [Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17429879708) | 227 | 8 | 0 |
| [Firefox 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17430444304) | 196 | 17 | 0 |
| [Firefox 第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17428619101) | 212 | 1 | 0 |
| [Firefox 游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17429809987) | 113 | 0 | 0 |
| [WebKit 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17430126977) | 234 | 1 | 1 |
| [WebKit 第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17428664430) | 235 | 5 | 0 |
| [WebKit 第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17430266911) | 202 | 11 | 0 |

累计取得普通浏览器 15/20 组，4181 项中 4071 通过、104 失败、6 跳过。游戏库已收 2/5 组，340 通过、8 失败。离线应用已收两组共 46/46。按浏览器、套件、文件和完整标题与[第 297 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)核对，112 个失败中有 106 个同名用例在另一提交通过。仍失败的有 Firefox 切页音量 4 项、Firefox 继承配置的影片校准 1 项、WebKit 交错影片 `mode2` 换轨 1 项。保留各自的历史结论。

### 第 311 至 313 批

三次均为第 1 次运行，最终失败。下表作业数依次为成功、失败、跳过。

| 运行与提交 | 作业数 | 构建及工具 | 原版对照 | 配置 | Wine |
| --- | --- | --- | --- | --- | --- |
| [Tests 395](https://github.com/fenghengzhi/krkr2-web/actions/runs/50700719887) `8cba66ae` | 30 / 4 / 19 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50700719887/artifacts/17428614840) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50700719887/artifacts/17429710603) | [播放器](https://github.com/fenghengzhi/krkr2-web/actions/runs/50700719887/artifacts/17428549543) | [12/12](https://github.com/fenghengzhi/krkr2-web/actions/runs/50700719887/artifacts/17429291535) | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50700719887/artifacts/17428838765) |
| [Tests 396](https://github.com/fenghengzhi/krkr2-web/actions/runs/50706554091) `3fbb59a3` | 31 / 5 / 18 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50706554091/artifacts/17430024321) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50706554091/artifacts/17429587601) | [播放器](https://github.com/fenghengzhi/krkr2-web/actions/runs/50706554091/artifacts/17430331400) | [0/12](https://github.com/fenghengzhi/krkr2-web/actions/runs/50706554091/artifacts/17429563105) | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50706554091/artifacts/17430630848) |
| [Tests 397](https://github.com/fenghengzhi/krkr2-web/actions/runs/50708816783) `cee5ee18` | 30 / 4 / 19 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50708816783/artifacts/17430163281) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50708816783/artifacts/17430751682) | [播放器](https://github.com/fenghengzhi/krkr2-web/actions/runs/50708816783/artifacts/17430178041) | [12/12](https://github.com/fenghengzhi/krkr2-web/actions/runs/50708816783/artifacts/17429748778) | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50708816783/artifacts/17431036196) |

- 三次构建均在 `mp4.ts` 第 284 行遇到 `TS2698`。工具检查另有 `nested-distribution.test.ts` 第 322 至 323 行的推断错误。第 312、313 批另有上述 FLAC 问题。前两处分别在[第 326 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50768382805)和[第 317 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50733387181)修改，改动效果须查相应提交。
- 三次原版 KAG 都是 196/196，普通转场和接口都是 205/208。两项影片参数观察因缺少 `status` 失败，另一项是本文记录的 `pixels-clip`。第 312 批的透明转场仅首项匹配，随后 `fatal|EAccessViolation`，共 1/81。该批 12 项配置也都以相同异常结束。另两批没有透明转场报告。
- 三次 Windows 声音都是 55/72，17 项因 `DirectSoundCreate` 返回 `88780078` 无法取得声音设备。三次 Wine 声音均退出码 0，匹配 72/72。两种环境分别记录。

取回时[第 314 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50711892428)与[第 330 批 Tests 414](https://github.com/fenghengzhi/krkr2-web/actions/runs/50786505963)仍待执行。本批推送后只确认登记，下次取回结果。取消、跳过、未运行及缺少报告的项目均不计为通过。
