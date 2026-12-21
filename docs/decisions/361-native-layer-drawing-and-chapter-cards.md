# 第 361 批　图层绘制、连续对白与选章卡片

本批实现和新增用例待 GitHub 托管验证。

## 绘制时使用哪个图层和哪些参数

在 TJS 里，`&global.chapterBrush` 可以把属性本身传给函数。脚本包装函数从变长参数数组再次取值时可能触发 getter。原版直接读取传入的变体。对同一属性对象，转成整数或实数应抛转换错误，转成布尔值则应检查对象是否为空。两条路径都不能运行 getter。这个区别会影响裁剪、写像素和描字前的状态。

- [原版图层位置和绘制](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L7013-L7163)、[图片读写](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L6886-L6930)和[图像处理及更新](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L7742-L7864)按实际接收对象、参数个数和类型选择操作。新的 [23 个原生方法](../../native/tjs2/layer-drawing.inc)与六个像素方法共用接收对象检查。提取方法后用 `incontextof` 重新绑定，操作跟随新图层。脚本改写公开的 `__id` 不改变实际目标。
- `setPos` 只有恰好四个实参且宽、高均非 `void` 才修改尺寸。额外传参时只转换坐标。`setClip` 与 `update` 可以省略整个矩形。`adjustGamma` 无参时直接返回。坐标、颜色和阴影偏移在交给宿主前保留低 32 位。`loadImages` 在脚本丢弃返回值时仍完成装载，返回元数据的临时引用随调用释放。
- [文字绘制](../../native/tjs2/bridge.cpp)按实际图层取字体。单字缓存命中后先结束对字体字段的借用，再检查取消和 8 毫秒时间片。未命中仍走可挂起的宿主调用。新内核导出 `krkr_layer_drawing_version`，清单标为 `nativeLayerDrawing` 第 1 版。[旧内核](../../src/engine/tvp/layer.ts)沿用脚本实现，显式属性参数仍有上述限制。图层间区域复制、拉伸及仿射操作沿用现有接口。

## 验证安排

- [Windows 原版对照](../../tests/probes/transition-sdk.ts)、[Node 集成](../../tests/integration/layer-controls.test.ts)和浏览器共用[四组观察](../../tests/helpers/layer-controls.ts)。检查全部方法在错误接收对象上先报实例错误，十个数值位置转换失败后不读属性、不改画面，再检查重新绑定后的矩形、裁剪与颜色，以及使用和丢弃 BMP 装载结果的两次读回。
- [连续对白](../../tests/integration/kag-text-units.test.ts)在启用和隐藏新版本导出的情况下分别比较普通绘制和缓存绘制的 BMP 文件。另一项用例在真实缓存命中至少 32 次后暂停，检查 20 毫秒内绘制计数不变。恢复并再次命中至少 32 次后暂停、停止，检查脚本中断以及句柄和其他资源清理。
- [选章卡片](../../tests/browser/layer-province.spec.ts)先检查两张卡片共用的蓝色底图。点击右侧卡片，分离底图，在裁剪范围内填色、绘字、保存 BMP。停止后重新打开同一个游戏，直接装载图片。两次均检查左卡、右卡边框、内部颜色和字形亮点，比较整张画布的 RGBA，保留两幅截图。源码与字节码分别使用 Asyncify 和可用的 JSPI。

## 上次提交及历史结果

取回时，[第 360 批 Tests 444](https://github.com/fenghengzhi/krkr2-web/actions/runs/50900834773) 对应 `e40a611f`，仍在等待调度。[第 282 批 Tests 366](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957) 最终失败，仍缺 [WebKit 第 3 组逐项日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17477269304)。公共制品下载重试返回 HTTP 500，保存[上次已取回的结果](360-paused-opening-and-offline-media.md)。本次新增数字来自 GitHub 作业摘要，取消、缺报和未运行均不计入通过。

### 第 333 批

[Tests 417](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689) 对应 `a8c27886`，取回时排队，登记 139 个制品。

- [WebKit 普通 2/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070645894)摘要 243 项通过，[逐项日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17481355603)待取回。普通组摘要累计 16/20 组，4923 项中 4881 项通过、33 项失败、9 项跳过。其中已有完整日志的 4 组共 897 项通过、15 项失败。游戏库摘要 3/5 组共 506 项通过，离线应用摘要共 67 项通过、1 项失败。
- [独立 WebKit 兼容作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070645485)的游戏、图形和升级步骤成功，类型检查失败，仍报告 `flac-disc.test.ts` 第 277 行重复声明 `tagged`。[第 336 批](336-font-measurement-and-native-rectangles.md)已改名。待取回[兼容报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17480296610)和[清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17480521182)后按用例名统计。Chromium 和 Firefox 各通过 32/32。

### 第 283 批

[Tests 367](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071) 对应 `0fdf7117`，取回时排队，登记 95 个制品。新增普通浏览器 6 组摘要合计 1721 项通过、31 项失败、1 项跳过。

| 作业 | 通过 | 失败 | 跳过 | 待补取逐项日志 |
| --- | ---: | ---: | ---: | --- |
| [Chromium 1/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100313922) | 436 | 17 | 0 | [17481455462](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17481455462) |
| [Chromium 3/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100313838) | 409 | 7 | 0 | [17479083145](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17479083145) |
| [Firefox 1/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100313825) | 235 | 0 | 1 | [17480726095](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17480726095) |
| [Firefox 4/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100313831) | 243 | 4 | 0 | [17481620353](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17481620353) |
| [Firefox 5/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100313813) | 182 | 2 | 0 | [17477969861](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17477969861) |
| [Firefox 7/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100313728) | 216 | 1 | 0 | [17480788752](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17480788752) |

- Chromium 第 1 组有 16 项 KAG 条件栈、控制属性、宏书签及目录失败。另一项换入字体后字宽应为 18，实测 13。后续修改见[书签回调](286-kag-bookmark-returns.md)、[换入字体](288-cutscene-clocks-and-font-changes.md)和[同数量字体替换](294-kag-console-and-font-replacement.md)。这些记录不能确认后续版本已通过。
- Chromium 第 3 组和 Firefox 第 5 组各有两项存档导出与恢复失败，参见[第 287 批](287-dialogue-video-and-save-recovery.md)。Firefox 第 4 组四项原版存档读回未见 `native-save-read-46`。
- Chromium 第 3 组另有一项影片音量和四项带字幕章节的换音轨失败。Firefox 第 7 组直接校准 `inherited.mp4` 时第一个播放器没有给出首幅画面。
- [Node conformance](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100312773)在执行测试步骤时取消，随后核对计划文件的步骤失败。[报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17481135410)待补取。上次记录的 Node 集成退出码 143、Linux WebKit 直接运行 5 项失败、Chromium 和 Firefox 离线应用各通过 23 项仍保留。
