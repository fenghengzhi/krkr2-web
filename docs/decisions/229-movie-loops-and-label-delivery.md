# 第 229 批　过场换轨、循环配音与连续声音标签

## 第 223 批补收的六份报告

六份构建信息都对应[运行 50102150338](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338)第一次尝试，提交为 `023b48889747904ad93abbe4a93446ec78c69a5f`。下表按当时的分组统计。未报告数按该组预告总数扣除有结果的项目计算。即使用例已有完整汇总，作业超时取消也保留原结论。

| 分组与报告 | 通过 | 失败 | 跳过 | 未报告 | 作业 |
| --- | ---: | ---: | ---: | ---: | --- |
| [Firefox 普通 1/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/artifacts/17148180724) | 376 | 16 | 1 | 0 | [超时取消](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/job/154484445467) |
| [Firefox 普通 4/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/artifacts/17148026741) | 246 | 62 | 0 | 78 | [超时取消](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/job/154484445795) |
| [Firefox 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/artifacts/17147966015) | 174 | 1 | 0 | 7 | [超时取消](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/job/154484446628) |
| [WebKit 普通 2/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/artifacts/17147036855) | 284 | 41 | 0 | 66 | [超时取消](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/job/154484445434) |
| [WebKit 普通 4/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/artifacts/17146359271) | 329 | 57 | 0 | 0 | [失败](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/job/154484445474) |
| [WebKit 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/artifacts/17147467979) | 134 | 0 | 0 | 48 | [超时取消](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/job/154484445559) |

仍需取回 WebKit 普通第 1 组。其他已取回的分组见[第 226 批](226-packaged-chapters-and-media-seeks.md)、[第 227 批](227-returned-registers-and-cutscene-audio.md)和[第 228 批](228-boot-disc-patches-and-paused-video.md)。本次没有用后续改动改写历史结论。

## 定位与改动

### 暂停影片与切换配音

Firefox 游戏库的 151,152,358 字节影片已按 Blob 打开，切到第二条视频轨后定位至 3 秒。约 3 毫秒后定位完成，媒体已暂停，`readyState` 为 4。80 × 60 解码图像里能读到蓝色背景和黄色标记，但最后一次画面通知仍是 0 秒、第 1 次提交。15 秒内没有新通知，游戏脚本停在定位操作。

Firefox 普通第 4 组另有 10 项大影片、16 项换轨和 4 项首帧恢复失败。部分记录显示换配音的解码器在预热后又进入隐藏容器，停在第 10 帧时，最后收到的通知仍属于预热阶段。对照中调整透明度也有无法收到通知的情况，尚不能归因于单一 CSS 属性。WebKit 普通第 4 组另有预热重播的首帧通知早于回到零点的定位结束事件。

- [视频宿主](../../src/backends/video/browser/host.ts)把换轨用的解码器留在透明且不接收输入的容器内，直至目标定位完成。暂停换配音仍要求时钟一致、实际画面通知和完整 RGBA 比对。预热后确实需要新画面时，可在同一位置重试一次，旧的回调失效。
- [时钟判断](../../src/backends/video/browser/clock-seek.ts)将原位重试扩展到混合器模式。按帧设置时单独处理 100 纳秒截断和浏览器时间戳舍入。按时间设置仍用原来的半开区间。未收到真实提交时，像素、时钟或定位结束事件都不能单独确认新画面。
- 隐藏的图层影片在静音预热自然结束仍无通知时，可重新注册并重播一次。重播已提交首帧且正在定位到同一时刻时，先等定位完成，再判断是否还需另一帧。保留原有超时和取消条件。

### 循环声音与大文件

WebKit 普通第 2 组的 41 项失败中有 32 项涉及旧影片。以 `legacy-msvideo1.avi` 为例，第一轮测得约 445、656 和 878 Hz。到 4.0168125 秒后回到开头，第二轮 0.21 至 0.78 秒仍测得约 878 Hz，0.89 至 1.23 秒又没有应有的 440 Hz。这段记录只说明该影片的循环异常。

现在[视频端口](../../src/backends/video/port-backend.ts)明确标识实际转码的影片。带音轨、自然播到结尾且开启整段循环的转码图层影片，复用同一个媒体元素、Blob 地址和声音连接，重新载入开头再恢复播放。游戏图层保留已有像素。暂停、停止和关闭可以阻止旧一轮恢复。普通原生播放、只改了扩展名的影片和分段循环沿用原路径。重新载入期间可能有短暂停顿。

WebKit 还在读取原始 CUE 扇区前报告临时目录不可用。原始扇区和压缩 ZIP 中的大影片需要可写的浏览器私有文件系统及 Web Locks。打开目录失败时，[播放器](../../src/backends/files/temporary-movies.ts)提供存储权限和空间提示，保留浏览器错误。相关用例改用一次性独立的持久浏览器配置，以实际读写文件。普通文件、连续 XP3 和 ISO 仍在临时上下文中验证。私密窗口或站点存储受限时仍可能无法播放。

### 声音标签与游戏输入

Firefox 的多声道用例里，2 毫秒的音乐循环每秒可发出 500 个标签。一份记录在前 1430 条消息中已有 1383 个标签，下一次按钮操作未出现预期标记，后续观测缓冲区溢出。仍需区分输入未送达和脚本处理积压。

[会话调度](../../src/engine/session.ts)保留每个事件的原生回调。只有在当前事件无需交接输入、确认回执或清理音视频，原生释放已完成，且未进入本轮收尾时，才略过空的清理与提交步骤。[多声道验收](../../tests/browser/wave-speaker-mask.spec.ts)一次核对一组标签名，继续检查每条消息与序号，保留缓冲区上限，另记录实际指针按下和松开的坐标。

## 下一批核对

1. [浏览器工作流](../../.github/workflows/test.yml)将 Firefox 和 WebKit 的普通套件各分为 8 组、游戏库各分为 2 组，每组一个 worker。Chromium 仍为普通 4 组、游戏库 1 组。三浏览器各有 1 组 PWA。合计 28 个浏览器作业，保持文件内顺序、单项时限和零自动重试。先核对精简日志中的 `browser-job.json` 和构建信息，再看完整附件。
2. [连续标签](../../tests/integration/wave-label-burst.test.ts)用源码和字节码分别检查 512 个编号标签、回调自行释放音源、后续标签取消和异步关闭。另查 `game-event-cleanup.tap` 中的声音与视频资源、事件收尾和端口行为。
3. [旧影片](../../tests/browser/legacy-video.spec.ts)单独检查第二轮静音段、首段音调、画面、循环通知及资源计数。[视频资源](../../tests/browser/video-host-lifetime.spec.ts)在真实片尾重新载入期间分别暂停、停止和关闭。[首帧恢复](../../tests/browser/video-first-frame-recovery.spec.ts)检查私有解码器的位置和显示状态。[大型影片](../../tests/browser/video-large-file.spec.ts)保留真实画面回调注册记录。[临时目录](../../tests/browser/temporary-movies.spec.ts)覆盖拒绝后恢复，以及退出、失败和取消后的文件清理。
4. Firefox 普通第 1 组仍有配乐标签顺序 4 项、图层顺序 4 项、原版教程 5 项、光盘配乐 3 项失败。继续对照后续批次的读档和章节进度。切换标签页后仍有浏览器保持焦点，未收到真实失焦事件的项目继续单列。

第 229 批等待 GitHub 托管验证。上表只列第 223 批的历史证据。
