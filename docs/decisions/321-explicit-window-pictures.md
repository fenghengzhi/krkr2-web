# 第 321 批　连续两次窗口刷新与原版 KAG 点击

本批待 GitHub 托管验证。目标是让游戏在一次点击内连续调用 `Window.update()` 时，第一幅画面有机会到达网页画布，再由下一句脚本改写它。

## 显式刷新

[2.32 的窗口实现](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L1496-L1509)先通知主图层整幅区域暴露，再调用 `TVPDeliverWindowUpdateEvents()`。[第 095 批](095-window-update-and-video-layers.md)已经让脚本返回前的绘制和提交遵守窗口队列顺序。在浏览器中，Worker 完成提交和页面画布收到新图像有时间差。只观察渲染器收到的像素，无法判断两个连续提交之间的网页画面。

- [引擎](../../src/engine/session.ts)按实际提交结果记下本次显式刷新成功绘制的窗口。递归调用仍排队，各窗口最多处理两次，每个窗口只确认最后一次结果。即使帧版本相同，第二次拒绝也不会借用第一次的成功记录。后续绘制中隐藏、销毁的窗口会被排除。
- [输入和绘制回调](../../src/engine/input/service.ts)完成最后一次所有权交接、清理生成器及身份记录后，才可挂起本次调用的返回。异常展开不启动确认。等待期间停止会取消后续脚本。普通输入和定时重绘保持原有路径。
- [播放器](../../src/player/create-session.ts)复用[第 315 批](315-stationary-video-window-pictures.md)的页面确认。多个窗口并行比较，同时等待 Worker 的渲染机会。小窗口逐像素比较，大窗口最多采样 256 × 160 个点。页面最多读取四次，页面和 Worker 的超时设置分别为 120 和 160 毫秒。不可读、表面丢失或超时会放行脚本。采样相等无法证明未采样像素或显示器实际输出。
- [集成检查](../../tests/integration/window-update.test.ts)在源码和字节码下暂扣第一张画面的确认，检查第二次写入、脚本日志和两帧的顺序。另覆盖多窗口、递归、异常、销毁、隐藏、拒绝和停止。[三种浏览器](../../tests/browser/window-update.spec.ts)在一个真实点击回调中先画蓝页再画红页。在发送两个真实回执之前分别读取网页画布的 192 × 96 个像素，要求每页颜色完全一致，并核对同一表面的连续序号。

## 第 297 批新增结果

[Tests 381](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)提交 `b9ae43f50c0d96375e9981aa6254ed7836f4a13d`。新增普通 Chromium 四组、Firefox 第 1、3 至 8 组，以及游戏库 Chromium 和 Firefox 第 2 组。13 份日志均核对提交、运行、首次尝试、构建来源和计划、开始、结束的用例标识，没有重试。累计收到以下分组。

| 范围 | 已收 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| 普通 Chromium | 4/4 | 1858 | 0 | 6 |
| 普通 Firefox | 7/8 | 1625 | 8 | 1 |
| 普通浏览器合计 | 11/20 | 3483 | 8 | 7 |
| 游戏库 | 2/5 | 370 | 0 | 0 |
| 离线应用 | 2/3 | 46 | 0 | 0 |

补收 [WebKit 独立兼容清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17412484960)通过 32/32，三种浏览器的独立清单合计 96/96。各作业的工具检查及整批结果另计。[集成覆盖报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17412174863)列出 206/274 个文件，第四组 68 个缺失，`complete` 和 `success` 都为假。已列出的文件中还包括第 2 组缺少子进程摘要的 `input.test.ts`，详见[第 320 批](320-native-debug-and-input-coverage.md)。

### 原版 KAG 按键转点击

[Firefox 第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17414136123)的 Asyncify 字节码观察脚本失败。同浏览器另外三项与 Chromium 四项通过。原始轨迹压缩包 SHA-256 为 `2810c64d31f38ad2761b8115fffac64e3147a4f52397a0e01a8ba122b43dfbcd`。

F8 之前映射、鼠标键和点击次数为 `13,1,0`。轨迹中按键开始于 683959.304 毫秒，至 684074.742 毫秒已能看到 `posted-kag-click:1`。停止前录屏中按钮由蓝转红，但截图中心读出 `16,23,34,255`，恰为窗口底色，预期 `200,60,20,255`。压缩录屏不能证明精确颜色，自动失败截图拍到的是停止后的待机页。没有证据把此次失败归因于显式窗口刷新。

[按键检查](../../tests/browser/kag-posted-input.spec.ts)保留原 XP3 的哈希、原有按键路径、精确 PNG 颜色和轮询时限。增加前后两次脚本图层读数、网页画布按钮内部 24 × 16 区域、窗口位置和截图耗时。保留第一次不符的 PNG 和最后一张 PNG，即使截图断言失败也继续检查点击次数和按键释放。

### 影片和标签页

- [Firefox 第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17412917032)对原始 `inherited.mp4` 的独立校准失败，文件 SHA-256 为 `45e379856342897ee70f5931c720488ece09f72bca7ef785346358c642833d80`。六个视频均在首帧前报告错误码 3 和 `FFmpeg audio error`。六个视频都已销毁，原始 URL 已撤销，无事件丢失。[Firefox 第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17413580346)的游戏选轨播放通过 24/24，含该布局四项，Chromium 选轨也通过 24/24。
- [Firefox 第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17413031478)六次都只有第一段前台声音。在第一次切换后，游戏页和笔记页同时报告拥有焦点，等候真实切页和混音确认超时。收尾时均无存活会话。旧运行使用 `firefox-xvfb-no-juggler`，尚未包含[第 314 批的系统 Firefox](314-video-selection-deadline-and-native-firefox.md)。
- [系统 WKWebView](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17413498720)有五项通过，每项四次切换、七次音频观察、零错误、零丢弃、零存活会话。Asyncify 源码一项在 30.3 秒时报告 `swiftc` 命令失败，原编译时限 30 秒。没有播放观察、操作或标准错误输出，无法确定编译失败的原因。
- [托管 Mac 上的 Swift 程序](../../tests/helpers/wave-tabs.ts)移至 [Playwright 工作进程准备阶段](../../tests/browser/wave-focus.spec.ts)。同一工作进程只编译一次，编译上限 100 秒，准备阶段上限 120 秒。每个场景仍启动独立进程，使用非持久化数据，保留 75 秒播放时限。程序在工作进程结束时删除。

## 第 277 批补收

[Tests 361](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284)提交 `7f46492bac2dc46c1490145fe62f86ee9b21e841`。WebKit 普通[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284/artifacts/17413625967)通过 199 项、失败 20 项，[第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284/artifacts/17411978401)通过 216 项、失败 4 项，[游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284/artifacts/17412042466)通过 113/113。三组均核对原始来源、用例标识与结束事件，没有重试。按浏览器、套件、文件和完整标题对照[第 296 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842)，24 项失败中有 22 项同名通过，另有两项 JSPI 原生标签页跳过。

累计普通 17/20 组通过 4449 项、失败 136 项、跳过 5 项。游戏库 4/5 组通过 567 项、失败 16 项。离线应用通过 68/68。还缺 WebKit 普通第 1、2、4 组及游戏库第 1 组。

本次取回时第 278 至 283 批、第 298 至[第 320 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50744586205)仍待调度。第 277 和 297 批的部分结果不能作为整批通过的依据。第 321 批继续使用 GitHub 托管应用与兼容性大批次，下次取回已有结果。
