# 第 282 批　复用 KAG 对话中已经绘制的字形

## 快进时仍需等待什么

[第 247 批 Firefox 的记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17226402631)显示，原版教程两次进入自动阅读选项后，按 F 分别没能按时收到第 140、127 次查询的回复。另有一次从书签读回后走到第 4 页，在 180 秒上限内未完成。详见[此前对照](280-startup-colors-and-save-recovery.md)。这些记录没有给出每次调用的耗时，无法确定超时原因。

[第 277 批](277-kag-fast-forward-widths-and-timers.md)已处理重复字宽查询和零间隔定时器。此后即使缓存中已有某个字及其描边，逐字调用 `Layer.drawText` 仍会挂起脚本，进入字体队列并重新选择字体。本批让符合以下条件的单字绘制在同一次脚本调用内完成。对实际游戏的影响要看后续托管报告。

## 复用条件

- [TJS 桥](../../native/tjs2/bridge.cpp)只接受一个非零 UTF-16 单元，沿用测宽时的字体字典读取方式。只借用普通标量，按原调用保留坐标、颜色和透明度等整数的低 32 位。字典含复杂值、脚本暂停、等候写盘或对象回收时沿用完整调用。
- [会话](../../src/engine/session.ts)先检查图层、绘制面和透明度。位图仍须对应同一份像素、字体与映射版本。共享图像首次写入可能涉及内存检查和复制，仍由原路径处理。绘字保留上次测量的文字和尺寸。
- [字体服务](../../src/engine/graphics/fonts.ts)只在队列空闲、系统字体选择仍有效且已有基线度量时查询[字形缓存](../../src/engine/graphics/glyph-cache.ts)。前景与需要的阴影必须全部可用，覆盖样本合计至多 4096 个。检查失败不改变缓存淘汰顺序。字体文件、预渲染字体映射、较大的字形和多个字仍由原路径处理。
- 复用的是无色覆盖率。每次按当前脚本颜色、偏移和透明度先合成阴影，再合成正文。两条路径共用合成和窗口刷新逻辑。预检失败交回原处理器生成游戏可见的错误。绘制开始后发生异常不会重画。连续命中时沿用虚拟机的 8 毫秒时间片，允许暂停和停止。

## 托管验收

1. [桥接用例](../../tests/conformance/immediate-state.test.ts)检查存档写入与绘字顺序、整数截取、退回普通调用、异常后不重放、暂停与取消。[字形](../../tests/conformance/glyph-cache.test.ts)和[度量](../../tests/conformance/text-metric-cache.test.ts)用例检查颜色与偏移、版本变更、配置字体、缓存清理、共享图像和样本数边界。
2. [会话用例](../../tests/integration/kag-text-units.test.ts)在 64 字快进中改变字号。另用 40 次绘字比较两条路径保存的 BMP 字节、共享副本、裁剪区外写入、斜体、系统颜色和负透明度错误。Asyncify 与 JSPI 都检查源码和字节码，查 `game-text-units.tap`、`game-text-units-jspi.tap`。
3. [浏览器用例](../../tests/browser/kag-text-units.spec.ts)从同一个 XP3 启动两次。对照组关闭可选入口，另一组记录请求与命中。普通对话页保留 `clIdle`。描边对话页在点击后调用 `clMinimize` 释放字形，再绘第二页。每页核对文字、剧本行列、三行可见笔迹、整页 RGBA 的 SHA-256 和命中、回退次数。另检查描边页裁剪框外的像素。附件为 `platform-pages`。
4. [原版阅读模式](../../tests/browser/kag-intro-reading-modes.spec.ts)沿用既有按键与超时。取回 `original-reading-modes` 时对照按 F 前后的 `drawRequests`、`draws`、`hostCalls` 和实际进度。一次缓存命中只说明走到对应代码，不能据此判断快进是否恢复。

## 第 247 批最终失败

[Tests 331](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732) 对应 `5f231a33275760c7cb9af21de4957aee03ddd7c1`，第 1 次尝试。本轮补回 WebKit 游戏库两组。两份事件日志和两份完整报告 ZIP 均核对了发布的 SHA-256、运行编号、提交及尝试次数。两组计划、开始和结束标识一致，未发生重试。

| 游戏库 | 通过 | 失败 |
| --- | ---: | ---: |
| Chromium | 213 | 0 |
| Firefox | 212 | 1 |
| WebKit 第 1 组 [事件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17229112554)与[报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17228692931) | 110 | 0 |
| WebKit 第 2 组 [事件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17229613657)与[报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17229982853) | 103 | 0 |
| 合计 | 638 | 1 |

三个浏览器各有 213 个不同的用例标识。按文件、行号和去掉浏览器项目名的标题核对，三份清单一致。[合集内层 ZIP 选择与读档](247-zip-game-editions.md)在 WebKit 又通过 4 项，三个浏览器合计 12/12。唯一的游戏库失败是 [Firefox 暂停大影片后换配音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17225626399)，第二个播放器在 3 秒的位置没等到画面，详见[第 279 批记录](279-paused-cutscene-intervals.md)。

[普通浏览器](281-cutscene-opening-and-audio-boundary.md)共 4753 项通过、163 项失败、1 项超时、6 项跳过。离线应用通过 68/68。加载与播放组通过 1595/1599，4 项路线相关失败。Node 主套件以 143 退出，不能记为通过。

## 后续批次

取回时[第 248 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149)仍在运行，提交为 `a48631a0db038ca2d74b788bd9ca142fa9c08992`。[类型检查作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/job/155168868838)成功，已核对[工具、引擎与 Worker 日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17229509300)的整包摘要。普通浏览器和游戏库结果仍待取回。第 249 至[第 281 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609)尚无可确认的整批结论。本批只做了本地源码检查，运行结果待 GitHub 托管机发布。
