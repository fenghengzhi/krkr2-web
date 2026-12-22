# 第 395 批　弹窗中断、存档确认和章节按键

本批待 GitHub-hosted Actions 验证。以下旧提交的运行记录单独列出。

## 一个按键只回答一个问题

[存档选择器](../../src/app/storage-selector-view.ts)提示文件已经存在时，会把焦点从文件名移到“覆盖”。按住回车时，下一次自动重复就可能按下刚获得焦点的按钮。另一个入口是游戏计时器在玩家编辑文件名期间创建了同名存档。引擎重新检查文件后，提示会在第一次提交返回时出现。

- [网页对话框](../../src/app/game-dialogs.ts)拦截自动重复的回车与 Escape。输入法组合、文本编辑和方向键沿用原处理。覆盖提示出现时，第一次 Escape 或浏览器的取消请求只撤销这次覆盖选择，回到文件名，保留目录和筛选条件。再次主动取消才向游戏返回取消。仍允许明确按下“覆盖”按钮，实际写入前的路径和存在性检查不变。
- [实际存读档场景](../../tests/browser/storage-selector.spec.ts)在包含 `existing.kdt` 的目录中，分别在确认覆盖和退回编辑时保持按键按下。检查没有提交、游戏仍被阻塞、文件名和筛选条件没变。随后继续用原有的按钮保存和读取字典。[浏览器对话框检查](../../tests/browser/system-dialog-host.spec.ts)让首次保存收到同名文件错误，核对新提示与两次取消的响应。[连续输入场景](../../tests/browser/system-dialogs.spec.ts)还要确认第二个输入框仍保有自己的初始值。
- [菜单的页面按键监听](../../src/app/game-menus.ts)先于对话框收到键盘事件。同页有两个播放器时，一个游戏的菜单会看到另一个游戏的按键。现在菜单跳过系统对话框内的输入，菜单项也不会接受自动重复的回车或空格来决定下一次选择。普通游戏按键和菜单内的方向键不受这条限制。
- [两份独立的游戏](../../tests/browser/menu-players.spec.ts)分别使用源码和字节码。在港口选中“继续”后，让山顶游戏弹出姓名输入框。Escape 应只取消输入并恢复原选项。另在山顶选中序章时保持回车按下，等焦点回到港口后再发重复按下。两份存档应分别记录 `Harbor:1` 和 `Summit:2`。

以上是 Web 端对重复按键与覆盖确认的处理选择。未对 Windows 原生文件框的键盘自动重复做逐事件比较。

## 子窗口已打开，父调用却没能进入脚本

[第 389 批工具日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17535796139)只有一条 TS2554。`tests/conformance/modal-loop.test.ts` 第 55 行传给观察函数的参数缺少弹窗种类。[测试辅助代码](../../tests/conformance/modal-loop.test.ts)现在转交进入或退出阶段及其种类，逐步检查窗口、菜单、移动窗口、系统对话框和编辑器保存时允许接收输入的窗口。

核对这条调用链时发现，宿主发布父窗口、注册菜单或设置焦点的过程中可以同步进入另一个弹窗。若父调用在取得脚本执行机会前失败，直接从栈中移除父层会违反退出顺序。只取消它再等待脚本退出也会出错，因为此时没有对应的脚本会执行 `Modal.end`。

[模态循环](../../src/engine/scheduler/modal-loop.ts)为打开失败且没有进入脚本的记录保留清理责任。先取消相应范围，等有调用者的子层自行退出，再从栈顶逐个清理。已经进入脚本并等待子窗口的父调用仍保留自己的结果和退出步骤。编辑器保存回执只能完成相应的宿主保存请求。清理抛出异常时继续释放可清理的上层，再一起报告原错误与清理错误。

[窗口](../../tests/conformance/window-modal.test.ts)、[菜单](../../tests/conformance/menu-modal.test.ts)、[系统对话框](../../tests/conformance/system-dialogs.test.ts)和[窗口移动](../../tests/conformance/window-move.test.ts)分别检查父调用失败后，子层仍有自己的退出机会，主窗口恢复输入，旧请求不能改变下一次选择和移动结果。另有先进入脚本再取消父菜单的原有用例，仍要求父、子调用分别退出。

递归菜单还同时占用[菜单树](../../src/engine/scene/menus.ts)中的一个位置。窗口、菜单和系统对话框现在都在首次发布前登记对应的模态编号，移动窗口也在发布前移交清理责任。若父菜单发布时递归打开了子菜单又抛出异常，父菜单不得提前从菜单树中删除。新增用例检查两个栈都按顺序清空，随后同一个菜单能再次打开并只通知一次。

## 新取回的托管结果

接续[第 394 批](394-movie-openings-and-final-cues.md)。浏览器计划和唯一结束事件按分组核对，运行号、尝试、提交、构建一致。计入归档数的文件均与 GitHub 公布的 SHA-256 一致。以下结果来自首次运行。

### 第 388 批最终失败

[Tests 472](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374) 对应 `b319aa20`。90 个作业中 61 个成功、24 个失败、5 个取消。最后取回[WebKit 普通第 7 组日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17536276003)和[详细附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17534763232)，累计 51 份归档。该组 168 项通过、1 项失败。

| 范围 | 已收分组 | 通过 | 失败 | 超时 | 跳过 | 已收用例 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2140 | 14 | 0 | 6 | 2160 |
| Firefox 普通 | 8/8 | 2144 | 15 | 0 | 1 | 2160 |
| WebKit 普通 | 5/8 | 1335 | 16 | 0 | 1 | 1352 |
| 普通合计 | 17/20 | 5619 | 45 | 0 | 8 | 5672 |
| 游戏库 | 4/5 | 661 | 0 | 0 | 0 | 661 |
| 离线应用 | 2/3 | 48 | 0 | 0 | 0 | 48 |

WebKit 普通第 2、3、8 组、游戏库第 1 组和离线应用未获托管机。普通浏览器的 45 项失败包括分片影片时长 24 项、长循环配乐 8 项、暂停打开 5 项、触摸输入 2 项，另有 KAG 按钮截图、长菜单拖动、双语影片、片尾事件、直接播放校准和混合影片重播各 1 项。

**混合影片重播**

Asyncify 源码场景 `064f2` 的第一次 `playing` 在 4889 毫秒，9912 毫秒已到 1.5 秒片尾。重播于 9913 毫秒开始。首次收到画面回调在 9983 毫秒，时间戳为零，计数为 2。读到蓝色画面后，测试在实际位置 1.105494 秒时放行了这条回调。随后在 125 毫秒与零位置分别收到了计数 3 和 4。最后解码器处于暂停状态，位置为零，12288 字节画面与最初保留的红色画面一致。

出错的是 `retiredOpenings`，期望 1，实际 0。这个字段只记录已收到且仍扣住的画面，旧记录无法确认首次请求的撤销时刻。第 388 批此项继续记为失败。

[浏览器记录](../../tests/helpers/video-delayed-opening.ts)现在分别保存请求编号、登记时刻、撤销时刻、当前是否在片尾及对应的真实回调。[混合影片检查](../../tests/browser/video-mixing.spec.ts)要求第一次请求确实撤销，第二次请求登记时处于暂停的私有静音片尾，且放行的画面属于第二次请求。若首次已扣住画面，仍要求只撤销一幅且计数递增。若首次没有收到画面，则要求两次真实播放、第一次无有效回调、重播提交计数大于 1。两种情况都保留回到零、完整像素、图层遮罩和资源清理检查。[另一个刻意扣住首帧的场景](../../tests/helpers/web-video-lifetime.ts)仍须拿到首帧，并验证迟到的旧回调无法完成重播。

### 第 377 批仍待收齐

[Tests 461](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494) 对应 `f869257c`。快照中 66 个作业成功、13 个失败、3 个取消、3 个执行中、4 个排队。新增 [Firefox 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17535305362)的 266 项与[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17535085371)的 262 项，全部通过。累计 44 份归档。

| 范围 | 已收分组 | 通过 | 失败 | 超时 | 跳过 | 已收用例 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2083 | 18 | 0 | 6 | 2107 |
| Firefox 普通 | 8/8 | 2089 | 17 | 0 | 1 | 2107 |
| 普通合计 | 12/20 | 4172 | 35 | 0 | 7 | 4214 |
| 游戏库 | 3/5 | 530 | 0 | 0 | 0 | 530 |
| 离线应用 | 3/3 | 71 | 0 | 0 | 0 | 71 |

WebKit 普通[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/job/157509375050)、[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/job/157509375242)和[第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/job/157509375159)的作业注解都显示多次未能取得托管机。普通第 2、5、6 组执行中，普通第 4、7 组及两组游戏库排队。

### 第 389 批开始执行

[Tests 473](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653) 对应 `a807c02a`。快照中的 35 个作业有 30 个成功、2 个失败、3 个执行中。生产构建与两个光标对照作业仍在执行，尚无浏览器分组结果。已核对 13 份归档。

- [工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/job/157557762535)因上述模态回调参数错误失败。第 388 批的菜单清单语法错误没有再次出现在这份日志中。
- [Windows 原版参考](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17533839987)的 ERI 像素 49/49，KAG 245/245，透明转场 102/102。转场和脚本 299/301。`focus-rejoin-manager`、`focus-rejoin-modal` 和 `focus-locked-callbacks` 均匹配。`focus-staged-manager` 在原版绘图设备第 121 行报错，后续限制见[第 390 批](390-passthrough-layers-midi-controls-and-movie-clocks.md)。`video-arguments-first` 的五次错误构造出现 `EAccessViolation`。返回对象 22/23，`menu-construction` 的四次错误构造也出现该异常。保留这些差异。
- Windows 声音 66/83，其余 17 项报告没有声音设备。[Wine 软件端点](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17535917374)的 83 项均匹配。八个队列场景的路线和保持检查均匹配，两次跨边界检查的首次计数都是 4，暂停后分别到达 12 和 16。两套环境分开记录。
- [JPEG](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17534558552) 43/43，[调色板 PNG](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17535573852)与[流式 PNG](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17533979629)各 30/30，[低位深 PNG](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17535761579) 8/8。[对象标识分配 Asyncify](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17536407557) 与 [JSPI](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17535717674) 各有 60 项结果，失败列表为空。
- [Windows 2022](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17534209402) 与 [Windows 2025](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17535298176) 窗口移动各有 7 个受控输入观察，失败数为零。[播放器配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17536200607) 12/12，[注册表](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17535548380)匹配并清理。两份固定版本活动诊断归档下载超时，保留作业状态，不计入已核对归档。

取回时，[第 378 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108)至[第 387 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50999503641)和[第 390 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752)至[第 394 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51032568441)仍在等待。
