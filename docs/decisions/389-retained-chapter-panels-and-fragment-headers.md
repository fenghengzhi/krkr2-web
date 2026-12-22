# 第 389 批　切换选章面板时的输入和过场时长

本批修改待 GitHub 托管验证。下列运行结果均对应较早的提交。

## 旧页面退出后，按键应该交给谁

原版 [Layer.Invalidate](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L455-L489) 先释放自己的管理器引用，再把子图层逐个从父层分开。留下的子层仍可通过管理器找到窗口。[焦点条件](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.h#L602-L632)检查图层自身、可见且启用的祖先和模态范围。[Join](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L550-L576) 只在有旧父层时调用 `Part`。由脚本保留的菜单可以在两页之间接收按键，挂到新页面时也能沿用这个选择。

- [图层树](../../src/engine/scene/layers.ts)分别记录管理器归属与父子关系。正在释放管理器的旧页面和存活的子图层有不同的状态。[输入控制器](../../src/engine/input/controller.ts)按管理器处理焦点、模态范围和输入法位置。鼠标命中与普通焦点遍历仍从主图层开始。同一窗口里的其他主图层也不能夺取焦点。
- [原版 NotifyPart](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerManager.cpp#L169-L175) 会[释放子树的鼠标捕获](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerManager.cpp#L551-L577)。按住按钮时销毁它的旧父层，存活的按钮应放开鼠标。直接销毁被捕获的按钮仍保留既有行为，后面的按钮不会意外收到这次松开。[源码和字节码用例](../../tests/conformance/mouse-capture-lifetime.test.ts)分别检查两条路径。
- [重新挂接](../../src/engine/session.ts)时，原本没有父层的面板跳过第二次焦点清理。主图层退出时，[原版管理器](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerManager.cpp#L142-L153)会清除焦点。[窗口输入测试](../../tests/conformance/multiwindow-input.test.ts)核对按键接收者、焦点引用、输入法位置的采样时机和管理器退出后的清理。
- [原版 SetFocusTo](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerManager.cpp#L646-L703)在 `onBlur` 或 `onFocus` 中允许再次选中当前焦点，返回 0。改选另一个有效目标时应抛出 `TVPCannotChangeFocusInProcessingFocus`，游戏能用 `System.assignMessage` 改写消息。[原版和 Web 共用脚本](../../tests/helpers/layer-focus-result.ts)新增三个场景，检查普通按钮、模态面板与两次回调内的嵌套请求。原版的模态范围通过实际焦点和外围按钮能否操作来判断，沿用[第 191 批](191-modal-input-wave-and-cutscenes.md)的观察方法。

[选章场景](../../tests/helpers/layer-input-route.ts)在旧容器退出后先显示空白底色。第一次回车由仍保留的森林选项交给菜单。菜单重新挂到画面时应只有一次聚焦、零次失焦、零次保存。直接再按回车选森林，先按左键则选港口。[集成测试](../../tests/integration/layer-controls.test.ts)检查每条路线与退出后的引用。[浏览器测试](../../tests/browser/layer-province.spec.ts)比较三种状态下整幅 160 × 80 画面，等待存档完成，重开游戏后从 `TICKET` 经 `@return` 回到原路线。

## Firefox 在过场菜单出现前只读到前几段

[第 376 批 Firefox 第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17523330289)有 338 项通过、8 项失败。八份[影片跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17523300339)都在 `fragmentMovie.totalTime` 检查处抛出异常。首幅画面已到，游戏尚未显示播放和配音按钮。两种片头各覆盖 Asyncify 与 JSPI 的源码、字节码。

| 文件 | 首幅画面时间 | 加载时可定位区间 | 游戏读到的毫秒数 | 样本和编辑表推导的总时长 |
| --- | ---: | ---: | ---: | ---: |
| `fragment-open-edit` | 0 秒 | 0 至 1.344 秒 | 1344 | 6 秒 |
| `fragment-delayed-edit` | 0.5 秒 | 0.5 至 1.834666 秒 | 1834 | 6.5 秒 |

Mozilla 的 [MP4 解析器](https://github.com/mozilla-firefox/firefox/blob/main/third_party/rust/mp4parse/src/lib.rs#L4218-L4243)将编辑表里的前置空白和播放项时长分别保存。[轨道信息](https://github.com/mozilla-firefox/firefox/blob/main/third_party/rust/mp4parse_capi/src/lib.rs#L698-L714)优先使用播放项时长。两份样本中这个字段都是 0，填入媒体头时长仍可能被忽略。轨道没有正时长时，[Firefox 的媒体读取逻辑](https://github.com/mozilla-firefox/firefox/blob/main/dom/media/mp4/MP4Metadata.cpp#L422-L437)还会读取[以电影时基计数的分片时长](https://github.com/mozilla-firefox/firefox/blob/main/third_party/rust/mp4parse_capi/src/lib.rs#L1503-L1526)。这些是上游源码提供的解释，实际效果仍要在托管浏览器上确认。

[选轨器](../../src/formats/video/mp4-audio.ts)只在保留的轨道存在开放结束的编辑、分片连续、所有相关时长原为零且缺少 `mehd` 时提供一份可选补丁。空间取自 `mvex` 内已有的 `free`，或选轨时已移除的 `trex`。至少需要 28 字节，其中 20 字节写入版本 1 的 `mehd`，8 字节为余下空闲区域的头。没有足够空间时保持原布局，已有的 `mehd` 沿用原有处理。媒体包、时间戳、编辑表和文件长度均保留。

[浏览器资源管理](../../src/backends/video/browser/encoded-source.ts)只在交给解码器的 Blob 上添加这 28 字节并计入资源预算。若发生[第 388 批记录的重复计时](388-streamed-wave-bookmarks-and-cutscene-duration.md)，可以从保留的选轨数据恢复原有时长和空闲区域。[视频宿主](../../src/backends/video/browser/host.ts)对这类带编辑的有限分片等待完整时长，沿用打开期限。对于缺少可用空间、浏览器又一直给不出完整时长的文件，仍可能超时。

[容器测试](../../tests/conformance/video-fragment-duration.test.ts)检查内存与 Blob、两条配音、旧时长、无可用空间、字节预算和恢复后的完整文件。[浏览器场景](../../tests/browser/video-fragment-duration.spec.ts)还要求可定位区间达到末端，保留首帧、画面颜色、配音频率、暂停切换和片尾存档重开检查。

## 本次取回的 GitHub 托管记录

[第 388 批 Tests 472](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374) 对应 `b319aa20`。取回时 7 个作业成功、1 个失败、14 个执行中、8 个排队。[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17523612930)在 `menu-lifetime-coverage.ts` 第 11 至 14 行报告 18 条 TS1005 和 TS1002。两个英文名称中间的撇号提前结束了字符串。本批更换这两行的外层引号，[清单](../../tests/helpers/menu-lifetime-coverage.ts)仍按 13 个场景、源码和字节码共 26 项检查。工具语义检查与整套回归仍需重新确认。

[第 376 批 Tests 460](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781) 对应 `e4b6cc68`。首次运行取回时 64 个作业成功、16 个失败、5 个执行中、4 个排队。本次补收 9 份分组日志和上述 1 份详细跟踪，累计 47 份制品，均已核对 SHA-256。普通浏览器、游戏库和离线应用分别已收 13/20、4/5 和 2/3 组。下表按已收清单中的独立用例统计。

| 范围 | 通过 | 失败 | 超时 | 跳过 | 总计 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 普通 | 2071 | 22 | 4 | 6 | 2103 |
| Firefox 普通 | 1820 | 20 | 0 | 1 | 1841 |
| WebKit 普通 | 525 | 10 | 0 | 0 | 535 |
| 普通合计 | 4416 | 52 | 4 | 7 | 4479 |
| 游戏库 | 661 | 0 | 0 | 0 | 661 |
| 离线应用 | 48 | 0 | 0 | 0 | 48 |

- 普通组补收 [Chromium 2/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17522134228) 526/526、[Firefox 3/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17522967871) 262/262、[4/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17522032011) 264/264、[6/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17523330289) 338/346 和 [WebKit 4/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17522477274) 264/264。新增失败全部来自上述两份影片。
- 游戏库补收 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17523087145) 265/265、[Firefox 1/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17523471188) 134/134、[2/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17522168694) 131/131 和 [WebKit 2/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17523711278) 131/131。
- Firefox 通过播放器处理 `inherited` 的八个用例均通过。保留[第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17521322515)直接播放原始文件时的独立校准失败，以及[前批所记](388-streamed-wave-bookmarks-and-cutscene-duration.md) Node 集成第二组中断、74 个文件缺报的结果。

[第 371 批 Tests 455](https://github.com/fenghengzhi/krkr2-web/actions/runs/50940400939) 对应 `5dbd86d2`，最终失败，32 个作业成功、4 个失败、18 个跳过。[补收构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50940400939/artifacts/17521258567)记录 `app.ts` 第 339 行 TS2322 和 `transitions.ts` 第 297、352 行 TS2355。[工具日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50940400939/artifacts/17521597119)还有影片用例的 TS7022。[Windows 原版](https://github.com/fenghengzhi/krkr2-web/actions/runs/50940400939/artifacts/17521088923)声音 66/83，17 项无驱动。[Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50940400939/artifacts/17521822256)声音 83/83，七组缓冲检查均匹配。

[第 377 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494)至[第 387 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50999503641)在本次快照中仍待调度。后续按批取回，保留各提交的失败、中断与缺报记录。
