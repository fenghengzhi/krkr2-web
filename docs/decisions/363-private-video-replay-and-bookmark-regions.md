# 第 363 批　过场首帧重试与选章缩略图

本批实现和新增用例待 GitHub 托管验证。下文的实测数据来自先前提交。

## 过场播到结尾仍未收到首帧

[第 333 批 WebKit 7/8 的附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17482342704)中，Asyncify 的 `video-readiness` 用例拦住真实的画面通知，检查 `open` 是否仍在等待。轮询先读到三次 0，约 4.92 秒后读到 2。结束时共拦住 2 次，取消了 1 次，待处理的只有编号 2。影片停在 1.5 秒的结尾，静音、暂停、未寻址，`readyState` 为 4，仍在隐藏的呈现区域，日志里没有打开成功的标记。旧断言要求整个过程中只能拦到一次。此例主动扣留了回调，无法推断正常播放时出现这一状态的频率。

- [首帧恢复](../../src/backends/video/browser/first-frame-recovery.ts)收到真实的 `ended` 后最多重播一次。若播放请求尚未结束或游戏和页面处于暂停状态，等恢复时再核对当前请求、片尾、暂停、静音和呈现区域。停止或被后一次打开取代的影片不能再启动。
- [浏览器视频宿主](../../src/backends/video/browser/host.ts)允许首次打开的覆盖视频和混合视频在原解码器上重试。元素必须仍在连接到页面且透明度为零的专用容器里。先停止此前的进度观察、取消旧帧回调，再在同一视频上登记新回调。保留原来的 15 秒期限。必须取得有效的浏览器帧通知并完成起始画面和时钟的恢复，才向脚本返回。首开覆盖和混合模式不因此取得更换解码器的权限。
- [停止和重开用例](../../tests/browser/video-readiness.spec.ts)分别检查登记、浏览器提交、取消的次序。允许首次登记、一次进度刷新和一次片尾重播，同时只能有一个有效请求。停止后全部取消。重开后补送过期通知，检查游戏只打开一次。
- [宿主用例](../../tests/helpers/web-video-lifetime.ts)在取得暂停的红色起始画面后放行预热检查，模拟暂停时帧计数为零，暂扣真实回调。时间、片尾事件、自动倒回和图片均由浏览器产生。两种模式逐字节比较 64 × 48 的 12,288 个 RGBA 字节和零时钟。无音轨的短片保留音量设置，实际音频输出保持为零。另一次一直扣留回调到第二次片尾，触发原期限并检查资源释放。失败时也保留时钟、回调和音量记录。

## 把选中的一行保存为缩略图

[选章用例](../../tests/browser/layer-transfers.spec.ts)滚动两次后点击第 6 章，点亮金色标记，在下一次窗口刷新前从主图层取出 72 × 14 的一行，写入 24 位 BMP。停止游戏后在新页面读档，检查整幅 96 × 64 画面的底色、选章条、子图层标记和四周留白。[重开助手](../../tests/helpers/web-window-attention.ts)复用相同的脚本字节。若重新生成脚本末尾的就绪标记，[游戏标识](../../src/player/game-identity.ts)也会改变，第二次启动将找不到原来的存档。

- [原版 PiledCopy](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L3859-L3901)先检查两端的主图像并按目标裁剪，最后复制颜色和遮罩。[原版 Complete](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L6197-L6252)对没有可见子层、图像原点及宽高与图层一致的来源直接返回主图。[Web 图层](../../src/engine/scene/layers.ts)在这一分支复用整图共享和重叠逐行复制，保留点击区域，不消费等待中的绘制或过渡。
- 需要合成时，[会话](../../src/engine/session.ts)在 `onPaint` 后、过渡完成回调前取得图像。[合成器](../../src/engine/scene/completion.ts)只为请求和图层相交的区域分配输出，按原图层横坐标对齐成对像素计算。负来源坐标留下相应边距。回调重入后仍使用已取得的画面和原目标裁剪，同时检查新的目标图像边界。
- [图层对照](../../tests/helpers/layer-transfers.ts)覆盖低透明度、负坐标、目标裁剪、借用方法和点击区域。[合成用例](../../tests/conformance/composition.test.ts)用相同请求在全尺寸目的图上生成对照，另检查普通和低内存模式下，从 2048 × 1024 的场景取得 3 × 2 区域时结果缓冲区恰为 24 字节，后续重绘不能覆盖它。这个数字只计算输出，完整过渡图、图层缓存和共享图像首次分离仍可能占用整图内存。

## 本次取回的历史结果

[第 362 批 Tests 446](https://github.com/fenghengzhi/krkr2-web/actions/runs/50908578314) 对应 `523638b8`，取回时为等待状态，首次尝试尚无作业。以下两次旧运行取回时仍在排队。本次新增的 8 份浏览器事件日志及 3 份附件均核对了 GitHub 所列摘要。按运行、尝试、提交、浏览器、套件和分组核对计划与结束记录，按文件、行号及完整标题去重。下表为累计取得的逐项记录。未取得的分组、取消的作业和整次运行的结论单独保留。

| 批次 | 套件 | 已收分组 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: | ---: |
| 283 | 普通浏览器 | 14/20 | 3897 | 124 | 5 |
| 283 | 游戏库 | 3/5 | 456 | 16 | 0 |
| 283 | 离线应用 | 2/3 | 46 | 0 | 0 |
| 333 | 普通浏览器 | 19/20 | 5605 | 44 | 9 |
| 333 | 游戏库 | 4/5 | 636 | 0 | 0 |
| 333 | 离线应用 | 3/3 | 67 | 1 | 0 |

### [第 333 批 Tests 417](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689) · `a8c27886`

- [WebKit 普通 6/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17483405100) 314 项通过、4 项失败。[附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17483126237)中，图层和混合模式的 `edit-return-stalled` 与暂停后恢复用例均在 10 秒内未到达用例规定的阶段。旧附件缺逐帧通知与写入时钟，无法定位是哪次返回寻址停滞。后续调整见[第 342 批](342-opening-replay-and-input-actions.md)。
- [WebKit 普通 7/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17482469316) 161 项通过、6 项失败。除文首的首帧用例外，另有 4 项 `vm-console` 摘要不符，后续见[第 337 批](337-kag-containers-and-game-diagnostics.md)。剩余一项为 Asyncify 字节码的混合模式换轨。[同组附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17482342704)记录选择文件和就绪标记在页面时钟的 305 ms 和 10,663 ms，标记可见。测试端等待标记 12 秒失败，尚未取得换轨读数。两端时钟缺少共同起点，保留启动失败。
- [WebKit 游戏库 1/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17482377932) 130 项通过。普通浏览器的 Chromium、Firefox 各收 1971 项，WebKit 收 1716 项。还缺 [WebKit 普通 1/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070645864)、[游戏库 2/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070646065) 和 [WKWebView](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070645073)。独立兼容清单累计通过 96/96，仍保留工具类型检查失败。

### [第 283 批 Tests 367](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071) · `0fdf7117`

- [Chromium 普通 2/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17483022190) 467 项通过、28 项失败。包括 20 项 KAG、3 项图层传送、1 项旧影片和 4 项原生存档。图层用例已绘制图鉴，在等待参数检查的结果标记时失败。第 333 批三种浏览器对应的旧版图鉴已通过 12/12，详见[第 362 批](362-native-transfers-and-scrolling-chapters.md)。
- [Firefox 普通 2/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17483142608) 200 项通过、17 项失败，含 16 项 KAG 和 1 项开场自动播放。[Firefox 普通 3/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17484000946) 228 项通过、20 项 KAG 失败。[Firefox 游戏库 1/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17481609983) 114 项通过，4 项自定义入口和 4 项光盘启动失败。
- [WebKit 普通 6/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17483573073) 223 项通过、9 项失败。4 项配音报告 `Invalid MP4 chapter reference`，4 项状态回调的停止时钟不符。[附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17485210021)中剩余的 Asyncify 源码用例在切到第二条配音时尚未开始注入首帧故障，第二个解码器寻址后读到约 4.232 ms，预期为 0，画面时间仍为 0。这项差异需要单独复核。
- Node conformance 已取消，Node 集成以 143 退出，工具类型检查失败。两批原有结论和缺报见[上次归档](362-native-transfers-and-scrolling-chapters.md)。
