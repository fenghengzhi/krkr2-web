# 第 314 批　影片打开和切轨的总时限、Firefox 真实切页

本批待 GitHub 托管机验证。沿用[上一批](313-wave-label-delivery-and-tab-focus.md)的历史记录，已结束、失败、跳过和缺报分别记账。

## 影片准备期间的行为

[Worker 端口](../../src/backends/video/port-backend.ts)发出一条请求后等待 20 秒。此前切轨时，旧解码器暂停、读取多轨文件、首帧呈现、等待可定位范围、定位和最后一轮画面回调可能分别等待。首帧重建原本就共用一个计时器，但选轨读取和后续阶段在它的计时范围之外。这样脚本可能已收到超时，页面还在准备更换画面。

[页面视频宿主](../../src/backends/video/browser/host.ts)现在让一次打开或切换音视频轨共用 15 秒有效时间。若切轨得先等上条暂停、回卷或私有解码操作结束，从加入等待时就开始计时。脚本的端口时限保持原值。Worker 发送命令前的转码和元数据解析不在这 15 秒内，主线程阻塞或跨线程投递延迟也可能推迟回复。

- [计时器](../../src/backends/shared/pausable-timeouts.ts)沿用原有的请求计时暂停规则。浏览器可能先交付媒体事件或 Promise，再运行已经到期的定时任务。宿主在准备过程中和最后比对画面后检查剩余时间，先到的回调也不能提交逾期画面。
- 切轨失败时撤掉候选解码器，保留原画面和音轨。若超时发生在等上条命令时，原解码器继续完成它自己的暂停。[取消等待](../../src/backends/video/wait.ts)可以先结束选轨请求。[文件引用](../../src/backends/video/browser/encoded-source.ts)仍由正在读取的操作持有，底层读取结束才可通知释放。一直未返回的读取仍占用对应额度。
- [第 295 批 Firefox 第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156447699896)的 `held-edit-deadline` 在[日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17397243548)中耗时约 16.8 秒，含用例准备。失败断言合并了两项错误信息和两个时间条件，无法由该记录确定哪一项不符。新记录保留原有门槛，另给出总等待、重建后的等待与实际错误。

[时钟测试](../../tests/conformance/pausable-timeouts.test.ts)覆盖最后 1 毫秒、先到的提交任务、冻结一分钟、恢复和废弃回调。[浏览器用例](../../tests/browser/video-host-lifetime.spec.ts)由[真实双语 MP4 场景](../../tests/helpers/web-video-lifetime.ts)驱动，只控制总时限。五个新增场景分别在等旧暂停、首次读取、切轨读取、读取时关闭、最后一轮画面提交前触发边界。核对原解码器、时钟、音频连接、URL 与文件释放，暂停切轨时比较 64 × 48 画面的全部 12288 字节。

## Firefox 的独立切页环境

第 295 批[Firefox 第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156447700040)的[附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17397098590)里，六种组合都在第一次切走时失败。观察页与游戏页同时报告有焦点且可见，只记录到一次可信 `focusin`，没有后台音量命令。直接启动的是 Playwright 构建的 Firefox 155，标准错误里仍有 Juggler 的脚本路径。[Playwright 的页面初始化代码](https://github.com/microsoft/playwright/blob/v1.63.0/browser_patches/firefox/juggler/content/main.js#L44-L49)会覆盖文档焦点并强制激活。仅凭旧记录无法分离自动化构建和游戏自身的影响。

[独立切页用例](../../tests/helpers/wave-tabs.ts)改用 [GitHub 托管 Ubuntu 镜像安装的 Firefox](https://github.com/actions/runner-images/blob/main/images/ubuntu/scripts/build/install-firefox.sh)，记录路径与版本，并确认与 Playwright 的可执行文件不同。继续使用独立 Xvfb、临时配置和窗口所属进程检查。仍要求四次真实切换、七段录音、后台和前台音量、显式暂停与恢复、JSPI 支持及退出后零会话。其他 Playwright 用例保持原浏览器。

## 已取回的结果

### 第 275 批和第 294 批

[第 275 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728)提交 `e51d73b5`，最终失败。80 个作业中 43 个成功、33 个失败、1 个取消、3 个跳过。本轮补收 13 份浏览器日志，其中最后两组为 [WebKit 普通 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17399313010) 和[游戏库 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50286230728/artifacts/17398774944)。分别通过 228 项和 114 项，失败 19 项和 8 项。[第 294 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806)提交 `a55206de`，最终失败。补收 WebKit [普通 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17395003413)、[普通 7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17394757594) 和[游戏库 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17394836341)。归档核对发布的 SHA-256 后逐项读取。两批均已收齐普通 20 组、游戏库 5 组和离线应用 3 组。这些统计来自日志，未重新比对所有录屏和像素附件。

| 批次 | 普通通过 | 普通失败 | 普通跳过 | 游戏库通过 | 游戏库失败 | 离线应用通过 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 275 | 5142 | 147 | 6 | 681 | 24 | 68/68 |
| 294 | 5513 | 19 | 6 | 732 | 0 | 68/68 |

按浏览器、套件、文件和完整标题比较。第 275 批的 171 个失败项在第 294 批均有唯一记录，其中 161 项通过。最后两组新增的 27 个失败中有 25 项在后者通过，剩下两项均为 WebKit 的旧影片。第 294 批的 19 个失败分布如下。

| 第 275 批的对应记录 | 数量 | 在第 294 批失败的场景 |
| --- | ---: | --- |
| 失败 | 10 | Firefox 继承偏移校准、Firefox 切页 4 项、WebKit JSPI 切页 2 项、WebKit Asyncify 源码 WMV 与 VC-1，以及 WebKit 旋转字体与阴影 |
| 通过 | 7 | Chromium XVID 颜色、Firefox 对话字形缓存、WebKit 的 WMV 2 项、VC-1 字节码、JSPI 菜单与多轨影片切换 |
| 无同名记录 | 2 | WebKit 延迟片头后停止、混合画面首帧延迟 |

同名用例前后结果不同仍需复查，不能据此确定哪次修改引入或消除了问题。

### 第 295 批

[Tests 379 首次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532)对应 `4fbd7c3a97d82c475c953ec7a4ea766867d916fc`。取回时运行列表仍显示排队，作业记录有 62 个成功、13 个失败、10 个未结束。已核对 18 份浏览器日志，其中新增 [Firefox 普通 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17398134567)。该组失败的是对话字体宽度和 KAG 片头自动阅读。三份兼容性清单分别覆盖 32/32 项，未补计尚未结束的测试。

| 已核对的日志 | 组数 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 1841 | 1 | 6 |
| Firefox 普通 | 8/8 | 1836 | 11 | 1 |
| WebKit 普通 | 1/8 | 224 | 3 | 2 |
| 普通合计 | 13/20 | 3901 | 15 | 9 |
| 游戏库 | 3/5 | 487 | 1 | 0 |
| 离线应用 | 2/3 | 46 | 0 | 0 |

- [macOS 27 系统 WKWebView](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17397097384)已核对六份报告。源码和字节码分别运行 Asyncify、JSPI、自动选择，自动模式两次都选 JSPI。每次有四次切换、七段观察，无错误，结束时零会话。前两段的振幅约为 0.499998 和 0.015630。[普通 WebKit 第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17397464563)使用另一系统版本，其两项系统 WKWebView JSPI 用例因 Worker 不支持而跳过，单独保留。
- 同组环绕声录音中，两项 Asyncify 在第一个按钮后分别记录到 3、95 个事件，含 0、91 个标签。各自随后有 16 次每次 256 项的传输，记录峰值均达到 4096，最终队列为零，仍保留超过上限的错误。日志里从确认四声道播放到首次暂停分别约 11 秒和 12 秒。两项 JSPI 完成十轮观察，峰值为 756 和 621。第 313 批的传输改动尚无结果。
- 同组 JSPI 源码按键用例在 01:10:27.136 UTC 开始，历时 1715 毫秒。最后一条 Playwright 查询涉及停止游戏按钮。归档中 WebContent 进程 38930 于 01:10:28.6909 UTC 报告 `WebCore: Worker` 上的 `SIGILL`，栈中出现 JavaScriptCore 的 JSPI 和微任务调用。时间重叠，尚未从跟踪文件核实进程身份，也无法归因到具体按键、停止命令或引擎代码。
- [Firefox 游戏库 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17397558661)中的 JSPI 低内存合并版字节码已到 `LAUNCHER READY`，约 5 秒内未收到第一次 `combinedPaths()` 的预期输出。[普通第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17397098590)的 JSPI 合并 ZIP 重试也等待入口路径超时。仍需核对后续批次的入口记录。
- [Node 一致性报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17395608830)共 300 个文件，通过 3225 项，失败 2 项，跳过 6 项。[JSPI 诊断报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17395874068)通过 23 项、失败 2 项。两组都有 `tvp-messages` 同一计数差异，期望 1，实际 2。集成组退出码 143，未完成。
- [Windows 原版转场](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17395747558)普通组 193/193 匹配，透明组仅第一条匹配，随后在 `ltAlpha-crossfade:start` 报 `EAccessViolation`。进程退出码为零，余下 80 条仍缺报。[原版配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17395931234)的 12 项在缓存或低内存记录后均报告访问异常。[UDF VAT 1.50](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17395942252)的卷信息和 Web 读取完成，Linux 挂载报告无法读取超级块，独立对照未通过。其余已知问题见[前次记录](313-wave-label-delivery-and-tab-focus.md)。

[第 276 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333)处于排队状态，作业明细请求返回 HTTP 403。第 277 至 283 批、第 296 至[第 313 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50708816783)仍待调度。下一批取回增量结果，本批提交采用完整验证。
