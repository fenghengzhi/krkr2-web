# 第 360 批　音频先于画面开始时的暂停倒回

本批实现和新增用例待 GitHub 托管验证。

## 如何确认首帧还在

[原版 Layer 准备影片](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/VideoOvlImpl.cpp#L719-L751)向两个图层提交前台位图，通知画面更新和准备完成，然后暂停、倒回。浏览器有时会在退回音频起点时显示下一幅画面，见[第 342 批保存的原始记录](342-opening-replay-and-input-actions.md)。即使元素时间已是零，仍要核对图像。

- [暂停加载](../../src/backends/video/browser/first-frame-recovery.ts)单独处理从声音起点定位到首个视频时间戳、在没有试播的情况下得到画面的路径。用实际可定位区间计算返回位置。首个可定位时间就是画面起点时沿用浏览器的时钟。保留旧图切轨时不可移动的冻结时钟。只有原位置或调整后的地址与第一帧处于同一段可定位区间时，才尝试保留该帧。
- [浏览器宿主](../../src/backends/video/browser/host.ts)在首次跨越音频前导时暂时隐藏待加载的解码器。倒回前先注册合成器回调，读回首帧全部像素。退回音频位置后重新清空画布再读回，比较两幅图。若新回调表明已显示后续帧，即使像素一样也要重新获取首帧。重新定位使用现有的时间戳、帧计数和重试规则。再次倒回仍丢失首帧就拒绝本次打开。沿用同一启动期限、取消信号及读回内存预算。
- [准备后的静默倒回](../../src/backends/video/browser/paused-seek.ts)处理图层已收到首帧且暂停位置仍在首帧内的情况。先试一次直接倒回。若画面丢失，使用当前帧计数为下限，先在首帧区间中点请求新的提交，再核对倒回后的画面。两个阶段共享原操作的期限和读回空间。内部取帧不额外产生图层或准备事件。普通脚本定位以及已播放到后续画面的倒回沿用原来的取帧规则。

## 托管验证

1. [可定位区间](../../tests/conformance/video-first-frame-recovery.test.ts)覆盖 43 ms 的起点、浏览器时钟舍入、首个可定位地址、单帧、重复时间戳与不连续区间。[准备完成后的倒回](../../tests/conformance/video-paused-seek.test.ts)检查首帧保留、像素相同的后续提交、末字节差异、过期回调、回退时丢失范围、中途取消、二次错帧与清理。
2. [浏览器场景](../../tests/browser/video-host-lifetime.spec.ts)使用带有 43、1043、2043 ms 三个画面时间戳的影片。[实际解码器](../../tests/helpers/web-video-lifetime.ts)先保持暂停，再放行首次画面回调。重现错误时把一次或两次倒回导向真实的第二幅画面，等原生回调到达才让时钟报告零。正常和恢复场景要求完整 12288 字节相等，二次错帧时要求拒绝并回收解码器。三种情况均检查没有试播。
3. [离线媒体](../../tests/pwa-browser/media.spec.ts)分别记录窗口建立、Vorbis 启动、影片打开和第 6 帧定位。首次联网启动和关服后重新加载、从游戏库启动各保留原来的 12 秒就绪断言。完整场景增加一次离线导航与两次像素核对，总限时从 30 秒调至 60 秒。核对脚本第 6 帧、500 ms、真实回调、绿色像素、声音峰值与停止后的资源回收。发生启动超时时保留日志、播放器状态、定位与回调登记，供区分脚本、音频和影片等待。

## 旧提交的托管结果

取回时，[第 359 批 Tests 443](https://github.com/fenghengzhi/krkr2-web/actions/runs/50897630141) 对应 `eece3089`，仍在等待调度。[第 282 批 Tests 366](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957) 仍为失败。本次公共下载服务继续返回 HTTP 500。沿用[上一批已核对的逐项日志](359-kag-bookmark-argument-order.md)，以下新增结果取自 GitHub 作业摘要和步骤结论。未把缺失、取消或中断计作通过。

### 第 333 批

[Tests 417](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689) 对应 `a8c27886`，取回时排队，登记 135 个制品。以下七组有新增摘要。

| 作业 | 通过 | 失败 | 待补取逐项日志 |
| --- | ---: | ---: | --- |
| [Firefox 普通 2/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070645773) | 243 | 0 | [17478552257](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17478552257) |
| [Firefox 普通 3/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070645754) | 243 | 0 | [17477723183](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17477723183) |
| [Firefox 游戏库 1/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070645818) | 130 | 0 | [17477873801](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17477873801) |
| [Firefox 游戏库 2/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070645810) | 123 | 0 | [17477149705](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17477149705) |
| [WebKit 普通 3/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070646117) | 241 | 2 | [17478811213](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17478811213) |
| [WebKit 普通 4/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070646159) | 249 | 0 | [17479455089](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17479455089) |
| [WebKit 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070646062) | 21 | 1 | [17478584916](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17478584916) |

- 普通浏览器摘要共 15/20 组，4680 项中 4638 项通过、33 项失败、9 项跳过。其中只有 4/20 组已核对逐项日志，共 897 项通过、15 项失败。游戏库摘要 3/5 组共 506 项通过，离线应用摘要收齐，67 项通过、1 项失败。独立兼容清单、Node 缺报及类型检查保留[上一批记录](359-kag-bookmark-argument-order.md)。
- WebKit Windows Media 的 Asyncify 字节码和 JSPI 源码均在准备完成时读到画面 2，期望画面 0。该提交早于[第 339 批](339-paused-video-and-opening-clocks.md)和[第 342 批](342-opening-replay-and-input-actions.md)的倒回改动。尚无这两项失败的逐帧日志，不能确定暂停时是在首帧内还是已越过首帧。
- 离线应用的 JSPI 用例在首次联网启动等待 `offline-media=44100,1` 时超时，页面仍显示“等待会话启动…”。此时尚未保存到游戏库或关闭服务器。摘要不足以判断延迟来自哪个组件。该用例使用的 `colors-sound.mp4` 和本批另测的 43 ms 片头是两个不同场景。

### 第 283 批

[Tests 367](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071) 对应 `0fdf7117`，取回时排队，登记 80 个制品。

- [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100314005) 与 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100313844) 离线应用摘要各通过 23 项。[Linux WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100312783) 直接运行用例 26 项通过、5 项失败，其中 KAG 通知 4 项、恢复存档 1 项。保留[应用构建成功和工具类型检查失败](359-kag-bookmark-argument-order.md)。[Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100313125) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100313271) 独立兼容作业均在类型检查步骤失败。
- [Node 集成](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100312789)运行套件的步骤以 143 退出。[诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100312769)在跨后端恢复路线和移位指令步骤失败。[游戏加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100312535)已有三步失败，后续检查在运行中取消。[Wine 音频](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157094292745)在启动 32 位环境时取消。
- [原版读取光盘](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100312955)成功。[原版对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157094292517)中 KAG 等比较步骤失败。[存档互读](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100312822)在 Web 导出阶段已失败，未取得 Windows 回读结论。仍需补取[原版与 Web 的书签比较](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17478890964)、[游戏加载记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17478852105)和[直接运行报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17478747531)。
