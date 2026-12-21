# 第 328 批　定时选项与异步回调

游戏可能让正文和预览各开一条倒计时，也可能在计时结束时关闭选项窗口、读下一段剧本。原来脚本成员 `__eventId`、`__action` 和 `__actionName` 同时决定宿主计时器和接收动作的对象。游戏用相同的成员名记录自己的状态，可能意外取消另一条选择或丢失回调。本批改动及新增对照均待 GitHub 托管验证。

## 事件归属

[原版 Timer](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/TimerIntf.cpp#L43-L108)和 [AsyncTrigger](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/EventIntf.cpp#L1187-L1274)将事件源与动作闭包分开。排队的是源对象自己的 `onTimer` 或 `onFire` 事件。轮到这条事件时再解析方法，所以脚本可以替换未派发事件的处理函数。默认处理函数用[新的事件字典](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/EventIntf.cpp#L872-L898)和[指定名称](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/EventIntf.h#L195-L224)调用动作。

- [原生类](../../native/tjs2/event-sources.inc)分别注册计时器和触发器。方法与属性先检查实际接收对象的原生实例，不能用脚本编号或另一种事件源代替。命名动作、直接回调和绑定的 `this` 都由 TJS 持有，原生实例记录调度编号。新内核声明 `nativeEvents: 1`，[播放器](../../src/player/create-session.ts)和 [WASM 适配器](../../src/backends/script/tjs-wasm/runtime.ts)都会检查能力。
- 每次派发构造新的 `type`、`target`。没有对应成员时，原生接口忽略查找失败。处理函数本身抛出的异常继续传播。回调中可以使源失效，再挂起读取文件。退出回调前保留当前闭包。失效时先撤销排队事件，再释放动作对象。弱引用仍负责析构兜底，VM 关闭时也会断开原生槽里的引用。
- [Windows Timer 的构造](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/win32/TimerImpl.cpp#L364-L388)忽略了基类缺参时返回的错误，留下空的事件源。`new Timer()` 可读写属性，不能产生定时通知。`new Timer(null)` 有事件源，脚本覆写 `onTimer` 后可以收到事件。`new AsyncTrigger()` 缺参报错。已把依靠真实定时通知的两份光标夹具改为显式传入 `null`，另有独立的无参对照。
- [调度器](../../src/engine/scheduler/events.ts)保留调用基类构造函数之前写入的属性。正数间隔按[原版 16 位小数](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/TimerIntf.cpp#L183-L209)处理，支持小于 2 的 47 次方毫秒的非负值。[一次等待](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/win32/TimerImpl.cpp#L155-L191)最多 32768 毫秒，超长计时仍按原截止时刻交付。负数、非有限值和超出范围的输入仍拒绝。浏览器任务调度和 Windows 线程唤醒相位可能不同。

## 验证安排

1. [共用脚本](../../tests/helpers/event-actions.ts)新增五项原版与 Web 对照，覆盖无参和非法所有者、错误接收对象、东西两条路线之间的方法重绑、缺少成员与游戏异常，以及不足一毫秒的舍入和超过 32 位的间隔。
2. [Windows 原版独立进程](../../tests/probes/event-actions-sdk.ts)用真实消息循环同时运行无参和显式空所有者的计时器，重新绑定触发与取消操作。另一个计时器采集至少 400 毫秒的记录。核对选中路线只完成一次、被取消的请求没有执行和动作目标正确。保留原始样本、进程身份和输入摘要。
3. [调度测试](../../tests/conformance/script-events.test.ts)检查未连接的计时器、暂停与短倒计时插队。[集成测试](../../tests/integration/event-actions.test.ts)在 Asyncify 和 JSPI 下分别运行源码与字节码，检查两个脚本字段相同的选项、排队的取消与重复交付，以及回调内失效和继续读取脚本。原有的事件释放和连续跳读计数检查继续运行。
4. [浏览器原版 KAG 场景](../../tests/browser/kag-event-actions.spec.ts)保留源码版普通计时器，字节码版改用两个带同名成员的派生类。实际点击后检查倒计时、章节、回调次数和目标，再经保存、换路线、读档、重开、再读档，核对存档字节和剧情没有重复触发。

## Windows 原版运行中断

[第 304 批配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50687773974/artifacts/17424530886)和[第 306 批配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50691042362/artifacts/17423949423)都运行了启动脚本模式检查，12 份记录均以 `fatal|EAccessViolation` 结束，均未写出 `modes` 结果。两个批次的[透明转场](https://github.com/fenghengzhi/krkr2-web/actions/runs/50687773974/artifacts/17422674870)与[后续同组记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50691042362/artifacts/17425702071)都仅收到 1/81 项。首个 `leaf` 匹配，之后在 `ltAlpha-crossfade:start` 报访问异常。尚不能仅凭这些记录确定异常原因。

两个场景都在局部图层尚存时关闭了临时窗口。原版[窗口失效](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L181-L253)会逐个清理已注册的对象，[主图层失效](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L455-L487)时还要从窗口解注册管理器。[启动模式](../../tests/helpers/startup-script-modes.ts)和[透明转场](../../tests/helpers/transition-alpha.ts)现在显式登记临时图层，关闭后检查图层都已失效。启动模式另存从运算符求值到关闭返回的进度，透明转场新增关闭前后标记。原有像素值、调用次数、配置优先级和数据目录写回断言不变。

## 取回的托管证据

[第 327 批 Tests 411](https://github.com/fenghengzhi/krkr2-web/actions/runs/50773273517)取回时仍在排队。本次没有以旧版本的通过或后续提交的修改替代待验证项目。以下均为第 1 次尝试。

| 批次与提交 | 工作流状态 | 成功 / 失败 / 跳过 / 未结束 | 记录 |
| --- | --- | --- | --- |
| [302 · Tests 386](https://github.com/fenghengzhi/krkr2-web/actions/runs/50683157295) `079a0aa8eaf93bf41d707271109c728b64f07b89` | 最终失败 | 30 / 6 / 18 / 0 | [补收的光标作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50683157295/job/156661379638)成功，[汇总](https://github.com/fenghengzhi/krkr2-web/actions/runs/50683157295/job/156665310945)失败。其余见[第 327 批](327-kag-state-and-paused-music.md) |
| [303 · Tests 387](https://github.com/fenghengzhi/krkr2-web/actions/runs/50685193658) `f8428ecabd6144594c03f086235c4e5f2a4f3365` | 最终失败 | 30 / 4 / 19 / 0 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50685193658/artifacts/17423622880) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50685193658/artifacts/17422813876) |
| [304 · Tests 388](https://github.com/fenghengzhi/krkr2-web/actions/runs/50687773974) `6738b5af22cbf853d74c47d9f230aad5ee9c0c82` | 最终失败 | 31 / 5 / 18 / 0 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50687773974/artifacts/17424931895) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50687773974/artifacts/17424840789) |
| [305 · Tests 389](https://github.com/fenghengzhi/krkr2-web/actions/runs/50689311676) `be90281e518a8e2c3a89bba01e5c9f0b47597742` | 最终失败 | 30 / 4 / 19 / 0 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50689311676/artifacts/17425377039) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50689311676/artifacts/17425365275) |
| [306 · Tests 390](https://github.com/fenghengzhi/krkr2-web/actions/runs/50691042362) `d88a4a14d143d8732cc912790d20258ecb9ef3f2` | Windows 2025 光标作业仍在运行 | 30 / 4 / 18 / 1 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50691042362/artifacts/17425229698) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50691042362/artifacts/17425077771) |

第 303、304 批在 `mp4.ts` 第 285 行、第 305、306 批在第 284 行遇到 TS2698，均未取得这些版本的应用浏览器结果。四批工具检查还在 `nested-distribution.test.ts` 第 322、323 行报 TS7022 和 TS7024。均早于第 317、[326 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50768382805)的对应修改。

| 原版附件 | Windows KAG | 普通转场及绑定 | Windows 声音 | Wine 软件音频 | 配置 |
| --- | --- | --- | --- | --- | --- |
| [303](https://github.com/fenghengzhi/krkr2-web/actions/runs/50685193658/artifacts/17423514935) | 191/191 | 196/198 | 55/72 | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50685193658/artifacts/17423798059) | [12/12](https://github.com/fenghengzhi/krkr2-web/actions/runs/50685193658/artifacts/17422309360)，未运行启动模式 |
| [304](https://github.com/fenghengzhi/krkr2-web/actions/runs/50687773974/artifacts/17422674870) | 191/191 | 199/201 | 55/72 | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50687773974/artifacts/17424148784) | [0/12](https://github.com/fenghengzhi/krkr2-web/actions/runs/50687773974/artifacts/17424530886) |
| [305](https://github.com/fenghengzhi/krkr2-web/actions/runs/50689311676/artifacts/17425180871) | 191/191 | 199/201 | 55/72 | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50689311676/artifacts/17425176234) | [12/12](https://github.com/fenghengzhi/krkr2-web/actions/runs/50689311676/artifacts/17424238533)，未运行启动模式 |
| [306](https://github.com/fenghengzhi/krkr2-web/actions/runs/50691042362/artifacts/17425702071) | 191/191 | 199/201 | 55/72 | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50691042362/artifacts/17425727150) | [0/12](https://github.com/fenghengzhi/krkr2-web/actions/runs/50691042362/artifacts/17423949423) |

四批的普通转场及绑定检查中，`video-arguments-first` 和 `video-arguments-changed` 都在读取缺失的 `movie.status` 时中止。Windows 声音各 17 项均记录 `DirectSoundCreate` 失败，错误码 `88780078`。Wine 另有三种 Wave 缓冲配置，四批均记录初值 2、3、4 与预期的前两句，尚不含等待选择的新增检查。第 303、305 批未运行独立的原版透明转场。

### 第 278 批 WebKit 后续日志

[Tests 362](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573)对应 `5698db68d5e3db05f6210f0c1b10434ad3fa24e6`，取回时成功 42 个作业、失败 31、取消 1、跳过 3，WebKit 普通第 7 组和游戏库第 1 组仍在运行。核对本次两份日志的摘要、运行、尝试、构建提交和逐项起止记录，均无重试。

- [WebKit 普通第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17423374116)通过 220/228，带定时文字章节的 AAC 换轨和停止回调内读取影片时钟各失败 4 项。[游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17423963648)通过 113/113。
- 普通浏览器已收 19/20 份日志，18 份完整。已收计划 5111 项，通过 4944、失败 157、跳过 6。[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17422164061)取消导致 4 项缺少结论。游戏库已收 4/5 组，通过 567、失败 16。离线应用通过 68/68。
- 当前共 173 项失败。按浏览器、套件、文件和用例名匹配[第 297 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)，其中 165 项同名通过，含本次新增 8 项。Firefox 的继承媒体地址和四项切页音量、WebKit 的旋转文字装饰仍失败。两项 WebKit JSPI 切页音量跳过。
