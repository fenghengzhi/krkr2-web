# 第 335 批 · 转场时钟、图层绘制顺序和 KAG 剧情等待

## 渡船到岸时再推进剧情

[新场景](../../tests/helpers/transition-route.ts)让玩家点选渡船，从码头的红色背景向蓝色海面滚动。原版 KAG3 的 `trans` 使用宏参数传入绑定了接收者的时钟和整数时长。`wt canskip=false` 必须等转场结束才能走到下一条链接。测试不调用完成事件或剧情调度器。

[浏览器用例](../../tests/browser/kag-transition-clock.spec.ts)载入原版 `kag3_template.xp3`，通过真实链接进入渡船剧情，在消息框上方逐字节读取一整行画布。背景宽 640，每列占 35,184,372,088,832 个时钟单位。将过渡时长放大，可以在相邻两个时刻检查 JavaScript 双精度数无法区分的边界。

| 脚本时钟读数 | 左侧蓝色列数 | 预期剧情状态 |
| --- | ---: | --- |
| 0 | 0 | 等待 |
| 11258999068426239 | 319 | 等待 |
| 11258999068426240 | 320 | 等待 |
| 11258999068426239 | 319 | 回退后仍在等待 |
| 22517998136852479 | 639 | 最后一列仍为红色 |
| 22517998136852480 | 640 | 到岸一次，下一条链接可点击 |

点击下船后，还要核对历史文本、到岸次数、停止时的 Worker 释放。上述场景与本批实现均待 GitHub 托管验证。

## 时钟与图层

[原版 Layer 的绘制前后处理](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L5124-L5204)先派发本层 `onPaint`，再读取手动时钟，之后才访问子层。原先 Web 会先完成所有绘制回调，再按转场注册顺序读取时钟。这样父层时钟请求的子层重画可能延至下一帧。

- [窗口和快照](../../src/engine/session.ts)共用逐层遍历。完成快照先画出最后一帧，再按访问顺序交换图层和通知脚本。没有可见子层且符合原图直读条件的快照仍跳过绘制和时钟回调。
- [自动转场](../../src/engine/scene/transitions.ts)按[原版连续事件](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L6551-L6584)先读取脚本时钟，再检查可见性。显式更新或截图复用上次自动回调的结果。单独使用手动时钟的其他窗口不随之唤醒。新增转场保留已安排的下一次唤醒时间。
- 时钟回调可以停止旧转场并在同一层开启新转场。返回值和待完成的通知都用原转场编号核对。回调即使抛错也会退出采样状态。[会话用例](../../tests/integration/transition-clock.test.ts)覆盖替换、异常重试、两窗口、暂停和恢复。
- [原版初始化](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L6404-L6429)在提供脚本回调时先通知初值零。[时钟取值](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L6779-L6796)转为无符号 64 位。[相位计算](../../src/engine/graphics/transition-clock.ts)遵循[原版整数运算](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/TransIntf.cpp#L526-L551)，有符号时长最少为 2，先将乘积按 64 位回绕，再做整数除法并转回 32 位相位。方向、停留方式和模糊宽度按 32 位取值。
- **兼容边界** 极端脚本时钟经截断得到负相位时，Web 使用零，避免访问无效的混合表下标。无脚本回调的转场继续支持显式窗口更新时读取宿主时间。原版插件转场不在本批范围内。

## 规则图和像素对照

[原版通用转场](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/TransIntf.cpp#L805-L858)读取单通道规则图。[图像加载器](../../src/engine/storage/images.ts)现在直接交出独立的灰度副本。640 × 480 规则图的这份像素数据占 307,200 字节，原先展开为 RGBA 要占 1,228,800 字节。这是像素数组大小，不代表实测峰值内存。清空图像缓存不改变正在使用的副本。

[合成器](../../src/engine/graphics/transition.ts)按相位生成 256 项混合表，区分完整复制原像素和使用权重 0 或 255 的混合。独立合成接口继续接受彩色规则图。[像素用例](../../tests/conformance/opaque-transitions.test.ts)比较不同尺寸、平铺、六种模糊宽度和三种目标图层的两条路径。

[原版对照](../../tests/probes/transition-alpha-sdk.ts)由 81 项扩至 102 项，含 78 个像素帧。新增大整数交叉淡化、通用转场、滚动、负时钟和绘制顺序。两处转场按从右至左的顺序注册，预期记录为左层绘制、左层时钟、左层字幕绘制、右层绘制、右层时钟。原版、Web 双虚拟机的源码与字节码、浏览器画布分别检查。

## 取回的托管证据

下列数字来自此前提交的 GitHub 托管日志与制品。第 280、330 批取回时仍有任务未结束。

### 第 330 批的构建和原版对照

[Tests 414](https://github.com/fenghengzhi/krkr2-web/actions/runs/50786505963) 对应 `baefaa0e`。[应用构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50786505963/artifacts/17437277300)和[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50786505963/artifacts/17436767062)都在 `flac-cuesheet.ts` 第 98 行报告 TS2304，找不到 `TextDecoder`。两份日志均已不再出现旧的 MP4 TS2698。[第 331 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933)调整了 FLAC 读取，本次尚未取回验证结果。

- [Windows 原版报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50786505963/artifacts/17437375106)中的透明转场匹配 81/81，含 64 个像素帧，435 行过程记录完整。第 328 批调整窗口清理后，已有完整跑到最后的记录。原版 KAG 匹配 204/204。事件操作和静止指针报告均完整。
- 同份制品中的通用对照匹配 224/228。`debug-native-class` 和 `pixels-clip` 分别有后续修改，仍需看[第 334 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336)和[第 331 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933)。另两项均已读到最后的影片方法，第一次只有 `new VideoOverlay(42)` 返回 `EAccessViolation`，第二次只有 `new VideoOverlay(void)` 返回同一异常。其余字段包括缺失的 `status` 和 21 个方法的接收者错误均符合预期。
- 返回对象匹配 12/13。`menu-construction` 中 `new MenuItem(7,"bad")`、`new MenuItem(null,null)`、`new MenuItem(null,%[])` 返回 `EAccessViolation`。`new MenuItem(void)` 返回重映射后的 `owner`。Web 继续报告脚本参数错误，保留这些对照失败。本批[差异记录](../../tests/probes/argument-observations.ts)在字段数一致时附上位置、调用和原始返回值，不修改原有逐行匹配条件。
- [启动配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50786505963/artifacts/17436436880)匹配 12/12。[Wine 声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50786505963/artifacts/17436482503)匹配 77/77。Windows 原版声音匹配 60/77，17 项报告无声卡，分开记录。

### 第 279 批最终失败

[Tests 363](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285) 对应 `fce1ddcc`。新取回的 [WebKit 游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17437381849)通过 114 项、失败 8 项。四项涉及 PKZIP 自定义入口，另四项涉及 CloneCD 和 Nero 启动。这八个同名用例均在[第 297 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)通过。

| 套件 | 报告组数 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| 普通浏览器 | 20/20 | 5161 | 173 | 6 |
| 游戏库 | 5/5 | 681 | 24 | 0 |
| 离线应用 | 已收齐 | 68 | 0 | 0 |

以浏览器、套件、文件和完整用例标题比对第 279 批的 197 个失败项，第 297 批中 186 项通过、9 项失败、2 项跳过。仍失败的有 Firefox 切换焦点时的背景音量 4 项、影片时钟 1 项，以及 WebKit 交错影片选轨 1 项、扬声器分配 2 项、字形装饰 1 项。两项跳过均为 WebKit JSPI 焦点用例。后批结果不更改原批结论。

### 第 280 批部分报告

[Tests 364](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570) 对应 `a323270b`。[应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17438235682)已生成，[工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17437647356)仍有视频时钟、Vorbis 链和光盘等类型错误。

- [Chromium 普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17439501178)通过 398/404，存档导出限额、回滚以及四项影片音轨与章节失败。六项在第 297 批有同名通过记录。[Firefox 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17439030314)通过 23/23。
- [Chromium 窗口活动](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17437901832)通过 25/25。[运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17438662515)六组通过。独立兼容清单中 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17438865162) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17438279007) 各通过 32/32。
- [游戏运行记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17438731145)的路线标志通过 6/10，另四项报告整数转对象错误。文字用例 Asyncify 通过 40/55、JSPI 通过 29/45，扬声器 48/48，录制章节 52/52。字体与开场的 TAP 到第 20 项后没有结尾，不能计为完整通过。[Node 诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17437998852)还有两项跨虚拟机字节码失败。

继续按批取回第 280 至 283 批和第 324 批以后的结果。推送后只核对登记，排队、中断、跳过以及尚未取回的报告不计为通过。
