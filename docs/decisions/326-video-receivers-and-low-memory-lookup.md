# 第 326 批　影片状态回调和低内存字典

本批待 GitHub 托管验证。取回历史结果时，[第 325 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50764210119)在排队。上一次收集到的证据见[第 325 批记录](325-window-state-and-sparse-openings.md)。

## 合并启动器和低内存模式

[第 297 批 Firefox 游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17413868934)的 JSPI 低内存源码场景已经进入第一行对白。等待 `combinedPaths()` 超时，尚未点击路线或保存书签。详见[第 322 批](322-dialogue-fonts-and-chorus-cursor.md)。这次运行早于[第 298 批的等待阶段记录](298-dialogue-fonts-and-fragment-addresses.md)。当时的附件无法定位 Worker 停留的位置。下面的改动针对可以从源码确认的查找成本，尚无托管数据证明能消除这次超时。

`memusage=low` 在建虚拟机之前将 TJS 对象的哈希位数上限设为零。剧情类、全局对象和普通字典都可能有几百个成员，名称落到同一条链上，缺失的名字也要遍历这条链。按[原版查找规则](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/tjs2/tjsObject.cpp)，前三个链节点命中后位置不变，从第四个起移到链首，固定槽最后检查。`Array.assign` 可以读出这一顺序。

- [TJS 对象](../../third_party/tjs2/tjsObject.cpp)在低内存单桶对象达到 64 个成员时尝试分配一张表。1024 个标记位排除链中肯定没有的名字，64 个非持有指针记录候选节点的前一个节点。命中仍需核对成员标志、完整哈希及名称。冲突和失效的提示回到原链检查。删除时在释放成员值前撤销相关指针，清空、重建和销毁时释放表。分配失败保留普通查找。WASM32 上每张表的数据为 384 字节，另有分配开销，每个自定义对象增加一个指针字段。
- [原版与 Web 共用的脚本](../../tests/helpers/low-memory.ts)在 96 个选项上读取第三、第四和更深的成员，删除后再添加，逐对核对名称和值，再比较完整顺序。原有四项字典和图像上限的对照保持独立。覆盖 [Windows 配置](../../tests/probes/player-config-sdk.ts)、[浏览器图像缓存](../../tests/browser/graphic-cache-game.spec.ts)和 [Web 启动](../../tests/integration/low-memory.test.ts)。
- [两套内核的查找检查](../../tests/conformance/low-memory-lookup.test.ts)分别运行源码和字节码，读写 128、1089 和 96 个成员，比较正常与低内存配置。记录命中、排除遍历和活动表数量，删除成员时由终结器再次查表，清空和退出后核对释放。仍需复查[游戏库](../../tests/library-browser/combined-launcher.spec.ts)五秒内的真实控制台回复，以及重新打开游戏后的原始书签字节和剧情分支。

## 影片状态和实例

[第 299 批原版附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50677177341/artifacts/17420793755)中，普通转场与绑定检查收到 195/195 条记录，193 条匹配。`video-arguments-first` 和 `video-arguments-changed` 都在读 `movie.status` 时收到 `メンバ "status" が見つかりません`，未能返回原来计划的完整结果。[原版绑定](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/VideoOvlIntf.cpp#L442-L539)把状态写入 `onStatusChanged` 事件，[状态变化](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/VideoOvlIntf.cpp#L64-L137)可以同步或异步发送。

- [VideoOverlay](../../src/engine/tvp/video.ts)移除先前额外提供的只读 `status` 属性，游戏可以在对象和子类上定义自己的同名成员。原来直接读这个 Web 扩展的脚本需要改用 `onStatusChanged`。现有 Web 检查改用内部 `__videoStatus` 观察同一条解码器查询结果。实际音频、图层、帧号、时钟及状态回调仍单独验证。`__videoStatus` 不属于原版 API。
- [原版构造和销毁](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/VideoOvlIntf.cpp#L30-L61)持有窗口的动作接收对象，窗口和播放器可以分别结束。[视频服务](../../src/engine/media/videos.ts)现在将窗口保存在播放器的原生实例上。脚本改写 `__videoId`、`__videoWindow` 或同名函数后，控制、图层及事件仍跟随真实接收对象。帧回调开始时固定本次解码器编号，回调后按该实例的新状态检查准备播放、提示帧及交付确认。关闭窗口时断开图，随后允许读取仍然存在的影片对象。
- [共用参数对照](../../tests/helpers/video-arguments.ts)保留原有 19 个参数和对象错误，另查 21 个方法重绑到错误对象时的异常、状态成员缺失、子类自有状态和重绑后的坐标与提示帧。[同时播放两部影片](../../tests/integration/video-receiver.test.ts)检查两个窗口的图层像素、事件目标、单独暂停及各自释放。[真实影片](../../tests/browser/video-open.spec.ts)在切换、暂停、打开失败和重开时比较游戏回调维护的状态与解码器读数。

## 阻断构建的错误

[第 298 批 Tests 382](https://github.com/fenghengzhi/krkr2-web/actions/runs/50674795656)对应 `815fea28b3584767c688fd43f9c684be869b73e5`，最终失败。53 个作业成功 30、失败 4、跳过 19。[构建日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50674795656/artifacts/17420479985)和[工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50674795656/artifacts/17421552348)显示 `mp4.ts` 第 285 行的对象展开报 TS2698，应用、引擎和 Worker 都受影响。没有本次应用的浏览器执行结果。[第 299 批工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50677177341/artifacts/17421761346)有相同错误。两批的嵌套压缩包检查还报 TS7022 和 TS7024，后续[第 317 批](https://github.com/fenghengzhi/krkr2-web/commit/47df06f02e845c5e55e470a99bad5fce8ede42d8)已给分段读取结果加上显式类型，仍待托管确认。

[MP4 检查](../../src/formats/video/mp4.ts)现在从递归扫描直接返回是否遇到继承媒体地址的轨道。避免通过闭包改写初值为假的标志，仍然遍历后续分片并检查预算。[单音轨对照](../../tests/conformance/video-audio-track.test.ts)在带有继承地址的样片后追加样本数越界的分片。连续字节和稀疏 Blob 都应报错，且不能发布这份无效元数据。

## 新收托管记录

[第 299 批 Tests 383](https://github.com/fenghengzhi/krkr2-web/actions/runs/50677177341)对应 `651ded4b951a19e3f10a47a1b5e144e6594b5583`。取回时已列 34 个作业，成功 28、失败 3、执行中 3。后续作业和最终状态待收。

| 原版检查 | 第 298 批 | 第 299 批 |
| --- | --- | --- |
| Windows 声音 | [55/72 匹配](https://github.com/fenghengzhi/krkr2-web/actions/runs/50674795656/artifacts/17421037796)，17 项缺 DirectSound 驱动 | [55/72 匹配](https://github.com/fenghengzhi/krkr2-web/actions/runs/50677177341/artifacts/17420793755)，17 项缺同一驱动 |
| Wine 软件声音端点 | [72/72 匹配](https://github.com/fenghengzhi/krkr2-web/actions/runs/50674795656/artifacts/17420892777) | [72/72 匹配](https://github.com/fenghengzhi/krkr2-web/actions/runs/50677177341/artifacts/17422036273) |
| Windows 配置 | [12/12 匹配](https://github.com/fenghengzhi/krkr2-web/actions/runs/50674795656/artifacts/17422240242) | [12 项均报 EAccessViolation](https://github.com/fenghengzhi/krkr2-web/actions/runs/50677177341/artifacts/17421812745)，低内存两项在出错前已输出原四项顺序和缓存上限 |
| Windows 普通转场与绑定 | [193/193 匹配](https://github.com/fenghengzhi/krkr2-web/actions/runs/50674795656/artifacts/17421037796) | [193/195 匹配](https://github.com/fenghengzhi/krkr2-web/actions/runs/50677177341/artifacts/17420793755)，两项影片状态读取见上文 |

第 299 批的[透明转场](https://github.com/fenghengzhi/krkr2-web/actions/runs/50677177341/artifacts/17420793755)在 `ltAlpha-crossfade:start` 报 `EAccessViolation`，只有首条 `leaf` 匹配，余下 80 条缺报。配置和透明转场的进程退出码不能代替逐条结果。Windows 声音的 `HR=88780078` 也不使用 Wine 结果补齐。

新增四份浏览器日志，下载摘要、尝试号、运行与构建提交相符。计划、实际开始与结束的用例标识一致，没有重试。累计结果如下。

| 批次 | 范围 | 已收 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: | ---: |
| 278 | 普通浏览器 | 14/20 | 3914 | 104 | 6 |
| 278 | 游戏库 | 3/5 | 454 | 16 | 0 |
| 278 | 离线应用 | 3/3 | 68 | 0 | 0 |
| 297 | 普通浏览器 | 20/20 | 5560 | 22 | 10 |
| 297 | 游戏库 | 5/5 | 743 | 1 | 0 |
| 297 | 离线应用 | 3/3 | 68 | 0 | 0 |

[第 278 批 Tests 362](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573)取回时 79 个作业成功 41、失败 27、跳过 3、执行中 5、排队 3。[Firefox 普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17419961743)通过 231 项，KAG 宏目录、通知、返回、分支标志和文本单元各失败 4 项。[WebKit 普通第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17420967213)通过 233 项、AVI 颜色失败 2 项、跳过 1 项。[WebKit 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17421830213)通过 22/22。已收的 120 项失败中，按浏览器、套件、文件和完整标题对照，第 297 批同名通过 115 项，Firefox 影片校准 1 项和切页音量 4 项仍失败。

[第 297 批 Tests 381](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)最终失败，87 个作业成功 60、失败 24、跳过 3。最后收到的 [WebKit 普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17421467415)通过 237/237。普通浏览器中 Chromium 通过 1858、跳过 6，Firefox 通过 1852、失败 11、跳过 1，WebKit 通过 1850、失败 11、跳过 3。游戏库唯一失败为开头的 Firefox 低内存场景。

继续收取第 278 至 283 批和第 299 至 326 批。中断、跳过、未调度及缺少结果均不计为通过。
