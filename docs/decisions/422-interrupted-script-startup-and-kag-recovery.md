# 第 422 批　游戏启动中断后的重开与 KAG 读档

本批实现和新增用例待 GitHub 托管验证。目标是让玩家在启动意外中断后能再打开同一款游戏，保留原来的选章存档，并避免自动重复执行脚本。

## 第三次启动时页面崩溃

[第 383 批 WebKit 游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17583139428)有 1 项失败。JSPI、低内存、字节码观察脚本这一组合在 2026 年 12 月 22 日 18:24:17.199 至 18:24:28.838 UTC 之间运行。相同游戏的另外七个组合都通过。

[详细归档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17585386671)共 21,722,099 字节，分七段取回。`2d669` 的脚本观察和网络跟踪显示了三次启动。

| 启动方式 | JSPI 模块与 WASM 请求 | 已收到的结果 |
| --- | --- | --- |
| 自动定位合并程序 | 18:24:19，HTTP 200 | 进入 `*choice`，两个链接就绪 |
| 指定 `game.exe` | 18:24:24，HTTP 304 | 进入同一选择页，两个链接就绪 |
| 指定 `release/` | 18:24:28，HTTP 304 | 等待 `combined-launcher-ready` 时页面丢失，取日志和停止时均报告 `Target crashed` |

前两次的实际入口均为 `Release/Game.exe>startup.tjs`，`first.ks` 来自补丁，存档目录为 `Release/Profiles/`。两次均返回 `low|auto|0`。第三次尚未进入存读档检查。

同一时段的系统报告记录到 WebContent 进程 7389 于 18:24:28.3406 UTC 收到 `SIGILL`。线程 22 名为 `WebCore: Worker`，调用栈包含 JavaScriptCore 的 `jspi_execute_evacuated_slice_stack_overflow` 和 `pinballHandlerFulfillFunction_execute`。Playwright 记录的浏览器进程号是 7374。时间和引擎相符，现有跟踪没有把该 Worker 直接映射到系统进程，也无法凭符号名确定栈溢出或具体故障原因。保留原失败。

## 自动选择执行后端

1. 正常启动仍由 [Worker](../../src/player/create-session.ts)核对清单和可用能力。自动模式优先使用 JSPI。若两个内核齐全，JSPI 在创建虚拟机前明确抛出 `WebAssembly.CompileError` 或 `WebAssembly.LinkError`，[加载代码](../../src/player/script-backend.ts)会记录错误种类并尝试一次 Asyncify。第二次也失败时保留两个原因。下载错误、运行时陷阱、取消、已经完成链接后的异常和手动指定后端都不会触发这次切换。
2. [应用](../../src/app/app.ts)开启启动恢复，独立嵌入的[播放器](../../src/player/create-player.ts)由宿主通过 `recoverScriptStartup` 选择是否开启。版本 92 的[会话协议](../../src/protocol/session.ts)在内核模块成功载入后报告实际后端。[页面端](../../src/player/session-client.ts)也核对初始化回复，以兼容两个消息端口的到达顺序。只有 JSPI 启动会留下临时记录。
3. [标签页记录](../../src/player/script-startup.ts)只保存版本清单、游戏标识和入口脚本三者合成的摘要及一次性编号。`sessionStorage` 最多保留八条，当前页面仍在执行的启动不算中断。完成启动、主动停止或正常返回脚本异常时清理本次记录。新启动和迟到的旧清理互不覆盖。
4. 在此期间刷新页面或会话 Worker 失联，只有在玩家再次打开同一款游戏、选择相同入口且仍使用同一内核版本时，自动模式才会优先用一次 Asyncify。模块载入后消耗旧记录。手动设置和 URL 指定的后端优先，游戏库的设置和存档标识不变。页面不会代替玩家启动游戏。
5. 页面崩溃时若浏览器丢弃了标签页存储、存储不可写或页面还没收到模块载入通知，下一次可能无法识别先前的中断。启动脚本尚未返回时刷新也算中断，即使已有游戏窗口。完成启动后发生的故障仍由[原来的会话清理逻辑](399-session-loss-and-library-reconnection.md)处理。恢复范围只包括再次启动及读取已经提交的存档，内存进度无法还原。

## 如何验证

- [后端选择与记录](../../tests/conformance/script-startup.test.ts)覆盖不同游戏、入口和内核版本，多实例、迟到通知、存储故障、清单缺少某一后端、双重失败、取消和链接前后的错误。
- [浏览器启动](../../tests/browser/script-startup.spec.ts)在真实源码和字节码的启动对话框中分别操作停止、注入 Worker 通信故障。再次点击启动后应只写入一次访问次数，下一次用 JSPI 读回并递增。另用抛错的 TJS 脚本和编译无效字节的受控模块区分两类故障，检查手动选择和自动模式。
- [合并游戏的游戏库场景](../../tests/library-browser/combined-launcher.spec.ts)保留八个原有组合，并在自动模式增加两个低内存场景。用[原版 KAG 模板和自编章节](../../tests/helpers/combined-launcher.ts)选择第 7 条路线并存档，切换到第 99 条路线。从游戏库重开时在 `msgmap.tjs` 的对话框内刷新页面。验证玩家再次启动后进入 Asyncify，游戏 ID 与 `combined0.kdt` 全部字节一致，点击读档回到第 7 条路线，随后正常重开恢复 JSPI。测试进程保留启动阶段、Worker 生命周期、内核请求、链接与状态消息。受控中断不能复现或证明已经消除 WebKit 的原生崩溃。

## 本次补收的托管报告

以下均为首次尝试的中途快照，前次记录见[第 421 批](421-continuous-touch-and-moving-chapters.md)。新增下载均已核对 GitHub 发布的 SHA-256。浏览器按提交、构建、计划和唯一结束事件分别统计。

### [第 383 批 Tests 467](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779)　`c9eb4de3`

89 个作业中 51 个成功、25 个失败、10 个取消、2 个跳过、1 个排队。新增三份归档，累计 48 份。[Firefox 普通 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17585705316) 270/270，WebKit 游戏库 1 通过 133 项、失败 1 项，详见上文。普通浏览器已收 13/20 组，4501 项通过、37 项失败、7 项跳过。游戏库 4/5 组，663 项通过、1 项失败。离线应用 2/3 组，48/48。

WebKit [普通 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/job/157903091226)、[普通 7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/job/157903091542)、[普通 8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/job/157903091720) 和[离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/job/157903091469)均未执行步骤即取消。[普通 5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/job/157903091573)仍在排队。

### [第 393 批 Tests 477](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750)　`90249151`

90 个作业中 59 个成功、12 个失败、3 个取消、8 个执行中、8 个排队。新增 11 份归档，累计 41 份。[独立集成文件覆盖作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/job/157945019026)成功。[报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17583734753)的计划和实际均为 296 个文件，2411 项通过，失败、取消、跳过和待办均为零。第 2 组的两个部分分别通过 310 和 348 项。

| 新收分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [Chromium 普通 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17584088826) | 638 | 5 | 0 |
| [Firefox 普通 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17584153844) | 276 | 0 | 1 |
| [Firefox 普通 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17584662565) | 282 | 1 | 0 |
| [Firefox 普通 5](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17585495545) | 264 | 0 | 0 |
| [Firefox 普通 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17584732829) | 374 | 5 | 0 |
| [Firefox 普通 7](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17584908351) | 168 | 1 | 0 |
| [Firefox 普通 8](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17583214517) | 270 | 0 | 0 |
| [WebKit 普通 5](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17585975166) | 264 | 0 | 0 |
| [Firefox 游戏库 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17585117432) | 131 | 0 | 0 |

普通浏览器已收 9/20 组，2969 项通过、12 项失败、7 项跳过。游戏库 1/5 组 131/131，离线应用仍为 2/3 组 48/48。

- [列车存档](388-streamed-wave-bookmarks-and-cutscene-duration.md)在 Chromium 普通 3、Firefox 普通 5 和 WebKit 普通 5 四种脚本组合均通过，共 12/12，包括重开后的车票字节和夜间画面。
- [Firefox 普通 4 跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17585261888)的 `chapter-drag-events` 显示，鼠标从第一章移到 (57, 470)，左键按下，命中 `HTML`，列表边界为 144 至 480，`scrollTop` 为 0，最大值 670。与[第 408 批](408-chapter-popup-edges-and-bookmark-selection.md)记录相符。
- 延迟配音片段在 Chromium 有四项未等到 `1|6350|76|78`，Firefox 有四项要求可定位终点至少为 6.498999 秒，实际 6 秒。后续改动见[第 407 批](407-short-voice-and-fragment-index-clocks.md)和[第 409 批](409-delayed-voice-opening-and-cutscene-bookmarks.md)。两种浏览器的 `opening-retry-drift` 都在回零前后收到两次 0.043 秒画面，计数 7 和 8，后续判断见[第 416 批](416-video-cues-and-chapter-redraw.md)。Firefox 的独立 `inherited` 影片校准中六个元素均未收到首帧。

[第 421 批 Tests 505](https://github.com/fenghengzhi/krkr2-web/actions/runs/51149831098)取回时仍在排队。
