# 第 386 批　影片选项的定位画面与片头回退

本批实现和新增用例待 GitHub 托管验证。取回了[第 375 批 WebKit 普通第 7 组的详细附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17513138949)，大小 86,374,179 字节，与 GitHub 提供的 SHA-256 相符。该组对应提交 `39debbc9` 的[首次运行日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17514226379)。这次补收使累计核对的制品达到 50 份。

## 两个选项都留在旧画面

`video-hotspots` 的 JSPI 字节码游戏把影片交给两个有独立点击区域的图层。`movie-choice-readbacks.json.gz` 记录了每次实际提交到游戏的像素、暂停后独立读取的解码器画面和网页画布。下面两块图层各按完整 64 × 48 图像核对，每幅包含 12,288 个字节。

| 游戏操作 | 最近回调的媒体时间 | 提交计数 | 读取画面时的时钟 | 游戏两个图层 | 暂停后的解码器 |
| --- | ---: | ---: | ---: | --- | --- |
| 片头 | 0 ms | 1 | 0 ms | 红 | 红 |
| 播放并暂停 | 250 ms | 4 | 281.671 ms | 红 | 红 |
| 设置第 12 帧 | 500 ms | 5 | 1000 ms | 绿 | 蓝 |

最后一次生产读回及左右画面的全部像素均为 `[0,255,1,255]`，解码器为 `[1,0,255,255]`。时钟已到目标，暂停为真，定位中为假。脚本仍读到两套独立的区域值和裁剪矩形。因此光检查时钟、回调计数和图层尺寸会漏掉这次错帧。

[时钟检查](../../src/backends/video/browser/clock-seek.ts)原本在第一次按帧定位时排除刚离开的画面。上例从红色跳到蓝色，中途的绿色也能被接受。现在对图层模式下恰好落在唯一画面起点的请求，从第一次注册起就核对画面所属区间。拒绝迟到的提交后也保留其计数，目标画面必须使用更高的计数并通过原有呈现时间检查。

- 请求必须可用整数微秒表达。去除编辑列表起点造成的浮点误差沿用画面查询的一纳秒界限。按平均帧时钟截断到 100 纳秒、分片解码起点对应另一幅同步画面、重复时间戳及被钳制到其他位置的请求均不增加这项限制。
- [浏览器播放器](../../src/backends/video/browser/host.ts)对已经停在目标时刻的定位也核对最近提交。画面不符时先登记回调再重新写入时钟。已确认同一时刻的正确画面时避免重复写入。
- [定位用例](../../tests/conformance/video-clock-presentation.test.ts)分别在画面和定位先到的情况下插入两个相邻画面、相同计数和过期时间，另检查取消、超时、编辑起点和分片。用[真实浏览器夹具](../../tests/helpers/web-video-lifetime.ts)保留 500 毫秒的绿色提交，重现 281.671 毫秒的旧读数，控制回调交付顺序和呈现时间，实际定位、解码和画面数据仍来自影片。随后让时钟先报告 500 毫秒，检查一次强制刷新及再次请求同一画面的行为。
- [原有游戏](../../tests/browser/video-hotspots.spec.ts)继续比较两幅完整图层、解码器和网页画布。新增第 12 帧全幅蓝色、脚本只收到一次第 12 帧回调、位置 1000 毫秒及关闭后没有遗留回调的要求。使用被动记录保存真实定位和回调的次序。

## 片头定位的迟到事件

另两部影片的运行记录均为 `Video first frame timed out restoring its opening clock`。下表的时间以页面内的毫秒数计。两个解码器都在第二次定位后提交了时间戳为 1/12 秒的画面，计数从 1 增至 2，但当时 `currentTime` 为零、`seeking` 为假、`readyState` 为 4。

| 附件与场景 | 首次写入 0.125 秒 | 重复写入 | 主请求收到画面 | 距重复写入 |
| --- | ---: | ---: | ---: | ---: |
| `large-cutscene`，Asyncify，XP3 大文件 | 6583 | 7585 | 8952 | 1367 |
| `video-stream-selection`，Asyncify 字节码，图层模式打开多轨影片 | 5790 | 7231 | 7609 | 378 |

[第 378 批](378-preroll-recovery-and-long-wave-queues.md)和[第 381 批](381-paused-movie-start-and-clock-recovery.md)已处理检查时可见的时钟回退。大文件场景暴露出另一个时序问题。如果第二次检查时定位仍在进行，计时器已用完，随后到达的真实画面也无法唤起回退处理。历史附件没有取样第二次检查时刻的解码器状态，这个时序由新增用例单独构造。

[片头等待](../../src/backends/video/browser/clock-seek.ts)在仍需等解码器完成时监听 `seeked`、`timeupdate`、`loadeddata` 和实际递增的帧提交。定位结束且已有解码数据时撤销监听。如果时钟不符，在原有期限内安排一次检查。只有仍属于该解码器的内部定位才有此机会。播放中、隐藏、已换主、可定位范围中断及无关位置均不能授权写入。原来的暂停、重新可见、时钟回退和画面计数条件继续生效。

[可控顺序检查](../../tests/conformance/video-private-opening.test.ts)分别让四种通知先到，检查尚无解码数据、已正确定位、取消、到期、替换和再次陷入定位，结束时核对所有监听已撤销。[托管浏览器](../../tests/browser/video-host-lifetime.spec.ts)用真实定位将解码器退回零点，延后 1367 毫秒才解除定位中标志并发送更新通知，随后要求实际提交中间画面和更高计数的片头。仍要在大文件与多轨游戏中复查自然时序。

## 混合模式的延迟片头

同组 `mixer-opening` 首次回调的时间戳为零，交付时实际播放位置已到 1.211572 秒。测试在 1.237184 秒采样时蓝色通道仍为零，随后到达 1.5 秒片尾。播放器重新预播并依次定位到 0.125 秒和零。最终画面检查已完成，但测试没有把第一次扣住的回调放行，`released` 为空，不能据此认定延迟提交场景通过。

[延迟回调夹具](../../tests/helpers/video-delayed-opening.ts)按实际请求编号处理取消，重播时扣住新的片头回调，读到后段蓝色画面后才放行。[混合模式检查](../../tests/browser/video-mixing.spec.ts)保留原来的遮罩、背景、时钟、提交计数和完整解码画面检查。另让第一次静音预播到达真实片尾，在同一解码器重播时再执行延迟交付。要求旧请求已撤销，新请求的计数递增，恢复片头后还要有更新的真实提交。

同组[双图层准备场景](../../tests/browser/video.spec.ts)还有一次等待就绪失败，日志只显示“等待会话启动…”。末次页面快照已显示“运行中”，有两个资源、零个图层和 16.0 MB 虚拟机内存。网络记录可见 Blob 的分段读取。旧附件缺少当时的媒体提交和会话消息顺序。本批在准备失败时附上两者，保留原来的就绪时限。

## 取回的历史运行

第 364 至 366 批均以失败结束。每批 32 个作业成功、4 个失败、18 个跳过，失败的作业是类型检查、生产构建、Windows 原版对照与汇总。第 367 批取回时有 28 个成功、2 个失败、4 个运行中。两个失败作业为类型检查与 Windows 原版对照。

| 批次和提交 | 转场及脚本对照 | 取回的制品 |
| --- | ---: | --- |
| [364](https://github.com/fenghengzhi/krkr2-web/actions/runs/50915287142) `0e197f5c` | 273/276 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50915287142/artifacts/17517133312)、[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50915287142/artifacts/17516537067)、[原版对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50915287142/artifacts/17517406026)、[Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50915287142/artifacts/17516044557) |
| [365](https://github.com/fenghengzhi/krkr2-web/actions/runs/50918119809) `007ecdb8` | 277/280 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50918119809/artifacts/17518265433)、[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50918119809/artifacts/17516438034)、[原版对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50918119809/artifacts/17516742465)、[Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50918119809/artifacts/17517273200) |
| [366](https://github.com/fenghengzhi/krkr2-web/actions/runs/50920630973) `d57049c8` | 285/288 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50920630973/artifacts/17517783132)、[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50920630973/artifacts/17517891233)、[原版对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50920630973/artifacts/17516669585)、[Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50920630973/artifacts/17517342436) |
| [367](https://github.com/fenghengzhi/krkr2-web/actions/runs/50923664745) `a5537b72` | 291/294 | [类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50923664745/artifacts/17518193690)、[原版对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50923664745/artifacts/17517979117)、[Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50923664745/artifacts/17516944748) |

四份工具日志均记录 `transitions.ts` 第 297、352 行的 TS2355 与 `video-fragment-duration.test.ts` 第 357 行的 TS7022。三份构建日志同样记录了前两项。四份 Windows 原版对照中的转场透明度均为 102/102，返回对象为 18/18，KAG 为 230/231。未匹配项为 `return-frame-containers` 以及表中每批的 `movie-action-globals`、`video-arguments-first` 和 `video-arguments-changed`，见[后续处理](374-kag-tag-data-and-movie-rectangles.md)。声音 66/83，余下 17 项标为 `no-sound-driver`。四份独立 Wine 记录各有七组缓冲检查的队列、暂停长度与播放路线相符。

[第 375 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310)首次尝试取回时 56 个作业成功、30 个失败，其余三个 WebKit 作业仍在运行。普通浏览器仍是 19/20 组，5902 项通过、117 项失败、6 项超时、10 项跳过。游戏库仍为 3/5 组 530/530，离线应用 71/71。[第 385 批](385-stopped-movie-and-page-clocks.md)已记录这些数量。补取的跟踪来自同一组作业，不重复计数。第 368 至 371 批和[第 376 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781)至[第 385 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50990330113)在本次快照中处于等待状态。
