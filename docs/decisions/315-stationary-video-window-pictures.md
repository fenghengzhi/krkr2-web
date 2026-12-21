# 第 315 批　暂停影片定位后核对窗口画面

本批待 GitHub 托管机验证。目标是游戏切换剧情图片时，脚本返回后能在窗口中看到这次定位得到的画面。只涉及同步命令返回的静止影片图层。

## 问题与处理

[第 294 批 Chromium 的 XVID](306-dialogue-font-removal-and-paused-pictures.md)和[第 295 批 WebKit 的 VC-1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156447700046)都出现解码器与画布的画面不同步。后者的 Asyncify 字节码用例已经确认视频元素和生产读回的像素完全一致，在原提交 `avi-color.spec.ts` 第 110 行比较游戏图层时读到绿色，期望蓝色。第 306 批先将图层合成提前到脚本继续之前，并给 Worker 一次刷新机会。浏览器页面与 Worker 各自处理刷新，Worker 的回调不能证明页面已取到新内容。

[会话](../../src/engine/session.ts)把本次成功提交的窗口编号传给[播放器](../../src/player/create-session.ts)。它在原有 Worker 刷新的同时，逐个等待[窗口画布](../../src/workers/window-surfaces.ts)的比对结果。两个绑定指向同一窗口时只需一次，未接受提交的窗口不加入。连续播放时的图层回调、解码器确认和帧限流规则都不变。

1. [Worker 端](../../src/workers/window-surfaces.ts)从合成后的窗口读取图像，包含游戏自身的叠加和缩放。使用[独立的二维画布](../../src/backends/render/window-picture.ts)读取，不转走仍用于显示的位图。小于等于 256 × 160 的窗口保留完整像素，其余窗口沿超出上限的维度按最近邻取样。单个图像至多 160 KiB。
2. [窗口通道](../../src/protocol/surfaces.ts)转移本次读回的缓冲区。回执必须匹配会话、窗口编号、画布连接代次和提交序号。消息不进入脚本队列。重新提交、重建、失去绘图上下文、关闭与取消会结束旧等待。
3. [页面](../../src/player/window-surfaces.ts)在刷新回调中读取实际窗口的画布。尺寸未更新或像素仍旧时继续等待，最多检查四次。页面隐藏、画布脱离文档、读取失败、120 毫秒定时器到期都会结束比对，返回未匹配。Worker 另设 160 毫秒定时器，断开连接时仍可继续脚本。定时器可能受线程阻塞或浏览器调度影响。
4. 只有相等才返回匹配。比对失败不改写游戏图像，也不把未观察到的画面算作成功。大窗口仍可能漏掉未取样像素的变化，读回相同也不能证明显示器已经完成刷新。浏览器缺少读回能力时沿用原有 Worker 等待。

## 验证范围

- [窗口通道用例](../../tests/conformance/window-surfaces.test.ts)控制画布读取、尺寸和刷新时序，检查最后一个字节仍旧、后续更新、隐藏、超时、重建后同一窗口、另一代连接、取消与销毁。大窗口验证传输大小，两个窗口的回复可以逆序到达。
- [脚本和字节码](../../tests/integration/video-checkpoints.test.ts)在定位回调里再次定位、撤销绑定或关闭影片，检查两个可接收窗口和仅第二个可接收窗口时交给播放器的编号。
- [XP3 过场](../../tests/browser/avi-color.spec.ts)使用 XVID 与 VC-1 影片，按原路线定位后再回到第 25 和 50 帧。每次点击后核对一次窗口匹配回执、递增序号和比对次数，并继续独立核对视频源帧号、时间、生产读回和两个 96 × 64 图层的全部像素。页面回执保存在各次取样记录中。

## 本次收回的历史结果

### 第 276 批

[Tests 360](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333)首次尝试对应 `e9dfeac72d93f1c23ef45473628cb31d9b2b2eee`。快照中 79 个作业有 39 个成功、12 个失败、3 个跳过、25 个未结束。

| 已核对的浏览器日志 | 通过 | 失败 |
| --- | ---: | ---: |
| [Firefox 普通 5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/artifacts/17399898215) | 173 | 1 |
| [Firefox 普通 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/artifacts/17400801386) | 224 | 4 |
| [Chromium 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/artifacts/17400230841) | 23 | 0 |
| [Firefox 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/artifacts/17399513748) | 23 | 0 |

[存档用例](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/job/156476976988)期望显示两个待保存文件，实际把错误日志也计入，共三个。参见[第 287 批的处理](287-dialogue-video-and-save-recovery.md)。[四个多轨影片用例](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/job/156476977016)在打开时报告 `Invalid MP4 chapter reference`。[独立过场作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/artifacts/17399523082)的章节标记对照失败，四个字幕场景均未通过。第 294、295 批同一浏览器、文件与完整标题下的上述五项均通过。第 295 批[独立过场报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17395829196)的四项字幕场景也通过。

- [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/artifacts/17399807405) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/artifacts/17399732537) 兼容性清单各 32/32。两个作业都在工具类型检查失败，[工具日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/artifacts/17399895079)中有七处错误。Node 主套件退出码 143。原版验证没有上传 Windows 玩家存档的预期目录。
- [游戏加载与播放专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/artifacts/17399931853)中的光盘场景 20 项都因缺失镜像而失败，其中源码 12 项，字节码 8 项。该作业还有加载与播放、寄存器生命周期、路线标志、两套文本单元、Vorbis 和 ZIP 失败，合计 73 条失败记录。按报告路径和完整用例名对照第 295 批[同一专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17396560252)，其中 71 条已找到同名通过记录。剩余两项 Vorbis 在后者按播放中和暂停后定位拆分，源码和字节码共四项通过，保留名称变更。
- 第 295 批实际生成两份会话镜像，源码版 415744 字节，字节码版 952320 字节。`game-disc-sessions.json` 中卷目录工具与内核核对均完成，`game-disc-sessions.tap` 通过 22/22。覆盖从追加章节盘读取旧文件和新文件、播放较早区段以及换盘失败后继续使用原盘。

### 第 295 批

[Tests 379](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532)首次尝试对应 `4fbd7c3a97d82c475c953ec7a4ea766867d916fc`。运行列表为排队，作业接口列出 85 项，65 个成功、14 个失败、6 个未结束。继[上一批](314-video-selection-deadline-and-native-firefox.md)后补收 WebKit [普通 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17399578869)、[普通 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17398724811)、[普通 5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17400032181) 和[离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17399433357)。连同第 276 批本次新增的八份浏览器日志均核对归档 SHA-256、构建和运行标识。计划、开始、结束的用例编号分别一致，没有重试。

| 本次新增日志 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| WebKit 普通 1 | 236 | 1 | 1 |
| WebKit 普通 4 | 247 | 0 | 0 |
| WebKit 普通 5 | 204 | 0 | 0 |
| WebKit 离线应用 | 22 | 0 | 0 |

第 295 批普通浏览器共收 16/20 组，4588 项通过、16 项失败、10 项跳过。游戏库 3/5 组，487 项通过、1 项失败。离线应用 3/3 组，68/68 通过。尚缺 WebKit 普通第 2、3、6、7 组和游戏库两组。

- [WebKit 第 1 组图像](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17399622800)中，`legacy-vc1.wmv` 的原片首帧时间为 0.04 秒。前三次定位到 0、1 和 2 秒，左右图层都和媒体元素一致。最后一条画面回调的 `presentedFrames` 为 6，媒体时间和当前时间均为 3.2 秒，`readyState` 为 4。目标为原片编号 79，中心像素 `[32,52,224,255]`。窗口的全部 102400 个通道值仍与上次采样相同，两个图层均等于原片编号 49 的解码结果，中心为 `[26,216,40,255]`。每个图层有 18278 个通道值与新画面不同。原 `cutscene-images.json.gz` 的 SHA-256 为 `0a7d7cd2a11cf39ada8b260dc3324386c6b009a78656f377c4640c19c2675c70`。旧记录无法进一步区分是尚未提交还是页面尚未更新。本组的旧版目录拖放用例跳过。
- [Chromium 第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17397416341)的短可定位范围片头在实际时钟 2.100954 秒释放第一次回调，读取的七个编号标记为 `[240,16,16,16,16,16,16]`，即图片 1。回零后媒体元素、生产路径读取和两个 64 × 48 图层均与初始图片 0 完全相同。脚本读数为 `pause|0|0|0|0`，一次帧回调为 `0/0/0`。失败发生在验证预先要求的图片 2 时。第 297 批已在[延迟片头场景](../../tests/helpers/video-delayed-opening.ts)等待实际目标图片后才释放第一次回调，仍待托管结果。
- [Firefox 第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17397710400)的 `held-edit-deadline` 附件没有分项时间，保留[第 314 批](314-video-selection-deadline-and-native-firefox.md)的判断。独立校准直接打开 `inherited.mp4`，六个解码器均没有交付首帧，六次报告错误码 3 和 `FFmpeg audio error`，全部销毁且原 URL 已撤销。此项观察浏览器对原始文件的处理，游戏选轨后重写地址的结果仍需单独核对。

本次取回时第 277 至 283 批和第 296 至[第 314 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50711892428)仍待调度。第 315 批走应用与兼容性验证，下一批收回已结束作业的结果。
