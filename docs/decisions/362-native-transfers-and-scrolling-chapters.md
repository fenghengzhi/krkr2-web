# 第 362 批　图层间绘制与滚动选章

本批实现和新增用例待 GitHub 托管验证。

## 滚动后点击应当选中哪一章

[选章场景](../../tests/browser/layer-transfers.spec.ts)用两次 `copyRect` 从底图取得画面和点击区域。四行最初显示 1、2、3、4。点击第三行，列表下移一行，顶部插入第 5 章。再点原位置，应命中第 2 章。列表回移后点击末行，应选中新加入的第 6 章。每一步检查整幅 96 × 64 画面、点击事件读到的编号、未滚动底图的编号和颜色。图鉴另跑两轮，第二轮重新绑定绘图方法和来源上下文，用矩阵及三点坐标画出同样的四分之一圈旋转。

## 复制和合成

- [原版 CopyRect](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L3902-L3965)先根据目标裁剪调整来源，再由[位图层](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerBitmapIntf.cpp#L802-L921)检查是否整图复制。两端尺寸相同、起点均为零、覆盖整面且所有通道一起复制时，[AssignBitmap](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/LayerBitmapImpl.cpp#L1872-L1897)共享像素，保留接收者的字体和其他状态。[Web 图层](../../src/engine/scene/layers.ts)也保留目标对象、裁剪和另一张图。对外已暴露可写字节的图像仍逐字节复制，避免旧视图写到别的图层。
- 主图写入会分离共享数据。[原版 8 位 SetPoint](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerBitmapIntf.cpp#L308-L324)直接写入共享点击区域，批量填充和显式分离则断开共享。[Windows 与 Web 的共用用例](../../tests/helpers/layer-image-sharing.ts)比较整图、局部复制和分离后的单点变化。[内存用例](../../tests/conformance/shared-layer-images.test.ts)核对内存计数、写入视图和旧的异步加载失效。
- [逐行传送](../../src/engine/graphics/image-plane.ts)在写入地址靠后且内存重叠时倒序走行。同一张图的整行字节可直接移动。只写颜色、只写遮罩或执行混合时，横向重叠最多暂存一行，仍从左向右执行原来的成对像素计算。原先即使只平移几个像素，也会为 4096 × 4096 的 RGBA 图复制 64 MiB。现在同图行缓冲至多 16 KiB。这是按尺寸算出的临时空间，首次分离共享底图仍可能需要整图空间。不同步长的重叠视图单独保存裁剪后的源区域。
- [滚动对照](../../tests/conformance/layer-scroll.test.ts)按位移反推每个目标点原本应读的颜色、遮罩或点击编号。另以独立源图对照 26 种混合模式，覆盖四组绘图面及透明度设置、八个方向和原地合成，同时检查画面更新范围和不同偏移的缓冲视图。

## 直接接收 TJS 参数

[原版移动](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L6824-L6864)、[矩形、拉伸和仿射](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L7168-L7740)及[图像赋值](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L8014-L8034)直接检查变体。[新的 16 个原生方法](../../native/tjs2/layer-transfers.inc)先确认目标和参数个数，再从源闭包的 `Object` 查找图层。提取方法再用 `incontextof` 绑定，目标跟随新的上下文。来源另有上下文也不改变读哪张图。

- 传入 `&property` 不应激活 getter。作为来源应报告需要 Layer，作为数值应报告转换错误，作为仿射选择开关则按对象取布尔值。`stretchCopy` 与 `operateStretch` 保留 Web 的附加滤镜系数，忽略多余的对象和字节序列。
- 显式传入旧的透明度保持参数时发出警告。矩形先转换模式，警告后再转换目标和不透明度。拉伸在警告前已转换不透明度及采样方式。仿射在警告后才转换混合模式和六个实数。回调可以改图、抛错或释放对象，绘制时通过编号重新查找两端。
- [共用脚本](../../tests/helpers/layer-transfers.ts)交给 Windows 原版、Node 和浏览器。[集成用例](../../tests/integration/layer-transfers.test.ts)另查十种参数错误对应的四条警告、回调重入和异常，以及连续复制 32 次的对象查找次数。用源码和字节码分别运行 Asyncify 与 JSPI。隐藏 `krkr_layer_transfers_version` 后重复原有用例。旧内核继续用[脚本包装](../../src/engine/tvp/layer-transfers.ts)，显式属性参数仍可能被数组取值提前求值。

## 取回的历史结果

[第 361 批 Tests 445](https://github.com/fenghengzhi/krkr2-web/actions/runs/50904301920) 对应 `013a788e`，取回时仍在等待，尚未分配作业。本次公共制品下载恢复。新增 32 份浏览器事件日志均与 GitHub 所列摘要一致。按运行编号、首次尝试、提交、浏览器、套件和分组归档，核对计划与结束事件，按文件、行号和完整标题合并。下表只统计已经取得逐项记录的分组。中断和缺报另列。

| 批次 | 套件 | 已收分组 | 通过 | 失败 | 超时 | 跳过 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 282 | 普通浏览器 | 20/20 | 5193 | 182 | 1 | 6 |
| 282 | 游戏库 | 5/5 | 684 | 24 | 0 | 0 |
| 282 | 离线应用 | 3/3 | 68 | 0 | 0 | 0 |
| 283 | 普通浏览器 | 10/20 | 2779 | 50 | 0 | 5 |
| 283 | 游戏库 | 2/5 | 342 | 8 | 0 | 0 |
| 283 | 离线应用 | 2/3 | 46 | 0 | 0 | 0 |
| 333 | 普通浏览器 | 17/20 | 5130 | 34 | 0 | 9 |
| 333 | 游戏库 | 3/5 | 506 | 0 | 0 | 0 |
| 333 | 离线应用 | 3/3 | 67 | 1 | 0 | 0 |

### 图鉴用例的先后结果

- [第 282 批 Tests 366](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957) 对应 `81de5bad`，最终失败。[Chromium 2/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17467500865) 的 JSPI 源码用例已核对三页图鉴及错误接收对象，随后等待缺参检查的结果标记 `test-result-335` 超时。[轨迹](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17466387654)中输入框仍是这条表达式，末尾 200 条控制台输出含 10 个异常转储标题，最后是 `affineBlend`。无法据此确定结果是否曾在到达后被挤出。后续调整见[第 287 批](287-dialogue-video-and-save-recovery.md)。
- [第 283 批游戏验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17478852105)中，Asyncify 和 JSPI 各有四项图层间绘制通过。两份 `game-text-units` 文件整体分别为 51 项通过、17 项失败和 33 项通过、18 项失败。该批对应的浏览器图鉴分组尚未收齐。
- 第 333 批旧版图鉴在 [Chromium 2/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17475944368)、[Firefox 3/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17477723183)、[WebKit 3/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17478811213) 各通过 4 项。这些结果只涉及当时的脚本包装和三页图鉴。

### 仍需复核的失败

- 第 282 批最后一份 [WebKit 3/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17477269304) 有 226 项通过、22 项失败。通知、调用帧和路线标志各失败 4 项，逐字阅读 8 项，旧影片 2 项。三种浏览器普通用例各有 1794 条记录。
- [第 283 批 Tests 367](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071) 对应 `0fdf7117`，取回时排队。[构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17478981486)已完成，[工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17476533802)有 7 处错误。[Node conformance](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17481135410) 已取消，296 个计划文件中 `video-clock-presentation` 未结束，`disc-sessions`、`immediate-integer`、`video-paused-seek`、`video-timed-text` 记录为失败。`immediate-integer` 报 V8 的 `jit_page.has_value()` 和 SIGTRAP。[诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17478162765)两次独立事件生命周期各通过 46 项，跨内核路线通过 2 项、失败 2 项。保留 Node 集成退出码 143。
- 第 283 批[书签对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17478890964)原版记录 190 项，181 项匹配、9 项轨迹不符，Web 两种模式合计 380 项中 294 项匹配、86 项不符，另有两份模式异常。[Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17478982564)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17479186753)、[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17480124640) 独立兼容清单各通过 32 项，三个作业均在类型检查步骤失败。
- [第 333 批 Tests 417](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689) 对应 `a8c27886`，取回时排队。尚缺 WebKit 普通 1、6、7 组和两组游戏库。[独立 WebKit 清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17480521182)通过 32 项，与此前两组共 96/96。[作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070645485)的类型检查仍报告 `flac-disc.test.ts` 两处重名常量，后续见[第 336 批](336-font-measurement-and-native-rectangles.md)。
- [WebKit 第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17480629402)中，显示区域用例的 Asyncify 源码版失败。[轨迹](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17481028552)显示首个播放器已经停止，第二个播放器仍能返回尺寸。创建第三个播放器的调用 `32549` 在约 6.19 秒后报告页面关闭，随后清理调用 `32553` 报 `Target crashed`。第三个 Worker 和内核文件请求都返回了 HTTP 200，无法确认崩溃原因。[新版用例](../../tests/browser/system-display.spec.ts)在重建前记录状态，保留第一次错误和清理错误，即使无法再访问页面也会尝试保存测试进程中的记录。
- [旧影片附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17477723013)中的两项 Windows Media 仍为期望画面 0、实测 2。[离线媒体附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17479521060)中首次联网加载 JSPI 内核的请求返回 HTTP 200，12 秒内未看到启动标记，尚未运行断网重开。保留[第 360 批分析](360-paused-opening-and-offline-media.md)。[WebKit 第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17477788751)的环绕声失败记录了 4096 条待取回事件，另见[第 353 批](353-wave-device-frames-and-menu-input.md)。
