# 第 302 批　过场首帧的恢复与取消

本批修改待 GitHub 托管验证。下列故障来自第 293 批和第 274 批。[第 301 批记录](301-cue-music-and-xa-movies.md)保留之前的分组与未完成项。

## 时钟到达片头后仍显示第二张画面

[第 293 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676)首次运行的提交为 `3d5f9c078cf2cecd0e75e0c3b22215356406cc71`。三项新增的 WebKit 失败各有不同的证据。

- [第 3 组旧影片](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17386999231)中，JSPI 字节码播放 `legacy-wmv1.wmv`。第一个视频采样在 43 毫秒，第二个在 83 毫秒。`prepare` 给图层送去了一张 0 号画面，呈现计数为 6。暂停时媒体时钟为 353.335 毫秒。定位到 63 毫秒时收到的画面时间戳为 83 毫秒，计数为 7。随后定位到 53 毫秒，没有收到新的画面。约 15 秒后日志出现 `Video opening seek presentation timed out`。清理把时钟放回零，脚本随后三次读到 `0|pause|0|0|1|0`，但从视频元素读到的画面编号仍为 1。
- [第 6 组双音轨影片](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17387626863)中，Asyncify 字节码尚未输出 `tracks-ready=2,0`。媒体从 125 毫秒返回零时，已提交计数从 2 变为 3，时间戳仍是 83.333 毫秒。再次定位到 41.667 毫秒时，最后记录的时间戳和计数都没变化。12 秒用例等待结束时尚未执行切换配音，不能由此判定换轨失败。
- 同一组的短区间延迟用例在实际时钟 2.107981 秒时放行了第一条回调。独立读回的七个红色通道值为 `242,14,14,14,14,14,14`，编号为 1，用例期待 2。随后的零秒画面计数由 1 增至 2。[第 297 批](297-cutscene-opening-and-final-cue.md)已让用例先确认实际画面编号再放行。本批保留该检查。

## 修改范围

[原版准备操作](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/VideoOvlImpl.cpp#L462-L471)会暂停、倒回、设置准备状态并播放。图层收到实际画面后，[原版窗口回调](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/VideoOvlImpl.cpp#L719-L751)先更新两个图层，再调用 `onFrameUpdate` 和 `onPeriod(perPrepare)`，最后暂停并倒回。保留这套脚本顺序。恢复期间没有新的图层更新或剧情事件。

[定位逻辑](../../src/backends/video/browser/clock-seek.ts)保留首次定位和一秒后在同一画面区间内的重试。若第二次定位已经结束，再等一秒仍未收到正确的首帧，只在下列范围允许一次额外往返。

- [浏览器播放器](../../src/backends/video/browser/host.ts)正在恢复未公开的预加载画面，或者[暂停定位](../../src/backends/video/browser/paused-seek.ts)正在从后续画面返回首个视频采样之前的音频位置。图层模式沿用游戏已经收到的画面。普通覆盖和混合模式由旧画面遮住视频。页面不可见、宿主暂停、元素断开或结束播放时不开始额外往返。
- 在第 3 张和第 2 张之间依次选择有唯一时间戳的候选画面，排除刚被拒绝的画面。起点和中间位置必须在原先和当前都允许定位的同一区间。小数微秒边界沿用私有预加载的区间内定位规则。没有合适位置时沿用原等待，不能跳过首帧确认。
- 移到中间位置和回到首帧时都先注册画面回调，再设置时钟。中间位置定位完成后至多等 100 毫秒接收它的提交。即使它没回调也要为返回首帧重新注册。旧轮次的迟到通知不能完成当前请求。返回时要求实际画面属于首帧、计数超过之前所有已观察的有效计数、呈现时间戳有效，并确认媒体时钟。音频先于画面时，恢复音频时钟前后的完整图像仍须逐字节一致。
- 不增加原有等待上限，不改变普通播放、可见画面的常规定位、换轨后指定的非片头位置或游戏脚本的时间单位。关闭、替换、超时均须撤销回调、刷新监听和定时器。

## 下一次检查

- [受控时序](../../tests/conformance/video-private-opening.test.ts)按报告中的 63、53 和 43 毫秒检查 WMV 返回，单独改变最后一个像素的一个字节。每秒 12 帧的双语影片覆盖回调抵达、中间位置缺少回调、停止、超时、页面隐藏、元素移除和所有者更换。检查 `game-lettering-and-openings.tap` 中的私有片头、可见画面、暂停定位、刷新和首帧用例，以及 `game-video-layers.tap` 中的准备回调。
- [双图层过场](../../tests/browser/video-delayed-opening.spec.ts)使用实际编码的 0、1、2 秒三张画面。新场景暂扣回到零秒和 0.5 秒时收到的回调，要求中途访问 2 秒，再返回零秒。重放过期回调后，脚本只应收到一次画面更新，两个图层都要完整匹配。保留 `delayed-opening`。
- [浏览器宿主](../../tests/browser/video-host-lifetime.spec.ts)增加带 43 毫秒前导声音的图层和混合模式。检查 543、293、2043、43 毫秒的中间时钟、遮挡和游戏可见位置，再对照 12288 个字节。另一次在最后回调前关闭或跳到 1043 毫秒，核对旧回调不能改变新画面。查看 `video-host-ownership`。
- [旧影片](../../tests/browser/legacy-video.spec.ts)在检查画面和事件后另查准备倒回的超时日志。[双音轨](../../tests/browser/video-audio-tracks.spec.ts)给普通多轨 MP4 也记录请求、取消和实际提交，不改原有 12 秒启动检查。查看 `legacy-video-evidence`、`legacy-video-runtime` 和 `video-track-output`。

## 新取回的托管结果

六份新增浏览器事件归档已核对下载摘要、构建和提交、运行、尝试号、套件与分组。计划、开始和结束的用例 ID 一一对应，均有结束记录，没有重试。同批累计结果按浏览器、套件、文件和标题没有发现重复。

| 批次与套件 | 新增分组 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: |
| 293 普通 | [WebKit 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17387887106) | 240 | 1 | 0 |
| 293 普通 | [WebKit 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17388061708) | 247 | 0 | 0 |
| 293 普通 | [WebKit 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17387587114) | 231 | 2 | 0 |
| 274 普通 | [Firefox 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17387805845) | 195 | 10 | 0 |
| 274 普通 | [Firefox 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17387088729) | 216 | 4 | 0 |
| 274 游戏库 | [Firefox 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17387960379) | 113 | 9 | 0 |

**[第 293 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676)** 普通浏览器已收 19/20 组，5280 项通过、18 项失败、6 项跳过。仍缺 WebKit 第 2 组。游戏库 730 项通过、2 项失败。离线应用通过 68/68。下表只列旧提交中与本次改动有关的场景，格式为通过数 / 已收用例数。

| 测试 | Chromium | Firefox | WebKit |
| --- | ---: | ---: | ---: |
| 旧影片 | 32/32 | 32/32 | 31/32 |
| 多音轨 | 24/24 | 24/24 | 23/24 |
| 延迟片头 | 11/12 | 12/12 | 11/12 |
| 视频宿主生命周期 | 61/61 | 61/61 | 61/61 |
| 准备与回调 | 4/4 | 4/4 | 4/4 |

**[第 274 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301)** 提交 `339fecab`。普通浏览器已收 12/20 组，3424 项通过、91 项失败、5 项跳过。新增失败包括条件栈和属性控制各 4 项、自动阅读 2 项和原版存档 4 项。游戏库已收 3/5 组，453 项通过、17 项失败。新增自定义入口和光盘启动各 4 项、组合程序 1 项。已收两组离线应用通过 46/46。

- [Firefox 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17387800861)中，JSPI 低内存字节码场景选择 `Collection.zip` 里的 `Release/`，已经显示 `combined-launcher-ready` 并到达 `first.ks` 的 `*choice`。第 19 条 `combinedPaths()` 查询五秒内未收到回显。这时尚未点击路线或创建书签。[第 293 批的两次相似失败](298-dialogue-fonts-and-fragment-addresses.md)也发生在入口路径查询。等待第 298 批的进度数据，不据此认定存档丢失或字体是根因。
- 补取的 [Chromium 普通第 4 组详情](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17385957583)中，`edit-return-mixer` 报告过期回调恢复旧状态。第一次传输中断，重取完整归档并核对 SHA-256 为 `4ae2998b32539296c2671f015a6b9874c2c54fbffabdc4f99578630c7a9ff225`。该历史失败保留。第 293 批三个浏览器的相同场景均已通过。
- 第 293 批的两份 WebKit 详情归档与第 274 批的两份详情归档都已核对发布摘要。第 293 批三个内部 `trace.zip` 的 SHA-256 如下。

| 场景 | SHA-256 |
| --- | --- |
| WMV 准备 | `2cc2d87f1f7935dec055a038f9bc2b80572d4597201f0d1fd50453b1c8db20c6` |
| AAC 启动 | `de5b136e56db5388685c37200b885a874b20bddb3db17029c3719678ab022f9e` |
| 短区间 | `0f828fcfc849d0ba7d27d853db1de7c152d81cc825bcec627969a42d2ee74c6a` |

取回时[第 301 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50681189210)提交 `28aa798b` 仍在排队。第 275 至 283 批、第 294 至 300 批也仍待调度。已记录的类型错误、原版差异和集成中断没有因部分浏览器通过而消失。未执行、缺少记录、跳过和中断均不计为通过。
