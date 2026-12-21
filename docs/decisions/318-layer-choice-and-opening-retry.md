# 第 318 批　重叠菜单的点击判定和返回片头时的重试

本批待 GitHub 托管验证。以下原版行为依据固定的 2.32stable 源码，新增的 2.32r2 播放器对照尚未运行。

## 菜单的前后次序和鼠标事件

[原版图层](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.h#L561-L565)设置 `hitType` 和 `hitThreshold` 时只保存值。[位置判定](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L2747-L2880)先检查可见范围，再从最前的子图层开始，按图像偏移取遮罩或区域字节，最后让脚本的 `onHitTest` 选择是否接受。除这两种模式外，原版函数在矩形内直接进入回调。禁用的命中对象仍能挡住后面的按钮。

此前 Web 在更改判定属性时会执行一轮输入检查。游戏重设菜单、清空旧点击区域并填入新区域时，可能在更新中途收到悬停回调。子类若另有 `order` 属性，调用置顶或置底还可能误入脚本的 setter。

- [图层绑定](../../src/engine/tvp/layer.ts)根据实际接收对象处理点击判定、排序、名称与相关绘图设置。`bringToFront` 和 `bringToBack` 直接调整绑定图层的相对顺序，保留[原版切回相对模式的行为](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L1191-L1259)。其余图层接口仍有依赖脚本 `__id` 的地方。
- [会话](../../src/engine/session.ts)将排序和单纯的属性写入从输入检查中分离。相同绝对层级重新赋值时，仍检查相对次序是否改变，按实际变化更新画面。参见[原版的同值排序](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L1093-L1156)和[整体次序缓存](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerManager.cpp#L177-L181)。显式 `getLayerAt` 可以立即看到新区域，下一次指针事件负责更新悬停。可见性、启用状态和捕获沿用原有流程。
- [图层树](../../src/engine/scene/layers.ts)保留传入的点击类型。阈值和 `holdAlpha` 先取整数低 32 位，`absoluteOrderMode` 按布尔值转换。`htProvince` 仍只看区域字节是否为零。
- [TJS 桥](../../native/tjs2/bridge.cpp)与[运行时](../../src/backends/script/tjs-wasm/runtime.ts)对 `hitType`、`hitThreshold`、`joinFocusChain`、`showParentHint`、`face`、`holdAlpha` 和 `imageModified` 提供可选同步写入。只处理已完成 TJS 转换的整数。待写入存档、待释放引用、关闭中的图层及未实现该入口的宿主沿用原有调用。拒绝写入时保留原参数，宿主抛错后不重复执行。已完成的写入仍检查取消和脚本时间片。

### 检查方式

1. [共同脚本](../../tests/helpers/layer-hit.ts)覆盖阈值、图像偏移、区域字节、矩形命中、脚本拒绝、子类属性、重新绑定、参数不足、主图层排序与布尔转换。[Windows 对照](../../tests/probes/transition-sdk.ts)保留脚本摘要和逐项结果。
2. [Web 会话](../../tests/integration/layer-hit.test.ts)在 Asyncify 和 JSPI 下分别运行源码及字节码，比较普通与同步写入。移动鼠标后再修改菜单，检查重设期间没有进入或离开事件、下次移动的回调顺序和两处按下释放的实际选择。另查[写入顺序](../../tests/conformance/immediate-integer.test.ts)，包括未处理的存档、超出安全整数范围的数值、同步拒绝与抛错。
3. [浏览器菜单](../../tests/browser/layer-province.spec.ts)使用两张重叠按钮，改变区域图、临时重写脚本编号、交换顺序。核对六次真实点击的接收者及截图上的前景颜色。

## 从过场返回片头

[第 296 批 WebKit 普通第 3 组详细记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/artifacts/17408583601)里，三次 `prepare` 的脚本读数都回到了零，媒体仍显示图片 1，期望图片 0。三份回调记录均未丢弃条目，日志均包含 `Video opening seek presentation timed out`。表中时刻为媒体毫秒。

| 影片与脚本 | 准备画面时间及计数 | 再次定位前的时钟 | 首次定位 | 收到的画面时间及计数 | 第二次定位 |
| --- | --- | ---: | ---: | --- | ---: |
| WMV1，JSPI 源码 | 43，6 | 87.629 | 63 | 83，7 | 53 |
| VC-1，Asyncify 字节码 | 40，9 | 88.830 | 60 | 80，10 | 50 |
| VC-1，JSPI 字节码 | 40，9 | 90.828 | 60 | 80，10 | 50 |

第二次定位后直到超时都没有新的有效首帧提交。这一时序与[第 302 批](302-private-opening-recovery.md)处理的情况相同。第 296 批的记录没有证明当时游戏或页面处于暂停状态。

复核时另发现，[此前的暂停恢复](316-paused-frame-boundary-and-resume.md)尚未覆盖音频早于首张图片的片头、预播回到首帧，以及定位到第一个可寻址时刻。一次性定时器到期时若重试条件不成立，原来会失去机会。[浏览器宿主](../../src/backends/video/browser/host.ts)现在等游戏和页面都恢复后继续，保留同一个请求期限。收取中间画面的短等待仍可结束。真实回调先到、取消或到期都应撤销重试。

[VC-1 时钟检查](../../tests/conformance/video-private-opening.test.ts)重现 60、50 毫秒两次定位。分别在第一次和第二次等待期间隐藏页面并暂停游戏，核对两个恢复顺序、关闭和原请求迟到。要求访问 120 毫秒后以更高的提交计数证明 40 毫秒的画面，再检查回到零秒前后的完整图像。[浏览器检查](../../tests/browser/video-host-lifetime.spec.ts)在[实际解码器](../../tests/helpers/web-video-lifetime.ts)上用带 43 毫秒音频前导的编号影片，检查图层和混合模式的双重暂停、画面遮挡、恢复时的 12288 字节及中途关闭或另行定位。

## 历史结果增量

接续[第 317 批](317-conditional-music-and-silent-video.md)的第一次尝试记录。新增五份事件日志和两份 WebKit 详细归档，均按 GitHub 公布的 SHA-256 核对。事件记录的运行号、构建提交与尝试次数一致，计划、开始和结束编号相符，无重试。

- [第 277 批 Tests 361](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284) `7f46492b` 取回时有 41 个作业成功、22 个失败、3 个跳过、13 个未结束。新增 [Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284/artifacts/17408729753)通过 227 项、失败 8 项，[Firefox 普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284/artifacts/17408977509)通过 197 项、失败 12 项，[Firefox 游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284/artifacts/17408773143)通过 113/113。按浏览器、套件、文件及完整标题对照，新增的 20 项失败在第 296 批都有唯一同名通过记录。累计普通浏览器 11/20 组，3168 项通过、93 项失败、5 项跳过。游戏库 2/5 组，340 项通过、8 项失败。离线应用 2/3 组，通过 46/46。
- [第 296 批 Tests 380](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842) `3fdfbbb0` 取回时有 56 个作业成功、19 个失败、3 个跳过、4 个未结束。新增 [WebKit 普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/artifacts/17409650177)通过 238 项、失败 3 项，[WebKit 游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/artifacts/17409082304)通过 125 项、失败 1 项。累计普通浏览器 15/20 组，4347 项通过、17 项失败、9 项跳过。游戏库 5/5 组，通过 742/744。离线应用通过 68/68。尚缺 WebKit 普通第 1、2、4、6、7 组的完整日志。
- [WebKit 游戏库附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/artifacts/17408992549)中，JSPI 源码的拖放导入用例记录了 301 个输入文件。等待 `import-xp3-ready` 期间页面崩溃，未执行后续存档与目录重开断言。内核模块和 WASM 请求均返回 200。该用例在 05:01:10.642 至 05:01:13.295 UTC 期间运行，归档里的 WebContent 报告在 05:01:12.662 记录 `WebCore: Worker` 线程的 `EXC_BAD_ACCESS`，报告 SHA-256 为 `f42134d04661ef8045f1846390ff525f2e4747b887c8616952a682e908cddf41`。时间相符，但没有足够证据确认具体函数或原因。其余 11 个浏览器与脚本组合通过。

取回时第 278 至 283 批、第 297 至[第 317 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50733387181)待调度。本批采用完整验证，后续批次取回。
