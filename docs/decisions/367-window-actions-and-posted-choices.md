# 第 367 批　窗口事件、双窗口选项与按键投递

本批实现和新增检查待 GitHub 托管验证。

## 哪个窗口接收选择

游戏可以借用另一扇窗口的方法，还可以把属性本身传给事件。旧包装通过 `args[i]` 取参数时会执行属性取值函数，导致脚本还没收到点击就抛错。新入口按[原版 WindowIntf.cpp](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L848-L1062)和[事件宏](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/EventIntf.h#L195-L224)处理原始参数。

- [窗口方法](../../native/tjs2/window-methods.inc)先检查实际接收对象的原生窗口身份，再检查参数个数。16 个原版事件和 3 个 Web 触摸事件通过同一窗口的 `action` 派发，保留回调结果。窗口和图层共用[指针事件字段](../../native/tjs2/action-events.inc)。例如滚轮按 `shift, delta, x, y` 复制，窗口按键事件没有图层的 `process` 参数。关闭询问仍单独处理。
- [尺寸和位置](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L756-L825)的七个双参数方法在调用宿主前完成整数转换。[刷新](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L698-L734)只在第二个参数存在且非 `void` 时转换第一个参数，第二个参数本身无需取值。另有窗口前置、设置及移除遮罩、临时隐藏指针。[临时隐藏](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L1208-L1249)使用引擎常量值，脚本改写同名全局变量不影响隐藏。
- `postInputEvent` 按[原版入口](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L827-L840)的顺序转换名称和参数对象。再按[窗口实现](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowImpl.cpp#L1324-L1397)校验事件名，通过参数对象自身读取 `key` 和 `shift`。字符输入只读取 `key`。取值函数可以执行脚本、投递另一条输入或关闭窗口。[会话](../../src/engine/session.ts)在取值结束后重新查找目标，已关闭就丢弃该次投递，其他窗口仍可收键。
- [内核](../../src/backends/script/tjs-wasm/runtime.ts)通过可选导出 `krkr_window_methods_version` 提供上述 32 个入口。旧内核继续使用[窗口脚本](../../src/engine/tvp/window.ts)，事件字段用 `&args[i]` 读取。单独保留 `krkr_window_input_version` 的判断。缺少该导出的旧内核仍使用原有文本输入路径。

## 托管覆盖

[原版 Windows 和 Web 共用的窗口对照](../../tests/helpers/window-option-booleans.ts)增加六组，逐项检查回调字段、错误接收对象、文件数组和滚轮值、几何参数、刷新以及输入错误顺序。[会话检查](../../tests/integration/window-receiver.test.ts)还覆盖可选触摸字段、读取按键时关闭目标、关闭后向另一扇窗口发键。新旧入口在 Asyncify、JSPI 的源码和字节码上运行。

[双窗口剧情](../../tests/helpers/window-ticket.ts)把售票和发车窗口的公开编号改成相同值。点击售票窗口时，脚本把原始属性对象交给事件。按键的取值函数加载另一个脚本，事件参数还被绑定到带有错误键值的对象。期望顺序是进入点击、读取按键、读取修饰键、点击返回、目标窗口收键。收到选择后，在站台子剧情里保存调用现场。[浏览器](../../tests/browser/window-update.spec.ts)点击两扇窗口，检查两张 160 × 80 画布的全部通道。停止后在新页面重开，再点击发车窗口，应返回之前选定的海岸或山地分支。

## 取回的历史结果

[第 366 批 Tests 450](https://github.com/fenghengzhi/krkr2-web/actions/runs/50920630973) 对应 `d57049c8`，取回时等待调度，首次尝试没有作业。下表两批仍在运行。两份新增日志和两份失败附件均核对了 GitHub 的 SHA-256。运行、提交、首次尝试及构建一致，日志中的计划和结束编号逐一对应。

| 普通浏览器 | 新分组 | 新增通过 | 新增失败 | 新增跳过 | 累计分组 | 累计通过 | 累计失败 | 累计跳过 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [第 283 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071) | [WebKit 7/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17490475183) | 201 | 16 | 0 | 18/20 | 4787 | 170 | 5 |
| [第 333 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689) | [WebKit 1/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17489116744) | 249 | 5 | 1 | 20/20 | 5854 | 49 | 10 |

### 第 333 批普通浏览器已收齐

Chromium、Firefox、WebKit 各有 1971 项，按文件、行号和完整标题排序后逐项相同。三者分别通过 1954、1951、1949 项。49 项失败中，自定义光标和控制台摘要各占 12 项，Wave 条件播放 7 项，焦点音量 6 项，环绕声 1 项，影片 9 项，系统显示和字形装饰各 1 项。控制台摘要的后续处理见[第 337 批](337-kag-containers-and-game-diagnostics.md)。

[新分组附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17489181469)中四项自定义光标都停在 `custom-cursor-composition.spec.ts` 第 222 行。把光标改为 `crNone` 后仍保留一个标记，后续见[第 338 批](338-stationary-cursors-and-smooth-choices.md)。字体装饰的 80 组内部比较有 72 组匹配。八处失败均为 45°，其中六处是带阴影时画布尺寸引起的差异，另两处是 96 像素无阴影时平移后有差异，后续见[第 341 批](341-compiler-pools-and-movie-events.md)。另有一项因缺少创建旧式 `FileSystemEntry` 的接口跳过。

仍缺 [WebKit 游戏库 2/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070646065)，已收四组 636 项通过。离线应用 67 项通过、1 项失败。原有工具类型检查和 Node 失败仍保留。

### 第 283 批影片与后续对照

[影片附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17489338839)中八项视频流选择都在 12 秒内未等到启动标记。另有一项分片影片、四项解码器生命周期、一项热点、一项画面混合、一项播放标记失败。按浏览器、套件、文件及完整标题逐项对照[第 333 批视频分组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17482469316)，其中 15 项在该提交通过。

两批均失败的用例是 Asyncify 字节码的多轨混合模式。第 283 批记录了一个已提交的播放器，第二个解码器仍在请求画面，日志停在等待会话启动。[第 333 批附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17482342704)中有三个已提交播放器，均暂停在 1 秒。页面时钟记录选择文件为 305 毫秒，出现可见标记为 10663 毫秒，测试端仍报告启动超时。两份记录都没有视频换轨读数。

[启动辅助代码](../../tests/helpers/web-window-attention.ts)现在可选记录测试端请求和返回时间，用一次往返限定页面时钟样本的位置。另记录发出文件、开始等待标记、找到标记、控件可用或失败的时间。[换轨检查](../../tests/browser/video-stream-selection.spec.ts)在启动失败时，先保留当时可读的页面时钟、标记和解码器状态，再等待取帧或回滚的诊断结果。保留 12 秒启动断言与原有像素、音频、回收断言。这项改动用于定位超时，尚无证据确认启动问题已解决。

第 283 批仍缺 WebKit 普通[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100313792)和[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100313892)。游戏库 684 项通过、24 项失败，离线应用通过 68/68。两批之前的失败、取消、中断和独立套件结果见[第 366 批](366-layer-transition-arguments-and-postcards.md)。
