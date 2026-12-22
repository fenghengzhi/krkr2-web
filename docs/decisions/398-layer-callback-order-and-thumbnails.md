# 第 398 批　菜单回调中的图层顺序和缩略图

本批改动待 GitHub 托管的 Actions 验证。下方列出的托管结果来自更早的提交。

## 选项在点击过程中换了位置

假设菜单从后往前依次是剧情、选项和遮罩。遮罩在 `onHitTest` 里把剧情移到最上面，然后拒绝这次命中。脚本读取 `children` 时应看到剧情已在最上面。回调里排除遮罩再查询同一点，和本次继续向下查找，仍应命中选项。下一次点击才命中剧情。如果回调把选项从原父层移除后立即挂回去，本次查找应跳过它。

[原版命中查找](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L2839-L2904)倒序访问子层，处理自身前结束对自己子层的访问。相同父层的嵌套访问共用[最外层的顺序](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/ObjectList.h#L115-L147)。[移除](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/ObjectList.h#L231-L296)会同步清掉保留列表里的原位置。[重新设置父层](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L551-L601)会先移除再加入，即使父层没变。公开的[子层数组](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L606-L644)读取当前列表。

[图层树](../../src/engine/scene/layers.ts)按父层保留访问顺序，最后一次访问结束、命中提前返回或异常退出时释放。只保留子层编号，位置、可见性和遮罩像素仍在访问时读取。[启用通知](../../src/engine/input/controller.ts)和[绘制前后回调](../../src/engine/session.ts)正序访问，同一父层下的反向查询共享这个顺序。其他父层和其他窗口独立。

## 截取存档画面

原版[可见子层计数](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L946-L965)和[遮挡范围](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L1708-L1832)读取当前列表。[绘制](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L5652-L5705)则遵循嵌套访问顺序。[合成器](../../src/engine/scene/composer.ts)和[逐区域绘制](../../src/engine/scene/completion.ts)区分这两种读取。脚本在回调内调用 `piledCopy` 时，缓存同时记录当前子层和实际绘制顺序。退出回调即使没有修改位图，下一次请求也能得到更新后的图像。

- [共用脚本](../../tests/helpers/layer-order.ts)增加九项观察，覆盖重排、新增、重新挂回、异常退出、禁用通知、两种绘制回调和两种嵌套截图。截图检查半宽遮罩内外的两处颜色。交给 [Windows 原版](../../tests/probes/transition-sdk.ts)与 [Web 集成](../../tests/integration/layer-order.test.ts)对照。Web 端用 Asyncify、JSPI 各跑源码和字节码。
- [图层用例](../../tests/conformance/layer-visits.test.ts)检查交错访问、窗口隔离、两种转场交换、提前返回和父层销毁，比较缩略图、区域复制、软件画面和分层绘制顺序。
- [KAG 用例](../../tests/browser/kag-layer-order.spec.ts)恢复存档后让遮罩把历史面板置顶。检查内外两次命中、最新列表和下次命中，再看同一像素是否变蓝，用真实鼠标打开历史面板的点击回调。随后恢复按钮，完成转场并选择路线。附件保留通过像素检查的视口截图和首次不符的截图。

## 取回的历史结果

本轮从两次运行的第一次尝试取回新报告。记录归档前对照 GitHub 公布的 SHA-256。浏览器逐组核对运行号、提交、构建、计划用例和结束事件，并按项目与用例检查重复。未收到完整结果的分组不计通过。

### 第 378 批执行中

[Tests 462](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108) 对应 `a4dbea31`。快照中 51 个作业成功、9 个失败、1 个取消、16 个执行中、12 个排队。上次收到的结果见[第 397 批](397-opening-seeks-and-audio-reference.md)。

- [一致性](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17539627468)的 316 个文件全部结束，3525 项通过、1 项失败、7 项跳过。[加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17541055293)的 40 份 TAP 合计 3707 项通过、1 项失败。两处都在 `wave-conditional-unit` 期望 1200 而读到 400。后续改动见[第 388 批](388-streamed-wave-bookmarks-and-cutscene-duration.md)。
- 集成[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17540017236) 482/482、[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17538249630) 610/610、[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17539044574) 650/650，共收到 222 个文件。[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/job/157587477279)退出码 143，仍缺完整报告。
- [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17540440832) 与 [WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17541630115) 的兼容清单各通过 32 项，连同 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17539496963) 共 96/96。[Chromium 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17540995733) 24/24。普通浏览器和游戏库尚未取回。
- [WebKit 切换标签页时的配乐](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17538693510) 6/6。[过场报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17539778813)的继承音轨 57/57、定时文字 4/4。[Wine 声音作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/job/157577676608)在安装 32 位环境时达到 20 分钟上限。[归档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17539498250)包含输入和安装日志，没有播放对照结果。
- 补齐菜单诊断的[默认模式](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17539567460)和[仅 Liftoff](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17538253450)两份归档。两种模式各重复三次，每次进程退出码为 0，登记、开始、通过各 26 项，TAP 各 26/26，没有记录到异常。该提交的[诊断脚本](https://github.com/fenghengzhi/krkr2-web/blob/a4dbea31a6a6a30c185ac6966665444b49b1a847/scripts/run-menu-lifetime-diagnostic.mjs#L173-L186)固定要求 24 项，六次都不满足，汇总 `observedClean` 为假。两项作业保留失败结论，清单检查改动见[第 380 批](380-popup-chapter-drag-and-menu-coverage.md)。

至此该批共核对 33 份归档。

### 第 389 批执行中

[Tests 473](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653) 对应 `a807c02a`。快照中 63 个作业成功、16 个失败、1 个取消、4 个执行中、5 个排队。新收六份分组日志和一份失败附件，累计 51 份归档。

| 范围 | 已收分组 | 通过 | 失败 | 跳过 | 已收用例 |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2144 | 14 | 6 | 2164 |
| Firefox 普通 | 8/8 | 2152 | 11 | 1 | 2164 |
| WebKit 普通 | 1/8 | 273 | 0 | 0 | 273 |
| 普通合计 | 13/20 | 4569 | 25 | 7 | 4601 |
| 游戏库 | 3/5 | 530 | 0 | 0 | 530 |
| 离线应用 | 3/3 | 71 | 0 | 0 | 71 |

- [Firefox 普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17541412188)有 270 项通过、1 项失败。[失败跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17541292470)显示 Asyncify 字节码版 `kag-layer-order` 在 `orderKagSetup()` 返回 `2000001,button` 后就停在第一步。两次元素截图分别用时约 10.08 秒和 10.12 秒。首次比对期望 RGBA 为 `200,60,20,255`，实际为 `16,23,34,255`。旧记录没有同期的画布原始读数，也没有执行后续重排。不能据此认定是回调顺序造成了这次失败。[第 392 批](392-classic-avi-and-opening-recovery.md)已改用视口截图和前后两次画布读取。
- [Firefox 普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17540777326) 271/271，[WebKit 普通第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17540114209) 273/273。游戏库 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17538109685) 265/265，Firefox [第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17538789215) 134/134、[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17540750549) 131/131。WebKit 还有七个普通分组和两个游戏库分组未取回，[兼容清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/job/157562661425)未获托管机。

取回时，[第 379 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046)至[第 387 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50999503641)和[第 390 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752)至[第 397 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51045645448)仍在排队。
