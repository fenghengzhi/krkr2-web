# 第 416 批　过场提示帧和返回章节后的画面

本批播放器改动和新增用例等待 GitHub 托管验证。

## 脚本修改与播放器通知交错

[原版 VideoOvlImpl](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/VideoOvlImpl.cpp#L506-L620)在画面回调之后检查当前的提示帧。到达提示帧时将编号清为 -1，再通知脚本。设置提示帧时，[原版](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/VideoOvlImpl.cpp#L322-L334)会根据当前位置判断是否已经错过。

Web 端收到画面时可以正好有脚本在更改设置。例如播放器送出第 6 帧后，剧本把下一条提示改为第 12 帧。以前在接收第 6 帧时会把随画面附带的旧设置写回。如果回调的第一步是打开循环，发送给浏览器的设置里就可能又带着第 6 帧。反向也有同样的问题。浏览器可能在收到音量设置前已触发提示，旧音量请求中的提示帧就会重新生效。

- [脚本端](../../src/engine/media/videos.ts)从异步画面和结束通知中读取播放状态、时钟以及媒体信息，保留剧本设置的矩形、可见性、声音、选轨、混合参数、循环和提示。整段或片段循环只能重新启用编号相同的提示。自然结束后忽略同一轮播放的迟到画面、提示和重复结束通知。重新播放会使用新的编号。
- [浏览器端](../../src/backends/video/browser/host.ts)在应用普通设置时使用当时有效的提示帧。脚本仍通过专门的命令设置或取消提示。按播放时钟触发的异步通知同时携带实际消耗的编号，避免清掉后设的另一条提示。[消息定义](../../src/engine/ports/video.ts)保留旧宿主直接随设置指定提示帧的用法。
- [混合模式](../../tests/integration/video-graph-controls.test.ts)在下一个属性写入前送达旧画面、循环或结束通知。[图层用例](../../tests/integration/video-frame-cue.test.ts)在回调中修改循环，核对提示只在第 12 帧触发。停止回调直接画出下一章，随后交付旧画面、循环提示和重复结束通知，核对章节只推进一次、两层像素保持不变且重播能更新画面。[跨文件用例](../../tests/integration/video-period.test.ts)检查关闭、重开后保留的编号和是否已过期。[浏览器用例](../../tests/helpers/web-video-lifetime.ts)让真实播放器先触发第 6 帧的提示，再交付含旧编号的音量修改。

## 两次画面检查的时间点

以下时序来自[第 392 批 Chromium 第 3 组跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17574128742)。分段取回的归档共 38,269,881 字节，完整 SHA-256 与 GitHub 记录一致。上述播放器改动针对代码中存在的交错情况。现有录屏没有证明这些交错导致了该批次的失败。

### Video CD 播放完毕后按继续

在 `MODE2/2336` 的 CUE 加 BIN 场景中，游戏先调用 `stop`，隐藏影片图层，将 352 × 288 的区域填成绿色，然后在点击回调里记录 `vcd-chapter:1:stop`。事件轮结束后才会自动提交窗口画面。

| 跟踪时间（毫秒） | 观察 |
| ---: | --- |
| 704568.794 | 浏览器完成继续按钮的点击 |
| 704586.673 | 检查找到脚本的停止消息 |
| 704590.936 至 704631.481 | 读取画布。704607.599 的录屏仍为带帧号的蓝色影片画面 |
| 704632.595 | 旧用例的整幅像素断言失败 |
| 704669.725 | 录屏中已显示绿色剧情画面 |

[Video CD 用例](../../tests/browser/video-cd.spec.ts)在真实鼠标松开、游戏收到点击之前保存画面。首次看到日志后立即读取像素。允许完整的旧画面保留到自动重画，最多观察 2 秒或 120 次。出现部分更新或其他画面即失败。新画面的 405504 个字节必须完全匹配，随后两次刷新均保持不变。保留按钮、音调、静音和清理断言，附上旧画面、首次和末次读数以及逐次差异字节数。没有给剧本插入强制重绘。

### 音轨回零时再次提交首帧

`opening-retry-drift` 在 1.543 秒的中间位置收到 1.043 秒的画面，计数为 6。随后在 0.043 秒收到计数 7 的首帧。回到零秒后，浏览器又提交了计数 8 的同一幅首帧。旧检查只取最后一次回调，要求它对应回零前的地址，因此即使按计划检测到像素差异也会报错。

[片头检查](../../tests/helpers/web-video-lifetime.ts)单独验证回零前的目标地址和新提交。零秒可以没有额外回调，若有仍须属于首帧且计数递增。[一致性用例](../../tests/conformance/video-first-frame-recovery.test.ts)用计数 7 和 8 分别检查像素保留和像素不一致。接收到同一时间戳不会把失败的像素比较改成成功。

## 本次取回的历史结果

### [第 382 批 Tests 466](https://github.com/fenghengzhi/krkr2-web/actions/runs/50978365461)　`c81cb592`　部分结果

取回时已有 32 个作业，29 个成功、2 个失败，[独立 JPEG 对照输入](https://github.com/fenghengzhi/krkr2-web/actions/runs/50978365461/job/157875223103)仍在执行。已核对六份归档的 SHA-256。尚未收到生产构建和主要浏览器报告，不能据此判断跨版本存档复制和重开结果。

- [原版 Windows](https://github.com/fenghengzhi/krkr2-web/actions/runs/50978365461/artifacts/17574912960)的 ERI 49/49、KAG 245/245、转场透明度 102/102。返回对象 22/23，`menu-construction` 中四种错误构造都出现 `EAccessViolation`。转场与脚本 295/297，`video-arguments-first`、`video-arguments-changed` 分别有五处和四处 `EAccessViolation`。
- Windows 声音 66/83，其余 17 项报告无声音驱动。[Wine 声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50978365461/artifacts/17576380148) 83/83，缓冲检查 8/8。两个环境分别记录。
- [注册表](https://github.com/fenghengzhi/krkr2-web/actions/runs/50978365461/artifacts/17576555986) 3/3，[原版配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50978365461/artifacts/17576845003) 12/12，[扬声器掩码](https://github.com/fenghengzhi/krkr2-web/actions/runs/50978365461/artifacts/17574459033) 16/16。
- [工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50978365461/artifacts/17576501728)报告 18 条语法错误，均在 `tests/helpers/menu-lifetime-coverage.ts`，从第 11 行开始。后续改动见[第 389 批](389-retained-chapter-panels-and-fragment-headers.md)。

### [第 392 批 Tests 476](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033)　`da1f1393`　部分结果

取回时 89 个作业中 57 个成功、12 个失败、1 个取消、10 个执行中、9 个排队。[系统 WKWebView](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/job/157857838128)未执行就取消。继[上次取回](415-touch-chapter-menus-and-game-input.md)后新增上述跟踪和下列六份报告，累计核对 35 份归档。

| 新增普通浏览器报告 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [Chromium 第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17575502168) | 637 | 6 | 0 |
| [Chromium 第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17576185791) | 433 | 0 | 6 |
| [Firefox 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17576665207) | 276 | 0 | 1 |
| [Firefox 第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17574073412) | 282 | 1 | 0 |
| [Firefox 第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17575448332) | 168 | 1 | 0 |
| [Firefox 第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17575663931) | 270 | 0 | 0 |

普通浏览器累计收到 7/20 组。2345 个用例的计划和结束编号一致，2330 项通过、8 项失败、7 项跳过。Chromium 收到 2/4 组，Firefox 5/8 组，WebKit 0/8 组。离线应用仍为 2/3 组 48/48，游戏库尚未收到报告。

- Chromium 的 15 个 Video CD 场景通过 14 个。余下一个和 `opening-retry-drift` 的时序见上文。另四项是延迟配音片段，`loadCutscene()` 未在期限内返回预期的 `1|6350|76|78`。四份跟踪中，媒体可定位区间均为 0 至 6.5 秒，请求回零后实际时钟为 0.478 秒，提交计数为 4，首帧时间为 0.5 秒。[第 409 批](409-delayed-voice-opening-and-cutscene-bookmarks.md)已修改这一条件，需等新报告确认。
- Firefox 第 1 组的 [AVI 颜色检查](../../tests/browser/avi-color.spec.ts)中，MP42、RLE4 和 RLE8 在 XP3 内由源码和字节码分别经 Asyncify、JSPI 加载，12 项双图层颜色检查全部通过。该结果只覆盖这些画面。
- Firefox 第 4 组的长章节菜单未在 12 秒内滚到边缘，后续处理见[第 408 批](408-chapter-popup-edges-and-bookmark-selection.md)。第 7 组的 `inherited.mp4` 在直接校准时有六个播放器没有收到首帧，仍需核对。

[第 415 批 Tests 499](https://github.com/fenghengzhi/krkr2-web/actions/runs/51126622077)取回时仍在排队。以上失败、取消和未收到的报告均保留，后续修订另行验证。
