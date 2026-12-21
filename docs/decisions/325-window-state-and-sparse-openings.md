# 第 325 批　窗口归属和低帧率片头

本批待 GitHub 托管验证。取回记录时，[第 324 批 Tests 408](https://github.com/fenghengzhi/krkr2-web/actions/runs/50759908135)在等待调度。上次的统计见[第 324 批](324-stationary-menu-input.md)。

## 窗口、菜单和绘图设备

游戏可以同时打开剧情窗口和地图。原先窗口在脚本成员里保存编号、注册表、绘图设备和关闭标志。改写编号会使尺寸、焦点、按键、重绘和关闭操作落到另一个窗口。原版[窗口方法](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L667-L851)先通过接收对象取得原生实例，再判断参数并执行。

- [窗口绑定](../../src/engine/tvp/window.ts)把这些操作需要的状态存到每个实例的独立字典。`incontextof` 重绑后，使用新接收对象的菜单、设备、主图层和焦点。`__windowId` 保留供旧脚本读写。`__windowObjects` 现在返回注册清单的副本，修改副本不会影响销毁顺序。`__windowMenu` 仍可检查菜单是否已创建。
- [窗口服务](../../src/engine/scene/windows.ts)让原生实例持有字典，宿主只新增一个弱引用。参考[原版窗口销毁顺序](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L178-L246)和[对象登记](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L625-L647)，关闭时先撤销输入，再锁定并清理登记对象、菜单和设备。登记对象的终结器仍可读取窗口标题及最后确认的尺寸。创建失败时撤回已经建立的观察和清理回调。
- [TJS 内核](../../native/tjs2/bridge.cpp)对窗口、图层和字体使用独立的原生标识查找状态。已有的状态读取接口增加窗口类型。缺少直接读取接口、存在待完成操作或正在关闭时，回到[会话](../../src/engine/session.ts)处理。窗口几何和缩放先取有符号 32 位值，再转为 JavaScript 数字。缺少参数和错误的接收对象分别采用 `TJSBadParamCount` 和 `TJSNativeClassCrash`。

[原版共用脚本](../../tests/helpers/window-option-booleans.ts)补充缺参、错误对象和重绑三组检查。[Web 集成检查](../../tests/integration/window-receiver.test.ts)覆盖源码、字节码以及直接与常规宿主调用。两个窗口共用一个可见编号，分别核对尺寸、焦点、键鼠事件、菜单、设备和终结器。[浏览器场景](../../tests/browser/window-geometry.spec.ts)在字节码版本中用第二个窗口的菜单改变第一个窗口，继续检查实际滚动区域、可见性和点击。另查[窗口创建回滚和弱引用](../../tests/conformance/multiwindow-windows.test.ts)以及[两套内核的资源释放](../../tests/helpers/window-lifetime-runtime.ts)。

## WebKit 影片开场

[第 297 批 WebKit 普通第 6 组完整附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17419697573)的五项失败仍按原结论保留。延迟开场用例的样片有三张编号画面，起始时刻分别为 0、1、2 秒。每张独立参考图有 12288 个 RGBA 分量。

| 场景 | 托管记录 |
| --- | --- |
| 源码，时钟回退 | 第一条零秒回调到来时解码器约在 0.316 秒。该回调仍被测试保留，尚未按计划释放。之后同一媒体地址再次出现 `emptied` 和 `loadeddata`，最终画面编号是 0，但没有取得所要求的新回调。 |
| 字节码，短可定位区间 | 到 2.104 秒才释放第一条回调，随后在零秒获得第二条。参考图为空，无法比较完整画面。 |
| 字节码，停止 | 2.110 秒时释放，先定位到 1 秒再返回零秒。参考图为空。 |
| 字节码，时钟回退 | 记录为开场参考的图片实际编号为 1。最终解码器及生产读回的编号均为 0，完整图片比较失败。 |
| 源码，暂停换轨中停止 | 静音预播始于页面时刻 15647 毫秒，15888 毫秒记录到预播画面。18955 毫秒再次清空媒体，之后游戏报告第 2 轮换轨完成。未记录到仍有待处理请求时的停止点击。 |

[影片宿主](../../src/backends/video/browser/host.ts)原先只依据连续静音播放的时长和未丢弃的帧数判断是否需要更换未提交画面的解码器。播放器计数器没有提供这些帧的源时间戳。现在[预播观察](../../src/backends/video/browser/first-frame-recovery.ts)对有时间表的影片同时要求超过观察起点的三个不同画面起始时刻已到达。用二分查找跳过重复时间戳。仍需至少 0.75 秒和三个未丢弃帧的计数增长。画面少于三个新时间点的片头会继续等实际回调或已有的自然结束重播，仍受 15 秒期限约束。旧附件缺少当时的逐次帧计数，不能断定第一个场景重载的唯一原因。

- [时钟检查](../../tests/conformance/video-first-frame-recovery.test.ts)覆盖每秒一张画面、重复时间戳、前导空白、停顿、丢帧和每秒 12 帧的影片。
- [延迟开场采集](../../tests/helpers/video-delayed-opening.ts)从真实解码器的 `loadeddata`、`canplay` 阶段开始尝试读取，保留第一份非空图像。没有按期望编号挑选参考图。单独记录媒体事件、时钟与质量计数。[整图检查](../../tests/browser/video-delayed-opening.spec.ts)继续比较两个图层和实际解码器，并核对参考采集早于回调释放。
- [停止场景](../../tests/browser/video-first-frame-recovery.spec.ts)的轨迹中，从游戏按钮点击开始到发出停止键约 5.36 秒。现在从待切换解码器注册回调起并行取得独立截图和等待真实预播回调。停止点击进入[页面捕获阶段](../../tests/helpers/video-first-frame-recovery.ts)时另存旧影片、生产读回、双图层与两个音频图的读数。仍要求点击可信、请求待处理、预播静音、画面完整、停止后无残留。未延长等待期限。

## 补收的托管证据

新增五份浏览器日志，均为首次尝试。核对了下载摘要、运行与构建提交。计划、开始和结束的用例编号一致，没有重试。下表为累计记录，包含上批已经取回的分组。

| 批次 | 范围 | 已收 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: | ---: |
| 278 | 普通浏览器 | 12/20 | 3450 | 82 | 5 |
| 278 | 游戏库 | 3/5 | 454 | 16 | 0 |
| 278 | 离线应用 | 2/3 | 46 | 0 | 0 |
| 297 | 普通浏览器 | 19/20 | 5323 | 22 | 10 |
| 297 | 游戏库 | 5/5 | 743 | 1 | 0 |
| 297 | 离线应用 | 3/3 | 68 | 0 | 0 |

[第 278 批 Tests 362](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573)对应 `5698db68d5e3db05f6210f0c1b10434ad3fa24e6`。取回时 79 个作业中成功 40、失败 25、跳过 3，另有 5 个执行中、6 个排队中。

- [Firefox 游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17418127924)通过 114 项，失败 8 项，涉及四项自选入口和四项光盘启动。[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17418577627)通过 113/113。
- [WebKit 普通第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17420166917)通过 236 项，原版存档迁移有 4 项失败。
- 按浏览器、套件、文件和完整标题核对第 297 批，已收的 98 项失败中有 93 项同名通过。Firefox 影片校准 1 项和切页音量 4 项仍失败。

[第 297 批 Tests 381](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)对应 `b9ae43f50c0d96375e9981aa6254ed7836f4a13d`。取回时 86 个作业中成功 59、失败 23、跳过 3，[WebKit 普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/job/156568381593)执行中。

- [WebKit 普通第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17418564836)通过 228 项，失败 5 项。上文列出逐项记录。
- [WebKit 游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17417943644)通过 122/122，WebKit 游戏库合计通过 248/248。全套游戏库剩余一项失败，来自 Firefox 的 JSPI 低内存合并启动器场景。

继续取回第 278 至 283 批及第 297 至 325 批的结果。缺少报告、执行中、跳过和中断均不计为通过。
