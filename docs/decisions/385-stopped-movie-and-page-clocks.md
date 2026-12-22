# 第 385 批　暂停影片与切回页面时的播放位置

本批改动和新增用例待 GitHub 托管验证。下面的浏览器数据来自[第 375 批首次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310)，对应提交 `39debbc9`。

## 暂停后仍在变化的时钟

[WebKit 普通第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17514802508)记录了 `playback-pause-clock` 中的一次 Stop。12 fps 影片在 206.262 毫秒时请求停止。原生 `pause` 事件记录到 332.298 毫秒，随后读数变成 333.518 毫秒。两者都对应脚本帧号 4，中间却隔着 333.333 毫秒的画面时间戳。原来的修正只在同一画面内生效，脚本最终读到 334 毫秒，期望为 332。

[时钟确认](../../src/backends/video/browser/first-frame-recovery.ts)保留 32 毫秒的观察时间。对正在播放的正式解码器，若暂停前已有正数读数且没有倒退，允许在这段时间内跨过一个相邻画面起点。要求两个时间分别落在可唯一识别的画面区间内部，处于同一段可定位范围，按当前视频模式计算的公开帧号也必须相同。修正使用暂停事件的原始秒数。多个边界、重合的时间戳、无法确定的帧号及公开帧号变化均排除。换轨时的倒退判断仍有单独条件。

[WebKit 普通第 1 组的原生事件记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17517110453)来自 `activity-media` 的带声循环图层影片。以页面启动后的毫秒数计，取回了以下事件。

| 时间 | 事件 | 播放位置（毫秒） | 已暂停 | 正在定位 |
| ---: | --- | ---: | --- | --- |
| 7764 | 页面隐藏 | 94.600 | 否 | 否 |
| 7768 | timeupdate、pause | 95.976 | 是 | 否 |
| 7884 | timeupdate | 0 | 是 | 否 |

最后一条事件离暂停已有 116 毫秒。期间没有记录到 `currentTime` 写入、`seeking`、`seeked` 或播放结束。两次更新的 `readyState` 均为 4。原有记录未包括 `seekable`，本批在[媒体事件记录](../../tests/helpers/media-browser.ts)中补入该范围。原来的[页面暂停用例](../../tests/browser/activity-media.spec.ts)继续检查音频和视频在 350 毫秒内是否保持原值。

[网页播放器](../../src/backends/video/browser/host.ts)在页面或全局暂停时保存已确认的影片位置。如果同一解码器在暂停期间无请求地退到零，可在 `timeupdate`、脚本查询或恢复播放时发起一次精确定位。零点和原位置必须仍在同一可定位区间内。中途的其他位置、主动回卷、换轨、重新播放和销毁均会使记录失效。页面冻结时无需轮询。恢复期间的读取共用一次等待，脚本 Pause 或 Stop 接管时可完成正在进行的校正，不能抢先续播。关闭或替换影片仍会取消操作。

[时钟用例](../../tests/conformance/video-first-frame-recovery.test.ts)包括原始双精度读数、边界、空洞、时钟未归位和重复事件。[浏览器用例](../../tests/browser/video-host-lifetime.spec.ts)通过[影片夹具](../../tests/helpers/web-video-lifetime.ts)控制异常读数及部分事件时序，保留浏览器的真实暂停、定位和续播。覆盖跨画面停止、脚本接管、定位中关闭、延迟归零、没有更新事件便恢复页面，以及主动回卷。模拟的异常读数只能验证处理路径，仍需复查上面的自然播放用例。

## 原版 KAG 的 F8 按钮

[Firefox 普通第 3 组附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17515181491)中，`posted-kag-pixels` 的点击前阶段只有两次采样，分别在 13385 和 23538 毫秒，均为透明黑色。第二次查找画布的 `call@9112` 从 469234.750 持续至 477434.769 毫秒。点击前同一跟踪的录屏帧 `1797914993970.jpeg` 可见蓝色按钮。实际按下 F8 后，点击次数为 1，截图中心和网页画布内部都读到红色 `[200,60,20,255]`，按键已释放。录屏是压缩图像，不能用来证明像素完全一致。

[原版输入用例](../../tests/browser/kag-posted-input.spec.ts)改在网页内的连续绘制回调读取同一个画布。第一次和最后一次的坐标、读数和采样次数随结果保存，点击前失败时另取一份 PNG。保留 12 秒采样时限、24 × 16 完整区域、点击后的 PNG、脚本图层和按键检查。

## 第 375 批补收结果

[Tests 459](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310)取回时有 89 个作业，56 成功、30 失败、3 个仍在运行。新增七个普通浏览器组的日志和三份详细附件，累计取得 49 份已核对 SHA-256 的制品。新日志的提交、运行号、尝试和构建来源一致。计划、开始和结束的用例标识相符，未重试。以下数据与[上次取回记录](384-menu-ownership-and-confirmation-keys.md)合并，不重复计数。

| 新增普通组 | 通过 | 失败 | 跳过 | 失败的用例文件 |
| --- | ---: | ---: | ---: | --- |
| [Firefox 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17514756808) | 258 | 4 | 0 | kag-macro-directory 4 |
| [Firefox 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17515700367) | 257 | 5 | 0 | layer-province 4、kag-posted-input 1 |
| [WebKit 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17516402211) | 259 | 5 | 1 | cdda-flac 4、activity-media 1 |
| [WebKit 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17515409261) | 258 | 4 | 0 | kag-macro-directory 4 |
| [WebKit 5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17515114137) | 260 | 11 | 0 | scripts 2、system-display 4、system-graphics 4、storage-public-paths 1 |
| [WebKit 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17514802508) | 326 | 16 | 0 | transition-options 4、video-fragment-duration 4、video-host-lifetime 6、video-audio-controls 1、video-frame-cue 1 |
| [WebKit 8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17515221955) | 256 | 4 | 2 | window-update 4 |

[WebKit 第 6 组详细附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17515151398)中另外五个 `video-host-lifetime` 失败均在暂停打开影片的场景。`video-frame-cue` 等待脚本就绪时，运行记录显示影片恢复片头位置超时。`video-audio-controls` 等待就绪时仍显示加载中，尚未取得衰减读数。后续[第 381 批](381-paused-movie-start-and-clock-recovery.md)已修改片头等待并补充恢复阶段记录，仍待取回。

| 普通浏览器累计 | 已收 | 通过 | 失败 | 超时 | 跳过 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium | 4/4 | 2055 | 36 | 2 | 6 |
| Firefox | 8/8 | 2058 | 36 | 4 | 1 |
| WebKit | 7/8 | 1789 | 45 | 0 | 3 |
| 合计 | 19/20 | 5902 | 117 | 6 | 10 |

总计 6035 个不同的普通浏览器用例。另计游戏库 3/5 组 530/530，离线应用 71/71，独立兼容清单 96/96。待收 WebKit [普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364923356)、游戏库[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364923484)和[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/job/157364923532)。Node 中断与缺失的 75 个文件继续保留。

## 较早运行的最终结果

| 批次与提交 | 作业结果 | 归档 |
| --- | --- | --- |
| [第 361 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50904301920) `013a788e` | 最终失败，31 成功、5 失败、18 跳过 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50904301920/artifacts/17514019188)、[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50904301920/artifacts/17514861447)、[原版对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50904301920/artifacts/17514646995)、[Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50904301920/artifacts/17514971283) |
| [第 362 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50908578314) `523638b8` | 最终失败，32 成功、4 失败、18 跳过 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50908578314/artifacts/17515658988)、[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50908578314/artifacts/17515188452)、[原版对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50908578314/artifacts/17516470602)、[Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50908578314/artifacts/17515908448) |
| [第 363 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50912472626) `59e84212` | 最终失败，32 成功、4 失败、18 跳过 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50912472626/artifacts/17516801245)、[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50912472626/artifacts/17516825856)、[原版对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50912472626/artifacts/17516152065)、[Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50912472626/artifacts/17516443584) |

三个提交的构建、类型检查、原版对照和汇总均失败。`transitions.ts` 第 297、352 行报告 TS2355，工具检查还记录 `video-fragment-duration.test.ts` 第 357 行的 TS7022。后续提交的通过记录单独计算。

三批原版返回对象均匹配 18/18，KAG 均为 230/231，未匹配项为 `return-frame-containers`。转场透明度均为 102/102。转场对照依次为 263/271、272/275、273/276，共同未匹配项为 `movie-action-globals`、`video-arguments-first`、`video-arguments-changed`。第 361 批还缺三项标题阴影和两项字体方法映射。

第 361 批的 Wine 作业也失败。`crossing-1000` 暂停前首次读到 5 组，预期 4 组，第 362、363 批首读均为 4 组。三次暂停后均为 12 组，位置 125，实际标签均为 `RRRRHHHHHHHHR`。第 361 批的首读差异没有改变第五句的标签。

[第 384 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50986281976)取回时仍在排队，尚无作业结果。第 364 至 371 批和[第 376 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781)至第 384 批均继续待收。
