# 第 274 批　图层间绘制与图像共享

## 游戏画面

图鉴、人物立绘和选章按钮会把同一张图复制、缩放或旋转到其他图层。游戏可以先用 `assignImages` 共享图像，再改写原图。分组图层 `ltBinder`、`ltEffect`、`ltFilter` 平常没有主图，取得共享图像后可作为绘制来源。此时 `operateRect`、`operateStretch` 和 `operateAffine` 的 `omAuto` 按 `omOpaque` 处理。参见原版的[图像赋值](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L2085-L2124)、[自动模式](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L1375-L1414)与 [Web 混合模式](../../src/engine/graphics/blend.ts)。

[16 个 Layer 方法](../../src/engine/tvp/layer-transfers.ts)包括前后移动、图像赋值、矩形复制与合成、缩放和仿射绘制。按原版[移动](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L6824-L6862)、[绘图入口](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L7168-L7740)和[赋值入口](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L8014-L8035)的顺序检查接收对象、最少参数个数和来源，再转换坐标。旧接口的整数坐标、模式、采样类型和不透明度先取有符号低 32 位。仿射矩阵和三点坐标仍用实数。Web 的 `stretchCopy`、`operateStretch` 保留附加的滤镜系数。

[脚本桥](../../native/tjs2/bridge.cpp)查找对象登记的原生 Layer 实例。即使脚本改写了 `__id`、提供同名属性或把来源绑定到另一个上下文，也按来源对象本身取图。可直接读取时复用当前虚拟机的图层状态检查。暂停、待提交写入或无法确认状态时走普通宿主调用。[会话](../../src/engine/session.ts)区分错误的接收对象、参数不足、非对象来源和非 Layer 对象。游戏通过 `System.assignMessage` 定制的错误信息仍生效。这里仅调整上述方法和共用的对象检查，其他 Layer 属性仍有使用脚本字段的路径。

- [矩形合成](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L4093-L4230)中，`pileRect`、`blendRect` 先检查绘图面。`operateRect` 先裁剪目标，空区域直接返回。有交集时先检查混合模式与绘图面，再检查目标和来源的主图。`piledCopy` 保留先检查两张图的行为。
- [仿射绘制](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L4361-L4610)报告具体方法的绘图面错误。8 个旧接口在显式传入非 `void` 的旧透明度保持参数时，按原版方法名和参数位置发送警告。透明度保持由 `holdAlpha` 决定。日志处理函数在绘制前执行，可改变图层、抛出异常或释放对象。回调返回后重新检查两张图所在的图层，避免向已释放的图层写入。

[消息接口](../../native/tjs2/tvp-messages.cpp)增加对 `TJSNativeClassCrash` 的原样读取。`nativeMessages` 版本升至 4，构建清单和实际内核都在创建虚拟机前检查版本。[浏览器加载测试](../../tests/browser/tvp-messages.spec.ts)检查版本缺失、旧版和未知版本均不能启动脚本，再恢复原清单重新启动。Worker 协议仍为 83，TJS ABI 仍为 5。

## 待托管验证

1. [Windows 原版对照](../../tests/probes/transition-sdk.ts)与 Web 共用[9 组脚本](../../tests/helpers/layer-transfers.ts)，检查借用方法、缺参、空值、数字、伪造对象、裁剪顺序、警告、共享图像和大整数。原版 `assignImages` 在空对象分支没有初始化来源指针。该方法的 `null` 输入只在 Web 检查，预期报告 `TVPSpecifyLayer`。其余 15 个方法在两端都检查 `null`。对照文件为 `native-events.txt` 和 `comparison.json` 的 `layerTransfers`。
2. [脚本集成](../../tests/integration/layer-transfers.test.ts)使用 Asyncify、JSPI、源码、字节码以及直接和可挂起的对象读取路径。另查调换图层编号、重复复制、日志回调改图、异常和释放两端对象。见 `game-text-units.tap` 与 `game-text-units-jspi.tap`。[错误消息](../../tests/conformance/tvp-messages.test.ts)另查原生上下文错误的自定义译文。
3. [浏览器图鉴](../../tests/browser/layer-transfers.spec.ts)用鼠标切换三张卡片。取得共享图像后把来源改成绿色，对每页 96 × 64 画布上的复制、放大、旋转、裁剪边界、按钮和背景逐像素比较。保留 RGBA、截图和 `layer-transfer-log`。

以上是第 274 批待验证的行为。下方记录来自其他提交。

## 第 246 批新增的历史结果

[Tests 第 330 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629)第 1 次尝试，提交 `593d427d4823a807b9c1ab4a47b0e5086829c97e`。本次取回 8 份事件日志和 4 份完整报告，12 份 ZIP 的 SHA-256 都与发布值相同。新增事件日志中每组的计划、开始和结束编号一致，无重试。与[上次取回的两组普通浏览器结果](273-selected-save-export.md)合并后，普通浏览器共收到 9/20 组。各浏览器已收到的组之间没有重复的用例编号。

| 普通浏览器 | 已收到的分组 | 通过 | 失败 | 跳过 | 尚缺分组 |
| --- | --- | ---: | ---: | ---: | --- |
| Chromium | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17216976761)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17216261141)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17216827872) | 1224 | 2 | 4 | 2 |
| Firefox | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17215843447)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17215982987)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17216435737)、[6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17216927523)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17216062538) | 996 | 17 | 1 | 2、3、7 |
| WebKit | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17217910795) | 205 | 2 | 1 | 2 至 8 |
| 已收合计 | 9 组，共 2452 项 | 2425 | 21 | 6 | 11 组 |

[Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17217866052)通过 209/209。[完整报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17217940863)中两种虚拟机和两种脚本格式的 4 次 WORM 追加光盘启动，最后一次 `routeState()` 均返回 `east|*east|file://./g/release/routes.xp3#route.ks|route.ks|route.ks`。4 次换盘重开后的 `swapState()` 均为 `*arrival|2|0|42`，各自的书签长度均为 23698 字节。两组观察中的错误列表都为空。[第 245 批](272-udf-metadata-recovery.md)同一浏览器的 6 项失败没有在这次重现。另收齐 [Firefox 普通第 8 组完整报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17216766881)，包含配乐循环、定位和窗口输入，204 项通过。

- Chromium 第 4 组新增 1 项影片首帧恢复失败，4 项声音焦点检查跳过。Firefox 第 6 组的 `video-audio-handoff` 和 `video-audio-tracks` 各失败 8 项。这两组只查看了事件日志，未据此判断失败原因。
- [Firefox 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17215564080)的 JSPI 字节码声道布局用例等待 12 秒后仍显示“声音已静音。”。播放器和菜单已经就绪，尚未记录播放曲目。按钮操作后续有[第 258 批调整](258-sound-and-video-controls.md)。
- [WebKit 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17218310041)的 Asyncify 字节码去加重用例在第一段 AudioWorklet 录音时超时，没有样本。字体用例在 24 像素、45 度、样式 1、无阴影的整幅比较中，仅两个像素的透明度各差 1，首个差异位于 (295, 258)。未放宽比较条件。Firefox 和 WebKit 第 1 组还各跳过 1 项拖放能力检查。

第 246 批仍缺 Node 主套件、其余 11 个普通浏览器分组、Firefox 和 WebKit 游戏库以及 WebKit 离线应用。取回时整批尚无最终结论。第 247 批至[第 273 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971)也待按提交取回。
