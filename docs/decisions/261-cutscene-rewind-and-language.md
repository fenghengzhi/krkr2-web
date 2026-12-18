# 第 261 批　过场回到片头和切换配音

## 从第 50 帧按下播放键后发生了什么

[第 243 批的 WebKit 普通第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17198220340)有六项 Video CD 用例停在 `vcd-seek:2000:50:pause`。四项从独立 DAT 读入，另两项来自 CUE 和 2352 或 2336 字节扇区的 BIN。每项都完成了 2 秒处的图像核对。按下播放键后，[游戏脚本](../../tests/helpers/video-cd-game.ts)先把暂停中的影片定位到零秒，然后才调用播放。

六份记录中都能看到尚有一个画面请求时从 2 秒跳到 0 秒。分别过了 6、10、2、10、8、3 毫秒，浏览器发出 `seeked`。可定位区间从零开始，播放器仍然暂停，`readyState=4`，无媒体错误。最后一张收到的画面时间全是 1.970911 秒，没有更新。页面等播放标记的 12 秒短于播放器原有的 15 秒上限。记录能说明当时还缺回零后的画面通知，无法确认等待满 15 秒的结果。

[转码对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17193468845)的 `out/ci/vcd/comparison.json` 中，MPEG、带 RIFF 的 DAT 和原始扇区 DAT 输出相同，SHA-256 为 `cf6bfc5c20ba164dccfbb0e8ff45e629ff0235f9e83d067680d50528f0ca9f5a`。三份各 100 幅标记都匹配。首幅始于 10.911 毫秒，第二幅始于 50.911 毫秒。第 49、50 号样本分别始于 1970.911 和 2010.911 毫秒。脚本按平均 40 毫秒帧长在 2 秒读到 50，画面上的编号是 49。保留这两项独立检查。该归档总报告仍有 `legacy-media.test.ts` 文件级失败，不能将整项记为通过。

## 先取到画面，再恢复声音起点

[暂停定位](../../src/backends/video/browser/paused-seek.ts)处理从后面一幅画面返回首幅之前的请求。播放器先按实际可定位范围解析脚本时间。若该时间比第一幅画面早超过 1 微秒，而且到首幅中点的区间连续可定位，就先在首幅内部取得画面。上述 Video CD 选择约 30.911 毫秒。

- 注册画面回调后才写入中间时钟。要求新的提交计数、首幅样本的实际通知、暂停及定位完成。回调报告样本内部的时刻时仍检查提交时间。
- [播放器](../../src/backends/video/browser/host.ts)在精确回到请求位置前后，清空读图缓冲，各读取一次完整图像。拒绝空白读回、尺寸变化或任何通道不同。图层直接收到核对过的第二份像素。覆盖和混合模式在此期间保留原图，混合位图仍在上方。中间位置和图像都不发给游戏。
- 两次定位共用 15 秒期限，关闭或更新请求可中止。图层预留两张图，其他模式再预留一张遮盖图，共用原有 128 MiB 限额。不可定位、无法唯一识别首幅或超过预算时保留普通定位路径。浏览器没有提交画面时仍可能失败。

## 换配音

同一组还记录了下列三种故障。

1. 一项带编号的影片在 25.614 毫秒暂停。新播放器已提交时间为 0 的第一幅画面，定位到 25.614 毫秒后没有第二次通知。两处仍在第一幅内。[片头判断](../../src/backends/video/browser/first-frame-recovery.ts)现在也处理只有一个视频轨的多语言影片。提交前要求新播放器先在零秒、再在原时刻分别与原画面逐字节一致。
2. 四项双语 MPEG 的候选播放器已收到首幅通知。两项 JSPI 分别定位到 2.011581 和 2.009084 秒后报等待画面超时。两项 Asyncify 最后停在 0.901121 和 0.4 秒，达到外层等待上限。[切轨](../../src/backends/video/browser/host.ts)在后续样本定位完成但缺通知时，允许仍在后台的候选播放器移到相邻样本，再用原始秒数返回。若仍无通知，可沿用[第 259 批](259-paused-cutscenes-and-avi-color.md)的半速静音播放。只在收到真实目标时间戳、暂停后还原时钟且图像完全一致时提交。候选声道在提交前保持零增益。原播放器继续持有画面和语言设置，暂停换配音还要与原图比较。
3. 交错 MP4 从 2.588640 秒回到第 6 帧时，旧播放器记录的呈现时间是 2.583333 秒，候选播放器在 0.5 秒收到 0.5 秒的画面，两者像素不同。旧通知和像素差异的因果关系尚未证实。[帧定位](../../src/backends/video/browser/clock-seek.ts)跨越至少两个样本时排除刚离开的那幅画面，保留分片解码起点对应的同步画面。仍区分平均帧时钟和呈现时间。

## 托管验收

- `game-lettering-and-openings.tap` 覆盖[音频前导段](../../tests/conformance/video-paused-seek.test.ts)、[帧定位](../../tests/conformance/video-clock-presentation.test.ts)和[首幅内换配音](../../tests/conformance/video-first-frame-recovery.test.ts)。检查不可定位区间、旧回调、空白图、末字节差异、错误时钟和取消。
- [Video CD](../../tests/browser/video-cd.spec.ts)记录回零时脚本读数、第一幅回调和时钟写入顺序。2336 字节独立影片与压缩 XP3 还各自执行 `rewind()` 或 `frame=0`，回到 2 秒后再按播放键。核对首幅所有通道、三段音调、继续章节的画面及退出清理。查看 `video-cd-pictures.json.gz` 和 `video-cd-observations`。
- [真实播放器](../../tests/helpers/web-video-lifetime.ts)新增六项。三种模式分别在首幅返回中途读出脚本时钟、检查旧图并模拟关闭或新请求。另三项检查首幅换配音时单字节损坏、扣住两次暂停回调后在 3.025 秒恢复编号 36 的图像、恢复过程中取消。查看 `video-host-ownership`。[双语 MPEG 和交错 MP4](../../tests/browser/video-audio-tracks.spec.ts)另存实际读图及回调记录。WebKit 第 7 组的 `switch-pause-clock` 在候选索引不完整时检查旧播放器失败，原记录无法区分具体条件。本批增加暂停时钟、可定位区间读取次数和候选错误记录。

## 历史结果范围

[Tests 第 327 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140)，第一次尝试，提交 `55109331ab1a57318621b434d372a4714ab805f9`。以下是既有逐项日志中与本批相关的子集，按通过数和结束数列出，未重复计入总数。WebKit 现场文件的取回范围和结果摘要见[第 260 批](260-large-cutscene-storage-and-selection.md)。

| 浏览器 | Video CD | 带编号的换配音 | 音轨选择 | 宿主资源 |
| --- | ---: | ---: | ---: | ---: |
| [Chromium 3/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17195347600) | 6/6 | 10/10 | 20/20 | [15/15](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17193979679) |
| [Firefox 6/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17194489994) | 6/6 | 2/10 | 12/20 | [15/15](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17196532932) |
| [WebKit 6/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17197625692) | 0/6 | 9/10 | 15/20 | [14/15](https://github.com/fenghengzhi/krkr2-web/actions/runs/50183334140/artifacts/17196896570) |

本次读取时第 243 批仍在执行，未见 WebKit 普通第 3 组和游戏库第 1 组。第 244 至 260 批仍在等待。下载 `independent-cutscene-readback` 和 `dvd-audio-fixture-evidence` 时下载服务报 500，GitHub API 报 403 限流。本次未使用这两份归档。以上历史结果均早于第 261 批，改动待 GitHub 托管验证。
