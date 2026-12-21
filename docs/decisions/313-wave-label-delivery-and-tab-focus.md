# 第 313 批　短循环音乐的标签回调与切回游戏时的音量

本批对照[第 295 批](295-wave-events-and-tab-activation.md)的托管结果调整音频消息、页面恢复和测试记录。代码与新增用例待 GitHub 托管机验证。

## 密集的剧情标签

SLI 可以在一首歌里安排多个提示，也能让同一个提示在短循环中重复。游戏可能用这些提示切换字幕、推进剧情或销毁音源。每次触发都要保留当时的音频状态。

[AudioWorklet](../../src/backends/audio/web/mixer.worklet.ts)在一次输出完成后，将相邻的两至 128 个标签放进[同一条消息](../../src/protocol/audio.ts)。单个标签仍单独发送。遇到淡出完成、自然结束或错误时，先送出前面的标签。一次渲染产生的事件都在请求后续采样和处理下一条指令之前送出，不等待下一次渲染。音频采样、循环边界和每个回调的快照都由原有混音器生成。

[页面音频宿主](../../src/backends/audio/web/host.ts)将消息转给 Worker。[Worker](../../src/backends/audio/port-backend.ts)按原始顺序交付每个事件，每次都读取当前监听集合。退订立即生效，关闭后停止交付。某次监听抛出异常时保留错误，继续处理同一条消息中的后续标签。每个回调仍由[声音服务](../../src/engine/media/sounds.ts)分别核对音源、播放代次和对象有效性。此前已发到页面的标签仍可能因游戏关闭音源而被撤销。

## 回到游戏

[焦点监听](../../src/backends/shared/page-focus.ts)收到可信的页面恢复、重新可见或当前控件获得焦点的事件后，如果下一次读取 `document.hasFocus()` 时还没有焦点，最多延续到接下来两次页面刷新。只在页面可见、文档实际获得焦点且原控件仍有效时恢复激活。失焦、隐藏、冻结、控件变更和关闭会使旧请求失效。监听不会主动移动键盘焦点。Wave 后台音量和脚本激活回调使用同一套判断。

[独立标签页](../../tests/helpers/wave-tab-page.ts)保留原有的可信窗口事件、可见性变化、焦点、游戏配置音量和混音器回执要求。超时时同时打印各项条件、切换方向、笔记页状态和最近的事件，便于从作业注解判断停在哪一步。没有放宽等待时间或用合成事件替代真实切换。

## 如何核对

1. [混音器与消息端口](../../tests/conformance/worklet-stats.test.ts)在同一采样位置设置 257 个标签，其中 128 个给第一个标志值加一。比对混音器与音频线程的采样结果，再核对端口收到的标签名、标志值、淡出和结束顺序。第一个监听器收到一次后即退订，另一个须收到完整序列。
2. [浏览器中的 TJS 游戏](../../tests/browser/wave-label-packets.spec.ts)用源码、编译脚本和两种内核运行。音频线程应通过两个各含 128 个标签的消息和一条单独消息交付 257 个提示。第一次继续播放到曲尾，要求脚本收到第 258 个标签及一次停止回调。第二次在第 129 个标签中销毁播放器，检查剩余标签没有进入脚本且音频线程已释放音源。
3. [录音页](../../tests/helpers/phase-capture-page.ts)在计数前展开消息。保留页面 4096 条上限和 256 条一组的传输方式。[记录工具](../../tests/helpers/phase-event-blocks.ts)对每组内内容相同的标签只传一份完整对象，另传每次出现的时刻和索引。驱动端重建各自独立的快照，按回复位置划分两段录音之间和录音之内的消息。遗漏、重复、越界与无效时间仍报错。[记录测试](../../tests/conformance/phase-event-blocks.test.ts)核对 5120 条消息、相同时刻、标志值变化、正负零、缺少字段和显式空值。[环绕声游戏](../../tests/browser/wave-speaker-mask.spec.ts)仍要求 1.25 秒中至少 512 个标签，检查每个标签名、实际点击、静音和左右声道。
4. [焦点时序](../../tests/conformance/page-application.test.ts)覆盖第一帧、第二帧、更晚恢复和中途关闭。另在[浏览器音频宿主](../../tests/browser/audio-lifetime.spec.ts)上控制焦点读数，检查应用激活与音量都只恢复一次。真实标签页仍由 [Tests](../../.github/workflows/test.yml) 的 Chromium、Firefox 与两组 WebKit 环境分别运行。

## 本轮取回的历史结果

### 第 295 批

[Tests 379](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532)首次尝试的提交为 `4fbd7c3a97d82c475c953ec7a4ea766867d916fc`。取回时运行列表显示排队，作业接口已经列出 85 项，61 个成功、12 个失败、12 个未结束。没有整批结论。下表取自 17 份 Playwright 作业注解，未复核压缩包内的用例编号。公开附件下载服务返回 HTTP 500。

| 已得摘要 | 组数 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 1841 | 1 | 6 |
| Firefox 普通 | 7/8 | 1612 | 9 | 1 |
| WebKit 普通 | 1/8 | 224 | 3 | 2 |
| 普通合计 | 12/20 | 3677 | 13 | 9 |
| 游戏库 | 3/5 | 487 | 1 | 0 |
| 离线应用 | 2/3 | 46 | 0 | 0 |

- [系统 WKWebView](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156447699576)通过。作业要求源码和字节码分别覆盖 Asyncify、JSPI 和自动选择，Worker 支持 JSPI，自动选择实际使用 JSPI。每份记录要求四次切换、七段观察、零残留会话和空错误列表。仍待下载[六份报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17397097384)。[Chromium 原生生命周期](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156447699451)和[光盘、焦点与 Wave 专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156447699445)也成功。
- [WebKit 普通第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156447699978)的两项 Asyncify 环绕声用例均在第一次暂停后的静音检查报告 `Actual worklet event budget exceeded`。触发上限的是测试端的观察记录，无法仅凭注解判定是哪些消息、传输慢还是游戏响应慢。另一个 JSPI 按键用例在停止时报告页面崩溃。两项跳过的具体记录仍待[附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17397464563)复核。
- [Firefox 普通第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156447700040)的六次真实标签页切换都等不到完整的可信切换与混音器确认。现有注解没有分项状态，不能认定焦点读数延迟就是根因。同组 JSPI 合并版 ZIP 重试和[游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156447699981)的 JSPI 低内存字节码游戏都在等待入口路径回显。参见[此前的低内存场景](298-dialogue-fonts-and-fragment-addresses.md)。第 295 批的[切换与重试附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17397098590)、[游戏库附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17397558661)仍待核对。
- [Firefox 普通第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156447699896)的影片时限与继承地址独立校准各失败一项。[Chromium 普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156447700119)检查延迟片头时要求后续参照画面编号为 2，取得 1。
- [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156446456798)与[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156445090344)成功。[Node 集成组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156447699472)以 143 退出，未取得完整报告。[一致性](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156447699607)与[诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156447699478)失败。[原版 KAG 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156447699508)中 390 个用例结果匹配，原始日志仅匹配 14/18，差异为两种脚本的 `trace-label-cache` 和 `trace-arguments`。[Windows 原版声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156445090430)匹配 55/72，另 17 项均报告缺少声音驱动，同作业的透明转场对照失败。[原版配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156445090350)和 [UDF 独立对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156447699387)的失败也保留。

### 第 275 批及其余队列

[第 275 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728)提交 `e51d73b5`。79 个作业中成功 43、失败 30、取消 1、跳过 3，仍有 [WebKit 普通 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/job/156420937940) 和[游戏库 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/job/156420937918) 未结束。承接[第 312 批](312-flac-album-cuesheets.md)的记录，新增以下七份 Playwright 摘要。

| 第 275 批 WebKit 作业 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [普通 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/job/156420937797) | 231 | 4 | 1 |
| [普通 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/job/156420937917) | 195 | 14 | 0 |
| [普通 5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/job/156420937878) | 173 | 1 | 0 |
| [普通 7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/job/156420937840) | 208 | 3 | 0 |
| [普通 8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/job/156420937868) | 216 | 4 | 0 |
| [游戏库 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/job/156420937889) | 113 | 0 | 0 |
| [离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/job/156420937909) | 22 | 0 | 0 |

合并已有日志与摘要，普通浏览器 19/20 组，4914 项通过、128 项失败、6 项跳过。游戏库 4/5 组，567 项通过、16 项失败。离线应用合计 68/68 通过。按浏览器、路径和完整标题，将本次新增 26 个失败与[第 294 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806)已经逐项核对的日志比对。7 项在后者通过，两项 JSPI 切页仍失败，另外 17 项尚无逐项记录可对照。后者普通第 2、7 组只有摘要，游戏库第 1 组也缺少归档。保留原有失败与缺报状态。

取回时[第 312 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50706554091)提交 `3fbb59a3` 仍待调度。第 276 至 283 批以及第 296 至 311 批也未开始。本批选择应用与兼容性验证，后续按实际结束情况取回。
