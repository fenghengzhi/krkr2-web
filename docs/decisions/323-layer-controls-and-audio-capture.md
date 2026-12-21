# 第 323 批　菜单图层的输入、重绘与环绕声录音

第 323 批待 GitHub 托管验证。[第 322 批 Tests 406](https://github.com/fenghengzhi/krkr2-web/actions/runs/50751720573)取回时还没有最终结论。此前的数字见[第 322 批](322-dialogue-fonts-and-chorus-cursor.md)。

## 图层与窗口

游戏能给两个不同窗口的图层写入同一个 `__id`。旧实现有些方法按实际对象选择位图，另一些却按这个脚本字段设置尺寸、焦点或可见性。这会让一张菜单卡片接收点击，另一张响应事件。

- 对照原版[构造参数](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L397-L423)、[可见性](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L988-L1028)和[父图层](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L8510-L8543)，[Layer](../../src/engine/tvp/layer.ts)保留脚本可读写的编号。内置操作从接收对象的原生记录查找图层，`incontextof` 重绑后按新接收对象执行。图层状态保留构造时传入的窗口，动作字典使用实际图层作为 `target`。图层自己的 `__inputAction` 和 `__host` 不再截获内置调用。
- 对照[按键和焦点回调](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L8256-L8468)与[窗口焦点](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L1625-L1659)，在调用游戏代码前确认接收对象，返回后仅为仍有效的对象执行默认操作。`void` 和 `null` 可清除焦点。游戏动作仍能看到原参数，[默认按键处理](../../src/engine/input/service.ts)按 32 位键值、修饰位和首个 UTF-16 代码单元向父图层传递。
- [会话](../../src/engine/session.ts)和[图层服务](../../src/engine/scene/layer-objects.ts)使用对应的参数个数、窗口、图层及[转换方向](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L1674-L1696)消息。按原版[局部刷新](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L7839-L7863)处理位置、尺寸与有符号矩形端点，避免先经浮点数转换而丢掉大整数的低位。

[四个共用场景](../../tests/helpers/layer-controls.ts)进入 [Windows 原版对照](../../tests/probes/transition-sdk.ts)和 [Web 集成检查](../../tests/integration/layer-controls.test.ts)。后者在源码、字节码、直接和常规宿主路径上另设两个窗口，检查图像翻转、输入位置、焦点、按键、点击、模态、重绘、变更父层和销毁。另在[浏览器菜单](../../tests/browser/layer-input-booleans.spec.ts)的字节码场景互换两项的脚本编号，继续核对整幅画面、点击和 Tab 导航。[局部刷新检查](../../tests/integration/layer-redraw.test.ts)增加端点溢出情况。

## WebKit 录音

第 297 批两次环绕声失败的录音均为每秒 48000 帧、双声道各 12000 个样本。页面的音频时钟显示，整理样本耗时约 2.67 毫秒。测试端首次等待录音返回分别耗时约 9388 和 9226 毫秒，包含未完成的录音、等待混音器回执以及浏览器与测试端之间的数据传递。旧轨迹不能分离这几段耗时。两次都触及 4096 条事件的上限。

[页面端](../../tests/helpers/phase-capture-page.ts)在取得混音器回执后按小端 Float32 打包每个声道，通过 Base64 字符串交给 Playwright。[测试端](../../tests/helpers/phase-pcm.ts)检查长度和编码后还原全部样本，同时记录调用总时长和原始字节数。[往返检查](../../tests/conformance/phase-event-blocks.test.ts)覆盖双声道、负零、非有限值、损坏的数据和原有事件区间。独立启动的浏览器继续使用数组。未调整播放器、事件上限、标签顺序、采样断言或超时时间。后续需结合第 313 批的事件分块传递，复核两次暂停前的标签和积压情况。

## 本次取回的历史结果

新增五份浏览器日志均为首次尝试，核对了提交、运行、构建来源和下载摘要。各组唯一计划、开始与结束数一致，没有重试。以下数字只涵盖实际取回的记录。

### [第 277 批 Tests 361](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284)

提交 `7f46492bac2dc46c1490145fe62f86ee9b21e841`，最终失败。[WebKit 普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284/artifacts/17416025084)通过 195 项、失败 14 项。两项字体差异分别是宽度预期 18 得到 13、旋转文字装饰线在坐标 (295,258) 的透明度不同。原版 KAG 条件栈和控制属性各四项等待控制台回显超时，宏书签四项缺少预期的恢复消息。

- 已收齐普通浏览器 20 组，通过 5145 项、失败 156 项、跳过 6 项。游戏库 5 组通过 681 项、失败 24 项。离线应用 3 组通过 68/68。
- 按浏览器、套件、文件和完整标题对照[第 295 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532)，新增 14 项失败中有 13 项同名通过。累计的 180 项失败中有 171 项同名通过，2 项 WebKit JSPI 切页跳过，7 项仍失败。后者涉及 WebKit 旋转文字装饰线和带分片字幕的影片各 1 项、Firefox 影片校准 1 项和切页 4 项。

### [第 278 批 Tests 362](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573)

提交 `5698db68d5e3db05f6210f0c1b10434ad3fa24e6`，取回时没有最终结论。

- [加载和播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17415483824)的 35 份 TAP 报告共 1897 项，通过 1820 项、失败 77 项，无取消或跳过。其中 20 项缺少光盘会话资源，45 项将整数 0 或 1 转换为对象时出错。[工具类型检查日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17414808644)另有 7 处错误。
- 与[第 297 批加载和播放报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17411552066)按完整标题和出现次数核对，75 项有同名通过。其余两项为 XP3 内的连续 Ogg Vorbis 流。后续按两种内核、源码与字节码、播放与暂停时跳转拆成 8 项，均通过。保留第 278 批的原始结果。
- [Firefox 普通第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17416955903)通过 178 项、失败 1 项，跨标签页导出存档时等待数为 3，预期 2。[Firefox 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17415517552)通过 23/23。[Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17415667592) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17416370929) 的独立兼容性清单各通过 32/32。
- [原生活动](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17415721979)通过 25/25，[Wine 原版声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17415960273)通过 72/72，[运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17415583833)通过 6/6，[扬声器掩码对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17415650797)通过 12/12。每项只代表对应报告的结果。

### [第 297 批 Tests 381](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)

提交 `b9ae43f50c0d96375e9981aa6254ed7836f4a13d`，取回时没有最终结论。

| 范围 | 已收 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| 普通浏览器 | 14/20 | 4162 | 16 | 9 |
| 游戏库 | 3/5 | 495 | 1 | 0 |
| 离线应用 | 2/3 | 46 | 0 | 0 |

- [WebKit 普通第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17416116490)通过 226 项、失败 3 项。[延迟开场附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17416181286)中首次提交的背景为绿色 `[0,255,1,255]`，之后为蓝色 `[1,0,255,255]`。影片静音预播时对脚本报告位置 0，内部已到约 1.259 秒。恢复后取样时解码器已暂停在 0 秒，像素为红色 `[255,1,0,255]`。解码器恢复时的颜色不能证明首次提交正确。需复核第 302 批起的预播恢复记录。
- 同一组的两个交错视频选轨场景在等待就绪标记时超时。轨迹中两次等待耗时 12015 和 12380 毫秒，失败约 11 和 401 毫秒后的首份快照分别有 `window-attention-ready-11` 和 `window-attention-ready-1`。等待前的快照均无标记，无法据此判定是否在 12000 毫秒内出现。后续核对[第 320 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50744586205)增加的时间记录。
- [WebKit 普通第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17415177057)通过 226 项、失败 2 项、跳过 2 项。[录音附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17414899544)中 Asyncify 源码和字节码在首次间隔前分别有 3 和 110 条事件，其中标签 0 和 107 条。随后各收到 16 组、每组 256 条事件，队列峰值 4096，结束时已排空。两项均报 `Actual worklet event budget exceeded`。首次播放到按暂停之间约 12.8 和 13.2 秒。

## 后续核对

继续取回第 278 至 283 批和第 297 至 323 批。重点核对 Windows 原版四组图层结果、菜单重绘和键盘导航，复核环绕声录音、视频首帧和旋转文字的像素。未运行、运行中、跳过或中断的检查均不记为通过。
