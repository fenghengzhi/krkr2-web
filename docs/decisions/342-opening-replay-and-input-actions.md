# 第 342 批　过场倒回首帧与按键事件

本批实现及新增用例待 GitHub 托管机验证。下面的失败和计数来自更早的提交。

## WebKit 已把首帧送到游戏，静默倒回仍然超时

[第 331 批 Tests 415](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933) 的 [WebKit 第 3 组附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17453042226)记录了 JSPI、源码、Windows Media 场景中 `legacy-wmv1.wmv` 的一次失败。视频共 100 帧，第一帧从 43 ms 开始，音频从 0 开始。[原版 Prepare](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/VideoOvlImpl.cpp#L719-L751) 在处理首帧后暂停并倒回，不需要第二次图层通知。

| 阶段 | 原始记录 |
| --- | --- |
| 从 3200 ms 开始准备 | 合成器报告 43 ms、计数 6。读取时约 342 ms，画面编号 0，向游戏交付一次。 |
| 暂停后读到 89.039874 ms | 写入 63 ms 收到 83 ms 的画面，计数 7。改写 53 ms 后没有收到新画面。 |
| 临时跳往 123 ms | 收到 123 ms，计数 9。回到 43 ms 后直到原 15 秒期限结束都没有首帧回调。 |
| 超时清理 | 解码器时间归零，脚本读到 `0\|pause\|0\|0\|1\|0`，实际画面编号仍是 2。 |

`movie.json` 记录交付图像和引擎读回图像的 SHA-256 都是 `d73c9f9aa5f82c5d6140c5cdd3fe6d63315c99f5315f83d6b668abf3a9256e6a`，倒回后的解码图像则是 `b4bba0748a0282c4eed999497c81724c056cda4f93d6c046b6a5027cba49a0c6`。旧测试在核对两个图层前已失败，`layers` 为空。[影片浏览器测试](../../tests/browser/legacy-video.spec.ts)现单列交付编号，先核对两个实际图层的完整像素，仍要求停止的解码器显示对应源帧。

[第 339 批](339-paused-video-and-opening-clocks.md)已在精确边界没有响应时加一次区间中点请求，验证结果待收。第 331 批没有这一步，无法据此判断这次重试是否足够。本批处理最后一次中点仍然没有响应的情形。

- [画面提交检查](../../src/backends/video/browser/clock-seek.ts)把当前可达区间的判断交给持有媒体元素的[暂停定位代码](../../src/backends/video/browser/paused-seek.ts)。只有隐藏的 Layer 解码器可从音频起点附近静音重播。必须仍暂停在原中点，音频时间和完整第一帧可连续定位，且相邻两帧的时间戳都能唯一识别。重播前导最多 200 ms。
- [浏览器宿主](../../src/backends/video/browser/host.ts)沿用原操作的超时、取消、脚本时钟与两幅图的读回预算。静音期间同时关闭元素声音和输出增益，暂用半速。先注册画面回调，再启动播放并在同一轮回到音频前导。若先收到第二帧，允许在播放中再倒回一次。播放限时仍为 2 秒。页面和游戏暂停时交给原有暂停机制管理。
- 只接受比所有旧提交计数都高、时间戳准确指向首帧的新回调。在首帧时间前收到通知时延后读取。比较播放中和暂停回中点后的完整画面，再比较中点和公开时间的完整画面。任一步不匹配都不能用脚本时间归零来证明成功。可见叠加层和混合器仍走暂停定位。
- [确定时序用例](../../tests/conformance/video-private-opening.test.ts)重放 63、53、123、43、63 ms 的请求，覆盖回调迟到、旧计数、错误时间、跳帧、画面变化、超时和取消。[浏览器宿主测试](../../tests/browser/video-host-lifetime.spec.ts)使用[带编号的三帧影片](../../tests/helpers/web-video-lifetime.ts)，扣住全部暂停回调，检查移动时的静音、对外状态、恢复后的 12288 字节和单次图层事件，另在播放中关闭并检查回收。

## 游戏接收按键后，是否继续交给父图层

[事件宏](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/EventIntf.h#L195-L217)在创建字典之前检查参数数目。原版[窗口](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L840-L1055)和[图层](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L8073-L8508)的按键事件签名不同。图层先通知动作所有者，再按 `process` 决定是否执行[默认操作](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L3352-L3415)。例如，选章脚本可以接收回车并阻止父图层再次确认。

| 调用 | 窗口最少参数 | 图层最少参数 |
| --- | ---: | ---: |
| `onKeyDown`、`onKeyUp` | 2 | 3 |
| `onKeyPress` | 1 | 2 |
| 单击、双击 | 2 | 2 |
| 鼠标按下、释放、滚轮 | 4 | 4 |
| 鼠标移动 | 3 | 3 |

[共享事件生成代码](../../src/engine/tvp/action.ts)从实际接收对象取原生状态，缺参先报错，完整调用才取动作并保留返回值。脚本显式传入 `void` 也占一个实参，动作能看到原值，默认按键处理被抑制。多传的参数不进入字典。图层还检查焦点事件和转场结束，窗口检查拖入文件。影片沿用上批的窗口归属和空窗口行为。`onCloseQuery`、`onHitTest` 保留专用处理，Web 扩展的触摸参数仍然可选。

[原版 onFocus](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L8207-L8223)只检查一个参数却读取两项。手动只传一个时，Web 将缺少的方向保留为 `void`。Windows 对照避开越界读取，只查零参数和正常双参数的路径。

[共享脚本](../../tests/helpers/layer-controls.ts)新增四组，涵盖 25 次少传一个实参、绑定错误对象、含 64 位值的事件字典、禁用默认处理后不转换键值和父图层的实际响应次数。[Windows 原版](../../tests/probes/transition-sdk.ts)、[两套 Web 内核](../../tests/integration/layer-controls.test.ts)及[浏览器](../../tests/browser/layer-province.spec.ts)使用同一批公开调用。浏览器另在源码和字节码下各按两次回车，第一次只有窗口和按钮响应，第二次父图层还应各收到一次按下和释放。

## 第 331 批增量

[Tests 415](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933) 对应 `6f2ec897`，取回时共 89 个作业，62 个成功、24 个失败、2 个取消、1 个运行中。新增 [WebKit 普通 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17452844185) 245 项通过、1 项失败，[WebKit 游戏库 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17452548162) 130 项全部通过。合并[上批记录](341-compiler-pools-and-movie-events.md)后如下。

| 套件 | 已收组数 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| 普通浏览器 | 17/20 | 5096 | 49 | 10 |
| 游戏库 | 5/5 | 758 | 1 | 0 |
| 离线应用 | 3/3 | 68 | 0 | 0 |

游戏库仍有一个 WebKit 旧版 KAG 启动失败。普通浏览器的 Chromium、Firefox 按文件、行号和完整标题共有相同的 1959 个用例。WebKit 已收 5 组的 1237 个标题也逐组与 Firefox 相同。依此列出缺少 WebKit 结论的 722 个用例所在分组，保留实际状态。

| WebKit 普通 | 取回时状态 | 同提交 Firefox 清单 | 文件范围 |
| --- | --- | ---: | --- |
| [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/job/156803046579) | 运行中 | [235](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17446715392) | `font-candidates` 至 `kag-name-focus` |
| [5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/job/156803046581) | 未获托管机，取消 | [253](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17443208055) | `phase-vocoder` 至 `system-lifecycle` |
| [6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/job/156803046536) | 未获托管机，取消 | [234](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17444401155) | `system-messages` 至 `video-graph-controls` |

## 第 281 批增量

[Tests 365](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609) 对应 `97aaa753`。[Firefox 普通 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17453802328) 通过 232/248。16 项失败分属 KAG 通知、返回栈、路线标记和文本单元，各 4 项。[WebKit 普通 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17452503792) 通过 221/232，音轨移交 1 项、音轨选择 4 项、影片时钟 5 项和首帧恢复 1 项失败。

| 套件 | 已收组数 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| 普通浏览器 | 14/20 | 3876 | 115 | 5 |
| 游戏库 | 3/5 | 456 | 16 | 0 |
| 离线应用 | 3/3 | 68 | 0 | 0 |

普通浏览器和游戏库共 131 项失败，按浏览器、套件、文件和完整标题对照第 331 批，113 项后来通过，Firefox 的影片时钟校准 1 项与背景音量 4 项仍失败，WebKit 13 项没有对应结论。第 281 批仍缺 WebKit 普通 1、2、3、4、7、8 组和两组游戏库结果。历史失败、跳过、取消和缺少报告的项目均保留原状态。

[第 341 批 Tests 425](https://github.com/fenghengzhi/krkr2-web/actions/runs/50840069576) 取回时尚无最终结论。第 342 批合并提交到 GitHub 托管机，下次取回已有结果。
