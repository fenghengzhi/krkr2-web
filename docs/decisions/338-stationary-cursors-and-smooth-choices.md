# 第 338 批 · 窗口失焦后的光标和带平滑跳转的配乐

## 游戏光标

第 331 批的 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/job/156803046665) 与 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/job/156803046525) 各有 4 项自定义光标失败。都已走过 CUR 像素、ANI 时间表和第一次视频背景合成。按 F6 把游戏光标移到视频上后，再从控制台将 `Layer.cursor` 写为 `crNone`，第二次截图前仍留着一个光标。

[原版窗口失焦](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L2182-L2189)发出释放捕获通知。[绘图设备](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/DrawDevice.cpp#L233-L250)分别传递释放捕获与鼠标离开。真正的[离开消息](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L2137-L2149)才要求[图层管理器](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerManager.cpp#L529-L562)在无捕获时移出图层范围。设置[光标](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerManager.cpp#L210-L236)与[提示](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerManager.cpp#L259-L284)需要上一次送达的主图层坐标。

[输入控制器](../../src/engine/input/controller.ts)在窗口失去键盘焦点时释放捕获，保留指针位置和悬停图层。这样 `onDeactivate` 里仍可更新光标和提示。[窗口计时检查](../../tests/conformance/mouse-event-order.test.ts)在失焦后交换两项的位置，要求释放捕获、按原位置重新命中且不重复发送移动。真实离开、取消、暂停仍清除旧样本。[自定义光标测试](../../tests/integration/custom-cursor.test.ts)在同一虚拟位置隐藏、替换并移出光标。原有的[视频背景截图检查](../../tests/browser/custom-cursor-composition.spec.ts)维持原条件。

## 暂停配乐时切换剧情

[原版 StartPlay](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L2779-L2824)在判断暂停前填充一级缓冲。原版的[平滑跳转](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/WaveLoopManager.cpp#L308-L453)先读跳转点两侧的样本，并在到达切点时重新判断条件。[设置位置](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L2969-L3008)时，设备正在播放才会停止并重建播放队列。

- [混音器](../../src/engine/media/mixer.ts)原先会跳过包含任意平滑跳转的条件音乐。普通 Wave 现在对含条件的平滑跳转也按源采样率的八分之一预读，启动至多 4 个单元，暂停时沿用[第 327 批](327-kag-state-and-paused-music.md)的二级缓冲限制。实时定位先准备候选队列，成功后切换。旧队列和候选队列各自的混音缓冲都计入 64 MiB 上限。带变调滤镜的链仍由滤镜决定读入步长。
- [流式读取](../../src/engine/media/stream-pcm.ts)在预读进入渐变区间时，同时考虑源切点后和目标切点前的页。提前请求失败的分支只有实际用到时才转为必需读取。每个声部仍限制 16 页和 4 个未完成请求。[解码器](../../src/engine/media/filtered-wave-source.ts)缺页时保留已选的渐变，定位会清掉未完成的决定。脚本在渐变中改写条件时，下一次预读跟随实际解码位置。
- [跨页检查](../../tests/conformance/conditional-prefetch.test.ts)将四页分开交付，再检查 24000 帧双声道、标签顺序和位置。[混音检查](../../tests/conformance/wave-smooth.test.ts)对比等待期间切换标志和主动定位，并检查 384 kHz 八声道候选队列的内存计费与取消。
- [新乐句](../../tests/helpers/wave-smooth.ts)每句 125 个样本。河道分支将 8 个样本和 24 个样本分两段混合，山路分支经过曲尾的硬跳转。启动时预期排好 4 句河道，改标志并停留后排好 8 句山路。恢复前把标志改回河道并定位，预期第 13 句才回到河道。用[两套脚本内核](../../tests/integration/wave-smooth.test.ts)和[浏览器实际输出](../../tests/browser/wave-smooth.spec.ts)核对 PCM、脚本回调与标签。[原版 Wine 作业](../../tests/probes/wave-buffers-sdk.ts)另起一个 2.32r2 进程，用同一剧本核对预读计数、暂停位置和 13 句顺序。原版这里记录的是脚本观察，没有采集设备输出。第 338 批这些预期尚未验证。

## 第 331 批补收

[Tests 415](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933) 第一次运行，提交 `6f2ec897da6c4a74f7d1dbf2d265c013259c9df7`。在[上次记录](337-kag-containers-and-game-diagnostics.md)基础上新增 11 份浏览器日志、两份 Firefox 详细制品及 Node 覆盖清单。下载制品的 SHA-256 与发布记录相符，浏览器日志的构建、提交、尝试编号、计划、开始和结束用例身份一致，无重试。

| 项目 | 取回分组 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: |
| Chromium 普通 | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17444815344)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17442648711)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17443072037)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17443760663) | 1945 | 8 | 6 |
| Firefox 普通 | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17444680298)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17443592379)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17443208055)、[6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17444401155)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17443256970)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17443916070) | 1458 | 19 | 1 |
| Chromium 游戏库 | [全部](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17443614160) | 253 | 0 | 0 |

普通浏览器已收 10/20 组，3437 项中 3403 通过、27 失败、7 跳过。缺 Firefox 第 2、3 组与 WebKit 全部 8 组。游戏库已收 1/5 组。离线应用仍为两组 46/46。

1. 两个浏览器各有 4 项光标失败，另各有 4 项 [KAG 控制脚本摘要不符](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/job/156803046608)。后者已在第 337 批固定当时的原版脚本，待验证。
2. [Firefox 第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17442223699)另有 4 项条件音乐失败。四份 48 kHz、96000 帧记录中，第 6 次操作都先听到五句 `middle`，随后两份有一句 `next`、两份有两句 `next`，然后再回到 `middle`。旧断言假定用户点击恢复前从未经过 125 毫秒的解码周期。[设备时钟用例](../../tests/integration/wave-conditional-unit.test.ts)覆盖等待 0、125、250、1000 毫秒后再按原按钮，逐样本检查未满一整句的片段。[浏览器](../../tests/browser/wave-conditional-unit.spec.ts)用独立的 SLI 计数标志等待 15 句填满，要求暂停期间位置为零、没有可听标签和声音。恢复后前 5 句为 `middle`，后 10 句为 `next`，第 16 句服从两种不同选择。逐句核对音调、标签和脚本记录。
3. 同组原始 `inherited.mp4` 独立校准失败。6 个视频实例在 `readyState=1` 报错 3，均为 `FFmpegAudioDecoder` 音频错误。已释放全部实例并撤销 URL。走播放器选轨和地址处理的 `inherited`、`implicit`、`compact` 单音轨及双音轨场景在 Chromium 和 Firefox 各通过 24/24。保留原始校准失败。
4. [Firefox 第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17442608619)六份系统 Firefox 161.0 记录都完成 4 次切页、前 6 段声音检查和 `DADA` 通知，前后台振幅约为 0.5000 与 0.01563。暂停后等不到 `focus-paused:0`。末两次都点击屏幕位置 `(154,446)`。旧记录没有点击次数，尚无法确定是否发生双击。[原生切页场景](../../tests/helpers/wave-tab-page.ts)延长暂停录音到 1.25 秒，逐样本检查静音，记录真实鼠标事件的点击次数并要求三次独立单击。游戏按钮仍只响应 `onClick`。
5. [Node 集成覆盖](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17442551698)计划 284 个文件，已取得 142 个文件的记录。第 1 组[测试步骤](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/job/156803045894)运行 60 秒后以 143 退出，未上传清单。第 4 组准备失败。三种浏览器的[兼容作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/job/156803046057)均报 FLAC 变量重名，独立清单的 96 项成功不代表作业通过。[独立制盘](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/job/156803045235)的 VAT 1.50 镜像通过 udfinfo 与 Web 检查，Linux 只读挂载仍无法读取超级块。
6. [Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17440205971)原版脚本 77/77，六个缓冲项目的计数和路线都匹配。默认缓冲暂停后由 4 个单元增加到 12 个。[Windows](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/job/156786984344)原版为 60/77，17 项设备不可用，暂停定位观察也没有音频驱动。原版[静止指针项目](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17438968176)的菜单交换和脚本拒绝顺序完整，未覆盖本次新增的失焦场景。

## 其他历史结果

[第 280 批 Tests 364](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570) 补收 WebKit 普通[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17443365430)和[第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50301771570/artifacts/17444165667)。普通浏览器累计 19/20 组，5110 项中 4951 通过、153 失败、6 跳过，仍缺 WebKit 第 3 组。游戏库 3/5 组共 456 通过、16 失败，缺两组 WebKit。离线应用 68/68。合并普通和游戏库的 169 项失败，按浏览器、套件、文件与完整标题核对[第 297 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)，161 项同名通过、6 项仍失败、2 项跳过。两批分别保留结论。

[第 337 批 Tests 421](https://github.com/fenghengzhi/krkr2-web/actions/runs/50817006027) 取回时仍在等待。第 338 批与上述历史报告分开计数，仅在 GitHub 托管机运行，下一次取回。排队、中断、跳过和缺失报告都不计为通过。
