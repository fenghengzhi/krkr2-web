# 第 227 批　剧情对象的释放时机与过场配音

## 从第 223 批补收的报告

本次取回的两份构建信息均指向[运行 50102150338](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338)的第一次尝试，提交为 `023b48889747904ad93abbe4a93446ec78c69a5f`。两份日志都只有普通浏览器套件的第 3 组。其余分组仍待回收。[上次回收的 Chromium 和 Node 记录](226-packaged-chapters-and-media-seeks.md)保留原结论，取消的 Node 作业没有完整通过数。

| 第 3 组归档 | 通过 | 失败 | 失败分布 |
| --- | ---: | ---: | --- |
| [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/artifacts/17142488645) | 377 | 15 | 7 项暂停换配音，4 项继承地址 MP4，4 项双语 MPEG |
| [WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/artifacts/17145156460) | 378 | 14 | 4 项字幕，1 项音量，1 项暂停换配音，4 项继承地址 MP4，4 项双语 MPEG |

第 226 批推送登记时，第 223 批还在执行，第 224 至 226 批排队。本次没有轮询进行中的作业。第 227 批的代码和验收尚待 GitHub 托管运行。

## 游戏脚本中的对象何时释放

在 KAG 中用辅助函数把一个对象放入标签字典，下一次读取标签会清空字典。若该对象的终结器请求中断，终结发生的时刻决定了玩家能否读到下一个字符。第 223 批[原版与 Web 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/job/154484444389)的源码和字节码都重复得到以下结果。手动持有对象和提前整理空闲内存的对照当时均已匹配。

| 场景 | Windows 原版 | 第 223 批 Web |
| --- | --- | --- |
| 清空上一标签后读 `SECOND` | `\|ch\|1:1\|1\|E` | `1:0\|interrupt\|1:0\|1\|S` |
| 条件表达式中生成的临时对象 | `if\|YES\|1\|0\|done\|0` | `if\|YES\|1\|1\|done\|0` |

[原版执行器](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/tjs2/tjsInterCodeExec.cpp#L887-L906)在返回时清除栈上代理并归还寄存器，普通对象引用可留到寄存器被复用或[内存整理](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/tjs2/tjsInterCodeExec.cpp#L631-L713)。此前 Web 每次返回都立即清除所有值。

本批让成功返回的嵌套游戏函数保留池中尚未复用的对象引用。内置 TVP 类用单独的寄存器池，防止 Web 用 TJS 实现的原生操作意外占用游戏寄存器。归属在编译内置脚本时确定，不依据游戏提供的文件名。复用开始前先清理重叠区域，避免新脚本或字节码读到旧值。字符串、二进制数据和栈上代理在返回时清除。大于等于 1024 个槽的独立数组仍立即释放。最外层调用退出和异常展开会清理已归还的引用，这是 Web 在请求间的生命周期边界，与原版按覆盖发生的时点仍可能不同。[执行器](../../third_party/tjs2/tjsInterCodeExec.cpp) · [寄存器池](../../third_party/tjs2/tjsVariantArrayStack.inc) · [平台绑定](../../src/engine/session.ts)

整理时只有所属虚拟机能调用终结器，回调期间不持有注册表或内存池的锁。终结器重入使用独立数组。跨线程整理只释放已清空的块。新增[原生内存和线程检查](../../tests/native/variant-stack.cpp)以及 [Asyncify 和 JSPI 用例](../../tests/conformance/variant-stack.test.ts)，覆盖部分复用、终结器抛错、暂停与停止。两项 KAG 预期采用上表原版值。另加[延后中断](../../tests/helpers/kag-eof.ts)和[重复整理](../../tests/helpers/kag-live-tags.ts)的对照，仍要匹配实际 SDK 输出。[纯 TJS 字典对照](../../tests/probes/tag-release.ts)的首次独立结果也待回收。

## 换配音与恢复首帧

- Firefox 四个继承地址 MP4 用例都在打开时报告 FFmpeg 音频解码错误。第 223 批同类文件在独立 FFmpeg 读回中已通过。此次把可用有符号 32 位偏移表达的每个保留轨道改成以当前 `moof` 为基准，包含默认配音。若某个偏移无法表达，保留原有的继承地址计算。媒体数据、样本时钟和文件长度均不移动。新增核对每次分片起点到首包的偏移，继续用独立解码比较两条配音及全部画面。浏览器报错本身不足以证明具体的解复用原因。[轨道选择](../../src/formats/video/mp4-audio.ts) · [逐包验收](../../tests/conformance/video-audio-track.test.ts)
- Firefox 的一份暂停换轨记录显示，候选解码器两次播放到片尾，统计 144 帧，加载前注册的画面回调仍未返回。现在仅在实际结束后允许的那一次静音重播前重新注册，旧回调失效。仍要求真实画面通知、原有总期限、暂停位置及整幅画面一致。另四项双语 MPEG 均在操作者点过游戏内配音按钮后，等待测试控制台按钮稳定时超时。控制台改用回车提交，游戏按钮和声音验证保留。[首帧恢复](../../src/backends/video/browser/host.ts) · [静音重播验收](../../tests/browser/video-first-frame-recovery.spec.ts) · [游戏双语切换](../../tests/browser/video-audio-tracks.spec.ts)
- WebKit 一份双语 MPEG 记录中，静音预热的首次画面为 5.333 毫秒。私下定位到 45.333 毫秒后，画面计数由 1 变成 5，回调仍指向旧画面。内部恢复时，若样本起点落在两个整数微秒之间，优先选择同一样本内部的可定位时间，返回时仍检查首幅画面和原有时钟。WebKit 的零振幅、启动等待和暂停换轨问题仍需分别核对。[恢复位置选择](../../src/backends/video/browser/first-frame-recovery.ts)

## 旋转字幕

四项 WebKit 字幕失败的首个差异都在第 180612 字节。取回的一份原始画面中，270° 删除线样式有 4864 个文字像素，独立 Worker 和页面参考图均有 4865 个，差异位于第二个字母 V 的边缘。字形改用浏览器的旋转绘制，直角装饰线和边界仍按精确坐标计算。新增无装饰、单独下划线和两种装饰并用的 270° 用例。共十次整幅 RGBA 比较，未增加容差。实际差异是否消除要看后续托管结果。[绘制](../../src/backends/text/browser/graphics.ts) · [玩家点击切换字幕](../../tests/browser/text-decoration.spec.ts)
