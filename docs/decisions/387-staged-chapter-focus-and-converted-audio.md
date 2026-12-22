# 第 387 批　选章菜单的焦点与过场影片的片头声音

同一个窗口里，游戏可以先显示封面，再在另一棵图层树里准备选章菜单。玩家点掉封面后，应该能直接按回车确认菜单之前选中的一项。本批同时处理转码影片准备完毕后首次播放的声音提前问题。两项修改均待 GitHub 托管验证。

## 从封面进入已选好章节的菜单

[原版 Layer 构造和失效](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L421-L478)给无父层的图层单独创建管理器。子图层沿用父层的管理器。[焦点查询和移动](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L3011-L3127)、[焦点回调与模态栈](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerManager.cpp#L609-L746)都使用对应管理器。[绘图设备](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/DrawDevice.cpp#L106-L125)按注册顺序保存管理器，[窗口查询主图层和焦点](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/DrawDevice.cpp#L447-L472)时使用当前显示的管理器。

此前 [InputControllers](../../src/engine/input/controllers.ts) 只按窗口查找控制器。菜单执行 `setMode()` 时可能找不到面板，执行 `focusNext()` 时又可能选中封面的按钮。本批在 [LayerTree](../../src/engine/scene/layers.ts) 中保留管理器注册顺序和各自的主图层。交换同一棵树内的主图层时，更新其引用并保留顺序。窗口收到的实际输入仍交给当前显示的树。脚本对未显示页面的搜索、焦点、模态和输入法位置按各自的树保存。

封面退出时，下一棵树沿用原有焦点和模态栈，继承窗口按键状态。旧回调不能再通过旧控制器访问新主图层。关闭窗口时统一释放各棵树保留的脚本对象。绘制请求仍按当前显示的树判断，保留显式窗口更新原有的绘制规则。

- [同一段原版和 Web 脚本](../../tests/helpers/layer-focus-result.ts)新增 `focus-staged-manager`，分十二项记录菜单初选、前后搜索、两棵树各自的焦点、面板禁用范围和移除封面后的结果。[输入测试](../../tests/conformance/multiwindow-input.test.ts)还覆盖切换前挂起的回调、交换主图层和释放脚本引用。
- [选章游戏](../../tests/helpers/layer-input-route.ts)先选森林。点击封面后直接确认应进入森林，按左键再确认应进入港口。两条路线都在检票子场景保存，重启后先读取 `TICKET`，再经 `@return` 回到 `GROVE` 或 `PORT`，调用深度从 1 回到 0。
- [集成测试](../../tests/integration/layer-controls.test.ts)交叉检查源码、字节码和两条路线，检查退出后句柄和各类引用。[浏览器测试](../../tests/browser/layer-province.spec.ts)使用真实点击与按键，核对封面、左右选项、重新打开后的整幅 160 × 80 画面和存档状态。

## 影片准备完成后第一次播放

[第 375 批的 WebKit 第 3 组附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17519282625)中，Asyncify 源码和 JSPI 字节码均在 `legacy-wmv1.wmv` 首次播放的静音区间失败。下面列出 `legacy-video-evidence` 里第 8 到第 12 号采样。两次的媒体时钟都停在预期静音的 0.18 至 0.35 秒区间内，音频时钟仍在走。第 12 号采样的主频均为 445.3125 Hz。

| 运行方式 | 媒体时钟（秒） | 音频时钟（秒） | 峰值变化 | 自然循环后第一次峰值超过 0.04 的媒体时间 |
| --- | ---: | --- | --- | ---: |
| Asyncify 源码 | 0.349779 | 23.760 至 23.973 | 0.00000192 至 0.185452 | 0.577374 秒 |
| JSPI 字节码 | 0.340460 | 17.037 至 17.248 | 0.00000204 至 0.185452 | 0.555085 秒 |

`legacy-video-runtime` 记录首次播放前的静默回退到达零秒。自然循环时，浏览器重新载入同一份媒体，第二遍没有出现相同的静音违规。两遍的媒体时钟都有短暂停顿。这些观察支持试用相同的重新载入方式，仍需在同一影片上确认实际效果。

[视频宿主](../../src/backends/video/browser/host.ts)仅在转码后的图层影片含音轨、第一幅画面的时间戳大于零、准备回退后已暂停在零秒时记录重启请求。`Prepare` 期间保留已确认的画面。脚本随后执行 `Play` 才重载同一份 Blob，确认尺寸和初始时钟，恢复播放速度，清空旧的已播帧记录。显式定位、停止、切换显示模式或重新准备会清除请求。等待期间暂停或停止可以阻止播放，关闭会取消等待。

[六个生命周期场景](../../tests/helpers/web-video-lifetime.ts)使用含 43 毫秒片头偏移的 MP4，在宿主入口设置转码标记，控制浏览器就绪状态的可见时机，检查保留时钟、页面暂停、游戏暂停、停止、关闭、显式定位到 1.25 秒和普通影片对照。[旧格式游戏](../../tests/browser/legacy-video.spec.ts)继续走实际转码和音频输出，分别要求首播、循环各至少两份静音样本和两份第一段主音样本。保留原有频率、峰值、颜色、循环次数及资源检查。

## 本轮补收的 GitHub 托管结果

[第 375 批首次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310)对应 `39debbc9`，最终 58 个作业成功，32 个作业失败。此次补收四份制品，累计 54 份，已核对 GitHub 提供的 SHA-256。补收的三个分组分别为 [WebKit 普通 3/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17518304584) 256 项通过、6 项失败，[WebKit 游戏库 1/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17519405949) 134/134 和 [2/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17519125484) 131/131。第四份为上面的普通组详细附件。除两次 WMV1 失败，四次选章读档都先看到 `route-returned:TICKET:1`。[第 376 批](376-fragment-delays-and-chapter-resume.md)已调整这个用例读取存档后第一条指令的顺序。

普通浏览器 20 组、游戏库 5 组的用例清单和结束记录均已收齐。下表只统计该提交首次运行的不同用例。

| 范围 | 通过 | 失败 | 超时 | 跳过 | 总计 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 普通 | 2055 | 36 | 2 | 6 | 2099 |
| Firefox 普通 | 2058 | 36 | 4 | 1 | 2099 |
| WebKit 普通 | 2045 | 51 | 0 | 3 | 2099 |
| 普通合计 | 6158 | 123 | 6 | 10 | 6297 |
| 游戏库 | 795 | 0 | 0 | 0 | 795 |
| 离线应用 | 71 | 0 | 0 | 0 | 71 |

独立兼容清单 96/96。保留[第 384 批记录的 Node 中断](384-menu-ownership-and-confirmation-keys.md)，集成测试仍缺 75 个文件的结果。以上数字不代表本批代码的验证结果。

[第 367 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50923664745)至[第 369 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50934160299)最终每批 32 个作业成功、4 个失败、18 个跳过。三个提交的构建和类型检查都记录了 `transitions.ts` 的两处 TS2355，工具检查还记录了 `video-fragment-duration.test.ts` 的 TS7022。

| 批次与提交 | KAG | 返回对象 | 托管证据 |
| --- | ---: | ---: | --- |
| [367](https://github.com/fenghengzhi/krkr2-web/actions/runs/50923664745) `a5537b72` | 230/231 | 18/18 | [补收构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50923664745/artifacts/17517364473)、[此前记录](386-paused-layer-frame-boundaries.md) |
| [368](https://github.com/fenghengzhi/krkr2-web/actions/runs/50929641661) `d012926c` | 239/240 | 18/18 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50929641661/artifacts/17519286798)、[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50929641661/artifacts/17518652482)、[原版](https://github.com/fenghengzhi/krkr2-web/actions/runs/50929641661/artifacts/17518089007)、[Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50929641661/artifacts/17519230790) |
| [369](https://github.com/fenghengzhi/krkr2-web/actions/runs/50934160299) `5ff54f5d` | 239/240 | 17/18 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50934160299/artifacts/17519786778)、[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50934160299/artifacts/17519098452)、[原版](https://github.com/fenghengzhi/krkr2-web/actions/runs/50934160299/artifacts/17517999571)、[Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50934160299/artifacts/17519406969) |

各批原版转场 291/294、透明度 102/102，KAG 的 `return-frame-containers` 和三项影片参数差异见[第 374 批](374-kag-tag-data-and-movie-rectangles.md)。第 369 批 `menu-construction` 第一个错误所有者参数得到 `EAccessViolation`，期望 `owner`，其余参数符合预期，见[第 381 批的原版观察调整](381-paused-movie-start-and-clock-recovery.md)。Windows 声音 66/83，17 项标为 `no-sound-driver`，Wine 独立缓冲检查各 7/7。

本次快照中，[第 370 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50937657109)、[第 371 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50940400939)、[第 376 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781)至[第 386 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50994458077)仍在等待。后续按批取回结果。
