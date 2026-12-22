# 第 401 批　片尾配音与准备过场后的首次播放

本批待 GitHub 托管的 Actions 验证。以下观察取自先前的提交，新增行为仍需对照浏览器结果。

## 画面结束后还有一段配音

[第 390 批一致性报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17545664229)和[加载与播放报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17546897941)里，`video-fragment-duration` 对两种宽度的编辑表都在同一个断言失败。剧本只编辑画面，保留较长的 AAC。选轨时已经排除了按画面修复时长的规则，后续通用的两倍时长判定又命中，可能使播放器撤掉供定位使用的头部时长。

[该批构建日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17544589610)中 `fragmented.mp4` 的 SHA-256 为 `06fe8977cf2a78999d8857b27b6b5f83d3c6243766a828963d68a0f2d85a74a3`，与[历史托管样片](https://github.com/fenghengzhi/krkr2-web/actions/runs/37322347188)的 ffprobe 数据对应。由此可以分开看三种时长。

| 时钟 | 来源 | 终点 |
| --- | --- | ---: |
| 编码画面 | 首个显示时间 2048 加 73728 个时基单位，每秒 12288 | 6.166667 秒 |
| 编辑后画面 | 去掉开头 2048 个单位 | 6 秒 |
| 任一条配音 | 296000 个采样，每秒 48000 | 6.166667 秒 |

电影头按毫秒向上取整至 6.167 秒。测试传入的 `6.167 + 37/6` 同时等于电影头加编码画面的时长、电影头加整条配音的时长。这个数字来自测试构造。它不能证明该次运行中某个浏览器报告了这个值。

[MP4 选轨](../../src/formats/video/mp4-audio.ts)只在原始时长都为零、分片完整、选中一条画面和一条声音、无前置空白、视频编辑恰好移除重排延迟的情况下检查这个重合点。先比较音轨和画面各自的整数刻度，要求声音持续到编码画面终点，确实长于编辑后画面。相差一个音频采样也不能由取整后的毫秒数代替。

[浏览器解码器](../../src/backends/video/browser/encoded-source.ts)遇到上述重合点及重复时长时保留选轨后的文件头，按完整配音的实际终点计算游戏的总时长和定位范围。其他重复计时仍走原来的恢复流程。[视频宿主](../../src/backends/video/browser/host.ts)按同一终点限制分段循环和时钟事件。当浏览器报告双倍时长并实际播放至配音末端时，沿用帧回调、循环和结束通知的先后顺序。没有新画面时不生成额外的帧回调。

### 新增对照

- [制片脚本](../../scripts/generate-video-track-fixtures.mjs)让 440、880 Hz 的两种配音都在画面结束后再播放 8000 个采样。[容器检查](../../tests/conformance/video-fragment-duration.test.ts)对内存和 Blob 输入分别检查 ffprobe 的时间、包摘要、两种语言、编码器首包、最后一个音频采样与 URL 释放。另把第一条配音的编辑起点向两边各移动一个采样，核对同一个毫秒时长下的判定。保留原来失败的两个断言。
- [解码器检查](../../tests/helpers/web-video-lifetime.ts)把两次时长读取分别设为 12.333 和 12.334 秒，单独记录浏览器原始值，检查两条语言各用一个解码器，逐字节核对选轨结果，拒绝定位到第 6168 毫秒，并等到一次实际停止。
- [游戏检查](../../tests/browser/video-fragment-duration.spec.ts)在 Asyncify、JSPI 中分别运行源码和字节码。通过 XP3 和画面按钮打开影片，检查第 5850 毫秒的两张蓝色图层、第一种配音的循环、切换语言后保存书签、刷新重开和第二种配音的自然停止。实际采集超过第 6.1 秒的声音，检查频率、峰值和存活音频图数量。此用例不改浏览器时长。

## 首帧在零秒的旧影片也会提前出声

[第 378 批 WebKit 第 3 组跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17546635790)里的 `legacy-part2.mp4` 在准备前已有时间戳为零的首帧。准备暂停时媒体时钟为 0.347669 秒，静默回退后在零秒收到计数为 9 的画面。JSPI 字节码游戏随后按下播放。第一遍在 0.336973 秒录到 445.3125 Hz、峰值 0.180232，超过静音上限 0.005。该遍静音区间共八个采样点，这一处超限。自然循环重新加载同一影片后，第二遍同一区间的十三个采样点峰值均为零。

[第 387 批](387-staged-chapter-focus-and-converted-audio.md)已经为先有声音、画面稍后才开始的转码影片增加首次播放重载。本次把起始画面为零秒的含声转码影片纳入相同处理，仍限于图层模式准备结束后静默回退到零秒的情况。保留已经显示的图层，等游戏要求播放时再重新载入同一个 URL。手动定位、停止和改变模式仍能撤销重载。

[六个新增场景](../../tests/browser/video-host-lifetime.spec.ts)使用同一批编号画面与 AAC，检查首次播放、暂停、停止、关闭、明确定位到 1.25 秒以及未经转码的影片。原有 43 毫秒片头偏移继续独立检查。[旧格式游戏](../../tests/browser/legacy-video.spec.ts)还记录准备后到正式播放间的加载事件，要求沿用同一个媒体元素与 URL。保留原有静音、音调、逐帧图像与循环次数检查。

## 取回的历史结果

本轮按第一次尝试取回报告，归档核对了 GitHub 公布的 SHA-256。浏览器分组检查运行号、提交、构建、计划、结束记录及用例重复。没有完整报告和被取消的分组都未计入通过数。

### 第 378 批执行中

[Tests 462](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108) 对应 `a4dbea31`。快照有 60 个作业成功、20 个失败、2 个取消、4 个执行中、3 个排队。新增两份日志和一份跟踪，累计 54 份归档。

| 范围 | 已收分组 | 通过 | 失败 | 超时 | 跳过 | 已收用例 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2085 | 22 | 0 | 6 | 2113 |
| Firefox 普通 | 8/8 | 2091 | 21 | 0 | 1 | 2113 |
| WebKit 普通 | 3/8 | 696 | 11 | 1 | 0 | 708 |
| 普通合计 | 15/20 | 4872 | 54 | 1 | 7 | 4934 |
| 游戏库 | 3/5 | 530 | 0 | 0 | 0 | 530 |
| 离线应用 | 2/3 | 48 | 0 | 0 | 0 | 48 |

[WebKit 第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17546726514)通过 259 项，除上面的 QuickTime 失败外，还有 KAG 转场页面崩溃和回车选章超时。[第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17547145288)通过 263 项，四项显示尺寸和四项重开存档失败。[第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/job/157587478035)多次未获托管机后取消。普通第 1、2、4 组及游戏库第 1 组仍在执行，普通第 8 组、游戏库第 2 组和离线应用排队。

### 第 389 批最终失败

[Tests 473](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653) 对应 `a807c02a`。90 个作业中 65 个成功、19 个失败、6 个取消。新增一份浏览器日志和一份跟踪，累计 57 份归档。

| 范围 | 已收分组 | 通过 | 失败 | 跳过 | 已收用例 |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2144 | 14 | 6 | 2164 |
| Firefox 普通 | 8/8 | 2152 | 11 | 1 | 2164 |
| WebKit 普通 | 5/8 | 1348 | 6 | 3 | 1357 |
| 普通合计 | 17/20 | 5644 | 31 | 10 | 5685 |
| 游戏库 | 3/5 | 530 | 0 | 0 | 530 |
| 离线应用 | 3/3 | 71 | 0 | 0 | 71 |

[WebKit 第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17545556599)中 270 项通过，JSPI 字节码版 Windows Media 首次打开失败。[跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17545418257)记录 `legacy-wmv1.wmv` 已转码为 100 帧、4043 毫秒的 MP4。定位到 123 毫秒时收到了时间戳 43 毫秒、计数 4 的帧。随后回到 43 毫秒，浏览器确认了定位，未再发出新帧。最终调试日志停在 `first-picture`，保留的时间戳仍为 123 毫秒、计数 3。对应恢复路径见[第 392 批](392-classic-avi-and-opening-recovery.md)，尚待后续验证。

WebKit 普通[第 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/job/157562662229)、[第 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/job/157562662327)、[第 7](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/job/157562662370)组、游戏库[第 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/job/157562662567)、[第 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/job/157562662472)组和[独立兼容清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/job/157562661425)均未获托管机。

### 第 390 批执行中

[Tests 474](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752) 对应 `cfaa2df2`。快照有 51 个作业成功、8 个失败、15 个执行中、15 个排队。首次核对 17 份归档。较大的 Node 原始附件只取回部分字节，未纳入统计。

- [生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17544589610)通过。[工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17545772085)在 `modal-loop.test.ts` 第 55 行缺模态种类参数，[第 395 批](395-modal-cleanup-and-save-confirmation.md)已补传，尚待验证。[Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17547860844) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17547510922) 两份独立兼容清单各 32/32，相应作业仍因工具检查失败。WebKit 清单在排队。[Chromium 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17547551106) 24/24，普通浏览器和游戏库尚无分组日志。
- [Node 一致性](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17545664229)有 316 份完整文件摘要，3575 项通过、2 项失败、7 项跳过。其中分片时长通过 25 项、失败 2 项，条件配乐的解码单元和预取分别通过 12、16 项。[加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17546897941)的 TAP 合计 3784 项通过、2 项失败，含重复场景。两处失败均为本文开头的两种编辑表。
- 集成[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17547430689)、[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17545349140)、[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17547055730)、[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17545873599)各有 74 个文件的完整摘要，分别通过 490、658、611、652 项，共 2411 项。四组文件名合并后与 296 个计划文件完全一致，无重复。此前多次中断的第 2 组已有两项 MIDI 延音结果。该次运行的[汇总作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/job/157647953553)在取回时仍排队。
- [Windows 原版](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17546470853)的 ERI 49/49、KAG 245/245、返回对象 22/23、透明转场 102/102、转场与脚本 299/301。菜单错误构造及两项影片参数场景出现 `EAccessViolation`。声音有 66 项符合、17 项无设备。[Web 端对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17547175619)的 KAG 508/508，返回对象 44/46，源码和字节码均在 `menu-construction` 处不符。
- [Wine 声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17546475850) 83/83，八份独立缓冲记录中的队列、路线和暂停分支均符合预期。[WAVE 声道参考](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17544698858) 16/16，[过场转换](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17544679897)的 13 份比较标记完成。[UDF](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17545388602)完成 6/7，嵌入式 VAT 1.50 原始镜像的 Linux 挂载失败，同一镜像的 Web 读回及补齐后对照完成。

取回时，[第 379 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046)至[第 387 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50999503641)和[第 391 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769)至[第 400 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51059399496)仍在等待运行。
