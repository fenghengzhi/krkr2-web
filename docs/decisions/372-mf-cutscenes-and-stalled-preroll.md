# 第 372 批　窗口影片的状态通知与首次定位

本批实现和新增用例待 GitHub 托管验证。

## 游戏指定 vomMFEVR 时

项目的[启动常量](../../src/engine/tvp/constants.ts)已经公开 `vomMFEVR=3`。[KRKR2 2.32 的窗口播放器](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/VideoOvlImpl.cpp#L301-L330)只有前三种模式的专门分支。模式 3 的接口来自后续的[吉里吉里 Z](https://github.com/krkrz/krkrz/blob/fd5c4baa6a2ef5978db1bd043634351f48667daf/visual/win32/VideoOvlImpl.cpp#L166-L213)。此前 Web 端接受模式设置，但打开影片时直接报错，导致使用该常量的脚本无法继续。

本次将这种模式接入[浏览器播放器](../../src/backends/video/browser/host.ts)。视频属于创建它的窗口，跟随位置、缩放和可见性变化。沿用现有的媒体文件、归档、转码和浏览器解码路径。它没有独立的图层帧通知，也没有混合位图和视频颜色控制。

- [原版播放器的状态消息](https://github.com/krkrz/krkrz/blob/fd5c4baa6a2ef5978db1bd043634351f48667daf/visual/win32/VideoOvlImpl.cpp#L631-L663)与[脚本事件投递](https://github.com/krkrz/krkrz/blob/fd5c4baa6a2ef5978db1bd043634351f48667daf/visual/VideoOvlIntf.cpp#L84-L137)区分同步和异步通知。打开完成先同步报告 `stop`，再投递 `ready`。请求开始播放时，宿主保留请求，等浏览器确认播放后才投递 `play`。被自动播放策略拦截时保留激活按钮。页面暂停与恢复不会重复通知脚本。明确暂停和停止分别投递 `pause`、`stop`。关闭仍同步报告 `unload`。
- [影片服务](../../src/engine/media/videos.ts)保留已接收、还在排队的播放通知，直到脚本可以接收。仅修改位置不会丢掉已确认的状态。新状态、关闭、重开和失效会撤销旧通知。迟到的消息不能还原先前的窗口位置、音量和循环设置。[会话协议](../../src/protocol/session.ts)升至 90，视频端口增加异步状态消息。
- [MF 时钟](https://github.com/krkrz/krkrz/blob/fd5c4baa6a2ef5978db1bd043634351f48667daf/movie/win32/MFPlayer.cpp#L644-L752)只在播放时接受时间和帧定位。暂停或停止时的 `rewind`、`frame` 与 `position` 写入不改变真实时钟。采用[每帧的 100 纳秒计时单位](https://learn.microsoft.com/en-us/windows/win32/api/mfapi/nf-mfapi-mfframeratetoaveragetimeperframe)，[Web 端](../../src/engine/media/video-mf.ts)用整帧周期计算已经过的帧数。以每秒 12 帧为例，12 个周期对应 999.9996 ms。原有三种模式继续用自己的帧号舍入方式。
- 依据[音量换算](https://github.com/krkrz/krkrz/blob/fd5c4baa6a2ef5978db1bd043634351f48667daf/sound/win32/WaveImpl.cpp#L530-L577)和[声道设置](https://github.com/krkrz/krkrz/blob/fd5c4baa6a2ef5978db1bd043634351f48667daf/movie/win32/MFPlayer.cpp#L819-L870)，模式 3 使用该版本默认的音量对数系数 3322。音量读回反映实际设置的衰减档位。已知首轨声道数时，仅立体声使用左右平衡。没有声道信息时按 Web Audio 的双声道输出计算。其余模式沿用既有增益曲线和原版公开音量读数。
- [MF 音视频流接口](https://github.com/krkrz/krkrz/blob/fd5c4baa6a2ef5978db1bd043634351f48667daf/movie/win32/MFPlayer.cpp#L910-L953)不枚举或切换轨道。脚本读到轨道数 0、启用轨道编号 -1，仍由现有解码器播放默认配音。整片循环发出 `perLoop`。依赖 `EC_UPDATE` 的逐帧、分段循环及普通帧提示不在这种模式触发。

实现范围限于 Web 播放器可以打开的影片。没有加载 Windows Media Foundation，浏览器支持的解码格式、倍速范围、声道转换和设备延迟仍可能与原生系统不同。上述参考为源代码对照，尚无同版本 Windows 实机逐项对照报告。

## 普通过场停在 125 ms

[第 334 批 WebKit 第 6 组附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17496035817)的 `numbered-complete-frame-handoff` 中，首帧时间为零、提交计数为 1，暂停时媒体时钟已到约 2.185 秒。打开过程在 125 ms 请求下一幅画面。测试保存最后一次观察时，浏览器报告位置 125 ms、仍在定位、已就绪且可定位区间为 0 至 6 秒。没有后续 `seeked` 和对应画面通知。附件只保留到测试退出，无法确定若继续等待会发生什么。

[第 371 批](371-movie-rewinds-and-cursor-backdrops.md)处理了已取得首帧后倒回更早的音频零点。本批处理的是先临时访问后一帧的步骤。该步骤要先取得另一幅真实画面，再倒回片头。原先只有完成定位且未收到画面才会触发后续恢复。

[画面提交检查](../../src/backends/video/browser/clock-seek.ts)为首次打开的内部定位增加一次重试机会。原始请求仍未完成，且一秒后也没有收到目标画面时，先核对操作、解码器、暂停状态、已公布的时钟和首帧至目标之间的可定位区间。符合条件才撤销旧画面回调，先登记新回调，再写入同一时刻。保留原来的定位等待、最高帧计数和打开期限。旧回调失效，目标画面与定位完成仍需分别确认。页面或游戏暂停时延后重试，关闭时取消。这个机制不参与脚本定位和切换音轨。

## 托管验证范围

- [时钟与音量](../../tests/conformance/video.test.ts)核对 12 fps、100 纳秒帧边界、公开音量、左右声道和单声道、多声道的增益。普通及分片 MP4 验证声道元数据。
- [脚本和字节码](../../tests/integration/video-open.test.ts)检查打开、状态确认、暂停写入、禁用事件期间定位、关闭后恢复事件、重开另一种模式。检查上一张媒体图的回调不能修改新影片。
- [浏览器过场](../../tests/browser/video-mf.spec.ts)在 Asyncify 和 JSPI 上以源码和字节码打开带编号的双音轨 MP4。测试只拦截第一次公开播放，随后由真实激活按钮继续。核对 440 Hz 配音、两次时钟写入、暂停保持、整片循环一次、片尾停止和关闭后资源清理。`mf-cutscene` 附件保存各阶段媒体、帧、音频与脚本日志。
- [定位时序测试](../../tests/conformance/video-private-opening.test.ts)重放 125 ms 等待，模拟旧回调、相同计数、关闭、隐藏、范围变化和先到的画面。[浏览器宿主测试](../../tests/browser/video-host-lifetime.spec.ts)延迟首帧通知，令真实播放进度超过前两个样本，再让第一次内部定位的 `seeking` 标志保持为真并扣住通知。重复定位时要求旧注册已取消、实际播放器仍不可见且静音，最终检查后续画面通知、更新的首帧通知和画面编号。

## 取回的历史结果

上次推送的[第 371 批 Tests 455](https://github.com/fenghengzhi/krkr2-web/actions/runs/50940400939) 对应 `5dbd86d2`，取回时处于等待状态，尚无作业。第 335 至 371 批在工作流列表中均待调度。本批使用仓库已有的普通完整测试队列，保留已排队的批次。

[第 334 批 Tests 418](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336) 对应 `6dd6a25c`。本次取回首次尝试的结果时，58 个作业成功、24 个失败、2 个取消、5 个运行中。相较于[上次记录](371-movie-rewinds-and-cursor-backdrops.md)，新增两项结论。

1. [WebKit 普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/job/157211018554)成功。[新日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17496343716)的 SHA-256 与制品清单相符。提交、构建、运行和尝试编号一致，计划与结束编号一一对应，未见全局异常。243 项全部通过，其中 78 项来自 16 个 `kag-` 测试文件。
2. [WebKit 普通第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/job/157211018430)因多次未得到托管运行器而取消，运行器名称为空、零个执行步骤，没有测试结果。此前系统 WKWebView 切页配乐的取消记录保留。

| 普通浏览器 | 已收分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| Chromium | 4/4 | 1957 | 12 | 6 |
| Firefox | 8/8 | 1951 | 23 | 1 |
| WebKit | 3/8 | 802 | 13 | 1 |
| 已收合计 | 15/20 | 4710 | 48 | 8 |

WebKit 普通第 2、4、5、8 组和游戏库第 1 组还在执行。游戏库已收四组通过 629/629，离线应用通过 68/68。保留工具检查失败、Node 集成第 1 组退出码 143 及缺 72 个文件、第 2 至 4 组合计 68 项失败的记录。
