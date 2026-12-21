# 第 358 批　选项拖出绘图区后的松开事件

本批实现和新增用例待 GitHub 托管验证。玩家按住选章或存档链接后可以拖出游戏绘图区再松手。捕获鼠标的图层仍需收到松开通知，否则下一次输入可能继续送到旧按钮。

## 点击判定

[原版 WindowFormUnit](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L1757-L1860)把 VCL 的单击、双击、按下与松开分开处理。单击使用最近按下的位置，松开使用当时的实际位置。[绘图区大小](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L823-L843)来自主图层与实际缩放。[早期 VCL 消息处理记录](https://groups.google.com/g/borland.public.delphi.vcl.components.writing/c/0oRZMIcebTo)描述了主键松开时的客户区检查。本批据此选择左上边界包含、右下边界排除的规则。当前还没有这七次输入在原版 Windows 播放器中的结果。

- [浏览器输入](../../src/backends/input/browser.ts)按页面收到事件时的几何尺寸判断。画布位置先换算为可见区坐标，再用同一窗口中绘图区与可见区的相对位置判断内外。保留小数，避免微小的负坐标截成 0。窗口没有可用主图层尺寸或宿主没有几何报告时，以画布客户区为准。
- 主键按下与松开时都需要落在绘图区内才合成普通单击。中途经过外部后回到内部仍可点击。画布空白与有效图层分开，放大滚动时以完整绘图区为界。有效单击继续使用按下坐标，鼠标捕获、实际松开坐标和键状态照常更新。
- 浏览器在第二次按下时报告的双击仍先于第二次按下回调。更高的连按计数按普通单击处理，使用按下坐标。指针取消时清除尚未送出的计数和上一次位置。触摸主接触模拟的鼠标点击沿用同一边界，触摸事件单独保留。宿主直接提供的显式输入包与键盘模拟鼠标规则保持原样。

## 托管验证

1. [原版驱动](../../tests/probes/original-mouse-click.ps1)在 352 × 212 的游戏窗口内测试偏移 (16,16) 的 320 × 180 绘图区。新增的七次拖动在同一游戏窗口中完成，分别核对坐标和进程归属。[比较程序](../../tests/probes/mouse-click-sdk.ts)保留之前的双击和捕获各 24 行判定，另核对七次拖动的 32 行窗口与图层回调，以及正常退出。
2. [浏览器场景](../../tests/browser/mouse-click-origin.spec.ts)与原版使用[同一窗口及图层脚本](../../tests/helpers/mouse-release-edges.ts)。四边外各一像素都不能选路。两个有效角点按最初按下的位置依次选择左、右路线。随后从左侧拖到右下角外，检查按钮颜色、文件写入次数和再次启动读出的路线仍对应右线。
3. [输入协调器](../../tests/conformance/browser-input-coordinator.test.ts)分别检查鼠标和触摸的页面缩放、边缘小数坐标、移出后返回、按住时移动绘图区、实际缩放与滚动。另在 [Chromium 连续触摸](../../tests/browser/input.spec.ts)中检查跨按钮拖动、越界松开、下次有效轻触与焦点。
4. [原版 KAG 场景](../../tests/browser/kag-macro-directory.spec.ts)在选章和存档前各增加一次拖出取消。[交互记录](../../tests/helpers/kag-game-controls.ts)要求真实按下和松开分别位于画布内外。继续核对访问次数、宏调用、首次有效存档、重新打开时的书签字节与返回上级剧情。

## 历史托管结果

取回时，[第 357 批 Tests 441](https://github.com/fenghengzhi/krkr2-web/actions/runs/50891495687) 的 `914ab66a` 仍在等待调度。以下运行取自旧提交。核对七份新增浏览器日志、两份 Firefox 详细归档和 Node 覆盖清单的 GitHub SHA-256。七份日志的提交、构建来源、运行编号和首次尝试一致，计划、开始和结束逐项对应，未见重试。

### 第 333 批

[Tests 417](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689) 对应 `a8c27886`，取回时显示排队，登记 105 个制品。[Node 覆盖报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17475983346)记录 286 个集成文件中 214 个有结果，第 1 组缺报告，72 个文件没有结论。保留[工具检查失败和三组集成记录](357-window-registrations-and-chapter-handoff.md)。

| Firefox 分组 | 通过 | 失败 |
| --- | ---: | ---: |
| [普通第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17477336880) | 249 | 0 |
| [普通第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17476657756) | 250 | 0 |
| [普通第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17476838733) | 158 | 9 |
| [普通第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17475384021) | 240 | 6 |
| [离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17474198663) | 23 | 0 |

- [第 8 组详细记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17477555420)的六次切页都完成四次前后台切换，日志到达 `DADA` 与 `focus-paused:1`。前台和后台振幅约为 0.5000 和 0.01563，暂停时每声道 4800 帧的峰值均为 0。最后两次点击均在 (154,446)，没有收到 `focus-paused:0`。这次旧报告中没有浏览器的实际连按计数，无法确认是否为双击。[第 338 批](338-stationary-cursors-and-smooth-choices.md)已增加真实点击记录与较长的暂停录音。本批越界松开改动与这六项失败分开验证。
- [第 7 组详细记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17477131606)的四次条件音乐第 6 段录音均为 48 kHz、96000 帧。最初五句都是 `middle`，之后三份有两句 `next`、一份有一句，接着回到 `middle`。原始 `inherited` 影片的六个校准实例均在 `readyState=1` 报 FFmpeg 音频错误 3，结束时没有存活实例。另四项 KAG 日志在检查原版控制脚本摘要时失败，参见[第 337 批](337-kag-containers-and-game-diagnostics.md)。
- 普通浏览器已收 4/20 组，897 项通过、15 项失败。离线应用 2/3 组通过 46/46。游戏库尚无逐项日志。

### 第 282 批

[Tests 366](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957) 对应 `81de5bad`，取回时仍在运行。[WebKit 普通第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17476440610)新增 236 项通过、4 项原版存档用例失败。[WebKit 游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17476320357)新增 114 项通过、8 项失败，其中四项 PKZIP 自选入口没有等到控制台回复，四项多区段光盘缺 `source.iso` 或 `bytecode.iso`。

- 普通浏览器 19/20 组，5134 项中 4967 项通过、160 项失败、1 项超时、6 项跳过。仍缺 WebKit 第 3 组的 248 项。游戏库五组收齐，共 684 项通过、24 项失败。离线应用通过 68/68，独立兼容清单通过 96/96。工具检查、原版对照失败与 Node 中断记录保留。
- 按浏览器、套件、文件和完整标题匹配[第 332 批](RUN332)，此次新增的 12 项失败均有同名通过记录。第 282 批普通浏览器与游戏库共 184 项失败，对应 166 项通过、7 项仍失败、2 项跳过、9 项缺记录，单列的影片超时也缺对应结果。
