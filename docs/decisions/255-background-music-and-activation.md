# 第 255 批　切回游戏时的配乐与应用激活

## 玩家能观察到的行为

玩家关闭“切到后台时暂停”后，切换到其他标签页或在嵌入游戏外记笔记时，游戏仍可以继续播放。游戏的 `-wsmute=deactive` 要求失焦时采用背景音量。`-wsmute=minimize` 只在页面隐藏时生效。`-wsmutevol=25` 按原版音量表折算，测试音的振幅应从约 0.500 降至约 0.0156。回到游戏后恢复前台音量，原有的播放位置和剧情标签继续前进。引擎仍保留脚本自己的暂停、玩家静音和首次构造 Wave 时读取的配置。页面被冻结或进入浏览器往返缓存时仍会暂停。

本批修改待 GitHub 托管验证。无法保证浏览器在所有设备上都允许后台播放。首次启动仍可能需要玩家点击开启声音。

## 如何恢复

[页面焦点处理](../../src/backends/shared/page-focus.ts)为 [System 激活回调](../../src/player/page-application.ts)和 [Web Audio](../../src/backends/audio/web/host.ts)提供相同的判断规则。窗口事件发生时采用事件方向，避免读到尚未更新的 `hasFocus()`。页面隐藏、进入缓存、冻结、解冻和恢复时都重新判断。先收到 `resume` 时，仍留在缓存中的页面保持停用。收到 `pageshow` 时清除这两种暂停原因并重新读取可见性和焦点。

窗口失焦后，若缺少返回通知，只有浏览器发出可信的 `focusin`、目标就是文档当前焦点元素、文档也确实获得焦点，才允许通过控件恢复激活。普通控件失焦不会停用游戏。该路径不移动键盘焦点，也不会代替玩家点击。音量策略没有变化时，焦点事件不重复发送混音指令。配置变化仍须把新音量发给混音器。

音频监听先于页面暂停监听处理恢复事件，在同一端口先发 `waveMuted`，再解除由页面引起的 `pauseAll`。恢复设备无需等待可能被设备中断阻塞的混音器回复。停止时同步移除监听。应用回调保留原来的事件阶段和序号规则。

## 托管验收

[页面事件测试](../../tests/conformance/page-application.test.ts)进入 `game-window-timer-volume.tap`。[受控浏览器测试](../../tests/browser/audio-lifetime.spec.ts)使用实际宿主和消息通道，控制设备与事件时序。分别检查解冻、恢复、内部焦点、未获文档焦点、合成事件、仍处于后台的恢复和停止清理。这些结果单列，不作为真实切换的证明。

[浏览器场景](../../tests/browser/wave-focus.spec.ts)运行同一份 XP3 游戏的 TJS 源码和字节码，分别使用 Asyncify 和 JSPI。保留三种独立的切换方式。

- 嵌入游戏与同一页面的笔记框之间切换，游戏始终可见。Firefox 从笔记框按 Shift+Tab 返回，先确认焦点进入游戏框架，再实际点击控制台。三种浏览器都要确认最终输入框、可信窗口事件、混音器应答和实录样本。
- Chromium 沿用[独立的真实窗口作业](../../tests/activity-native-browser/wave-focus.spec.ts)。普通套件中对应的四项继续记为跳过。
- 当前锁定的 Playwright 1.63.0 会在 [Firefox 的 Juggler](https://github.com/microsoft/playwright/blob/v1.63.0/browser_patches/firefox/juggler/content/main.js#L48) 中设置强制活动状态，在 [WebKit 连接](https://github.com/microsoft/playwright/blob/v1.63.0/packages/playwright-core/src/server/webkit/wkPage.ts#L117) 中启用活动与焦点模拟。两种浏览器的顶层切换改用[独立测试进程](../../tests/helpers/wave-tabs.ts)。Linux 在当前作业的独立 Xvfb 显示中用临时配置启动同一套 Firefox，省去 Juggler 连接。按进程和随机标题选中它的窗口，通过 Ctrl+T 打开新标签，再通过 Ctrl+PageUp 返回。macOS 用[双标签窗口](../../tests/probes/wave-tabs.swift)让系统 WKWebView 和笔记视图交换可见性及键盘焦点。这项结果只代表该托管机上的系统 WebKit，不覆盖 Safari 的标签栏、其他系统版本或 Playwright 自带的 WebKit。两个独立进程允许自动播放，首次声音授权另测。

[独立页面](../../tests/helpers/wave-tab-page.ts)从作业自己的回环地址加载构建产物，在应用入口前安装测试观察器。仅测试页面使用这些代码。每次切换要求顶层文档实际获得或失去焦点、可信的可见性和窗口事件、全新的音量命令与确认。通过游戏画布按钮换曲、暂停和恢复。缺少 JSPI、窗口无法激活、没有回调或没有录音时都不能算通过。

所有场景共用[音量消息记录](../../tests/helpers/wave-focus-observer.ts)、[实录处理器](../../tests/helpers/phase-capture-page.ts)和[波形核对](../../tests/helpers/wave-focus-browser.ts)。两次往返要求游戏的 `System.onDeactivate` 和 `System.onActivate` 交替各执行两次。快照和双声道录音核对同一声音的进度、750 Hz 振幅、后台标签、旧声音关闭、重建后的配置和主动暂停期间的全零样本。`wave-focus-observations` 保存场景、焦点、指令、错误和脚本日志，七段录音分别附 WAV 与 JSON。停止后核对待机状态、游戏画布与会话 Worker 释放。

## 第 242 批补收结果

[Tests 第 326 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968)首次尝试，提交 `93d75963b2ec8f469e9cfc4e511dd88d8224cb11`。取回时仍在执行，第 243 至 254 批排队。本次补收九份执行日志、两份 Firefox 结果归档和一份 WebKit 离线应用结果归档，SHA-256 均与 GitHub 发布的摘要相符。归档中的作业、构建提交和运行编号相符。每份执行日志的计划、开始、结束编号逐一相同，重试次数均为零。下表仅计新取回的组。

| 套件与日志 | 已结束 | 通过 | 失败 | 超时 |
| --- | ---: | ---: | ---: | ---: |
| [Chromium 普通 2/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17190411448) | 407 | 403 | 4 | 0 |
| [Firefox 普通 2/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17191091584) | 200 | 197 | 2 | 1 |
| [Firefox 普通 3/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17189499413) | 231 | 227 | 4 | 0 |
| [Firefox 普通 7/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17189726805) | 202 | 159 | 43 | 0 |
| [WebKit 普通 5/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17188994703) | 199 | 197 | 2 | 0 |
| [WebKit 普通 7/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17190473694) | 202 | 175 | 27 | 0 |
| [Firefox 游戏库 1/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17190643181) | 110 | 110 | 0 | 0 |
| [Firefox 游戏库 2/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17190103105) | 99 | 94 | 5 | 0 |
| [WebKit 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17190691073) | 22 | 22 | 0 | 0 |

合并[前十组](254-multisession-game-discs.md)后，普通浏览器已收 16/20 组，4050 项中 3937 项通过、106 项失败、1 项超时、6 项跳过。Chromium、Firefox 各有 1619 项结束，分别通过 1611 和 1551 项。WebKit 已结束 812 项、通过 775 项，还缺第 2、3、4、8 组。Chromium 与 Firefox 游戏库共 409/418 通过，WebKit 游戏库仍待收取。[WebKit 离线应用归档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17190576348)与[另外两个浏览器](253-loop-prefetch-and-decimal-boundaries.md)合计 68/68 通过。各套件分别统计。

- [Firefox 第 7 组现场](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17189417109)中四项顶层切换的文档始终有焦点，未报告窗口失焦和调音命令。四项嵌入游戏均有可信的失焦事件和音量确认，振幅从 0.4999984 降至 0.0156303。点击返回时仍未选中控制台，最后读取的文档焦点为真，窗口日志中只有一次失焦，混音器也只确认了一次降音量。WebKit 四项顶层切换都在第一次离开时仍报告有焦点、没有新的音量指令，嵌入场景四项通过。
- 同一组 Firefox 的 16 项画面切换都在第二个影片对象的首次打开时超时，普通和交错样本分别走到 6 秒和 6.038 秒，两次播放合计计数 144。十项大影片在切换到视频轨 1、音轨 1 时超时，时钟到 6 秒，计数 120。两类均未收到首帧通知。参见[第 244 批的解码器恢复](244-cutscene-decoder-recovery.md)。
- [Firefox 游戏库现场](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17190406507)有四项追加光盘在首次进入菜单前报 `UDF: inconsistent directory flag`。另一次影片已经换轨，暂停时钟到 3 秒，最后呈现时间仍为 0 秒。另见[第 246 批制盘改动](246-midi-clocks-and-object-release.md)及[第 248 批定位恢复](248-library-cutscene-presentation.md)。
- Chromium 第 2 组与 Firefox 第 3 组各有四项 KAG 路线标志失败，见[第 250 批](250-route-shifts-and-saves.md)。Firefox 第 2 组在教程按 F 跳过已读路线后，两次控制台查询分别缺 `kag-game-read-140:` 和 `kag-game-read-128:`。另一次 Asyncify 的教程第一条路线在 180 秒超时。WebKit 第 5 组缺第二次拖动用例的启动标记和存储路径用例的影片准备标记。第 7 组另有 23 项影片失败。以上均属于第 242 批，不能据此判断后续修订的结果。
