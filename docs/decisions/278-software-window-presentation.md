# 第 278 批　Worker 无法使用 WebGL2 时显示游戏窗口

部分浏览器能把画布交给 Worker，也能在那里绘制文字和位图，但拿不到 WebGL2。此前第一个 Window 会停在等待图形恢复，玩家重试仍要创建相同的上下文。本批允许这类会话把合成好的像素直接交给 Canvas 2D。支持情况待托管验证。

## 选择和恢复

[Worker 窗口管理](../../src/workers/window-surfaces.ts)首次接到画布时创建会话共用的绘制后端。[WebGL2 路径](../../src/backends/render/webgl2/window-pool.ts)先检查临时画布能否导出 ImageBitmap，再请求 WebGL2。若缺少导出方法、请求返回空值或抛出异常，则改用[软件绘制](../../src/backends/render/software-window-pool.ts)。取得第一个 2D 上下文时，播放器只记录一次提示。TJS 看到的绘图设备、脚本日志、输入坐标和存档不变。

已经取得 WebGL2 的会话保留现有着色器报错、上下文丢失和手动重试流程。软件绘制仍要求浏览器能将画布移交 Worker 并提供 OffscreenCanvas 2D。若 2D 上下文创建失败，会话保留未就绪状态。玩家重试会申请新的页面画布，旧回复不能覆盖新画面。

每个软件窗口独立提交帧。2D 上下文丢失时保留浏览器默认恢复行为，收到恢复事件后重画该窗口的最后一帧。见 [MDN 关于 OffscreenCanvas 的 contextlost 事件](https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas/contextlost_event)和 [HTML 画布恢复流程](https://html.spec.whatwg.org/multipage/canvas.html#context-lost-steps)。提交抛错时继续保留失败状态和最新帧，重试提交成功后才报告就绪。重建设备时沿用当前画布，关闭时移除监听、释放画布并清理共享缓冲区。

## 画面和开销

[场景合成器](../../src/engine/scene/composer.ts)继续处理混合模式、子树透明度和转场。[软件绘制](../../src/backends/render/software-frame.ts)按照[显示着色器](../../src/backends/render/webgl2/program.ts)的规则从上到下逐行写入，使用同一背景色和父层裁剪。普通不透明图层忽略存储的遮罩，直通透明度使用源 Alpha，加法透明度保留 Alpha 为零时的颜色贡献。

缩放时，先按原始尺寸合成整幅主图，再对整幅图做最近邻或双线性采样。用原来未裁剪的目标矩形换算像素中心，滚动到窗外的部分按窗口边界截取。采样不跨入图集的相邻区域。主图与目标完全重合时直接写入输出。

一轮绘制只使用一张输出 ImageData，缩放或偏移时可再使用一个主图缓冲区。两者按实际像素分配，分别受窗口单边 4096 像素限制，最大各 64 MiB。虚拟滚动区域不会按缩放后的尺寸分配。窗口自身的画布和游戏图层另计。此路径每次提交都重画整帧，大画面或连续转场可能更慢，浮点混合和插值的舍入也可能与 GPU 有细微差异。

## 本批待托管验证

- [像素检查](../../tests/conformance/software-frame.test.ts)覆盖透明遮罩、图层顺序、非对齐视图、图集裁剪、负偏移、缩放和大范围滚动。[窗口检查](../../tests/conformance/window-surfaces.test.ts)覆盖两扇窗口独立提交、恢复重画、失败重试、迟到回复与关闭清理。结果在 `game-drawing-options.tap`。
- [浏览器用例](../../tests/browser/software-renderer.spec.ts)分别让 Worker 申请 WebGL2 时返回空值和抛出异常，导入压缩 XP3。Asyncify 和 JSPI 分别运行源码与字节码，逐像素检查两个窗口、缩放与滚动，模拟丢失和恢复事件，关闭副窗，重建设备后点击选项。合成事件只检查恢复流程，不能证明真实驱动故障后的恢复表现。
- 同一文件还模拟缺少 `transferToImageBitmap`，导入已校验长度和 SHA-256 的原版 KAG Introduction。观察 640×480 菜单、三个选项、实际画面，鼠标点击原有 Exit 后检查窗口和 Worker 都已退出。
- [主工作流](../../.github/workflows/test.yml)沿用三浏览器的 WebGL2 探测和完整矩阵。复用 Linux 的直接运行时作业，另存 `software-window-results`，其中有构建信息、计划、开始和结束事件、Playwright 报告与失败跟踪。Linux WebKit 除了上述模拟条件，还用浏览器本身的能力执行播放器、图形、混合及渡船 KAG 场景。只跑直接运行时的诊断不含这些游戏。该组单独统计，不补算历史 macOS 缺测。

## 第 247 批已取回的结果

[Tests 第 331 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732)第 1 次尝试对应提交 `5f231a33275760c7cb9af21de4957aee03ddd7c1`。取回时尚无整批结论。以下 14 份 ZIP 均核对了发布的 SHA-256。[构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17222048850)和[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17223430454)作业成功。发布清单共 85 项、14,197,395 字节，构建标识为 `c0b52b9ac08149156e67d87ecd854bca26fe48658a7160a215cc74ec0c9450fb`。

[游戏加载和播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17222957476)的 30 份 TAP 共 1599 项，1595 项通过、4 项失败。第 247 批的 `game-launcher-map.tap` 通过 56/56，包括六项内层 ZIP 选择和隔离检查、源码与字节码分别冷启动两个版本并恢复对应剧情、按内包限定注册表。游戏库中的重开场景仍待取回。

| 对照 | 已观察的结果 |
| --- | --- |
| `game-loading-and-playback.tap` | 178/180 通过。源码、字节码的原版书签对照都在 `flags-east` 得到 `Expected flag tag choose` |
| `game-route-flags.tap` | 8/10 通过。涉及相邻 64 位标记的两项跨文件路线都报告相同的脚本异常 |
| [原版和 Web 书签](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17223284560) | 原版 168/170 匹配，字典对照完成。东、西两条路线都没读到预期标签。Web 338/346 匹配，源码、字节码各有两条路线失败，另各有两条导入缺少原版生成的书签文件。后者尚未执行到读档后的剧情比较。后续按[第 250 批](250-route-shifts-and-saves.md)的修订逐项复查 |
| [直接运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17222044990) | 6/6 完成，失败列表为空 |
| [页面活动](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17222827306) | 25/25 符合预期，无跳过、意外结果或不稳定项 |
| [过场轨道继承](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17223220542) | `cutscene-inherited-tracks.tap` 通过 4/4 |

已收普通浏览器 4/20 组，1013 项通过、1 项跳过。各组计划、开始、结束的用例编号一致，未重试。每个浏览器内的已收分组无重复编号。Firefox 第 1 组跳过旧文件系统入口的空目录和文件内容检查。

| 浏览器 | 普通场景 | 离线应用 |
| --- | --- | --- |
| Chromium | [第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17223529622) 418/418 | [23/23](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17223104748) |
| Firefox | [第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17223628047) 207/208，[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17223878353) 184/184，[第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17223952097) 204/204 | [23/23](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17221849888) |
| WebKit | 尚未取回 | [22/22](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17221294161) |

离线应用三组共通过 68/68。其余普通浏览器、游戏库、Node 主套件及整批结论留待后续取回。
