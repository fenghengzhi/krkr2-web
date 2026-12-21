# 第 311 批　图层像素读写、区域命中和错误文本

本批改动待 GitHub 托管验证。当前原版依据来自 2.32stable 源码，2.32r2 实际观测仍需本批 Windows 报告。

## 读写哪一层

游戏可以把某张图层的方法重新绑定到另一张图层上，或在子类中定义同名脚本字段。[原版的六个像素方法](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L6931-L6990)先从调用对象取原生实例，检查最少参数个数。只有用到返回值的读取才转换坐标和访问图像。参数表达式仍由 TJS 求值，例如脚本把函数调用写进坐标时，函数本身照常执行。写入不取决于是否接收返回值。

- [TJS 原生桥](../../native/tjs2/bridge.cpp)对 `getMainPixel`、`getMaskPixel`、`getProvincePixel` 及三个对应写入方法使用实际绑定的 Layer。检查失效对象、所属虚拟机、参数个数和结果位置后再转换参数。读取沿用[第 292 批](292-vertical-dialogue-and-pixel-reads.md)的同步路径。释放队列未清空、图像不可用或宿主拒绝直接读取时，回到可挂起的常规路径。写入始终走常规路径，沿用已有的裁剪、共享图像分离和窗口刷新。
- [图层绑定](../../src/engine/tvp/layer.ts)把相同的接收对象检查用于 `setClip`、`fillRect`、`colorRect`、`drawText`、`loadImages` 和 `loadProvinceImage`。缺少参数时使用当前 `TJSBadParamCount`。绘字时从目标图层取得字体状态。这些操作与六个像素方法都不再按脚本可写的 `__id` 选择目标。其他尚未调整的 Layer 接口仍有使用该字段的地方。
- [运行时](../../src/backends/script/tjs-wasm/runtime.ts)识别可选的 `krkr_layer_pixels_version`。新版构建在清单中标为 `nativeLayerPixels: 1`。旧内核使用脚本实现，仍可读写三种平面，无法在脚本方法内部区分调用者是否丢弃结果。

## 图像边界

[原版读取和写入](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L2460-L2538)区分没有主图、没有区域图和越界。主图与遮罩在需要读取却没有图像时报告 `TVPNotDrawableLayerType`。区域图不存在或读取坐标在图外时返回零。写区域图会先尝试分配图像，再检查裁剪矩形。区域图尺寸可能小于图层保留的裁剪范围。落在裁剪框外的写入跳过，框内但超出位图的写入由[原版位图](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerBitmapIntf.cpp#L296-L352)报告 `TVPOutOfRectangle`。

[主图和遮罩](../../src/engine/graphics/bitmap.ts)以及[区域图](../../src/engine/graphics/province.ts)在相应边界保留该消息编号，脚本可以通过 `System.assignMessage` 改写提示。没有激活脚本运行时时仍保留可读的诊断。

## 托管检查

1. [七组共同输入](../../tests/helpers/layer-pixels.ts)检查丢弃返回值时的参数副作用、参数不足、错误的接收对象、字节串转整数、缺图与越界、重新绑定、共享图像和裁剪。加入[Windows 原版顺序记录和摘要](../../tests/probes/transition-sdk.ts)，每项要求恰好一条观测且内容一致。Web 端在[完整会话](../../tests/integration/layer-pixel-read.test.ts)与[浏览器](../../tests/browser/layer-province.spec.ts)复用相同输入。
2. 用源码和字节码分别验证同步读取与普通读取。记录调用次数，确保被丢弃的读取和前置错误均不访问像素。交换脚本编号后检查真实读写目标，失效后调用此前保存的读写方法。另用缺少可选入口的内核检查旧路径。
3. [区域图回归](../../tests/integration/layer-province.test.ts)在同一张没有主图的图层上分别丢弃和读取结果，保留读写拒绝、区域字节和裁剪检查。浏览器写入点击区域时故意将脚本编号指向背景，随后核对背景未改变，通过真实点击检查缩放前后的事件目标。[文字绘制](../../tests/integration/layer-text-contract.test.ts)核对游戏自定义的参数错误。以上会话用例均纳入[Asyncify 和 JSPI 专项](../../.github/workflows/test.yml)。

## 本轮取回的 GitHub 结果

承接[第 310 批](310-opening-rewind-and-native-traps.md)。以下为首次尝试的 GitHub 作业与 Playwright 注解。公开附件下载服务多次返回 HTTP 500，GitHub 归档接口对匿名读取返回 HTTP 401。因此下表和已核验的逐项日志分开统计，尚未核对这四份归档的摘要、计划、开始和结束编号。

| 批次和作业 | 注解通过 | 注解失败 | 待取回日志 |
| --- | ---: | ---: | --- |
| [275 Firefox 普通 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/job/156420937642) | 231 | 16 | [日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17394940976) |
| [275 Firefox 游戏库 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/job/156420937702) | 114 | 8 | [日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17395560170) |
| [294 WebKit 普通 7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/job/156395206830) | 228 | 2 | [日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17394757594) |
| [294 WebKit 游戏库 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/job/156395206776) | 126 | 0 | [日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17394836341) |

[第 275 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728)提交 `e51d73b5`，已成功 41 个作业、失败 23、取消 1、跳过 3、未结束 11。Firefox 普通失败涉及 KAG 宏目录、返回栈、分支标志和文字处理，各 4 项。游戏库失败涉及 PKZIP 自定义入口、CloneCD 和 Nero 光盘。按 Firefox、文件和完整用例名，与第 294 批逐项结果对照，24 项各有唯一的通过记录，不改变旧提交的失败判定。

[第 294 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806)提交 `a55206de`，已成功 62 个作业、失败 14、取消 1、跳过 3。快照中仅剩 [WebKit 普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/job/156395206831)未结束。此前已核对普通 18/20 组与游戏库 4/5 组的逐项日志。[原版 SDK 主作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/job/156392233126)中的图层与转场准备、运行、比较步骤均成功，SLI 和 WAVE 对照步骤失败。该版本没有本批新增的七项像素对照。

WebKit 第 7 组两项均为 Asyncify 源码。延迟片头的混合画面要求后续画面蓝通道大于 240，实际为 1。[第 297 批](297-cutscene-opening-and-final-cue.md)已经要求看见蓝色帧后才放行，仍需其运行结果。另一个多轨影片的图层模式用例在 12 秒内没有出现 `window-attention-ready-10`。启动脚本包含打开影片、暂停、定位、换配音和两份参照影片，现有注解不能确定卡在哪一步。仍需[第 7 组详细记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17395555251)。

[第 310 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50698765843)提交 `f2a4f54e` 在取回时仍待调度。第 276 至 283 批及第 295 至 309 批也未开始。未结束、取消和缺报均未计作通过。
