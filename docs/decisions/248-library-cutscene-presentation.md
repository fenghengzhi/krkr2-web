# 第 248 批　游戏库影片回到片头与暂停定位

## 第 240 批的两个现场

[第 240 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359)首次执行对应 `ee0565a7458a04174df19df340ce99510131fced`。本次补收了以下四份归档，SHA-256 均与 GitHub 公布值一致。取回时整批仍在执行，第 241 至 247 批排队。下表只统计游戏库第 2 组。

| 浏览器 | 计划 | 实际结束 | 通过 | 失败 | 报告 |
| --- | ---: | ---: | ---: | ---: | --- |
| Firefox | 99 | 99 | 94 | 5 | [执行记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17179058663) · [现场与时间线](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17178893933) |
| WebKit | 99 | 99 | 94 | 5 | [执行记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17180797067) · [现场与时间线](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17180981662) |

两组的命名书签、原版存档拖放、分卷发行包、远程下载恢复和普通 ZIP 启动消息用例都通过。两边的四项追加章节光盘都在首次进入菜单前显示 `UDF: inconsistent directory flag`，与[上次补收的 Chromium](247-zip-game-editions.md)相同。三种浏览器共 12 次失败。第 246 批的制盘修订仍待验证。两边各另有一项游戏库影片失败。

[游戏库用例](../../tests/library-browser/video-large-file.spec.ts)将 XP3 存入浏览器私有文件系统，刷新页面，删除原始输入后重开。两个浏览器都已回到菜单，点击后都向播放器发出一次 151,152,358 字节的 Blob 打开请求，`buffered=false`。以下时钟和通知取自各自的 `library-cutscene-stages`。

### Firefox 在换轨之后停住

第一个视频元素和换轨后的第二个元素都收到第 0 秒的首帧。脚本已记录 `opened`、`paused` 和 `selected`。第二个元素在页面时钟 2646 毫秒从 0 秒定位到 3 秒，2647 毫秒收到 `seeked`。3650 毫秒在 3 秒原位重试，3652 毫秒再次收到 `seeked`。两次都已暂停且 `readyState=4`。独立观察器和宿主都没有收到新的画面回调，17646 毫秒宿主取消等待。

`library-cutscene-complete-images.json.gz` 里该元素的时钟为 3 秒，最后一次提交的画面时间仍为 0 秒，计数为 1。80 × 60 的解码图像已包含第二轨的蓝色和黄色区域。该轨全程使用同一图样，颜色无法证明目标样本已提交。同期 Chromium 收到第 3 秒的回调，第二轨提交计数由 1 增至 2。

### WebKit 在首次打开时停住

脚本只记录了 `opening`。视频元素静音预热后在页面时钟 9311 毫秒收到媒体时间 0 的首帧，9341 毫秒暂停在 0.026659375 秒。第一帧持续约 83.333 毫秒。播放器随后尝试先定位到下一帧内部的 125 毫秒，再回到片头。9391 毫秒收到 `seeked`，之后收不到该位置的画面通知，最终报告 `Video open timed out`。这一轮还没走到换轨和第 3 秒定位。

## 本批修订

- [片头判断](../../src/backends/video/browser/first-frame-recovery.ts)增加首帧与初始时钟都为 0 的情况。要求收到可唯一识别的首帧，暂停点严格位于该样本内部，起点和暂停点在同一可定位区间内。[播放器](../../src/backends/video/browser/host.ts)在回零前后清空读图缓冲并比较完整像素。若图像改变，清除旧呈现时间，尝试重新提交其他样本再回到片头。无法确认画面时仍然失败。原先有音频前导的片头继续单独检查。
- [暂停定位](../../src/backends/video/browser/clock-seek.ts)保留首次定位和原位重试。两次都已定位却没有目标画面时，覆盖模式和混合模式可尝试一次[静音播放](../../src/backends/video/browser/paused-seek.ts)。要求时钟对应唯一的非首帧样本，有同一可定位区间内的更早样本，并且页面可见、游戏没有挂起。第一帧、缺失时间表、区间有缺口或无法保留画面的情形不会凭时钟完成。
- 先把画面留在原来的位置和混合位图下方，保留透明度与色彩滤镜，隐藏真实解码器的画面，静音并将音频增益设为零。脚本查询仍返回所要求的暂停时间。使用同一个元素，从最多 200 毫秒前以半速播放。静音播放限时 2 秒，仍受原先的 15 秒呈现期限约束。页面挂起会取消旧的画面回调，恢复时重新从前段播放。
- 需要新的 `requestVideoFrameCallback`、增加的提交计数、有效的提交时间和目标样本自身的时间戳。画面通知早于读图时，等实际解码时钟进入目标样本再读取。随后等待暂停事件、恢复准确的目标时钟，再逐字节比较两幅图像。任何一个通道不同都不能成功。停止、替换或关闭会取消相应回调和等待。保留画布与两份比较图共用已有的 128 MiB 预算，浏览器自身的解码内存另计。
- 这些恢复路径仍依赖浏览器提供实际画面。若浏览器拒绝播放、跳过目标帧、反复不提交画面或解码结果不稳定，定位仍可能失败。尚无证据说明所有浏览器发生这些现象的底层原因相同。

## 待托管验证

1. `game-lettering-and-openings.tap` 包含[片头](../../tests/conformance/video-first-frame-recovery.test.ts)和[暂停定位](../../tests/conformance/video-paused-seek.test.ts)检查，覆盖存档现场的暂停点、晚到与重复的通知、提前读图、拒绝播放、暂停恢复、取消、超时、单字节变化和错误时钟。
2. [影片生成](../../scripts/generate-video-track-fixtures.mjs)用 FFprobe 独立检查三张编号画面的时间，分别保留从零和 43 毫秒开始的样本。[浏览器宿主](../../tests/browser/video-host-lifetime.spec.ts)核对回零的写入次数。另以 12 fps 编号影片检查两种可见模式，延迟前两次暂停回调，以第 36 帧的七位图案、12,288 个像素字节、音量、透明度和中途关闭检查实际恢复。查看 `video-host-ownership`。
3. 原 144 MiB 游戏库用例继续走刷新、删除原始文件、启动、点击、选轨与定位的完整过程。另核对目标样本、同一解码器的帧计数、静音和临时画布。需要区分正常成功、原位重试和静音恢复。查看 `library-cutscene-stages` 与 `library-cutscene-complete-images.json.gz`。

本批尚未取得执行结果。各组未运行、取消或未报告的项目不计为通过。
