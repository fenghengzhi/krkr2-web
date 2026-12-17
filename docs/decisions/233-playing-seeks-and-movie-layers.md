# 第 233 批　配乐跳转和过场图层

## 播放中跳转到另一段配乐

[第 224 批 Firefox 第一组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17156789014)中，三次用游戏按钮跳到曲目第 40 秒后，录音都出现双声道连续为零的区间。下表的录音从 0 开始计帧，右端不包含在内。每次录音长半秒，输出采样率 48 kHz。解码页的位置按原曲目的 44.1 kHz 采样率计。

| 入口 | 曲目 | 录音中的静音区间 | 读完目标前七页后又请求的旧位置 |
| --- | --- | ---: | ---: |
| Asyncify 字节码 | CBR 2 | [2005, 15360) | 102400 |
| Asyncify 源码 | VBR 4 | [341, 17152) | 90112 |
| JSPI 源码 | VBR 4 | [0, 14464) | 90112 |

CBR 记录中，请求 24 已读过位置 102400。请求 28 至 34 读取 1761280 到 1785856 的七页，覆盖目标 1764000 和启动所需的样本。请求 35 又回到 102400，随后请求 36 才继续读 1789952。单个 MP3 解码器需要在相距很远的两段录音之间往返。此顺序与录音缺口同时出现，能否消除缺口仍要用新录音验证。

- [流式 PCM 缓存](../../src/engine/media/stream-pcm.ts)在准备跳转期间保留目标范围。其余空间优先给原位置接下来要播放的页，整曲循环时把曲尾接到曲首。普通播放继续按最近使用顺序淘汰。每个声音仍限制为 16 页，每页最多 4096 个采样帧，同时最多 4 个请求。
- [混音器](../../src/engine/media/mixer.ts)准备目标时暂停原位置的预读，仍按需读取当前播放、插值和循环所需的样本。提交后恢复滚动预读。取消旧操作只清理与它匹配的准备状态。
- [逐样本验收](../../tests/conformance/audio-source-seek.test.ts)从原位置 77263 开始，分批交付目标数据，检查播放到 96314 再向前 8192 帧的左右声道、提交后 40000 帧，以及旧页是否被重复读取。另测逆向跳转、短尾页、跨曲尾循环、乱序返回和迟到的取消消息。[浏览器录音](../../tests/browser/cdda-mp3.spec.ts)同时保留页请求顺序、静音区间、占用上限和独立音频频谱比较。解码慢到耗尽缓存时仍有中断风险。

## 让游戏回调读到当前画面

[Firefox 第四组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17156549418)里，两份 `video-frame-cue` 记录都停在第 12 帧，实际画面通知的时间为 1 秒，计数为 13。播放器复制图像时，媒体时钟仍在 0.978666 秒。复制结果和游戏画布的首像素都是绿色 `[0,255,11,255]`，暂停后解码器读到蓝色 `[1,0,243,255]`。

原版 [VideoOvlImpl.cpp](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/VideoOvlImpl.cpp#L679-L748) 在 `EC_UPDATE` 中更新两个图层，再调用 `onFrameUpdate`，最后检查脚本可能已改变的事件帧。脚本能在回调里读写图像，暂停时额外重画会覆盖它的改动。

[视频宿主](../../src/backends/video/browser/host.ts)只在图层模式、收到真实画面通知且其时间唯一对应媒体时钟的下一张图像时，才[推迟复制](../../src/backends/video/browser/layer-readback.ts)。跳过同一次刷新后检查时钟，若仍在上一帧，最多再等一次刷新。先收到新画面则处理新画面。暂停、定位、切换模式和释放时取消待复制的工作。片尾先处理已到达的最后一张画面，并等待游戏回调完成。时钟和刷新回调都不能凭空产生画面。

[浏览器场景](../../tests/browser/video-frame-cue.spec.ts)在实际 TJS 回调中分别读取两层的中心颜色，暂停后与解码器和两块完整的 64 × 48 图像核对。取消事件和片尾场景还要确认画面已变蓝。[调度验收](../../tests/conformance/video-layer-readback.test.ts)覆盖 21 毫秒的提前通知、时间相同的刷新、可变帧率、重复时间戳、取消和片尾。高帧率或解码器长期滞后时仍须实测。

## 切轨与窗口操作

- 16 个 Firefox 视频切轨用例都停在第三个视频元素打开独立参考影片时。一个记录中，第一个元素还有编号 5 的观察回调，第三个元素解码了 72 帧，播放器和独立观察者都没收到首帧通知。两者的因果关系未定。[独立观察器](../../tests/helpers/video-presentation-browser.ts)现在按元素撤销旧请求，保留同步换容器时仍连接的元素。[换配音](../../tests/browser/video-audio-handoff.spec.ts)增加两份只记录宿主回调的对照，复用同样的真实图像、配音轨和暂停时钟要求。[视频切轨](../../tests/browser/video-stream-selection.spec.ts)保留定位前至少两份请求的断言。停止游戏后两组都检查各解码器的待处理请求归零。
- 4 个 Firefox [窗口几何](../../tests/browser/window-geometry.spec.ts)用例都在点击第二个窗口时超时。菜单换行后画布只有 240 × 7，指定的 `(8,8)` 落在画布外。测试游戏改在创建菜单后申请 240 × 80 绘图区，核对实际画布尺寸，再按像素点击并检查脚本收到的坐标、活动窗口和前后顺序。第一个窗口原有的菜单换行、滚动条及坐标验证保持不变。

## 第 224 批补收结果

[运行 50106604812](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812)第一次尝试，提交 `7eb61a4a9e46e09ba742d8d2f22012b2abdcf2bf`。本次取回的六份归档均已核对 GitHub 公布的 SHA-256、构建、提交、运行和分组。收取时第 224 批仍在执行，第 225 至 232 批排队。以下计数仅适用于当时的分组。

| 本次取回的报告 | 通过 | 失败 | 跳过 | 未报告 | 作业情况 |
| --- | ---: | ---: | ---: | ---: | --- |
| [Firefox 普通 1/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17156789014) | 375 | 17 | 1 | 0 | 有失败 |
| [Firefox 普通 2/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17156860755) | 387 | 8 | 0 | 0 | 有失败 |
| [Firefox 普通 4/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17156549418) | 323 | 63 | 0 | 0 | 有失败 |
| [Firefox 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17158206703) | 177 | 0 | 0 | 9 | [超时取消](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/job/154564592389) |
| [WebKit 普通 2/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17157416639) | 258 | 39 | 0 | 98 | [超时取消](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/job/154564592420) |
| [WebKit 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17157093603) | 137 | 0 | 0 | 49 | [超时取消](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/job/154564592200) |

加上[已取回的 Firefox 第三组](232-launcher-messages-and-archive-paths.md)，Firefox 普通套件 1570 项中，1464 项通过、105 项失败、1 项跳过。

- Firefox 第一组还有 4 项 KAG 配乐、4 项图层顺序和 6 项教程失败。第二组有 4 项转场和 4 项鼠标选择失败。第四组有 48 项影片、11 项 Wave 和 4 项窗口失败。影片中有 9 项在参考文件清单比对时中断。4 项 Wave 前后台音量检查未观察到失焦，不能据此判定失焦后的音量。
- WebKit 第二组的 39 项失败包括 32 项旧影片、4 项转场、2 项多窗口图形和 1 项 KAG 菜单。最后一条结果为第 297 项 MIDI 乐器重播。Firefox 和 WebKit 游戏库最后一条分别是第 177 项分卷发行包和第 137 项指定名称 XP3。三份作业均达到 75 分钟上限，缺少结果的项目保留未报告状态。
- WebKit 普通第一组和第四组仍待回收，第三组未获托管机。后续批次已调整[浏览器分组](229-movie-loops-and-label-delivery.md)，需按提交与用例名称追踪，不能把不同批次的计数合并。

第 233 批的实现与新增验收待 GitHub 托管运行。`game-loading-and-playback.tap` 收集音频跳转结果，`game-video-layers.tap` 收集图层、事件帧和准备播放结果。浏览器另取录音、真实解码和窗口输入记录。
