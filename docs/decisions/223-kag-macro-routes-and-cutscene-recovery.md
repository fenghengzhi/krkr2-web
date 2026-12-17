# 第 223 批　宏生成的剧情选项与过场恢复

## 剧情选项的目标

原版 KAG 处理 `[choice *]` 时，先把宏参数复制到标签字典，再写入标签名，最后才把剧本游标移过 `*`。游戏给标签名定义了写入函数时，函数可以读到这个星号，也可以切换剧本。Web 版此前提前移动了游标。现在写入返回后才从游戏留下的位置继续解析。对只有读取函数的脚本属性，原版会忽略写入返回的拒绝状态。游戏写入函数主动抛出的异常仍会中断解析。[原版宏转发](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L2059-L2080) · [原版属性赋值](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L2231-L2237)

原版 SDK、源码与字节码共用四个新增场景，覆盖游标、跨文件重入、只读属性和异常恢复。浏览器验收使用原版 KAG 模板，选项的目的地由宏转发期间读取的字符决定。玩家进入分支后保存进度 7，推进到 99，再在游戏内和重启后分别读档。[共享场景](../../tests/helpers/kag-parameter-setters.ts) · [游戏内选择与书签](../../tests/browser/kag-parameter-setters.spec.ts)

第 222 批原版 KAG 的 147 项对照中有 145 项匹配。该批 Web 验收跳过，以下 Web 结果取自[第 200 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709)。`eof-finalize` 在清除上一标签后读到字符，Web 版先收到中断。`live-condition` 在读到选项时，原版记录 0 次对象终结，Web 版记录 1 次。[原版寄存器池](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/tjs2/tjsInterCodeExec.cpp#L887-L906)与 [Web 版](../../third_party/tjs2/tjsVariantArrayStack.inc)对返回的临时槽位有不同的清理策略。本批保留原有严格判定，新增两项压缩空闲内存后的对照和一项显式释放对象的对照，合计 154 项。仍需用同一次构建核对终结的时点。[EOF 场景](../../tests/helpers/kag-eof.ts) · [条件场景](../../tests/helpers/kag-live-tags.ts) · [双端原始输出](../../tests/probes/kag-sdk.ts)

## 键盘焦点与动态按钮

第 222 批在只有根图层的窗口中查找下一个焦点，原版对照在报告该项前异常退出。测试脚本尝试从图层子类里创建第一个按钮，这个作用域内的 `Layer` 会被继承的构造方法遮蔽。本批改用 `new global.Layer(window,this)`，并记录回调异常发生在创建、配置还是转交焦点的步骤。公开调用一返回就重新抛出异常，其他独立对照仍有机会执行。原有 13 个焦点场景的预期保持不变，修订效果待验证。[焦点验收](../../tests/helpers/layer-focus-result.ts)

## 暂停配乐时改变播放位置

第 222 批在 Wine 的原版播放器中先暂停并启动条件配乐，再把播放位置设为第 1200 个采样点。暂停和刚恢复时读到的位置均为 0。最先收到的标签仍为原乐句的 `middle`，随后的定时器读到 400。Web 版现在保留这类条件配乐已经解码的声音和待发标签，后续解码才采用新位置。播放中定位与停止后重播仍走各自原有流程。一次观察无法确定原版设备缓存区的长度，也无法证明两端播放的每个采样值相同。[声音对照](../../tests/probes/sli-sdk.ts) · [混音器](../../src/engine/media/mixer.ts) · [条件配乐验收](../../tests/conformance/wave-conditional-unit.test.ts)

## 暂停时跳转与切换配音

第 200 批 WebKit 的四组 VC-1 记录都在首次跳帧时停住。媒体时钟已经从 0 跳到 1 秒，最后一次画面通知却仍指向 0.04 秒。WebKit 可以省略当前位置上的重复定位。现在，图层模式下暂停的影片完成定位后一秒仍缺画面通知时，播放器可在后台移到一个可定位的相邻样本，再返回一次。游戏只接收返回后的目标画面。返回时必须同时核对媒体时钟、画面计数、呈现时间和目标样本，整个操作共用原有超时。[历史 WebKit 报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323880548) · [WebKit 定位处理](https://github.com/WebKit/WebKit/blob/4d05d732e5a84f32675bef4cc135a2e7a9269a87/Source/WebCore/platform/graphics/gstreamer/MediaPlayerPrivateGStreamer.cpp#L630-L642) · [真实解码与逐像素验收](../../tests/helpers/web-video-lifetime.ts)

同批 Firefox 的八组暂停换轨中有六组失败。第二次切回原配音时，候选播放器静音播放到片尾仍未提交首帧。现允许这个候选播放器在收到实际结束事件后静音重播一次。切换仍需恢复原时钟并逐字节比较整幅暂停画面。新增浏览器场景会扣住第一遍播放的通知，检查候选播放器的输出保持静音，再核对第二遍的画面和两张游戏图层。上述两种恢复方式的实际效果有待托管结果确认。[历史 Firefox 报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323880304) · [Firefox 从结束状态重新播放](https://github.com/mozilla-firefox/firefox/blob/d065a04bc5610f496762935dee56604a78b91b51/dom/media/mediaelement/HTMLMediaElement.cpp#L5268-L5280) · [换轨验收](../../tests/browser/video-first-frame-recovery.spec.ts)

## 转换旧影片时的颜色

第 200 批同一份 MS Video 1 过场转档在独立解码时中心像素为 `[23,206,31]`，WebKit 读回 `[58,211,32]`。对没有颜色描述、使用 40 字节标准位图头的 16 位 MS Video 1 AVI，本批将实际解出的 RGB555 按 sRGB 位图处理。扩展位图头可能携带颜色信息，验收另用 V4 和 V5 头检查这条边界。[转换器补丁](../../native/legacy-media/rgb-bitmap-colors.patch) · [扩展头样本](../../tests/helpers/legacy-video-colors.ts)

对于最大 720×576 的 MPEG-1、MPEG-2 和 ASF 中的 WMV3，只有解码为 8 位 YUV 4:2:0、原色、传递函数及矩阵都未指定，且没有全范围或单独颜色配置时，才采用 Windows 标清视频的兼容假设。输出声明有限范围、BT.601 矩阵、BT.709 原色及传递函数。验收分别检查 MP4 和 H.264 码流的声明，并核对画面编号、颜色、时间与音轨。另有七组短片检查分辨率边界和部分颜色声明。旧 VC-1 末帧与参考值相差 20 毫秒的问题仍待核对。[微软的 8 位视频色彩转换说明](https://learn.microsoft.com/en-us/windows/win32/medfound/recommended-8-bit-yuv-formats-for-video-rendering) · [独立解码验收](../../tests/conformance/legacy-media.test.ts)

第 200 批的 VC-1 末帧在独立解码记录中为 3980 毫秒，转档后为 4000 毫秒。本批保留普通转档和时间断言，另用同一输入记录 WebAssembly 转换器的解封装、解码和编码时间。两次输出的每个视频包必须有相同的摘要、时间戳和时长，便于把差异定位到具体步骤。[历史转档作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323878414)

## 托管记录

[第 207 至 222 批的合并运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50095760285)对应提交 `c7d7221`，最终失败。

- [旧影片转换器](https://github.com/fenghengzhi/krkr2-web/actions/runs/50095760285/job/154453964191)在 `mov.c` 和 `ffmpeg.c` 拒绝了两处插入补丁。[生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50095760285/job/154460649573)未取得转换器，依赖它的 Node、浏览器和游戏加载作业跳过。本批修订插入位置的上下文，保持 `--fuzz=0`，并在失败时收集拒绝的补丁。
- [工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50095760285/job/154453964507)失败。本批修正画面编号读取函数的回调参数，并在读取媒体类型前检查资源是否为浏览器的 Blob。
- [Windows 原版 SDK](https://github.com/fenghengzhi/krkr2-web/actions/runs/50095760285/job/154453964659)除 KAG 两项差异外，图层与转场对照在 `focus-panel-outside` 后异常结束。178 项中 156 项已报告且匹配，22 项未报告。声音对照匹配 55/72，其余 17 项返回 `DirectSoundCreate` 错误 `0x88780078`。本批在 Windows 托管机记录音频服务状态，尝试启动未禁用的服务，并[枚举 DirectSound 输出](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/ee417545%28v%3Dvs.85%29)。设备记录不参与通过判定。
- [Wine 与 PulseAudio 的原版 SDK](https://github.com/fenghengzhi/krkr2-web/actions/runs/50095760285/job/154453964239)声音对照 72/72 匹配。两个带根目录分隔符的 XP3 输入在 Windows 与 Wine 都匹配。这个结果仅涵盖原版读取，Web 版游戏内切章仍待验证。

第 223 批继续使用 GitHub-hosted Actions，过场转换作业增加 MPEG、Xvid 和双配音输入。下一次运行时取回本批结果。
