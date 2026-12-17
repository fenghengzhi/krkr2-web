# 第 244 批　换配音或打开图层影片时收不到首帧

## 失败发生在哪里

[第 225 批 Firefox 第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17167220695)在多个游戏中先后创建了三个视频元素。下列观察都来自当时的归档。

- 普通双画面 MP4、模式 2、Asyncify 源码。前两个解码器都提交了 0 秒和 1 秒的图像。打开独立参考影片时，第三个元素播放到了第 6 秒，统计 72 帧、丢弃 0 帧。宿主和独立观察器都没收到首幅画面通知。宿主 15 秒后报错。
- 压缩 ZIP 内大影片。前两个元素也已提交 1 秒的图像。第三个元素先后两次播放到第 6 秒，仍缺少首帧通知。此时片源已成功送到浏览器，和[第 243 批](243-temporary-movie-storage.md)所述的存储错误发生在不同阶段。
- 另一项控制实验用相同的编号影片，父容器不透明和全透明时都收到了预加载和静音播放的画面通知。两组在暂停后定位回零时都没有再收到通知。已收到过首帧后定位失败的情况继续单独跟踪。

Firefox 的[视频元素实现](https://github.com/mozilla-firefox/firefox/blob/main/dom/media/mediaelement/HTMLVideoElement.cpp#L764-L815)会根据可用图像决定是否发出回调。[刷新驱动](https://github.com/mozilla-firefox/firefox/blob/main/layout/base/nsRefreshDriver.cpp#L2032-L2088)在同一轮刷新中处理视频和页面动画请求。这些源码用于选择观察点，尚未确认上述失败在托管浏览器中的根因。

## 在原有期限内重建一次

[播放器](../../src/backends/video/browser/host.ts)保留已提交的画面，单独准备选中配音或视频轨的播放器。需要补取首帧时，候选元素可以静音预热。图层影片首次打开时也会在私有容器中准备画面。

1. [预热观察](../../src/backends/video/browser/first-frame-recovery.ts)只在静音播放真正开始后累计进度。要求元素已连接、页面可见、有可读数据、没有错误，也没有暂停或定位。收到 `timeupdate` 后记录播放时钟和总帧数减丢帧数。等待数据、隐藏页面、暂停、跳转、清空片源和播放结束都会清除这段观察。
2. 静音播放前进至少 750 毫秒，扣除丢帧后计数增加至少 3，且始终未收到第一份画面回调时，允许替换这个解码器。两个数值是本批选择的恢复条件，仍需浏览器实测。进度和计数都不能证明图像已呈现。
3. 取消旧请求、停止预热，保留影片的同一个 Blob 地址、轨道、窗口和打开操作。新元素的音频增益从零开始。旧音频连接和旧元素在加载新元素前释放。换轨完成前，原先在游戏中显示的播放器保持原位。
4. 两次尝试共用首次打开的 15 秒首帧期限。必须收到新元素自己的 `requestVideoFrameCallback`。暂停换配音还要恢复原时钟并核对整幅图像。新元素也未提交画面时仍会超时。音频连接失败、取消和迟到的旧回调不能替代成功条件。

直接显示在窗口中的首次打开、没有时间表的片源、未获准自动播放、播放质量计数不可用，以及已经成功提交首帧后的普通定位都不触发本次重建。换轨时解码器和音频连接会短暂增加，可能延长首次打开的等待时间。

## 验收

- [受控时钟](../../tests/conformance/video-first-frame-recovery.test.ts)检查 749 毫秒和 750 毫秒、丢帧、计数器无效、时钟后退、暂停和页面可见性。进入已有的 `game-lettering-and-openings.tap`。
- [浏览器资源验收](../../tests/browser/video-host-lifetime.spec.ts)通过[实际宿主](../../tests/helpers/web-video-lifetime.ts)加载 6 秒 MP4。模拟暂停预载时的零计数，留住浏览器实际提交的回调。静音播放时使用原始时钟和真实帧计数。分别验证新旧图像、迟到回调、关闭第二个元素、音频重连失败回退和再次超时。检查 `video-host-ownership` 中的连接数、URL、撤销次数和两次等待时间。
- [游戏验收](../../tests/browser/video-first-frame-recovery.spec.ts)在两种执行后端分别运行源码和字节码。游戏在第 10 帧切换语言，只阻止第一个候选元素的画面通知。检查同一地址对应两次加载和不同的解码器身份，核对 64 × 48 的完整图像、两张图层、画布及截图。按游戏按钮继续播放，检查左右声道的 880 Hz 配音及播放进度。停止后检查探测节点和全部声音连接。查看 `first-frame-recovery-observations` 和 `first-frame-recovery-pixels.json.gz`。
- 原有双音轨、视频选轨、大影片和游戏库重开用例保留实际浏览器行为。[观察器](../../tests/helpers/video-seek-registration.ts)同时记录页面已有的刷新请求和交付次数，以及等待首帧时每个解码器的播放进度。最多记录 256 条预热观察，超出时另记遗漏数。没有安排额外的动画刷新。若页面本身没有刷新请求，仍无法据此判断调度是否停顿。

以上实现和验收均待 GitHub 托管运行。

## 补收第 236 至 239 批

[第 236 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50158021346)最终失败，分项见[第 243 批](243-temporary-movie-storage.md)。本次另取回 17 份归档，SHA-256 均与 GitHub 摘要一致。取回时第 239 批仍在执行，未取得构建日志，第 240 至 243 批在排队。

| 批次与提交 | 构建与工具 | Windows 原版 | Wine 声音 |
| --- | --- | --- | --- |
| [237](https://github.com/fenghengzhi/krkr2-web/actions/runs/50161709296) `121f274` | 运行失败 · [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50161709296/artifacts/17174298978) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50161709296/artifacts/17174863960) | [脚本与输入](https://github.com/fenghengzhi/krkr2-web/actions/runs/50161709296/artifacts/17174592767) · [配置 9/9](https://github.com/fenghengzhi/krkr2-web/actions/runs/50161709296/artifacts/17175366622) · [注册表](https://github.com/fenghengzhi/krkr2-web/actions/runs/50161709296/artifacts/17175375738) | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50161709296/artifacts/17173164963) |
| [238](https://github.com/fenghengzhi/krkr2-web/actions/runs/50165707563) `1b2b89b` | 运行失败 · [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50165707563/artifacts/17176211496) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50165707563/artifacts/17174024334) | [脚本与输入](https://github.com/fenghengzhi/krkr2-web/actions/runs/50165707563/artifacts/17176345019) · [配置 10/10](https://github.com/fenghengzhi/krkr2-web/actions/runs/50165707563/artifacts/17175855980) · [注册表](https://github.com/fenghengzhi/krkr2-web/actions/runs/50165707563/artifacts/17175575725) | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50165707563/artifacts/17174284758) |
| [239](https://github.com/fenghengzhi/krkr2-web/actions/runs/50169841666) `0a908f3` | [工具检查失败](https://github.com/fenghengzhi/krkr2-web/actions/runs/50169841666/artifacts/17176910842)，终态待收 | [脚本与输入](https://github.com/fenghengzhi/krkr2-web/actions/runs/50169841666/artifacts/17174858622) · [配置 10/10](https://github.com/fenghengzhi/krkr2-web/actions/runs/50169841666/artifacts/17174504752) · [注册表](https://github.com/fenghengzhi/krkr2-web/actions/runs/50169841666/artifacts/17175284756) | [72/72 和三组缓冲](https://github.com/fenghengzhi/krkr2-web/actions/runs/50169841666/artifacts/17176440708) |

- 第 237、238 批构建和三批工具检查均报告缺少 `videoReportedFrameAt` 导入。三份工具报告另有三处 `mixedCddaGame` 导出错误。修订分别见[第 240 批](240-opening-clocks-and-glyph-sampling.md)和[第 242 批](242-disc-speakers-and-decimal-limits.md)。应用回归待补收。
- 三批 Windows 原版均有 168 条 KAG 记录、12 项窗口输入、8 项 MIDI 和 180 项转场匹配。四项字典观察完整。定时器宽整数观察为 `6|-1|65536|7|1|17`。受控滚轮的窗口原点为 (52, 89)，窗口内指针为 (63, 39)，窗口和图层均收到屏幕坐标 (115, 128)，滚轮增量为 120。三份注册表对照均匹配并完成清理。
- 三份原版配置均包含 CD 音量错误和重试。后两份新增绘制选项，读数为 `4,0,2,3,4,0,0,0,0,0,4,1,3`。均未运行启动脚本模式。三批 Windows 声音各 55 项匹配、17 项无驱动。
- 第 239 批 Wine 的三个独立原版进程均正常退出。一级缓冲为 250、375、1000 毫秒时，暂停计数分别为 2、3、4，前两个标签依次为 `dusk,moon`、`dawn,moon`、`dawn,sun`。与[第 239 批预期](239-wave-buffers-and-focus.md)一致。未采集原版音频波形，仍需与 Web 端的输出样本和游戏画面核对。
