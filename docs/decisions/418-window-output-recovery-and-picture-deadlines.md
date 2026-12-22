# 第 418 批　单个游戏窗口的画面恢复与读回时限

本批实现和用例等待 GitHub 托管验证。

## 画面与读回结果不同

[第 392 批 Firefox 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17578332591)运行 JSPI 和字节码时，`kag-layer-order` 在初次画出按钮的 `step-0` 失败。取回的[详细跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17577114505)共 31,470,120 字节，分六段下载，合并后的 SHA-256 与运行记录一致。

| 观察顺序 | 耗时 | 中心 RGBA | 证据 |
| --- | ---: | --- | --- |
| 页面第一次读取画布 | 19 毫秒 | 200, 60, 20, 255 | 按钮内部 24 × 16 的全部字节相符 |
| 视口截图 | 55 毫秒 | 200, 60, 20, 255 | 1280 × 720 的 PNG 中可见红色按钮 |
| 页面再读同一位置 | 10001 毫秒 | 0, 0, 0, 0 | 第一个字节就不同，未取得完整正确的读数 |

前后两次画布大小都是 640 × 480，左上角约为 (36, 120.2)，截图采样点为 (76, 156)。该次观察没有执行到历史面板换序、读档和选择分支。没有证据表明当时发生了绘图上下文丢失，也不能根据中心读数断定整个窗口都已透明。

[按钮检查](../../tests/helpers/kag-button-picture.ts)固定一个实际画布，截图前后分别等两次动画回调，用新的 `ImageBitmap` 取出目标区域，读取完成即关闭。浏览器不提供快照或创建失败时仍直接读取原画布，记录使用的方法、异常、刷新、快照和绘制时间。像素不符不能触发另一种读法来覆盖结果。两次仍逐字节比较 1536 个通道值，独立截图保留中心点检查并增加 384 个内部采样点。用于[图层次序](../../tests/browser/kag-layer-order.spec.ts)和[键盘触发点击](../../tests/browser/kag-posted-input.spec.ts)，继续保存首次不符截图与观察序列。

## 单个窗口丢失接收画面的能力

检查[共享渲染器](../../src/backends/render/webgl2/window-pool.ts)时发现，WebGL 负责绘制到共用画布，每个游戏窗口再接收自己的位图。浏览器不支持位图移交时，窗口会用 2D 画布复制。先前监听了共享 WebGL 的丢失，单个接收窗口的 2D 上下文丢失则可能被忽略，特别是复制没有抛错的情况。

- 每个窗口监听自己的 `contextlost` 和 `contextrestored`。支持 `isContextLost` 时在绘制和复制边界检查，保留共享着色程序的失败提示。另一个窗口的绘制成功不能使丢失的窗口变成就绪。
- 只有共享绘图环境和接收画布都可用时才重放保留的图层。若在一次提交中途先丢失又恢复，之前的提交失效。等当前绘制结束再通知窗口重画。已经移交的位图由接收窗口持有，其余位图即使中途失效也会关闭。关闭窗口时移除监听。
- [一致性检查](../../tests/conformance/window-gpu-pool.test.ts)覆盖两种输出、两种恢复顺序、没有抛错的 2D 复制、重试、移交期间发生的通知和退出清理。[浏览器用例](../../tests/browser/multiwindow-graphics.spec.ts)在源码、字节码及两种运行后端下运行。[辅助代码](../../tests/helpers/multiwindow-gpu-browser.ts)让两个窗口都走实际的 2D 复制路径，清空其中一个并模拟该窗口的丢失与恢复事件。核对画面暂停、窗口原始像素和截图。另一次让真实的 `WEBGL_lose_context` 扩展作用于共享环境，先恢复 WebGL，后恢复第二个窗口，再用脚本调整其尺寸。该用例不能证明设备驱动实际回收 2D 上下文的行为。

## 画面确认的时限

[窗口更新和静止影片](315-stationary-video-window-pictures.md)用画布读回确认提交。同步读回时线程上的超时回调也可能在等待。现在 [Worker](../../src/workers/window-surfaces.ts)在读回前就开始计算 160 毫秒期限，通过[窗口消息](../../src/protocol/surfaces.ts)传给[页面](../../src/player/window-surfaces.ts)。两端使用各自时间原点加单调时钟。页面最多四次刷新，使用本地 120 毫秒和 Worker 剩余时间中较短的一项。消息过期就不再启动读取。在读回结束、完成比对和收到回复时也核对期限。

[读回](../../src/backends/render/window-picture.ts)检查采样过程中尺寸是否改变。两个渲染器的最终输出都不透明，纯黑画面有有效的 alpha。整份样本透明时不能作为预期窗口图像。页面隐藏、窗口脱离、画布重建和取消仍会结束确认。[时序用例](../../tests/conformance/window-surfaces.test.ts)分别模拟 19 和 10001 毫秒的读取、过期消息、晚到的确认、页面隐藏和画布变宽。时限可以阻止过期结果被采信，不能打断浏览器内部已经开始的同步绘制。大窗口仍然按最多 256 × 160 取样。

## 本次取回的历史结果

### [第 383 批 Tests 467](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779)　`c9eb4de3`　部分结果

取回时 89 个作业中 43 个成功、14 个失败、2 个取消、2 个跳过、18 个执行中、10 个排队。继[上次取回](417-japanese-launchers-and-library-editions.md)后新增 19 份归档，累计 26 份，均已核对摘要。[生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/job/157900372539)成功，[构建日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17576599225)已取回。[原版 PNG](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/job/157896416804)在安装编译依赖时取消，后续两项 PNG 对照跳过。

| Node 报告 | 完整结束的文件 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: |
| [一致性](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17578352315) | 315/316 | 3545 | 2 | 7 |
| [集成第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17577881903) | 74/74 | 482 | 0 | 0 |
| [集成第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/job/157903090067) | 退出码 143，两个上传步骤均跳过 | — | — | — |
| [集成第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17577383260) | 74/74 | 611 | 0 | 0 |
| [集成第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17579297044) | 74/74 | 650 | 0 | 0 |

- 已收集成 222/296 个文件，共 1743 项通过。一致性中的 `node-reports.test.ts` 导入菜单清单时报第 11 行语法错误，未完整结束。[第 389 批](389-retained-chapter-panels-and-fragment-headers.md)已修改清单。另一个失败是条件配乐在解码单元边界读取到 400，预期 1200。[加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17576214927)的 40 份 TAP 共 3730 项通过，另有同一个配乐失败。后续修订见[第 388 批](388-streamed-wave-bookmarks-and-cutscene-duration.md)。[独立诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17578862130)的 14 份 TAP 记录 219 项通过，单独统计。
- [直接运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17578717114) Chromium、Firefox 各两个后端完成，WebKit 两项都因系统库缺失而启动失败。[Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17578911408) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17579416334) 兼容清单各 32/32，工具类型检查失败。[WebKit 兼容清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/job/157903090788)未执行即取消。离线应用 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17578969777) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17578677800) 各 24/24。尚无普通浏览器和游戏库分组报告。
- [固定版本运行时诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/job/157896417228)在准备进程转储时失败。两组菜单诊断均失败，[默认模式](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17578942243)与 [liftoff-only](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17578396409) 归档只有环境、可执行文件和清单等资料，没有可用于确认菜单执行结果的完整场景日志。
- [Web 书签](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17578203775) 508/508，返回对象 44/46，源码和字节码的 `menu-construction` 均不符。[原版启动盘](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17578336264)六行完整，[卷标查找](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17578596019)五行匹配，[迁移存档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17576954064)六行完整。[独立 UDF](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17578307555) 6/7，原始 `vat-150` 的 `udfinfo` 检查通过，Linux 只读挂载无法读取超级块，退出码 32。

### [第 392 批 Tests 476](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033)　`da1f1393`　部分结果

取回时 89 个作业中 64 个成功、14 个失败、10 个取消，[WebKit 普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/job/157857840216)仍在执行。新增三份分组报告及上述跟踪，累计核对 46 份归档。分组计划与实际结束的用例编号完全一致。

| 新增 Firefox 报告 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17578332591) | 273 | 1 | 0 |
| [普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17576684128) | 270 | 0 | 0 |
| [游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17577828047) | 134 | 0 | 0 |

普通浏览器 13/20 组，4541 项中 4519 项通过、15 项失败、7 项跳过。游戏库 3/5 组 530/530。离线应用 2/3 组 48/48。新增的取消包括 WebKit 普通[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/job/157857840829)、[第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/job/157857840815)和游戏库[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/job/157857840554)、[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/job/157857840891)，四项均未执行任何步骤。先前六项取消保留。

- `kag-layer-order` 在 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17577192043) 4/4、Firefox 3/4。`kag-posted-input` 在 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17576119646) 和 Firefox 各 4/4。此前的共享 GPU 检查在 Chromium 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17574073412) 各 12/12，未包含本次增加的独立接收画布故障。
- [第 382 批](382-japanese-save-transfer-and-kag-resume.md)的 `save-transfer-selection.spec.ts` 到第 392 批文件内容未变。[Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17575502168) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17574696710) 均通过两项，包括从另一版复制日文存档后重开时仍使用原有 IndexedDB 键。这两份报告归属于第 392 批。第 382 批仍为构建失败、浏览器未执行。

[第 417 批 Tests 501](https://github.com/fenghengzhi/krkr2-web/actions/runs/51134730817)取回时仍在排队。
