# 第 299 批　视频参数、片尾循环和暂停定位

本批实现待 GitHub 托管验证。继续保留[第 298 批取回时的报告](298-dialogue-fonts-and-fragment-addresses.md)。以下复现时间都来自第 293 批，不能证明本批修订已通过。

## 原版视频接口

按 [2.32stable 的 VideoOvlIntf.cpp](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/VideoOvlIntf.cpp#L30-L50) 和 [VideoOvlImpl.cpp](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/VideoOvlImpl.cpp#L510-L540) 检查未打开、播放及暂停三种状态。

- [构造函数和参数检查](../../src/engine/tvp/video.ts)先处理参数数量。窗口、绑定图层和混合图层在[原生桥接层](../../native/tjs2/bridge.cpp)用原始 TJS 值转换对象。缺少参数与显式传入 `void` 分别使用 `TJSBadParamCount` 和 `TJSVariantConvertErrorToObject`。`null` 可以解除图层绑定，不能作为窗口。传入类型不符的对象时，用 `TVPSpecifyWindow` 或 `TVPSpecifyLayer`。
- [视频服务](../../src/engine/media/videos.ts)从窗口登记的原生实例读取编号，避免脚本改写 `__windowId` 后把播放器送到另一窗口。[图层检查](../../src/engine/session.ts)在改动原绑定、上传混合位图之前完成。帧号、模式、背景色按 32 位转换。位置继续使用毫秒，不截成 32 位，仍受 Web 端可精确表示的数值和影片时长限制。
- [共用脚本](../../tests/helpers/video-arguments.ts)包含 19 次无效调用。先后设置两组错误文本，[Windows 原版](../../tests/probes/transition-sdk.ts)和 [Web 脚本](../../tests/integration/video-arguments.test.ts)比较未打开的状态、模式、矩形、图层和每条消息。Web 还会换写窗口字段，检查真实绑定和大整数的处理。[浏览器](../../tests/browser/video-open.spec.ts)要求实际播放和暂停时的错误不替换图层、解码器、声音连接或已经设置的剧情事件。

## 暂停后切换影片和配音

[第 293 批 WebKit 第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17385189104)的 24 项视频轨道选择有 3 项失败。三次均为 Asyncify 混合模式。12 秒内未观察到启动标记，随后保存的日志都有标记和会话就绪提示。首次定位到 1 秒的画面处在 938.070 至 1021.403 毫秒区间内。浏览器两次报告定位结束，第一次和重复写入之间都没有新画面。实际切换视频轨的后续断言还没执行。

| 归档与观察脚本 | 第一次定位结束 | 原位置再定位结束 | 开始向前回放 | 上层控制恢复到 1 秒 |
| --- | ---: | ---: | ---: | ---: |
| 带字幕分片，源码 | 8525 ms | 9528 ms | 10608 ms | 11210 ms |
| 交错分片，字节码 | 8731 ms | 9732 ms | 10811 ms | 11370 ms |
| 带字幕分片，字节码 | 8685 ms | 9689 ms | 10770 ms | 11383 ms |

[暂停定位](../../src/backends/video/browser/paused-seek.ts)仅对可见的覆盖和混合模式下的时间定位提供提前重试。目标须在唯一采样区间内部，解码器暂停并处于数据就绪状态，目标时钟稳定，且没有换轨或暂停页面。等待三个源画面间隔，最少 180 毫秒，再等一次页面刷新。原有一秒定时器保留，先到的处理会撤销另一条路径。普通帧号定位、片头、时间边界和后台播放器保留原处理。

第一次重试只能原位定位。再无画面时才允许遮住画面、静音并从较早的采样点播放到目标，随后恢复时钟。页面刷新本身不能完成视频等待。仍须看到真实提交、匹配的画面和递增的帧计数。既有 12 秒测试限制和播放器的 15 秒等待上限均未调整。首个视频回调出现在约 8.4 至 8.6 秒，首次解码和呈现的耗时仍需单独查证。

## 完整循环和首帧回读

- `video-graph-controls` 在 10663 毫秒收到时长 1.5 秒影片的 `pause` 和 `ended`，下一毫秒开始返回零。观测时实际音量为零、速度为 2、媒体暂停。这只能说明检查碰上了片尾。[测试](../../tests/browser/video-graph-controls.spec.ts)改为同时核对静音、播放中、没有正在定位、未结束，且时钟在两次采样间前进。
- 检查代码还发现，普通影片在回到零的过程中，新的定位可以提前抢占播放状态，使旧操作不再续播。[播放宿主](../../src/backends/video/browser/host.ts)把普通影片的回绕与已有的转换影片重载都纳入命令等待。暂停和停止可先取消续播，保留回到零的动作。关闭和替换仍立即撤销等待。只在原播放仍有效时通知一次循环。[生命周期场景](../../tests/helpers/web-video-lifetime.ts)在真实片尾挂起就绪读取，分别测试暂停、停止、关闭和跳转到 200 毫秒。
- `video-mixing` 的第一个回调在 7460 毫秒，实际时钟为零。原测试在 0.1 至 1 秒之间未取到片头像素，`original` 为空。恢复后的独立读回有 12288 字节，时钟为零，首个像素为 RGBA(255, 1, 0, 255)。[采样器](../../tests/helpers/video-delayed-opening.ts)在持有真实的时间零回调时也能读取画面。继续要求在放行前取到完整片头、蓝色后续画面和恢复后的逐像素一致。

## 新取回的托管结果

七份新增浏览器日志核对了构建、运行编号、尝试次数、分组和用例 ID。计划与实际结束的 ID 集合相同，均有分组结束记录。合并历史分组后，按浏览器、套件、文件和用例标题没有发现重复项。

| 批次与套件 | 新增报告 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: |
| 273 WebKit 普通 | [3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17383879040) | 223 | 24 | 0 |
| 273 WebKit 游戏库 | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17385031687) | 113 | 9 | 0 |
| 274 离线 | [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17385890412)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17385353199) | 46 | 0 | 0 |
| 293 Firefox 普通 | [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17384129321) | 224 | 1 | 0 |
| 293 WebKit 普通 | [7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17385223958) | 223 | 5 | 0 |
| 293 WebKit 离线 | [全部](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17384538871) | 22 | 0 | 0 |

**[第 273 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971)已结束，结论为失败。** 80 个作业中 43 个成功、34 个失败、3 个跳过。普通浏览器 20/20 组，5114 项通过、148 项失败、6 项跳过。游戏库 5/5 组，680 项通过、25 项失败。离线应用 68/68 通过。

- 新收 WebKit 普通组的宏书签、动态目录、返回栈、路线标记、对白单元和旧影片各失败 4 项。[游戏库详情](https://github.com/fenghengzhi/krkr2-web/actions/runs/50276214971/artifacts/17385260633)中 4 项找不到多次录制的光盘镜像。自定义入口 4 项在导入书签后出现整数 1 转对象异常，另 1 项在脚本加载后遇到 WASM 陷阱。保留当时的失败和之前记录的 Node、原版、类型检查差异。
- [第 274 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301)仍缺后续报告。[游戏加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17385392762)的 35 份 TAP 共 1788 项通过、65 项失败，未见跳过和取消。光盘测试仍有 `sessions/source.iso` 和 `sessions/bytecode.iso` 缺失。[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17384538256)记录 7 条编译错误。
- [第 293 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676)普通浏览器已收 14/20 组，4100 项通过、13 项失败、5 项跳过。游戏库 3/5 组，486 项通过、2 项失败。离线应用 68/68 通过。Chromium 和 Firefox 的自定义入口各通过 32/32、光盘启动各通过 50/50、视频选轨各通过 24/24。尚缺 WebKit 普通第 1、2、3、4、6、8 组和两组游戏库。
- [Firefox 字体详情](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17385290134)在字体集变更后报 `Raster width`，文件 A 宽 10，外部字体宽 18，替换和恢复的读数均为 10，回退宽度为 14。[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17380717097)在 `video-first-frame-recovery.test.ts` 报告三条类型错误。二者都早于[第 294 批](294-kag-console-and-font-replacement.md)，旧结果不作废。
- 取回时第 275 至 283 批以及[第 294 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806)、[第 295 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532)、[第 296 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842)、[第 297 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)、[第 298 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50674795656)仍待调度。第 293 批 Node 集成中断、KAG 日志、UDF 和 Windows 声音差异均未据此判为已解决。

[WebKit 第 7 组详情包](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17385189104)第一次传输中断，重取整包并核对 SHA-256 为 `2410f312a1e85282cfbe6b008c805c26a9208000de0d4c525a27d6076311f4bb`。五个内层追踪如下。

| 用例 | `trace.zip` SHA-256 |
| --- | --- |
| 循环控制 | `5b1958407bb420d333cb65ecb54670b7fe1ba3ad8f3f7f52551243cb64442f43` |
| 混合画面 | `25c89198224768c108cb05a2fa5e09af6e35a2f5b3424882932596f33e6b94b5` |
| 带字幕分片源码 | `c1dc940839b738e2e9f10f17c73877dfb6c092e7dc9f28b870200747a8a09843` |
| 交错分片字节码 | `086ac991041756d15134b51b88e7120b206316a0a818eb38d740dbf85277045c` |
| 带字幕分片字节码 | `68ccb4fc499ac73a594d50cf8d0a432074669e6a714f3181b7e7363e5725fb00` |

## 下一次取回

核对 Windows 的 `videoArguments` 两行与完整原版记录、`game-video-layers.tap`、`game-text-units-jspi.tap`、`game-lettering-and-openings.tap`，以及普通浏览器的 `video-open`、`video-host-lifetime`、`video-graph-controls`、`video-mixing` 和 `video-stream-selection`。完成启动仍需检查实际切换后的图像、时钟、声音和回收。未执行、缺少记录或中断的项目不计为通过。
