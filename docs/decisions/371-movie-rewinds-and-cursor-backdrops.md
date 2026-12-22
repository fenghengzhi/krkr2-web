# 第 371 批　过场倒回片头与反色光标的背景

本批实现和新增用例待 GitHub 托管验证。

## 先有声音、后有画面的片头

[第 334 批 WebKit 第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/job/157211018576)有八项影片失败。[浏览器附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17496035817)中四项涉及启动，在[第 333 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689)均通过。逐项查看断言失败时的页面与清理时保存的记录，可以区分以下情况。

| 用例 | 现有证据 |
| --- | --- |
| `single-inherited` | 音频从零开始，首帧时间为 1/6 秒。页面时钟 7,173 ms 时已停在约 228 ms，提交计数为 1。8,310 ms 时收到 `seeking`，位置为零、`readyState=4`、可定位范围为 0 至 6.166 秒。之后没有 `seeked`，脚本 `VideoOverlay.open` 报 `Video first frame timed out restoring its opening clock`。 |
| `numbered-complete-frame-handoff` | 同一帧的两份通知时间均为零、计数均为 1。暂停时约 2.185 秒，随后请求 125 ms。附件最后记录为正在定位。该请求落在后续画面。 |
| `video-stereo-attenuation` | 12 秒内未看到第 49 个就绪标记。失败后保存的日志包含这个标记，最后观察到 4.583 秒的画面、计数 47。未完成预定的音量断言。 |
| `video-track-output` 的隐式寻址双音轨 | 30 秒断言到期时页面显示等待启动。附件日志已有 `tracks-ready=2,0`，第二个解码器已播放至约 2.583 秒。未完成后续切轨检查。 |

其中三份页面快照还显示游戏库临时存储错误。仅凭错误同时出现无法判定它导致了哪一项超时。第 334 批另外四项 `edit-return-stalled` 用例在等待测试步骤时超时，分别是 Layer、Mixer 及各自的暂停恢复版本。这批没有逐次定位和回调记录，无法据此确定停在哪一次请求。后续的[暂停定位](339-paused-video-and-opening-clocks.md)、[隐藏图层重播](342-opening-replay-and-input-actions.md)和[暂停首帧保留](360-paused-opening-and-offline-media.md)也尚未在该批出现。

## 首次打开时恢复时钟

[浏览器宿主](../../src/backends/video/browser/host.ts)已有一幅确认过的首帧，要回到更早的音频零点。若一秒后仍在定位，[重试条件](../../src/backends/video/browser/first-frame-recovery.ts)要求同一个待打开的解码器已暂停、仍连接、时间是零，有已解码数据，且零点和首帧处于同一个可定位区间。页面和游戏都恢复后才会执行。整个打开过程至多重新写入一次零。

复用原来的等待、取消信号、帧观察和读回预算。仍需定位完成，完整像素与倒回前一致，并核对途中是否提交了后续画面。保持原 15 秒期限。不会触发重新播放，不适用于音轨替换、脚本定位和上表的 125 ms 请求。

## 暂停返回片头时保持可见画面

- [定位流程](../../src/backends/video/browser/clock-seek.ts)保留先尝试暂停定位的顺序。首帧内部、相邻帧往返及最后一次区间中点定位都没有收到首帧时，允许已遮住解码器的 Overlay 和 Mixer 与隐藏的 Layer 一样，从音频先行的区间内静音取帧。必须仍停在原中点，能从请求位置连续定位到第二帧。前导最长 200 ms。取帧临时关闭增益和元素声音，以半速播放，单次上限仍为 2 秒。
- [保留的画面](../../src/backends/video/browser/paused-seek.ts)在第一次定位前取得，位于真实视频上方、混合位图下方。取帧期间沿用这张图，保留透明度和颜色变换。游戏继续读到请求的暂停位置。重播须有新的首帧提交，先比较播放中与回到中点后的像素，再对比中点与脚本请求时刻的像素。成功后仅发一次画面事件。取消、切换位置或关闭时撤销原请求。
- 反色和异或光标需要先读屏幕上的底色。[光标合成](../../src/backends/input/cursor.ts)现从宿主取得保留画面及其实际显示位置、透明度与混合位图顺序，保留画面释放后再读视频。一般暂停定位时已经存在的遮挡画面也使用这条路径。

## 托管验证范围

1. [时钟对照](../../tests/conformance/video-first-frame-recovery.test.ts)覆盖 1/6 秒的首帧、已完成的请求、断开的定位区间、失效的解码器和时间戳重复。只有仍在等待且地址连续时允许重写。
2. [浏览器宿主用例](../../tests/browser/video-host-lifetime.spec.ts)使用第一幅画面始于 43 ms 的编号影片。[测试辅助代码](../../tests/helpers/web-video-lifetime.ts)只让第一次回零的 `seeking` 标志维持为真，实际写入和解码由浏览器完成。暂停后分别检查恢复与关闭。前者要求定位序列为 43、0、0 ms，后者只允许 43、0 ms。两者都不允许调用 `play`。
3. 同一影片另从第 2 帧返回。扣住暂停期间的真实回调，分别要求 Overlay 回到第 0 帧、Mixer 回到 20 ms。检查暂停和恢复顺序、重新布局后的保留画面、反色光标在编号和混合位图上的颜色、12,288 字节图像、音量、声像与倍速。第二轮分别在静音播放时关闭或用 1,043 ms 的新定位取代。保留时钟及画面通知附件。
4. [单音轨过场](../../tests/browser/video-audio-tracks.spec.ts)在原有声道、图层与脚本断言之外，保存定位、帧回调、刷新记录和游戏日志。停止时检查未释放的请求和刷新用的页面元素。

## 取回的历史结果

以下均为首次尝试。新下载的日志和浏览器附件已核对 GitHub 公布的 SHA-256。上次提交 `58d7aedc` 的[第 370 批 Tests 454](https://github.com/fenghengzhi/krkr2-web/actions/runs/50937657109)取回时等待调度，作业数为零。

| 批次 | 提交 | 成功 / 失败 / 跳过 | 构建和工具记录 |
| --- | --- | --- | --- |
| [327 · Tests 411](https://github.com/fenghengzhi/krkr2-web/actions/runs/50773273517) | `a3e7080c` | 31 / 5 / 18 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50773273517/artifacts/17495163145) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50773273517/artifacts/17494506392) |
| [328 · Tests 412](https://github.com/fenghengzhi/krkr2-web/actions/runs/50777694560) | `5d909179` | 32 / 4 / 18 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50777694560/artifacts/17496097125) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50777694560/artifacts/17495765675) |
| [329 · Tests 413](https://github.com/fenghengzhi/krkr2-web/actions/runs/50782496771) | `0911bef2` | 32 / 4 / 18 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50782496771/artifacts/17496871060) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50782496771/artifacts/17496750324) |

这三批最终失败。应用构建和工具检查均报告 `flac-cuesheet.ts` 第 98 行找不到 `TextDecoder`，后续改动见[第 331 批](331-shared-province-drawers-and-flac-tags.md)。

### 第 334 批

[Tests 418](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336) 对应 `6dd6a25c`，取回时 57 个作业成功、24 个失败、1 个取消、4 个运行中、3 个排队。[系统 WKWebView 切页配乐](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/job/157211017235)多次未获托管机，没有执行步骤，计为取消。第 333 批同名作业的结果单独保留。

在[此前记录](370-launcher-config-selection-and-library-reopen.md)上补收八份日志。提交、运行、尝试编号和构建来源一致。计划编号与结束编号逐项相符，未见全局异常。Chromium 和 Firefox 的普通浏览器及游戏库清单分别相同。下表数字为累计值，链接指向本次新增的日志。

| 浏览器和套件 | 新取回 | 累计分组 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium 普通 | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17494508520) | 4/4 | 1957 | 12 | 6 |
| Firefox 普通 | [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17496069381)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17496236002) | 8/8 | 1951 | 23 | 1 |
| WebKit 普通 | [6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17493954540) | 2/8 | 559 | 13 | 1 |
| Chromium 游戏库 | [全部](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17495573014) | 1/1 | 253 | 0 | 0 |
| Firefox 游戏库 | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17495372703)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17495697595) | 2/2 | 253 | 0 | 0 |
| WebKit 游戏库 | [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17493884179) | 1/2 | 123 | 0 | 0 |

普通浏览器已收 4,523 项，4,467 项通过、48 项失败、8 项跳过。游戏库已收的 629 项通过。还缺 WebKit 普通第 2、3、4、5、7、8 组及游戏库第 1 组。离线应用 68/68、独立兼容清单 96/96。保留工具检查失败、Node 集成第 1 组退出码 143 和缺 72 个文件的记录，以及第 2 至 4 组的 68 项失败。

本次新增的 12 项普通浏览器失败包括前述 WebKit 八项和 [Chromium 光标四项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/job/157211018798)。Chromium 在设置 `crNone` 后仍看到一个自定义光标元素。后续静止指针处理见[第 338 批](338-stationary-cursors-and-smooth-choices.md)。本批补充的光标背景检查另测正在定位的影片。
