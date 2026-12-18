# 第 287 批　对白字号、暂停画面与存档恢复

以下第 284 批数据来自 [Tests 368](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702) 第一次尝试，提交 `d43866e2bfafa3b4d316f6a38cc82859ad78f2dc`。读取时整批没有结论。本批修订尚待托管验证。

## 对白快进

[加载与播放报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17236690364)中，64 字快进在 Asyncify、JSPI 的源码和字节码上各得到相同的结果。测宽与绘制都只有 30 次同步命中，其余 34 次进入完整处理。零间隔定时器命中 64 次。四项描边对照都在检查同步绘制次数处失败。[Chromium 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17238162267)的 8 项对白游戏都画出了首屏，但 47 个字的字宽、绘字和普通调用标量快照合计只记录到 2 次，预期至少 94 次。

[字号属性](../../src/engine/tvp/font.ts)原先经 `Math.abs` 取绝对值。[TJS 的 abs](../../third_party/tjs2/tjsMath.cpp)会返回 Real。字形描述含实数时，[桥接](../../native/tjs2/bridge.cpp)无法把这份字典按字符串和整数传递。64 字的前半段使用这一属性，后半段直接将字典里的高度设为整数 16。旧报告只提供合计数，下一批会分段统计。

[原版高度和角度设置器](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L4675-L4704)先接收有符号整数。[高度属性](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L9750-L9768)和[角度属性](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L9850-L9868)直接返回该整数。本批在写入时取有符号低 32 位，再处理字号正负和角度余数。初始字号仍为 −12。最小有符号数的绝对值超出了 32 位正数范围，暂按原位型保留 −2147483648，仅检查读回，等待 Windows 实测。绘制尺寸限制不变。

- [共用输入](../../tests/helpers/layer-default-font.ts)增加负小数、字符串、大整数、零和两端边界。检查类型、数值及另一个图层。Windows 查看 `transition/comparison.json` 的 `defaultFont`。Web 对照原有的画布与输入位置提示。
- [快进](../../tests/integration/kag-text-units.test.ts)分别统计两段的测宽和绘制，每段都要命中 28 至 30 次。保留总宽、文字、后续标签、计时器、字形裁剪及共享副本的逐字节检查。描边次数在断言前写入两份 `game-text-units*.tap`。浏览器复查 `platform-pages` 的首屏和点击翻页后的完整图像。

## 暂停在不等长影片画面内

[Firefox 第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17236622889)有一项 JSPI 源码版 `vomOverlay` 失败。游戏设定第 2 帧，对外时钟为 166.6666 毫秒，应显示编号 1 的画面，区间从 1000/12 到 250 毫秒。实验扣住两次暂停回调，播放器用原图遮住解码器，回零后以半速静音播放。以下是 `vfr-seek-registrations` 中计数 35 的真实回调。

| 运行方式 | 已提交画面时间（秒） | 播放时钟（秒） | 结果 |
| --- | ---: | ---: | --- |
| Asyncify 源码、字节码及 JSPI 字节码 | 0.083333 | 0.245333 | 三项通过 |
| JSPI 源码 | 0.083333 | 0.083333 | 读取像素前报告已经离开目标样本 |

两个 DOM 时间相同，但 83.333 毫秒比精确帧起点早约 0.000333 毫秒。画面时间能够识别到编号 1，直接查找播放时钟仍在编号 0。原来遇到两个时间相等就跳过等待。

[画面读取](../../src/backends/video/browser/layer-readback.ts)现在先定位唯一的已提交画面，再检查媒体时钟是否仍在紧邻的前一幅内。沿用原有延迟机制。没有调整游戏公开时钟、采样区间、提交计数和超时。[图层测试](../../tests/conformance/video-layer-readback.test.ts)覆盖向下取整的时间、歧义和非相邻帧。[静音回放](../../tests/conformance/video-paused-seek.test.ts)加入时钟追上、已经跨过目标和等待时取消三种情况。成功仍须比较恢复前后两份像素，错误时钟必须在第二次读取之前被拒绝。浏览器另查 `vfr-private-playback`、`vfr-frame-seek` 和 `vfr-seek-registrations`。

## 两份中断的报告

[Node conformance 文件清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17237407079)共 297 个文件，293 个通过、3 个失败、1 个未结束，`coverageComplete=false`。事件记录显示 `video-clock-presentation.test.ts` 前 15 项已结束，第 16 项仅进入执行。[加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17236690364)的 `game-lettering-and-openings.tap` 也停在此项之前，无法推断后续项目的结果。另有 Node integration 退出码 143，读取时缺少该组完整报告。

[受控测试](../../tests/conformance/video-clock-presentation.test.ts)原来给 960 毫秒的相邻画面和 1000 毫秒的返回画面都发送计数 8，随后一直等待成功。播放器按既有规则拒绝了重复计数。现在先断言两次计数 8 均未交付，再发送计数 9，检查唯一交付和清理，并给该测试增加 10 秒时限。其余三个失败文件的事件分别是缺失追加光盘 15 项、缺失字幕章节 4 项及错误时钟下读取次数预期有误 1 项。前两组待复核[第 286 批修订](286-kag-bookmark-returns.md)。

## 存档与控制台

[Chromium 第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17236064923)中，第二个标签页占满存档限额后，第一页报告 3 个等待保存的文件。游戏改写了一个槽位并新建一个，提交失败还会触发错误日志。旧日志没有列出第三个文件的名字。

- [会话状态](../../src/engine/session.ts)保留总数，增加来自[存档覆盖层](../../src/engine/storage/save-overlay.ts)的游戏写入数。[界面](../../src/app/save-export.ts)单独显示等待写入的日志数量。游戏写过同一路径时仍视为游戏文件。文件名、数据库版本、事务和导出范围保持不变。[跨标签页测试](../../tests/browser/save-export.spec.ts)同时检查完整备份的两个游戏文件、错误日志、单独导出的新槽位和数据库原件。
- 另一次导入在第二个文件注入错误后，测试要求暂停中的脚本控制台可以执行。[恢复测试](../../tests/browser/save-storage-recovery.spec.ts)改为明确要求游戏已暂停、控制台已禁用且可以导出。失败后对比内存和数据库，手动重试后再次对比。重开游戏时计数应从导入的 4 增加到 5，路线文件必须与导入时相同。查看 `restore-rollback`。
- [Chromium 图层测试](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17238162267)两项 JSPI 场景已完成三幅图鉴的像素检查。随后测试分别未能在页面中找到缺参和空对象查询的结果。最后 200 条记录中有连续的 VM 异常转储。原先日志与返回值各走一个通道，大量消息可能在显示结果之后继续抵达并挤掉结果。历史报告无法证明实际送达顺序。
- [页面控制台](../../src/app/app.ts)现在让 Worker 将成功结果排在对应日志之后，使用同一条有序事件通道。程序直接调用 `evaluate` 仍只返回值。结果不进入 Debug 观察者、脚本可读的历史和文件。Worker 协议更新到 84。[浏览器](../../tests/browser/debug.spec.ts)发送 256 条日志后检查最后 199 条和唯一的控制台结果，导出文件要保留全部 256 条。[会话](../../tests/integration/vm-console.test.ts)另查连续提交、观察者次数和直接求值。

## 原版与 Web 的其他对照

[原版报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17233807832)的图形与转场 191 项均有记录，188 项匹配。两个图层树和一个旧参数警告场景均报缺少 `Debug.addLoggingHandler`。[原版输出](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/DebugIntf.cpp#L235-L288)可以把[图层树](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L1260-L1279)与[旧参数警告](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L7168-L7176)写入文件。

[原版脚本](../../tests/probes/transition-sdk.ts)按三段唯一的首尾标记采集日志，独立保留原始状态行、日志行与文件摘要。[读取规则](../../tests/helpers/layer-journal.ts)去除时钟、进程地址及警告的固定前缀，逐项核对剩余内容和顺序。日志缺失、重复或额外输出均不能通过。[Web 对照](../../tests/integration/layer-transfers.test.ts)同时检查文件输出和原有同步处理器，保留回调中改图、释放及抛错的测试。新增两项字号对照后，原版图形与转场计划为 193 项。

同包 ERI 49 项、MIDI 8 项、窗口输入 12 项均匹配，鼠标双击和滚轮观察完整。原版教程处于首个三链接选单，字体测量完整、绘图设备匹配。Windows 声音 55/72 匹配，另 17 项因 DirectSound 初始化失败 `88780078` 缺少有效观察。[Wine 与 PulseAudio](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17235027286)同一原版程序通过 72/72，三组波形缓冲的队列和路线也均匹配。两种环境分别计数。

## 第 284 批普通浏览器

新收 7 份事件 ZIP，均对照发布的 SHA-256、运行、提交、尝试、计划与实际起止编号。已收组内和同一浏览器的跨组编号无重复，重试为零。

| 浏览器 | 本次已收 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: |
| Chromium | [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17237378146)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17235654405)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17237114862) | 1319 | 34 | 4 |
| Firefox | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17237820129)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17235909882)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17237061433)、[6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17237960626) | 887 | 11 | 1 |
| 已收合计 | 7/20 组 | 2206 | 45 | 5 |

Chromium 第 2 组有 12 项 KAG 回调、船票和路线失败，另有 8 项对白、2 项图层和 4 项原版存档迁移失败。迁移源码版在点击 SDK 链接后出现整数 1 转对象异常。第 3 组有 2 项存档、1 项影片音量控制和 4 项字幕选轨失败。第 4 组有 1 项 `edit-return-mixer` 失败和 4 项失焦音量跳过。Firefox 有 4 项原版存档、2 项导出与恢复、4 项影片选轨、1 项变帧率时钟失败和 1 项拖放跳过。

[软件窗口专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17236316593)通过 26/31，四次登船读档均有整数 0 转对象异常，余下一项在暂停导出时等待控制台启用。[WebKit 兼容清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17236776333)通过 32/32，加上[前次取得的两份清单](286-kag-bookmark-returns.md)，独立兼容清单已收齐 96 项。专项与普通测试分开统计。

Firefox 第 6 组和软件窗口的详细报告均已核对整包 SHA-256。Chromium 第 2、3 组的详细报告按范围读取，核对作业、构建及所取成员的 CRC，未核对整包。两份 `results.log` 的 SHA-256 分别为 `ba96ba25152b43802e66bcb47c8e1059fc49eaf8b5343653885fc07db1cd0305` 与 `534e41a88c0d2aa188365de273d168bc05cd505c5d192bcba166be2e4997313d`。

## 第 248 批补收

[Tests 332](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149) 第一次尝试，提交 `a48631a0db038ca2d74b788bd9ca142fa9c08992`。新增 [WebKit 普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17236398421)通过 204/204，[游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17238147636)通过 110/110。均已核对整包摘要和所有测试编号，无重试。累计普通浏览器 18/20 组，4409 项通过、118 项失败、6 项跳过。游戏库 534 项通过、2 项失败。离线应用 68/68 通过。尚缺 WebKit 普通第 6、7 组及游戏库第 2 组。

读取时第 248、284 批均无整批结论。第 249 至 283 批的 35 次推送、[第 285 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50317709342)和[第 286 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50322177204)仍在等待。本批使用同一分支的累计验证队列，本地仅检查源码、差异和已发布报告。所有执行验证交给 GitHub 托管机。
