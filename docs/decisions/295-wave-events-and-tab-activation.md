# 第 295 批　短循环配乐、事件调度与切回游戏

本批实现待 GitHub 托管验证。因涉及共用的调度和激活回调，本批推送选择完整 Tests，包含图层、菜单与应用激活的宿主专项。保留[第 294 批](294-kag-console-and-font-replacement.md)和之前的记录。新运行只登记，下一批再取回证据。

## 点击换曲与回调清理

[第 284 批的环绕声菜单](289-wave-labels-and-paused-movies.md)曾在 2 毫秒循环中收到 460 个标签，画布收到了按下与松开，未等到第二首播放标记。脚本每秒可能收到 500 条标签。[第 292 批游戏专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17304040238)中，在第一条标签到达后点击，八种配置都先处理完 256 条已入队标签，随后进入换曲。每次确认 512 个释放检查，没有清理任务。该次从放行到进入换曲，Asyncify 为 57.38 至 92.62 毫秒，JSPI 为 30.23 至 39.69 毫秒。这是受控的积压场景，不能确定先前漏掉点击的根因。

[调度器](../../src/engine/scheduler/system-events.ts)为四档优先级分别保留队首、队尾和下一条内部事件。以前每取出一条普通事件都会移动数组后面的记录。现在取出时只调整相邻记录，换曲和窗口关闭可直接找到对应来源的事件。取消一批时先把整批从队列分离，再按投递顺序调用清理函数。回调内重新打开的音源可以复用原来源。禁用脚本事件时只取内部工作。保留原有的 65,536 条容量、正常轮次的序号限制、输入优先级和嵌套轮次规则。

[事件循环](../../src/engine/tvp/system.ts)请求下一条事件时，[会话](../../src/engine/session.ts)在同一次返回中交付[原生清理回调](../../src/engine/tvp/checkpoints.ts)。清理结束才交回队列是否还有可用事件，队列为空时也要处理刚刚失效的事件。回调或异常处理结束后仍单独清理。窗口更新资格在轮次末尾查询。未合并标签，也不因后续输入而跳过旧音源已获准的回调。

- [混合队列用例](../../tests/conformance/system-event-settlement.test.ts)投递 16,384 条事件，逐一核对各来源取消、禁用期间的内部工作、恢复顺序以及完成次数。
- [换曲用例](../../tests/integration/wave-label-burst.test.ts)在原有点击、旧曲撤销、新曲和销毁断言上，增加返回值与清理次数。核对 `game-event-cleanup.tap` 和 `game-wave-labels-jspi.tap`。测量耗时仅供对照。

## 录音期间的标签

[第 292 批 WebKit 第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17306304056)的 Asyncify 源码场景在最后检查页面错误时报告 `Actual worklet event budget exceeded`。这是观察器超过 4,096 条未交付上限，不能据此判定游戏丢了声音。

[录音观察器](../../tests/helpers/phase-capture-page.ts)现在也在录音、等混音器答复和传送 PCM 时发送每 256 条完整消息。保留 4,096 条上限，传输失败仍使检查失败。[按绝对序号还原](../../tests/helpers/phase-event-blocks.ts)允许一块跨过录音起点，禁止跨过终点回执。检查缺块、重复、重叠、乱序和提前到达的下一段消息。[环绕声菜单](../../tests/browser/wave-speaker-mask.spec.ts)在第 8188 帧定位后录制 1.25 秒，检查至少 512 个标签、声道、频谱、标签名称和切换。`wave-mask-observations` 保留切换、指针、分块和最大未交付数量。

## 从笔记切回游戏

[第 292 批 Firefox 第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50348997267/artifacts/17304617659)四次独立标签页切换均在等待可信事件与混音器回复时超时。旧日志未区分缺失的条件。WebKit 同组两种 Asyncify 场景通过，两种 JSPI 场景在系统 WKWebView 报不支持。两个浏览器的八次嵌入页面切换均通过。

[页面焦点处理](../../src/backends/shared/page-focus.ts)供游戏激活回调和 Wave 音量共用。可信的页面恢复、重新可见或当前控件得到焦点时，若文档还未报告有焦点，下一轮再读取一次。失焦、冻结、进入页面缓存、控件变化和关闭都能使过期读数失效。普通画布可能没有键盘焦点，可信的按键和指针按下也可在文档可见且已获得焦点时确认返回。应用不主动移动玩家的焦点。[受控序列](../../tests/conformance/page-application.test.ts)只验证判断逻辑，实际音量仍需浏览器录音。

- [独立标签页](../../tests/helpers/wave-tab-page.ts)在 Firefox 通过真实点击打开同一测试服务提供的笔记页，确认文档已完成载入、可见且有焦点。只关闭自己打开的笔记。每次转换保留前后状态、可信事件和端口回执。要求两次往返、七段录音、脚本激活顺序和会话释放。Chromium 的独立标签页继续在专用作业运行。
- [Apple 的 Safari 27 发布说明](https://developer.apple.com/documentation/safari-release-notes/safari-27-release-notes)列出 WebAssembly JSPI 支持。[GitHub 的镜像说明](https://github.com/actions/runner-images/issues/14404)记录了 `xcode-27` 采用 macOS 27。[Tests](../../.github/workflows/test.yml)保留原有 macOS 15 分组，另加一项使用系统 WKWebView 的必需作业。独立模块 Worker 先检查 `Suspending` 和 `promising`，实际后端再从运行中游戏读取。旧 WKWebView 确实缺少能力时，指定 JSPI 的场景单列为跳过，不算通过。新作业缺少 JSPI 或任一报告均失败。
- 查看 `native-webkit-wave-tabs` 的系统版本和六份报告。源码和字节码都应实际运行 Asyncify、JSPI 和自动选择。新宿主的自动选择须为 JSPI，缺少能力的旧宿主应选 Asyncify。Playwright 自带的 WebKit 与系统 WKWebView 的结果分开看。

## 取回时已有的托管证据

|批次|原版 KAG 和升级兼容清单|已知失败|
|---|---|---|
|[293，Tests 377](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676)，`3d5f9c07`|[Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/job/156329326613)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/job/156329326600)、[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/job/156329326620) 的第 20 步成功|三个作业第 19 步都因影片测试的 311、610、614 行类型错误失败。修订已随第 294 批发出。[Windows 声音对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/job/156326910467#step:29:26)失败，缺单项内容|
|[273，Tests 357](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971)，`6b2cd9ae`|[Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/job/156328595989)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/job/156328596002)、[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/job/156328595977) 清单步骤成功|三个作业均在类型检查失败。[游戏专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/job/156328595631)有九个步骤失败，包含剧情读档、影片回调、声音和追加光盘|

两个提交的清单脚本都要求各浏览器 32 项通过且没有证据错误。上述六项只依据 GitHub 已结束的步骤和相应提交的清单判定条件。公开附件下载服务多次返回 500 或 504，未复核这些压缩包和单项明细，未以早期 DirectSound 报错解释第 293 批。本批为声音、KAG 日志和兼容清单增加作业注释，同时保留原有报告与失败条件。

第 273、293 批取回时仍无整批终态。[第 294 批 Tests 378](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806)登记时等待调度。下次继续取回第 273 至 283 批、293 至 295 批的已发布结果。
