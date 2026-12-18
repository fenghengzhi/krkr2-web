# 第 270 批　原版 KAG 的逐字绘制与鼠标命中

## 读一行对白

[原版 KAG 模板](../../tests/fixtures/compatibility/kag3_template.zip)的 `system/MessageLayer.tjs` 第 1257 至 1308 行逐字读取行图层的字体、测量字宽、绘制，再将行图层设为可见。注音还会临时改变字号。第 256 批处理了[单字解析和图层数值](256-dialogue-and-fast-forward.md)。本次继续处理每个字都会触发的状态读取和可见性操作。

- [TJS 桥接](../../native/tjs2/bridge.cpp)在参数恰好匹配时，从整数图层编号或原生 Font 实例取出编号。[图层服务](../../src/engine/scene/layer-objects.ts)按各自的编号查找同一份私有状态，返回已登记的弱引用。[运行时](../../src/backends/script/tjs-wasm/runtime.ts)核对 VM 和引用，原生侧重新检查对象是否有效，再将原来的绑定交还脚本。没有新增长期持有的句柄。脚本保留的字体字典、独立创建的 Font 和缓存的 Font 都能看到后来的更改。
- 状态读取不调用脚本、不转换参数。图层正在关闭、引用已失效、正在清理句柄、尚有依赖对象待清理、脚本暂停或取消、有未提交的写入或观察回调错误时，保留原有可挂起调用。测量和绘制本身仍通过宿主处理。
- 字体描述在量字和绘字时分别取快照。对最多 16 对字符串键与字符串或有符号 32 位整数值，使用每个 VM 内 256 字节的临时区，一次传回已枚举的成员。只在当前回复内同步复制 UTF-16 字符和整数，读取顺序和预算不变。实数、宽整数、对象、八位字节列、空值和更大的字典沿用逐项读取。旧内核缺少此导出时也走原路径。
- 原版 [SetVisible](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L988-L1007) 和 [SetEnabled](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L3256-L3286) 只在值改变时调用管理器。[Web 图层属性](../../src/engine/tvp/layer.ts)使用 TJS 的布尔转换，比较自身的标志。重复写入跳过焦点和指针检查，真实的状态变化仍由输入控制器处理。顺序等其他属性保持原行为。

## 交给托管运行器的检查

- [原生边界](../../tests/conformance/immediate-state.test.ts)比较普通和批量读取，覆盖暂停中的写入、无效接收者、失效引用、清理时重入、观察错误、整数范围、混合成员和循环字典。[会话](../../tests/integration/kag-text-units.test.ts)在 48 字中两次改变字号，检查测量、实际字形参数、像素遮罩、独立字体、清理失败后重试和停机时的所有权。Asyncify 和 JSPI 各跑源码和字节码，保留 `game-text-units.tap` 和 `game-text-units-jspi.tap`。
- [两页 XP3](../../tests/browser/kag-text-units.spec.ts)在同一内核上开启和关闭可选入口，检查原文、行列、着色像素和整幅 RGBA 摘要。`platform-pages` 记录每页累积计数。[菜单](../../tests/browser/layer-input-booleans.spec.ts)在实际指针下重复 48 轮可见与启用赋值，核对命中对象及次数，再通过鼠标、Tab、回车和全部像素检查选项。
- [原版 Introduction](../../tests/browser/kag-intro-reading-modes.spec.ts)保留单条回复 5 秒、选择页 15 秒、全程 180 秒及两遍历史内容的要求。在 F 键前和观察结束后记录[解释器调用计数](../../tests/helpers/dialogue-counters.ts)。计数采集失败只记入附件，剧情检查失败仍报错。未修改游戏包。以上待托管验证，尚无速度结论。

## 回收第 245 批

[Tests 第 329 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120)对应 `e46d280863c15678ee36160a88eddc422cebdd09` 第 1 次尝试。回收时仍在执行，第 246 至[第 269 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50262710505)在排队。本次按发布的 SHA-256 核对 10 份新日志，计划编号与开始、结束记录相符，无重试。下表合计[第 268 批](268-xa-movie-tracks.md)、[第 269 批](269-cross-version-bookmarks-and-layer-dumps.md)和本次已取回的分组，各行没有重复用例编号。失败和超时分列。

| 分组 | 已收计划 | 通过 | 失败 | 超时 | 跳过 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Firefox 普通 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17208572110)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17210417630)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17210293793)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17208876636)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17208361358)、[6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17208604378)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17209776831)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17208213727) | 1641 | 1565 | 75 | 0 | 1 |
| Firefox 游戏库 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17210457850)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17211082185) | 209 | 204 | 5 | 0 | 0 |
| WebKit 普通 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17209158331)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17210349020)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17208419634)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17208962661)、[6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17210965012)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17210988991) | 1241 | 1174 | 62 | 4 | 1 |
| [WebKit 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17210429006) | 22 | 22 | 0 | 0 | 0 |

WebKit 普通第 2、7 组和游戏库两组未计入。另按 ZIP 目录读取三份附件中的 `out/ci/results.json`，解压时核对成员 CRC，以下 SHA-256 只标识解压后的文件，未核对三份完整附件。

| 附件 | results.json 的 SHA-256 |
| --- | --- |
| [Firefox 普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17210332672) | `c0d12d7a0c24bef38cefb3ce81660dcdabbbf808764b6b11a67db72a01c641cd` |
| [Firefox 普通第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17209328495) | `be917dd9c94e5c5f0f0941dd711ec47d79e7e3dd294f81ffe7c0cbbd022e7318` |
| [WebKit 普通第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17210111905) | `7569915636069585895d311335298564cf17f907a13e2a352a929d7b96b7ca7a` |

- Firefox 两种后端都完成了第一次自动阅读。按 F 后，Asyncify 的第 133 次查询和 JSPI 的第 121 次查询分别在 83 和 48 毫秒后读到 `*about_kirikiri` 第 98 行第 39 列，跳过模式为 3。第 134 和 122 次查询在页面日志中只有发送记录。无法从这批结果单独判断是绘制、脚本调度还是回复延迟。
- Firefox 第 7 组中 14 项大影片在切换音视频流时等不到首帧，记录的目标位置为 1 秒。另 4 项在打开索引式 CUE 或压缩 ZIP 中的影片时超时。其余有 27 项影片和 8 项后台配乐失败。游戏库另有 4 项启动目录、1 项大影片失败。参见[大影片](260-large-cutscene-storage-and-selection.md)、[换轨](261-cutscene-rewind-and-language.md)和[后台配乐](255-background-music-and-activation.md)。
- WebKit 第 6 组有 9 项 Video CD 日志已到 `vcd-seek:2000:50:pause`，最后请求回到零秒，播放器停在零秒且已结束定位，画面时间仍为 1.970911 秒。另 1 项打开 `D:/MPEGAV/AVSEQ01.DAT` 时等待定位画面超时。4 项文字装饰在留下 7、8、10、10 组观察后超时。该组还有 1 项系统事件、2 项临时影片、12 项音频控制与换轨和 4 项影片时钟失败。参见[定位与停止时钟](266-video-pause-clock.md)。
- Firefox 和 WebKit 第 3 组各有 4 项 KAG 分支失败，参见[后续路线修订](250-route-shifts-and-saves.md)。WebKit 第 3 组还有 26 项旧影片失败，第 8 组有 2 项扬声器映射失败。以上历史结果尚未覆盖后续实现。
