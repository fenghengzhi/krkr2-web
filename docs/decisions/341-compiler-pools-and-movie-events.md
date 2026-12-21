# 第 341 批　启动常量、影片事件与斜向装饰线

第 341 批实现和新增用例待 GitHub 托管机验证。以下问题来自[第 331 批 Tests 415](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933) 的 `6f2ec897`。取回时该批共有 89 个作业，61 个成功、23 个失败、5 个尚无结论。较早的报告和本次增量合并统计。

## 启动时的常量名错误

[WebKit 游戏库第 2 组附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17448824957)中，Asyncify 的旧版字节码场景在第一次 `launch(old)` 就失败了。`save-transfer-observations.json` 内尚无游戏观察，新版本输入未生成。清理阶段的“运行失败”是同一场景保留的页面状态。没有证据表明该次已经进入复制存档的流程。

清单、内核模块和 Wasm 都返回 200。`save-transfer-logs` 报错位置在[平台脚本](../../src/engine/tvp/constants.ts)第 24 行。根据原始反汇编，`clIdle` 使用值槽 254、名称槽 255，`clDeactivate` 使用 256、257。接下来地址 1057 的 `const` 和 1060 的 `spds` 都引用了槽 0，其中是整数 0。这里应把 15 写入 `clMinimize`。把整数作为成员名时引发 `Cannot convert the variable type ((int)0 to string)`。还无法区分错误发生在生成、移动还是执行指令的阶段。

- [TJS2 编译器](../../third_party/tjs2/tjsInterCodeGen.cpp)改由[编译上下文](../../third_party/tjs2/tjsInterCodeGen.h)直接持有常量。以逻辑下标从新到旧检查最近 20 个值，保留原有严格实数比较、字符串共用和复用顺序。追加时不再每 256 项搬动整个指针表。生成连续的执行表时保留原有调度检查，完整复制后才交给虚拟机。取消时局部数组和待提交常量分别由其所有者释放。游戏源码和原有平台脚本仍通过同一编译器。
- [新场景](../../tests/helpers/constant-pool.ts)使用平台原文，并生成 1537 个带独立名字的 64 位章节数值。从动态名称读回每一项，另查跨边界的绑定方法和共享数组。清空第一次的结果后再次从字节码执行。[浏览器](../../tests/browser/scripts.spec.ts)每套内核启动三次、导出真实备份，重新解析 `platform.cjs` 的字符串表、常量类型和赋值指令。`platform-assignment-*` 保留四条指令的位置和操作数。[直接检查](../../tests/conformance/compiler.test.ts)另用全新的虚拟机，连续三次在长声明之后制造语法错误，再读取正常编译的文件。
- [大脚本暂停与恢复](../../tests/helpers/compiler-runtime.ts)继续检查准备、编译和导出阶段的暂停及取消。成功恢复后再逐项检查 2048 段文本的长度、后缀和前缀顺序，保留 `checkedConstants`。历史制品没有这项计数，不据此补记通过。

## 影片与窗口的默认动作

[原版影片接口](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/VideoOvlIntf.cpp#L442-L509)转交状态、提示点、帧和脚本命令四类事件。[原版事件宏](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/EventIntf.h#L195-L217)先检查必需参数数目，后查找动作并转交结果。手动调用事件时，缺少参数与显式传 `void` 有不同结果。

- [影片绑定](../../src/engine/tvp/video.ts)和[影片服务](../../src/engine/media/videos.ts)直接传递最多两个已转换的参数。打开影片、设置循环、选择轨道、准备播放、逐帧检查和读取属性均免去临时脚本数组和宿主快照。事件使用内置字典，动作接收者仍由影片原生实例指定。动作的属性取值只执行一次。保留动作返回值、绑定对象、64 位字段和脚本异常。
- [三个共用场景](../../tests/helpers/video-arguments.ts)在两个窗口间重绑事件，检查五种参数不足、动作返回的字典、抛错和全局 `Array`、`Dictionary` 被替换时的行为。[Windows 对照](../../tests/probes/transition-sdk.ts)将 `videoActions` 与原有无效构造场景分开计数。[双影片集成检查](../../tests/integration/video-receiver.test.ts)从打开到接收画面和暂停都保持替换，检查两个窗口的像素、动作目标、解码器释放和传递的参数类型。[浏览器](../../tests/browser/video-open.spec.ts)在真实多轨影片首次播放和点击期间保留游戏的全局对象，继续核对声音、画面、暂停和重开。

## WebKit 的字体与声音

[普通第 1 组附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17450021274)包含以下两项失败。另四项自定义光标在 `custom-cursor-composition.spec.ts` 第 222 行仍见一个标记，对应[第 338 批](338-stationary-cursors-and-smooth-choices.md)处理的场景。该修正待验证。

**字体。** `font-backend-result` 记录了 80 组，72 组通过。8 组差异全部在 45°。40 个带阴影的组合用同一张画布改变读取范围，均未出现字节差异。改换画布尺寸后有 6 组差异，其中字号 24 的删除线在 (270,270) 的透明度分别为 230 和 229。另两组不带阴影，字号 96，删除线与字形相交的 (314,314) 单画文字两次均为 129。两张有色对照图中均能看到红字和蓝线，合成透明度分别为 182 和 181。

[浏览器文字绘制](../../src/backends/text/browser/graphics.ts)为斜向下划线、删除线和两者同时启用的情形采用相同的画布范围，按实际样式裁出原有返回尺寸。若合并范围超过 4096，仍按当前样式的有效尺寸绘制。直角方向沿用原来的轴对齐矩形。游戏中由字体服务生成的阴影继续走自身的蒙版合成。

[装饰线检查](../../tests/browser/font-backend.spec.ts)继续逐字节比对完整画面，并检查三种斜线组合是否共用相同的画布尺寸及原点。尺寸不同的两张参考图现在允许在斜向装饰处互有差异，前提是两张单独画字的图在差异点完全一致，且单独画线能确认该处有线或阴影。文字和删除线交叠时要求保留相同的单独字形覆盖率，并由有色参考分别复现各自的透明度。实际输出必须精确匹配同尺寸、同原点独立绘制的结果，仍检查居中参考、放大画布和裁切边缘。没有给像素差值设置宽容区间。

**声音。** 静音按钮用例等待 `lifecycle-media-ready` 超时，未到按下按钮的步骤。最后一份页面快照已有 160 × 80 的窗口、视频元素和 493312 帧声音，电平约 0.30。影片有 176 次范围读取，其中从 14:29:19.094 至 14:29:26.343 UTC 没有新的范围请求。现有记录不能证明是解码、网络还是调度导致等待。

[加载脚本](../../tests/helpers/media-browser.ts)新增声音已播放和影片已打开两个进度点。[按钮用例](../../tests/browser/activity-controls.spec.ts)从声音就绪起实测一次，再在影片播放且时钟已经推进后重复。每次按住至少 350 毫秒，要求按住时音频设备帧数实际增加，松开后静音，第二次点击恢复非零电平。`worklet-presses` 和 `media-clock` 分别记录两次操作与媒体事件。尚无本批启动延迟的实测结论。

## 已取回的历史结果

### 第 331 批

[WebKit 普通 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17447969624) 通过 248 项、失败 6 项、跳过 1 项。跳过的是旧式文件系统目录入口用例。[WebKit 游戏库 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17449398577) 通过 122 项、失败 1 项。两份日志的构建来源和运行编号一致，有开始、结束和终止记录，无重试。合并[前次记录](340-layer-fades-and-window-actions.md)如下。

| 套件 | 已收组数 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| 普通浏览器 | 16/20 | 4851 | 48 | 10 |
| 游戏库 | 4/5 | 628 | 1 | 0 |
| 离线应用 | 3/3 | 68 | 0 | 0 |

还缺 WebKit 普通 2、3、5、6 和游戏库第 1 组。

### 第 281 批

[Tests 365](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609) 对应 `97aaa753`。补收 14 份无重试的完整分组日志，合并前次记录后如下。

| 套件 | 已收组数 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| 普通浏览器 | 12/20 | 3423 | 88 | 5 |
| 游戏库 | 3/5 | 456 | 16 | 0 |
| 离线应用 | 3/3 | 68 | 0 | 0 |

- Chromium 普通 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17449163704)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17450264338)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17450405467)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17450586424) 共 1740 通过、46 失败、4 跳过。[游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17448099763)通过 228/236。
- Firefox 普通新增 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17450846012)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17450238225)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17447944741)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17450485171)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17449458288)，累计 1501 通过、40 失败、1 跳过。[游戏库 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17451087843) 与 [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17452786871) 合计通过 228/236。
- WebKit [普通 5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17452102098) 通过 182/184，[离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17448917934) 通过 22/22。尚缺 Firefox 普通 3、WebKit 其余七组普通和两组游戏库报告。

普通浏览器和游戏库的 104 项失败按浏览器、套件、文件和标题对照第 331 批，97 项后来通过，Firefox 影片时钟校准一项和背景音量四项仍失败，WebKit 的两个存档场景尚缺同名结果。保留原来的失败记录。

[第 340 批 Tests 424](https://github.com/fenghengzhi/krkr2-web/actions/runs/50834841412) 取回时尚在等待。第 341 批只交给 GitHub 托管机运行，等下一次取回。排队、取消、缺失、跳过和未运行的项目均不计为通过。
