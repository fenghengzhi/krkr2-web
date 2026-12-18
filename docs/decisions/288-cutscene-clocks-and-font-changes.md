# 第 288 批　过场时钟、对白字体与后台音乐

以下第 284 批观察来自 [Tests 368](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702) 第一次尝试，对应提交 `d43866e2bfafa3b4d316f6a38cc82859ad78f2dc`。读取时尚无整批结论。本批修订均待 GitHub 托管验证。

## 播放中切换配音

[Chromium 第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17236064923)中，JSPI 字节码版已经保存了 16 组左右声道读数，随后 `movie.selectAudioStream(1)` 没有返回。`video-stereo-attenuation` 记录了以下时钟。两个播放器均可定位到 0 至 6 秒。

| 事件 | 页面时间（毫秒） | 影片时间（秒） | 数据状态 |
| --- | ---: | ---: | ---: |
| 旧播放器暂停 | 5016.9 | 4.027626 | 4 |
| 新播放器定位中 | 5089.2 | 4.027625 | 1 |
| 新播放器定位结束 | 5089.4 | 4.027624 | 4 |

脚本等待上限是 12 秒，播放器定位期限是 15 秒。最后一次时钟相差 2 微秒，无法通过 1 微秒的检查。旧报告没有直接记录浏览器内部的转换方式。将双精度秒数乘以一百万再截掉小数，连续做两次会得到表中的两个较早时钟。

[换轨](../../src/backends/video/browser/host.ts)继续保留暂停事件后的秒数，只对需要精确交接的定位选择[写入值](../../src/backends/video/browser/clock-seek.ts)。时钟必须能从整微秒原样还原，而且反向截断恰好少一微秒。只有下一个可表示的双精度数落在同一个可定位区间内、不超过时长、变化不超过 1 纳秒并且截断后正好得到原微秒数时才用它。只写一次。交接仍以原始时钟检查，精确识别整微秒相减时的浮点尾差。两微秒偏差、缺少新画面或暂停时图像变化都不能通过。没有延长等待时间。

- [时钟测试](../../tests/conformance/video-clock-presentation.test.ts)复现两次截断，核对空区间、区间端点、分数微秒、过早时钟和新画面未就绪的情况。
- [宿主测试](../../tests/helpers/web-video-lifetime.ts)的 `switch-microsecond-clock` 用双语编号影片停在 4027 毫秒，给旧播放器提供报告里的 4.027626 秒读数。新播放器实际执行定位。核对 12288 个 RGBA 字节、音轨、暂停状态和资源清理。它只验证受控交接。
- [脚本播放](../../tests/browser/video-playing-audio-switch.spec.ts)和[实际声道](../../tests/browser/video-audio-controls.spec.ts)保留自然播放时的取样。查看 `playing-audio-switch-clocks`、`video-control-handoff` 及 `video-stereo-attenuation` 的请求、时钟和波形。检查每次切换只有一个目标写入，若写入值发生变化，另查两个数的位模式是否恰好相邻。

## 换配音后暂停在第 10 帧

[Firefox 第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17237924613)的 JSPI 源码交错影片中，三次配音切换均成功，音轨依次为 1、0、1。最后一次交接从 1.282666 秒继续播放。在 1.453332 秒暂停，脚本设置第 10 帧，随后等不到返回值。播放器先停在 0.8333333 秒，约一秒后私下退到 2/3 秒，再回到 0.8333333 秒。三次均有 `seeked`。这个报告没有保存画面回调参数。

该片前两段时长只有声音。按 12 fps 向下取到 100 纳秒后，833.3333 毫秒仍在编号 7 的末尾，离编号 8 的起点约 33 纳秒。先前图层模式重试时只认前一个区间，随后静音重播也会因边界身份不明而退出。

- 只对图层按帧定位后的重试，检查标称帧时钟、相邻的两个唯一起点和原有取整规则。新提交可以是旧区间里的画面，也可以是被截断的下一个起点。仍要求时间有效、计数增加和定位完成。普通按时间定位沿用原区间。
- 如果两次都没收到画面，[静音重播](../../src/backends/video/browser/paused-seek.ts)可在图层背后寻找精确起点。恢复指定时钟后仍比对完整画面。暂停换配音保留[第 281 批](281-cutscene-opening-and-audio-boundary.md)用旧图像辨认边界的要求。
- [重试测试](../../tests/conformance/video-paused-seek.test.ts)重现三次定位，拒绝旧回调、重复计数、过期时间和邻帧，另测取消。[浏览器](../../tests/browser/video-playing-audio-switch.spec.ts)在三次切换后检查最终暂停位置、请求清理和画面提交记录。

同组单独用浏览器直接打开 `inherited.mp4` 的六个播放器都在 `loadedmetadata` 之后报错，数据状态为 1，首幅画面成功数为 0。六个元素均已释放。[独立校准](../../tests/browser/video-presentation-calibration.spec.ts)增加媒体错误码、错误消息和网络状态，仍要求能打开原始文件。[第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17237960626)通过了四项使用模拟器选轨后的同名游戏场景，分开统计。

[Chromium 第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17238480087)的 `edit-return-mixer` 已通过第一次返回片头和第二次被新定位取代的画面检查。给已取消的请求补送旧回调后，联合断言失败，缺少各个条件的值。[修订后的场景](../../tests/browser/video-host-lifetime.spec.ts)分别检查确实写入 1.043 秒、浏览器返回该秒数或它的整微秒截断值、迟到回调后读数完全不变。再查 1043 毫秒的公开位置、所有像素、不透明度、播放器连接、音频、地址和残留请求。仍需实际报告确认失败原因。

## 字体换入和卸载

[Chromium 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17238972243)在加入一个新字体后，`measureText` 的新调用已发生，字母 A 的宽度却是 13，测试文件在 20 像素字号下应为 18。可能是同一画布沿用了此前的替代字体。

[文字后端](../../src/backends/text/browser/graphics.ts)观察 Worker 字体集的顺序、对象、加载状态、字族、粗细、样式、宽窄和字符范围。即使总数不变，换入同名字体也会清除字宽缓存。下一次真正测量或绘制时更换测量和绘图上下文。外部字体存在时仍不写入同步字宽缓存。

[字体服务](../../src/engine/graphics/fonts.ts)将字体集变化通知[位图](../../src/engine/graphics/font-metrics.ts)，避免同一字符串直接复用上次测量。清理绘图缓冲不改变这项版本。测量尚未结束就换了字体时，只把结果返回给原调用者。[位图用例](../../tests/conformance/text-metric-cache.test.ts)核对清理、重入和再次测量。[Worker 用例](../../tests/browser/font-backend.spec.ts)检查替代字体、18 像素宽体、10 像素窄体和卸载后恢复，每次对照新绘图后端的边界和完整像素，并保留原先的重复命中和容量断言。

## 后台音乐

[Firefox 第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17237633166)的监听结果可分为两类。两种脚本后端、源码和字节码各一次。

- 嵌入页返回时，四次 `document.hasFocus()` 都为真，没有隐藏。混音器依次确认了两条音量为 25000 的失焦和恢复命令，脚本日志有 `focus-app:D` 和 `focus-app:DA`。原观察器只记录了可信的窗口 `blur`，缺了恢复事件。[页面已有恢复路径](../../src/backends/shared/page-focus.ts)还会处理 `focusin`。[观察器](../../tests/helpers/wave-focus-observer.ts)现在同时记录活动控件的 `focusin`。[嵌入页](../../tests/helpers/wave-focus-browser.ts)仅在文档从失焦转为有焦点、父页确认当前框架、事件可信、始终可见且实际控件获得焦点时接受该路径。失焦仍需窗口事件。
- 独立 Firefox 的四份记录都只有前台录音和 `ready`、`notes` 两条操作。发出新标签页快捷键后，游戏仍可见且有焦点，观察到的焦点事件、音量命令均为零。[独立测试页](../../tests/helpers/wave-tab-page.ts)改用托管机的真实鼠标点击临时笔记按钮打开空白标签页，返回时仅关闭它所打开的笔记。保留托管环境、回环地址、进程、标题和窗口焦点检查。顶层仍要有可信的可见性和焦点事件。两次往返均需核对音量变化、实际录音、游戏回调顺序、换曲以及主动暂停。
- [WebKit 第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17238408522)中四次 `swiftc` 都在第 36、47 行报错，窗口类不能直接捕获顶层 `guard` 绑定的地址。[macOS 宿主](../../tests/probes/wave-tabs.swift)从构造函数接收已检查的本地地址，加载和消息来源检查共用这个值。四次均未实际切换标签页。后续该项只代表托管机上的系统 WKWebView。
- Firefox 第 8 组另有一项字节码版环绕声菜单失败。接收过 460 个标签，日志中验证循环位置成功。第二次选曲有一对可信的指针按下和松开记录，坐标约为 (38, 31)，但没有下一首的标记。仍需检查 2 毫秒循环期间的输入排队和声音回调。

## 已收报告

新取回的 10 份测试事件包均核对发布的 SHA-256、提交、运行和尝试编号。各组实际开始及结束编号与计划一致，没有重试。累计分组已按浏览器和套件核对编号无重复。

| 第 284 批普通浏览器 | 本次新增分组 | 累计已收 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17238538287) | 4/4 | 1755 | 51 | 4 |
| Firefox | [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17239097766)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17237364310)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17236869548) | 7/8 | 1525 | 40 | 1 |
| WebKit | [4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17239796720)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17240235083) | 2/8 | 463 | 8 | 0 |
| 总计 | 6 组 | 13/20 | 3743 | 99 | 5 |

[前次记录](287-dialogue-video-and-save-recovery.md)之外，普通组还缺 Firefox 第 3 组及 WebKit 第 1、2、3、5、6、7 组。游戏库新增 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17238616289) 228/236、Firefox [第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17236944874) 113/122、[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17241045211) 114/114，合计 455/472。WebKit 游戏库尚缺。已收离线应用 46/46。

- 抽查 Chromium 的 `branch.ks` 第 15 行 `stackrestore` 及宏书签，分别遇到整数 0、1 转对象异常。Firefox 第 2 组的 `control-game-chapter.ks` 第 17 行 `load` 和[游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17238462181) PKZIP 自选入口的原版书签读回也有整数 1 转对象异常。追加光盘的章节映像缺失。继续对照[第 286 批](286-kag-bookmark-returns.md)。WebKit 普通第 4 组的四项原版存档均失败。
- Firefox 游戏库另有低内存字节码版重开时没有等到 `combinedPaths()`。普通第 2 组教程快进未抵达选择页，图层顺序场景完成了菜单恢复后没有等到转场设置结果。需对照第 285、287 批的内存、文字和控制台修订。
- [游戏专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/job/155206333497)和 [Node conformance](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/job/155206333565)分别达到 10 分钟和 20 分钟的作业上限。[Node integration](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/job/155206333645)退出码 143，读取时没有该组报告，不能据此确定中断原因。[工作流](../../.github/workflows/test.yml)将两个 Node 主套件的测试步骤限为 20 分钟，作业限为 25 分钟，给安装、清点和上传留出时间。先传含进程起止记录的 `node-reports-*`，再上传完整 `node-results-*`。缺失文件或汇总仍使核对失败。
- 详细报告中 Chromium 普通第 3、4 组及 Firefox 普通第 7 组核对了整包 SHA-256。Chromium 第 1 组、Firefox 第 2、8 组与游戏库第 1 组、WebKit 第 8 组按范围取回，核对作业、构建和相应成员的 CRC，未核对整包。Firefox 普通第 8 组 `results.json` 的 SHA-256 为 `2faf7b018b6d65b4fc971c7c3e24be143faaae1188934c67999397c4edae2cbb`。

[第 248 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149)第一次尝试对应提交 `a48631a0db038ca2d74b788bd9ca142fa9c08992`。新收 [WebKit 游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17240590186)通过 103/103，游戏库合计 637/639。普通浏览器仍为 18/20 组，4409 项通过、118 项失败、6 项跳过。离线应用 68/68。尚缺 WebKit 普通第 6、7 组。

本轮读取快照时第 248、284 批均没有整批结论。第 249 至 283 批和[第 285](https://github.com/fenghengzhi/krkr2-web/actions/runs/50317709342)、[286](https://github.com/fenghengzhi/krkr2-web/actions/runs/50322177204)、[287](https://github.com/fenghengzhi/krkr2-web/actions/runs/50326447061) 批仍在等待。本地只做源码、差异和已发布报告检查。本批执行验证统一交给 GitHub 托管机，后续批次取回结果。
