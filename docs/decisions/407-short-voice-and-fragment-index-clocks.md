# 第 407 批　单配音过场的片尾读档与定位索引

本批实现及新增用例待 GitHub 托管验证。以下历史数字仅适用于对应提交。

## 配音结束后，画面还能继续半秒

[第 403 批](403-caption-first-movies-and-fragment-addresses.md)记录了 Firefox 报告的 6.5 秒影片。画面从 0.5 秒开始，第一条配音从 0 秒播放到 6 秒。浏览器有时只允许在 0.5 至 6 秒内定位，游戏在 6.35 秒保存的书签因此可能无法恢复。

原先只有选轨后能借用空位写入 `mehd` 时，[播放副本](../../src/backends/video/browser/encoded-source.ts)才保留补齐片尾的能力。只有一条配音、已有零值 `mehd`、或浏览器需要还原零时长字段时，这个条件都可能不成立。先补片尾再还原时长还会丢掉刚补上的分片。

现在分两步独立处理。只在[选轨器](../../src/formats/video/mp4-audio.ts)确认原片头时长为零、图片延迟可精确换算为采样数、有效音画长度相等、配音格式为受支持的双声道 48 kHz AAC-LC 等条件后，才记录可补齐的范围。播放时还要求浏览器报告正确片长、唯一的可定位区间，起止位置分别精确匹配画面起点和配音终点。保留原有的开片期限和真实首帧回调要求。

| 解码器观察顺序 | 最终交给解码器的副本 |
| --- | --- |
| 片尾范围过短 | 仅延长选中的声音轨，在随机访问表前加一段静音。已补过的音轨时长一并更新 |
| 先发现重复计算片长，再发现范围过短 | 从恢复零时长后的副本补静音，保留已恢复的字段 |
| 先发现范围过短，再发现重复计算片长 | 从最初的选轨结果重建，恢复零时长并重新放回同一段静音 |
| 继承上一个解码器的零时长处理 | 仍可在确实观察到截短范围后补齐一次 |

本例补入 24000 个采样，共 24 包、344 字节，原片的媒体包、地址和编辑表保持不变。若补齐后浏览器将编辑表排除的 1024 个开头采样也计入片长，读数可能为 313024 / 48000 秒。只在已补齐且命中这个终点时，游戏读取的片长才归到 6500 毫秒。超过片长的定位仍应失败。

### 验证范围

- [托管制片](../../scripts/generate-video-track-fixtures.mjs)在原双配音片之外，独立封装单配音的 `single-delayed-edit.mp4`，保留 ffprobe 逐包清单。
- [容器与解码](../../tests/conformance/video-audio-track.test.ts)检查内存和 Blob、重复请求、两种修复顺序、内存不足时旧地址继续可用、最终地址释放。用 FFmpeg 比较 72 幅图、原配音前六秒的 PCM 样本和新增片尾的静音。单配音和双配音各自保留输出摘要。
- [时长检查](../../tests/conformance/video-fragment-duration.test.ts)另写入 32 位和 64 位的零值 `mehd`。检查补齐、还原后仍只有一个字段，原有分片的地址和索引内容不变。
- [浏览器宿主](../../tests/helpers/web-video-lifetime.ts)控制前两次片长报告和一次可定位范围，第三次模拟包含预留采样的片长。最终可定位范围、解码、定位和帧回调均取自浏览器。核对旧地址回收、6.35 秒处的蓝色画面和 6501 毫秒的越界请求。
- [实际游戏场景](../../tests/browser/video-fragment-duration.spec.ts)用 XP3 打开影片，观察原始时长和可定位范围。运行源码、字节码及两种 WASM 后端。检查 440 Hz 配音、两个图层的完整像素、保存、刷新和重新打开时的 6350 毫秒书签。双配音仍要切换语言。

## 编辑表和随机访问表要用同一个起点

[第 391 批一致性日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17560212132)与[加载和播放日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17561020090)都有三项失败。两项是第 0、1 版画面编辑表与长配音时钟的断言，[第 401 批](401-cutscene-audio-tail-and-prepared-playback.md)已有对应改动。

另一项在读取 `tfra` 时失败。该用例把配音的剪切起点从 1024 改到 1023、1025 或 2048 个采样，仍沿用起点为 1024 的定位时间。样片中 FFmpeg 把共享分片的轨道分片、样本组和样本的序号都写成 1。[选轨实现](../../src/formats/video/mp4-audio.ts)只有在轨道唯一、时间戳仍能统一解释时才允许修正该轨道序号。

[样片构造](../../tests/conformance/video-fragment-duration.test.ts)现在逐个读取目标音轨的 `tfdt`，先核对原定位时间，再按新的剪切起点计算该分片的时间。保留只改编辑表的错误版本，要求内存和 Blob 路径仍拒绝，包括该配音会被移除的情况。长配音正负一个采样的两组对照也执行相同检查。生产选轨器的索引校验保持原样。

## 本次取回的托管记录

### [第 391 批 Tests 475](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769)　`dfce8c39`

取回时 89 个作业中 50 个成功、8 个失败、15 个执行中、16 个排队。[生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/job/157748665308)通过。[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17558302491)缺少模态窗口参数，已在[第 395 批](395-modal-cleanup-and-save-confirmation.md)处理。[Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17559782698)和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17560476001)独立清单各 32/32，所在作业因类型检查失败。

[Node 一致性](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17560212132)覆盖 316 个文件，3580 项通过、3 项失败、7 项跳过。集成[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17559866516)、[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17560192131)、[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17559464247)、[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17559052661)分别通过 490、658、611、652 项。合计 2411 项，文件清单去重后与计划的 296 个文件一致。取回时[集成覆盖作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/job/157754511676)仍在排队。[Firefox 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17560780547)通过 24/24。

[Windows 原版](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17557793626)的 KAG 为 245/245，转场与脚本 299/301，其中当时七项图层恢复全部符合预期。两项影片参数和返回对象中的菜单构造出现 `EAccessViolation`，返回对象 22/23。声音 66/83，另外 17 项均在创建 DirectSound 时出现 `88780078`。[Wine 声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17560105242)为 83/83。[Web 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17558838099)的 KAG 为 508/508，菜单构造在两种脚本模式中均与原版的访问异常不同。[独立 UDF 验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/job/157751809757)仍失败。

### [第 390 批 Tests 474](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752)　`cfaa2df2`　最终失败

共 90 个作业，63 个成功、20 个失败、7 个取消。最后取回的 [WebKit 普通第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17557518426)有 369 项通过、5 项失败。[五份跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17557303767)均记录了同一情况。播放器在 43 毫秒处完成定位，重新请求暂停画面后，在获得真实提交前便开始播放。

| 场景 | 定位结束 | 第二次登记 | 开始播放 | 登记到播放的间隔 |
| --- | ---: | ---: | ---: | ---: |
| 保留首帧 | 351 | 1362 | 1378 | 16 |
| 重试 | 726 | 1731 | 1750 | 19 |
| 取消 | 685 | 1701 | 1720 | 19 |
| 画面错位 | 669 | 1673 | 1691 | 18 |
| 拒绝错误画面 | 662 | 1675 | 1693 | 18 |

各行按页面时钟四舍五入到毫秒。[第 394 批](394-movie-openings-and-final-cues.md)已让新请求先登记，随后再撤销旧请求，并允许新请求使用 350 毫秒的等待时间。效果待对应提交验证。

普通浏览器最终收到 16/20 组，5379 项通过、36 项失败、9 项跳过。游戏库收到 4/5 组 664/664，离线应用收到 2/3 组 47/47。WebKit 独立清单、普通第 1、2、4、5 组和游戏库第 2 组没有获得托管机。Firefox 离线应用安装超时。

### [第 379 批 Tests 463](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046)　`9132a4e1`

补收 Chromium 普通[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17558651216)、[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17558852806)和[游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17559200900)。补收 Firefox 普通[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17558268643)、[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17557808751)、[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17557602756)、[第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17558416531)和游戏库[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17558697008)、[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17559367494)。新增失败为 Chromium 触摸输入 2 项和 Firefox 分片影片 8 项。

取回时 61 个作业成功、16 个失败、9 个取消。WebKit 普通第 1、3、8 组仍在执行。普通浏览器已收 12/20 组，4188 项通过、43 项失败、4 项超时、7 项跳过。游戏库收到 3/5 组 530/530，离线应用收到 2/3 组 48/48。

第 380 至 387 批、第 392 至 [406 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51089890615)取回时仍待执行。各批保留原始作业结论，缺报、排队和取消均不计入通过。
