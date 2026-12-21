# 第 336 批 · 旋转文字、矩形对象和选项点击

## 文字选项

[浏览器场景](../../tests/browser/rect-layout.spec.ts)使用已有的 `narrow.ttf` 在 240 × 96 的窗口绘制 `AV`。游戏临时覆盖全局 `Rect`，查询文字边界后把矩形平移到绘制位置，再裁掉左右两侧。原始矩形应为 `(0,2,18,16)`，可选区域为 `[16,28) × [14,28)`。左侧部分可见文字在可选区域之外。

用例从真实画布的左右两侧分别点击一次，再点击区域内部。前两次须收到输入但不选中。第三次应只改变宽 12、高 14 的区域。检查覆盖周围 24 × 24 像素的所有 RGBA 通道，截图随报告保存。源码与字节码分开启动，分别使用 Asyncify 和可用的 JSPI，停止时检查窗口清理。本批的结果等 GitHub 托管机返回。

## KRKR2 2.32 的字体行为

- [原版文字大小与旋转](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/LayerBitmapImpl.cpp#L2553-L2629)先得到整数字宽和字高，再按[字体弧度](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/LayerBitmapImpl.cpp#L1932-L1964)计算水平和垂直分量。原来 Web 包装函数会调用游戏可改写的 `global.Math`。[四个投影查询](../../src/engine/graphics/font.ts)现在使用引擎自己的三角函数，按原版的乘法顺序求弧度，保持实数结果和负纵向步长。绘制落点继续单独取整。
- [原版构造和方法](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L9627-L9808)要求先把 `new Font(layer)` 的参数转换为对象，再检查图层身份。原生桥保留整数转对象错误和错误图层两种消息。借用字体属性时，缺少原生字体的接收者触发 `TJSNativeClassCrash`，已有字体的源层被回收仍报告生命周期错误。
- [原版字体列表和选择](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/LayerBitmapImpl.cpp#L1999-L2035)都会先应用当前字体。[会话](../../src/engine/session.ts)统一处理列表、选择、预渲染映射和字形边界。字体变化时先将当前位图从共享图像分离，取消对话框不恢复旧的共享关系。丢弃字形查询的返回值仍跳过测量。新增用例在对话框尚未返回时读取位图占用，检查其他副本的像素与最终释放。
- [原版和 Web 共用脚本](../../tests/helpers/font-methods.ts)增加两项。第一项把两层字体设为正负 90 度、载入不同的 TFT 映射，重定义全局 `Math` 后交叉调用查询。第二项将高度和角度属性绑定到另一个字体，再借给普通字典检查错误。原有构造、映射和方法检查继续运行。

## 字形矩形的扩展范围

`Rect` 和 `Font.getGlyphDrawRect` 沿用[第 24 批](024-font-geometry.md)的 Kirikiroid 扩展。几何依据为同一工作区 `kirikiroid2-web/cpp/core/visual` 下的 `RectItf.cpp`、`RectItf.h`、`ComplexRect.h`、`ComplexRect.cpp`，字形查询参考 `LayerIntf.cpp` 的 `GetFontGlyphDrawRect` 和 `getGlyphDrawRect`。这组观察独立于上述 Windows 2.32 字体报告。

[新原生类](../../native/tjs2/rect.inc)把四条边保存在 TJS 原生实例中。派生类可自行定义 `__rectValues`，不会覆盖几何数据。复制和比较读取参数对象，借用方法和属性操作其绑定接收者。计算宽高和平移时先按宽整数运算，再收窄到有符号 32 位。空交集不覆盖原矩形，合并仍按端点极值判断，点命中排除右边和下边。

[桥接层](../../native/tjs2/bridge.cpp)用独立的类创建字形结果。修改全局类名、清除副本、释放图层均不应改变之前得到的矩形。`nativeFontMetrics` 能力从 2 升到 3，旧内核继续使用脚本矩形。`nativeArray` 涉及插件指针，本批保留显式不支持错误。

- [独立数据](../../tests/fixtures/font-geometry/reference.json)含 337 组矩形和 25,200 组字体坐标。两种虚拟机均运行矩形测试。[几何测试](../../tests/conformance/font-geometry.test.ts)另查分数步长及投影取整后的坐标。
- [会话用例](../../tests/integration/rect-layout.test.ts)覆盖原生接收者、重映射错误、派生类、整数回绕、无图像图层、丢弃结果、共享像素和停止释放。[旧内核用例](../../tests/integration/font-result-use.test.ts)分别检查缺失导出和能力版本 1、2。

## 历史托管结果

### 第 330 和第 331 批

[第 330 批 Tests 414](https://github.com/fenghengzhi/krkr2-web/actions/runs/50786505963) 最终失败，制品仍为 39 个。详细分项见[第 335 批](335-transition-clocks-and-rule-planes.md)。

[第 331 批 Tests 415](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933) 对应 `6f2ec897`，取回时尚未结束，已列出 38 个制品。已核对以下五份下载的摘要。

- [工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17439333296)不再报告 `TextDecoder`。当前失败为 `tests/conformance/flac-disc.test.ts` 第 240、277 行的 TS2451。同一测试对原始专辑和临时拼出的跨块样本都使用了局部常量 `tagged`。[本批](../../tests/conformance/flac-disc.test.ts)把后者改名为 `splitUtf8`，保留曲目、BOM、分块、非法编码与取消检查。工具检查和应用构建分别记录，取回时尚无该批应用构建日志。
- [Windows 原版报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17438968176)的通用对照已报告 230 项，匹配 227 项。`pixels-clip` 已匹配，旧版字体方法 3/3。`video-arguments-first` 差异本次发生在 `new VideoOverlay(layer)`，上次为 `new VideoOverlay(42)`。`video-arguments-changed` 仍为 `new VideoOverlay(void)`。原版均返回 `EAccessViolation`。`debug-native-class` 有一个字段实际为 `String`，预期为 `undefined`，待查[第 334 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336)。
- 同份报告的返回对象匹配 12/13。`menu-construction` 的三个构造异常与第 330 批相同。原版 KAG 匹配 204/204，透明转场 81/81，静止指针和事件动作报告完整。Windows 声音匹配 60/77，仍有 17 项 DirectSound 相关失败。
- [启动配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17440340889)匹配 12/12，[Wine 声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17440205971)匹配 77/77，[扬声器布局参考](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17439889616)匹配 12/12。参考数据不能代替浏览器播放结果。

### 第 280 批部分取回

[Tests 364](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570) 对应 `a323270b`。本次补收 10 份普通浏览器、2 份离线应用日志和 1 份 Node 对照制品。合并上次记录，已核对的各组计划、开始和结束用例编号一致。

| 浏览器 | 普通组 | 通过 | 失败 | 跳过 | 离线应用 |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17438934429)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17439501178)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17439849315) | 1270 | 24 | 4 | [23/23](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17438552937) |
| Firefox | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17438484250)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17439322484)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17439331256)、[6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17440401483)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17440216991)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17439772500) | 1303 | 21 | 1 | [23/23](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17439030314) |
| WebKit | [4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17440358437)、[6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17440521072) | 444 | 16 | 0 | [22/22](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17437729764) |

普通浏览器累计 11/20 组，共 3,083 项，3,017 项通过、61 项失败、5 项跳过。离线应用通过 68/68。按浏览器、套件、文件和完整标题比对[第 297 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)，61 项失败中有 56 项同名通过，Firefox 继承的影片时钟校准 1 项和焦点切换时的音量 4 项仍失败。游戏库尚未取回。

[Node 文件清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17439872124)计划 294 个文件，`coverageComplete=false`。多区段光盘有 15 项缺少文件，暂停定位有 1 项画面不符，带时间字幕有 4 项失败。`video-clock-presentation.test.ts` 第 16 项开始后缺少完成记录。该项涉及[第 287 批](287-dialogue-video-and-save-recovery.md)修正的重复画面计数。[第 297 批文件清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17410878868)中这四个文件都已通过，300 个文件全部结束，仍有 `tvp-messages.test.ts` 失败。

[第 335 批 Tests 419](https://github.com/fenghengzhi/krkr2-web/actions/runs/50808495581) 取回时仍在等待执行。本批按一次完整工作流提交，后续取回已结束的结果。排队、中断和缺失报告不计为通过。
