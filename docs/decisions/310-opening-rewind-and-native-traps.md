# 第 310 批　片头回到音频起点时的画面和脚本虚拟机异常

本批待 GitHub 托管验证。处理两处可能阻断启动的问题。WebKit 首次越界的原因仍未知。

## 片头回到零秒

[第 294 批 WebKit 第 3 组附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17393374729)包含五项失败。每项都有 `legacy-video-runtime`、独立媒体核对结果和游戏输入记录。以下时刻基于媒体时间，事件顺序取浏览器记录。

- Asyncify 源码运行 `legacy-wmv1.wmv` 时，音频从零开始，首个画面在 43 毫秒。私下预播放后暂停在 44.495 毫秒。播放器回到零秒时，`seeked` 记录的画面已是 83 毫秒，提交计数由 1 增至 2。此后依次定位 83、43、103 毫秒，计数未再增加。打开影片的 15 秒期限耗尽，脚本没有就绪。
- 同一 WMV1 用 Asyncify 字节码和 JSPI 源码时分别暂停在 125.320 和 143.526 毫秒。两次都先到达 83 毫秒，随后请求 43 和 63 毫秒，未再收到有效画面。
- Asyncify 源码和 JSPI 字节码运行 `legacy-vc1.wmv` 时，前六次直接定位成功。准备播放后两个绑定图层及脚本读回都指向首帧。随后定位 60 毫秒却提交了 80 毫秒的画面，再试 50 毫秒后超时。后四项还需核对[第 302 批的首帧恢复](302-private-opening-recovery.md)。

[原有回退流程](../../src/backends/video/browser/host.ts)会在回到零秒之前计划一次临时定位，目标是让解码器离开已经显示的首帧。在第一项记录中，回到零秒本身就使解码器离开了首帧，原计划会重复请求同一画面。

[新增观察](../../src/backends/video/browser/first-frame-recovery.ts)只用于预播放后从第一幅画面回到更早的音频起点。定位前注册画面回调。如果提交数严格增加、提交时间有效、画面时间能唯一对应后续样本，就记录这次提交，跳过原先计划的临时定位。此时仍需用更大的提交数重新证明首帧，再比较回到音频起点前后的完整画面。若画面不同且回调尚未到达，最多额外等 100 毫秒，仍受原有总期限约束。保留成功时不增加等待。公开定位与选轨的确认条件保持不变。

## TJS 虚拟机异常

[第 294 批 WebKit 第 4 组附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17394370047)中，JSPI 字节码运行定时器在菜单上方打开子窗口的场景时，没有发出 `popup-proof:ready`。首次点击前，页面先记录 `func(...cArgs)` 越界，随后记录调用模块同步导出时越界。跟踪中相关模块请求成功，现有记录无法定位到原生函数或确定首次越界原因。不能据此断定故障发生在菜单操作中。

- [TJS 运行时](../../src/backends/script/tjs-wasm/runtime.ts)在同步导出和可挂起入口捕获 `WebAssembly.RuntimeError`。保留原始异常，记录运行方式、入口、执行阶段、累计宿主调用和让出次数。仅平台脚本使用内部绑定名称，游戏脚本按源码、表达式或字节码区分。撤销弱引用和对象标识，阻止对该实例的再次执行、查询、释放指针和原生析构。普通 TJS 异常与已转换为脚本错误的宿主异常继续走原有路径。
- [会话](../../src/engine/session.ts)跳过脚本日志回调和正常的虚拟机检查点。已复制到宿主的写入继续走原存档流程，仍可导出并在停止时重试。未交给宿主的脚本状态无法恢复。停止仍关闭宿主资源，损坏的实例随所属 Worker 退出回收。没有自动重跑脚本。
- 虚拟机不可查询时，快照将后端标为 `failed`，句柄数和内存字节数用 `-1` 表示不可用。[页面](../../src/app/app.ts)改为显示故障提示。已停止会话的宿主资源清点不能证明原生析构已执行。

## 托管验证范围

1. [首帧观察](../../tests/conformance/video-first-frame-recovery.test.ts)覆盖回调先于或晚于 `seeked`、相同画面却收到后续时间戳、计数重复、时间歧义、过期回调、关闭、注册和定位失败。
2. [浏览器用例](../../tests/browser/video-host-lifetime.spec.ts)通过[真实解码器](../../tests/helpers/web-video-lifetime.ts)打开 64 × 48 编号影片。仅将第一次回零请求改送至 1.043 秒，在第二幅画面确实提交后让播放器读到零秒。检查中途画面编号、隐藏与静音状态、下一次请求为 43 毫秒、最终回到零秒，核对首帧的 12,288 个字节和回调清理。保留原有 WMV 与 VC-1 游戏用例。
3. [原生异常用例](../../tests/integration/native-trap.test.ts)在真实内核的 JS 边界注入异常，记录后续导出调用。检查平台初始化、回调、整数返回值、过期对象、源码与字节码游戏、存档提交失败、导出、重试与新会话继续读档。同时验证正常脚本错误和宿主解码异常之后还能执行脚本并返回 64 位整数。[游戏专项](../../.github/workflows/test.yml)用 Asyncify 与 JSPI 各执行一遍。故障注入只检验异常处理。
4. [菜单场景](../../tests/browser/menu-modal.spec.ts)在启动断言失败时尝试附上 `popup-startup`，包括运行方式、页面状态、脚本后端、页面异常和最近的日志。保留原断言与失败判定。

## 本次取回的历史结果

承接[第 309 批](309-compact-mp4-soundtracks.md)。新增的 11 份日志和 2 份详细归档已按 GitHub 提供的 SHA-256 核对。下列分组均为首次尝试，运行、提交和构建身份一致，计划、开始、结束三份用例编号相符，未重试。

| 批次和分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| 275 Chromium 普通 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17394640708) | 432 | 13 | 0 |
| 275 Chromium 普通 [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17394536710) | 466 | 21 | 0 |
| 275 Chromium 普通 [4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17393913178) | 426 | 1 | 4 |
| 275 Chromium [游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17393264452) | 227 | 8 | 0 |
| 275 Firefox 普通 [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17394437157) | 197 | 12 | 0 |
| 275 Firefox 普通 [4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17393697787) | 236 | 4 | 0 |
| 275 Firefox 游戏库 [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17394362363) | 113 | 0 | 0 |
| 294 WebKit 普通 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17394527190) | 237 | 0 | 1 |
| 294 WebKit 普通 [3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17394505558) | 236 | 5 | 0 |
| 294 WebKit 普通 [4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17393597690) | 246 | 1 | 0 |
| 294 WebKit 普通 [5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17394265436) | 204 | 0 | 0 |

[第 275 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728)提交 `e51d73b5`。取回时 79 个作业中成功 41、失败 21、取消 1、跳过 3、未结束 13。普通浏览器已收 11/20 组，3,208 项通过、70 项失败、5 项跳过。游戏库已收 2/5 组，340 项通过、8 项失败。离线应用通过 46/46。

本次新增的 51 项普通失败中，48 项涉及 KAG 和原版存档，另外三项分别涉及字体、图层传送和视频资源释放。游戏库新增 8 项失败，涉及 PKZIP 自定义入口及 CloneCD、Nero 光盘启动。按浏览器、文件和完整用例名查找，第 294 批对这 59 项均有唯一的通过记录。第 275 批仍保留原判。

[第 294 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806)提交 `a55206de`。取回时 81 个作业中成功 61、失败 13、取消 1、跳过 3、未结束 3。普通浏览器已收 18/20 组，5,060 项通过、16 项失败、6 项跳过。游戏库已收 4/5 组，606 项全部通过。离线应用通过 68/68。尚缺 WebKit 普通第 2、7 组和游戏库第 1 组。

[第 309 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50696539284)提交 `84903a7b` 尚未开始。第 276 至 283 批和第 295 至 308 批仍待调度。未结束、缺报、跳过和取消均未计作通过。
