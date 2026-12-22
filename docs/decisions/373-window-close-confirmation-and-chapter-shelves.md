# 第 373 批　关闭窗口、确认选章与重开书签

本批改动待 GitHub 托管验证。下文已取得的结果均来自更早的提交。

## 关闭确认何时生效

[KRKR2 2.32 的窗口关闭过程](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L400-L559)区分用户点击、脚本调用 `close()` 和主动使对象失效。此前 Web 实现把尚无用户请求时的基类答复一律保存为许可，导致已重新显示的选章窗口收到 `super.onCloseQuery(true)` 后仍然可见。

- [窗口绑定](../../src/engine/tvp/window.ts)在脚本调用 `close()` 期间记录程序正在关闭该窗体，初始许可为真。回调可以否决。用户请求尚在等待答复时，程序关闭不再发出第二次询问。模态窗口继续由自己的循环处理请求。
- 原版使用[立即事件](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/EventIntf.cpp#L230-L255)。Web 端通过[系统事件调度](../../src/engine/scheduler/system-events.ts)和[脚本异常处理](../../src/engine/tvp/system.ts)在当前调用中完成询问。`System.eventDisabled` 为真时跳过询问，不在恢复后补发。询问抛出异常时，系统异常处理器可以在本次关闭返回前给出答复。已经做出的否决会保留。
- 在程序关闭之外直接调用基类答复方法，即使先前已答复过也会生效。拒绝后解除等待。同意时隐藏普通窗口，辅窗口和已登记对象继续存活，主窗口继续执行失效流程。`System.exitOnWindowClose` 决定是否退出会话。
- 脚本关闭获准后，先隐藏非全屏窗体。[原版断开窗体](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowImpl.cpp#L1298-L1302)后才令对象失效。[会话](../../src/engine/session.ts)在这一阶段使用[窗体缺失时的属性值](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowImpl.cpp#L1671-L2044)。标题为空、宽高和可见性为零，缩放为 1/1。清理时重入 `close()`、改尺寸和请求更新都不会重新操作窗体。直接执行 `invalidate` 时则遵循[先释放已登记对象的顺序](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowImpl.cpp#L1275-L1282)，清理脚本仍能读到最后一次生效的属性。两种路径均不重新测量已退出的窗口。

Web 端保留原有的异常恢复行为。脚本析构函数抛错、所有者仍有效且尚未开始原生释放时，恢复对原窗体属性的访问，允许重试关闭。窗体不会自动重新显示。此项和清理过程中写入已断开的窗体属性时忽略写入的做法，尚无 Windows 实测对照。

## 托管验证范围

[原版与 Web 共用的脚本](../../tests/helpers/window-lifetime-script.ts)增加两项观察，逐项记录否决、再次答复、重新显示、禁用事件与析构时的值。[Windows 对照任务](../../tests/probes/returned-objects-sdk.ts)读取原版日志，再与 Web 源码和字节码执行结果比较。[多窗口](../../tests/integration/multiwindow.test.ts)和[生命周期](../../tests/integration/window-lifetime.test.ts)用例覆盖异常处理器的答复、主窗口隐藏顺序、已登记对象的重入和测量次数。

[浏览器菜单用例](../../tests/browser/multiwindow-menus.spec.ts)从两个窗口共用的快捷键开始。点击选章窗的关闭按钮，延迟答复，重新显示，再拒绝一次程序关闭。最后在禁用事件时关闭选章窗，由析构函数保存两个窗口的操作次数、询问次数和窗体状态。新页面打开同一组文件，检查书签与快捷键。覆盖 Asyncify、JSPI 和两种脚本输入。只有明确提交书签时才写文件，重开后停止不会再次覆盖它。

启动未到达菜单时，保存页面状态、日志、脚本和 WASM 响应、[Worker 调用和可用的异常堆栈](../../tests/helpers/worker-rpc-observation.ts)。保留原断言与超时，附件或清理出错时同时报告最初的启动失败。

## 第 372 批的类型检查与原版记录

[Tests 456](https://github.com/fenghengzhi/krkr2-web/actions/runs/50943854001) 对应 `d8302184`。取回首次尝试的快照时，已列出 30 个作业，其中 11 个成功、1 个失败、18 个仍在执行。应用构建与浏览器验证尚无结论。以下十份制品已核对 SHA-256。

[类型检查作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50943854001/job/157266360174)失败。[完整日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50943854001/artifacts/17498088252)中引擎、Worker 和工具三个配置都报告 `transitions.ts` 第 297、352 行 TS2355。工具配置还在 `video-fragment-duration.test.ts` 第 357 行报告 TS7022。

- [转场时钟采样和绘制完成](../../src/engine/scene/transitions.ts)的生成器在正常结束时显式返回 `undefined`，保留采样清理和逐项完成的顺序。
- [分片 MP4 时长检查](../../tests/conformance/video-fragment-duration.test.ts)显式声明可选的 `Box`，保留编辑列表存在性与逐字节比较。

| 已取回的记录 | 结果 |
| --- | --- |
| 原版退出，[Windows 2022](https://github.com/fenghengzhi/krkr2-web/actions/runs/50943854001/artifacts/17497854791) 与 [2025](https://github.com/fenghengzhi/krkr2-web/actions/runs/50943854001/artifacts/17499655550) | 各 8 项有观察值，无超时或错误 |
| 原版窗口尺寸，[Windows 2022](https://github.com/fenghengzhi/krkr2-web/actions/runs/50943854001/artifacts/17498749847) 与 [2025](https://github.com/fenghengzhi/krkr2-web/actions/runs/50943854001/artifacts/17499521236) | 各 24 项，分别记录 960 次测量 |
| 原版窗口移动，[Windows 2022](https://github.com/fenghengzhi/krkr2-web/actions/runs/50943854001/artifacts/17497908716) 与 [2025](https://github.com/fenghengzhi/krkr2-web/actions/runs/50943854001/artifacts/17499427479) | 各 7 项有观察值，文件中未报告失败。取回时 [2025 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50943854001/job/157266360337)仍在执行 |
| 变体栈，[地址与未定义行为](https://github.com/fenghengzhi/krkr2-web/actions/runs/50943854001/artifacts/17498004394)和[线程](https://github.com/fenghengzhi/krkr2-web/actions/runs/50943854001/artifacts/17498837663)检查 | 各 9/9，退出码 0 |
| [WAVE 声道位置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50943854001/artifacts/17498767904) | 与 FFmpeg 参考输出相符 16/16，未测量实体扬声器 |

第 335 至 371 批取回时仍待调度。[第 335 批 Tests 419](https://github.com/fenghengzhi/krkr2-web/actions/runs/50808495581) 尚无作业。保留原队列，本批使用完整测试工作流。

## 第 334 批补收的 WebKit 结果

[Tests 418](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336) 对应 `6dd6a25c`。取回时 89 个作业中 60 个成功、26 个失败、2 个取消、1 个执行中。相对[上次记录](372-mf-cutscenes-and-stalled-preroll.md)，补收四组日志及一组失败附件。制品 SHA-256 与清单相符。四组日志均核对了提交、构建、运行与尝试编号，计划和结束编号逐一对应，均无全局异常。

| 新增 WebKit 日志 | 通过 | 失败 |
| --- | ---: | ---: |
| [普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17497397800) | 243 | 0 |
| [普通第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17497488463) | 248 | 1 |
| [普通第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17498353581) | 250 | 4 |
| [游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17496389571) | 130 | 0 |

[第 4 组附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17497877775)中，JSPI 源码菜单场景在 12 秒内没有出现 `multiwindow-menus-ready`。失败页面显示“运行失败”和 `Maximum call stack size exceeded.`。网络记录中的 Worker、清单、JSPI 模块及 WASM 都收到 HTTP 200。游戏库另报临时存储错误。缺少错误堆栈，无法判断错误之间的关系，也无法断定故障出在菜单分发。此次仅增加诊断，未确认修复。

[第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/job/157211018765)的四个失败都来自双页面重开追加剧情的启动用例，读到 `ticket-routes:|||1|0`，缺少预期路线。该提交早于[启动配置选择改动](370-launcher-config-selection-and-library-reopen.md)，需在包含该改动的版本上复查。

| 普通浏览器 | 已收分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| Chromium | 4/4 | 1957 | 12 | 6 |
| Firefox | 8/8 | 1951 | 23 | 1 |
| WebKit | 6/8 | 1543 | 18 | 1 |
| 已收合计 | 18/20 | 5451 | 53 | 8 |

[WebKit 普通第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/job/157211018609)取回时仍在执行。[第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/job/157211018430)和系统 WKWebView 切页配乐因未获得托管机取消，未计入通过。游戏库五组 759/759，每个浏览器各 253 项。离线应用 68/68，独立兼容清单 96/96。保留该批工具检查失败、Node 集成第 1 组退出码 143 且缺 72 个文件、第 2 至 4 组合计 68 项失败的记录。
