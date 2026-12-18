# 第 289 批　循环配乐换曲与过场暂停

本批实现待 GitHub 托管验证。以下浏览器记录来自[第 284 批 Tests 368](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702) 的第一次尝试，提交 `d43866e2bfafa3b4d316f6a38cc82859ad78f2dc`。取回时没有整批结论。

## 短循环里点击下一首

[Firefox 普通第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17237633166)的环绕声菜单使用 2 毫秒循环。失败样本已经录到 460 个标签，脚本也已确认收到标签并在远端短循环里播放。画布收到坐标约为 (38, 31) 的可信按下和松开，12 秒内没有看到第二首曲目的 `mask-selected:1:surround-back-center`。音频仍在交付标签。现有记录无法确定点击回调是否已经开始。

每轮脚本事件有自己的交付次序。检查[会话](../../src/engine/session.ts)发现，只要任意输入回执尚未完成，每条声音标签前后的检查就会进入完整的所有权同步、绘制检查和清理流程。即使输入要到下一轮才会执行，也会产生这项开销。

- 现在依据当前检查需要处理的回执判断。窗口更新、输入所有权变化、音视频关闭或关闭错误仍走完整路径。保持每个事件的原生回调边界，不合并标签，不改输入与声音的顺序。
- [原生桥](../../native/tjs2/bridge.cpp)仅对参数数量正确、令牌为正的 32 位有符号整数、没有在排空释放队列且没有待释放或失效对象的 `Checkpoint.enter` 尝试同步返回。运行时原有的暂停、取消、待写文件和对象错误检查继续生效。会话只有在令牌已签发且工作为空时才消耗令牌并返回零。其他情况交回完整调用。同步路径不从 JavaScript 重新进入虚拟机。
- [桥接用例](../../tests/conformance/immediate-integer.test.ts)覆盖延迟写入、拒绝、抛错、返回非零、异常类型与范围。[集成用例](../../tests/integration/wave-label-burst.test.ts)在第一条标签的脚本回调前提交按下和松开，另投递一条晚到的旧标签。要求 256 条已入队标签按序执行，换曲期间输入仍未完成，旧标签失效，新曲标签到达，退出后释放全部资源。另保留 512 条标签和回调内销毁声音的场景。
- Asyncify 和 JSPI 均检查源码和字节码、普通与同步调用。核对 `game-event-cleanup.tap` 和 `game-wave-labels-jspi.tap` 中进入换曲前的标签数、耗时和清理次数。[浏览器菜单](../../tests/browser/wave-speaker-mask.spec.ts)在 `wave-mask-observations` 里记录指针时刻、换曲入口的脚本标签计数和曲目确认时刻。继续核对全部标签名与编号连续性、各个声道的波形、频率和静音。保持原来的等待上限。

## 暂停后继续播放及切换配音

[WebKit 普通第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17240937015)在 2.0265743753333636 秒请求暂停。原生暂停事件报告 2.1477752503333414 秒。候选播放器的索引仍未覆盖目标时，旧播放器已暂停，时钟又向前到了 2.1539101666666642 秒。另一项 `playback-pause-clock` 没有从已公布的位置恢复播放，那份记录缺少实际恢复时钟。

[暂停处理](../../src/backends/video/browser/first-frame-recovery.ts)在真实暂停事件后，对落在唯一已索引画面内部的时钟等 32 毫秒再读一次。这个间隔是针对异步时钟更新选取的观察窗口。只有向前漂移超过原有的微秒容差，且仍在同一画面、同一可定位区间时，才通过[播放器](../../src/backends/video/browser/host.ts)精确定位回事件时钟并检查实际读数。已经暂停、播放结束、跨帧、跨空隙和反向变化均不触发这次写入。保留原来的 15 秒期限及暂停操作的共享和取消规则。

[受控测试](../../tests/conformance/video-first-frame-recovery.test.ts)使用报告中的两个时钟，覆盖重复事件、撤回换轨、时钟未还原、超时和关闭。[浏览器场景](../../tests/helpers/web-video-lifetime.ts)另记每个播放器的暂停、定位和播放事件，仍要求暂停、检查和恢复时钟一致。

## 片头与画面提交

同组的 `opening-retry` 与 `opening-retry-drift` 都已写入 0.043、0、1.043、1.543 秒。最后停在 1.543 秒，浏览器可播放且定位已结束，尚有一个画面请求，没有收到可放行的回调。后两次定位在同一幅画面内。

- 对尚未公开的预热播放器，[定位重试](../../src/backends/video/browser/clock-seek.ts)可以先访问同一连续区间里的前一幅画面。等该次定位完成，最多再用 100 毫秒收取相邻画面，随后注册新的回调并返回目标区间内部。保留最高提交计数和初始期限。相邻画面、重复计数和计时器到期均不能满足目标请求。
- [受控用例](../../tests/conformance/video-private-opening.test.ts)检查前一帧已提交、没有提交、区间断开、取消和超时。浏览器用例要求新增的 0.043 秒定位只发生在尚未显示的静音播放器。恢复后仍比较整个画面 12288 个字节，拒绝单字节变化和超期。
- `switch-opening-clock` 在画面提交阶段超时。零时钟换配音后，脚本明确设置第 0 帧可能会被浏览器定位到第一个正时间戳。仅在原时钟为零且目标是唯一首帧起点时，允许合成器回报更早的提交时间。仍要有新的计数、正确的首帧时间戳和已完成的实际定位。[时钟用例](../../tests/conformance/video-clock-presentation.test.ts)拒绝邻帧和重用邻帧计数。核对 `game-lettering-and-openings.tap` 及三种浏览器的宿主记录。

已保留首帧的播放器在这次显式定位期间用原图遮盖可见视频。如果第一次定位停住却没有收到画面，只在同一可定位区间内访问下一幅画面一次，再回到首个地址。结束前要把新读出的完整像素与原图逐字节比较。`switch-opening-clock` 保留自然回调，`switch-opening-retry` 暂扣第一次回调，在三次写入时分别核对遮盖画面、解码器的透明度，结束后检查没有遗留遮盖和请求。

## 图层影片回到零秒

同一 WebKit 报告的 `movie-open-playback` 记录了实际媒体事件。Asyncify 字节码在 1.997174542666721 秒暂停，随后 0、1/12、0 秒三次定位全部完成。最后仍是 2 秒的第 28 次画面提交，未到达 `movie-open:1:pause:pause:`。另一个字节码场景在显示 `movie-choice-ready` 前的 `Video.call` 设置阶段发生画面提交超时。该脚本会在打开后暂停并设置第 0 帧，缺少同期媒体记录，不能断言两者同因。

- [图层静音重播](../../src/backends/video/browser/paused-seek.ts)原本只能从目标之前的画面开始。现在两次定位未呈现后，若图层影片确实停在零秒、首帧起点为零、前两帧时间戳唯一且首个区间可完整定位，可以在原来的图层图像背后从零静音播放。如果第一次看到的是已进入的第 1 帧，可以在播放中再退回一次。仍要求新计数、有效时间戳、实际的第 0 帧、暂停后回到零和完整像素一致。沿用重播的 2 秒上限和原定位期限，不用于换配音。
- [用例](../../tests/conformance/video-paused-seek.test.ts)核对首次提交、跳过片头、单字节变化、缺少回调及取消。继续检查[打开失败后保留的影片](../../tests/browser/video-open.spec.ts)的播放、声音、时钟、周期事件及清理。[选项区域](../../tests/browser/video-hotspots.spec.ts)另记实际媒体事件。
- `zero-and-full-mask-snapshot` 中两个品红色采样点正确，(100, 60) 取得 [1, 0, 255, 255]，预期为红色。[混合测试](../../tests/browser/video-mixing.spec.ts)在合成截图之后记录解码器的时钟、最后提交、透明度与中心像素，保留截图的原判定标准。这一项还没有定位到原因。

## 已取回的托管结果

新增四份事件报告的完整压缩包摘要与 GitHub 公布的 SHA-256 一致。提交、运行号和尝试号一致。组内计划、开始、结束的用例标识逐项一致，未重复或重试。

| 第 284 批新增报告 | 通过 | 失败 | 失败范围 |
| --- | ---: | ---: | --- |
| [Firefox 普通 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17241311726) | 224 | 20 | KAG 通知、返回栈、路线标志各 4 项，文字单位 8 项 |
| [WebKit 普通 5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17240748224) | 182 | 2 | 存档导出和写入恢复各 1 项 |
| [WebKit 普通 7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17240462686) | 214 | 8 | 影片宿主 5 项，选项、混合、打开各 1 项 |
| [WebKit 游戏库 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17240038178) | 114 | 0 | 无 |

[Firefox 普通 3 详细报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17240502537)和 [WebKit 普通 5 详细报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17242110461)按区间读取 `results.log`，校验成员 CRC 和构建来源，只对读到的部分作结论。成员 SHA-256 分别为 `b144bb78444676a7688d889930149499bda96bda79cb57f2b2c8f0eab58ce2e3` 与 `8f3e6d2292f7e6f5dd4555de9986b83920482ec911a0ae50ac56e938f1dde778`。文字单位记录为 2，期望至少 94。导出时待写文件为 3，期望 2，暂停恢复时求值控件不可用。继续对照[第 287 批修订](287-dialogue-video-and-save-recovery.md)。

WebKit 普通第 7 组详细报告已核对完整压缩包 SHA-256 `7f824c4aa4e76a01f2b9d74f825cf7aa33eef1b0d3d99dab386b30067b424870`，`results.json` 为 `7eaed9ae937ac9f43aee37e55c6f8a9c354ac702ada93d21648b316d8332f499`。Firefox 普通第 8 组的换曲观察取自上一批已读出的 `results.json`，成员 SHA-256 为 `2faf7b018b6d65b4fc971c7c3e24be143faaae1188934c67999397c4edae2cbb`。

| 第 284 批累计普通浏览器 | 已收组数 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| Chromium | 4/4 | 1755 | 51 | 4 |
| Firefox | 8/8 | 1749 | 60 | 1 |
| WebKit | 4/8 | 859 | 18 | 0 |
| 合计 | 16/20 | 4363 | 129 | 5 |

第 284 批游戏库已收 586 项，569 项通过、17 项失败。离线应用已收 46 项，均通过。还缺 WebKit 普通第 1、2、3、6 组、游戏库第 1 组和离线应用。工具类型检查和先前记录的失败仍保留。

[第 248 批 Tests 332](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149) 未新增报告，普通浏览器 18/20 组，4409 项通过、118 项失败、6 项跳过，仍缺 WebKit 第 6、7 组。游戏库通过 637/639，离线应用通过 68/68。取回时第 249 至 283、285 至 288 批仍在等待。本批随下一次取回结果核对，不实时跟踪，缺失、中止或仅有任务登记的项目不计通过。
