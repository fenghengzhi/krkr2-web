# 第 375 批 全屏候选模式、弹窗与选章书签

本批改动待 GitHub 托管验证。以下历史结果按提交分别记录。

## 游戏查询全屏模式

[原版脚本入口](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowImpl.cpp#L2075-L2094)读取游戏宽高、色深、分辨率策略和缩放策略。[候选计算](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowImpl.cpp#L724-L970)把[各项评分](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowImpl.h#L125-L186)写到日志。游戏可以先用 `Debug.addLoggingHandler` 读取这些信息，再决定是否切换。

- [原生入口](../../native/tjs2/window-methods.inc)在参数少于五项时先报错，按有符号 32 位整数取前五项，忽略多余的参数。类、实例和重新绑定的方法均能调用。`Window.findFullScreenCandidates` 返回 `void`，调用者丢弃结果时仍输出日志。内核 `nativeWindowMethods` 版本升至 2。旧版保留已有方法，新增查询可走 [TJS 实现](../../src/engine/tvp/window.ts)。
- [显示数据](../../src/player/system-display.ts)同时保留舞台和浏览器布局视口的 CSS 像素尺寸。窗口模式下游戏仍能读到原来的六个 `System` 值，预查全屏使用视口。会话协议升至 91。固定显示数据可以另给一对全屏宽高，省略时沿用屏幕宽高。无显示数据的无头查询返回空候选列表。
- [计算逻辑](../../src/engine/scene/fullscreen.ts)和实际布局共用缩放规则。自动选分辨率时关闭缩放会改为内接。放大比例严格介于 1 和 1.034 之间时取原尺寸。枚举只包含浏览器提供的视口，按 RGBA8 输出计 32 位色深。`-fsbpp` 影响评分，浏览器不切换操作系统显示模式，也不枚举显卡驱动。`inner` 留边，`outer` 居中裁切，`no` 保留原尺寸。[原版布局](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L1314-L1372)用于核对缩放与居中。
- 查询保持窗口和下一次切换的选项不变。[日志服务](../../src/engine/diagnostics/service.ts)逐行交给已有的监听器，允许监听器读历史、嵌套输出和自行移除。实际切换在窗口尺寸提交后才报告尝试的模式和成功信息，避免尺寸测量失败时留下成功记录。该时点与 Windows 在切换显示模式前输出候选信息有别。

## 调整浏览器大小与重开游戏

[页面窗口](../../src/app/game-windows.ts)在全屏时收到浏览器尺寸变化，通知引擎重新测量。即使剧情窗口正等待 `showModal` 返回，也要更新它的画面，继续阻止玩家操作。测量会等候先前的窗口事务并读取当前状态。如果已退出全屏，就不会再把旧的全屏尺寸当作一次玩家拖动写回窗口。

- [原版和 Web 共用脚本](../../tests/helpers/window-option-booleans.ts)检查参数个数、五处转换错误、接收者、返回值与额外参数。Windows 托管机只查询模式。脚本用标记圈出一次 `fsrNoChange` 查询，比较程序从实际日志读取桌面大小与色深，逐行核对缩放、降采样标志、色深差、面积差和顺序。缺行、重复标记或没有候选均不计为匹配。
- [布局用例](../../tests/conformance/fullscreen-fit.test.ts)检查缩放阈值、色深、无可用显示、缺少成对尺寸和过时的修订号。[会话用例](../../tests/integration/window-receiver.test.ts)在原生与后备路径检查日志文件、同步回调、抛错后再查询、窗口模式与全屏尺寸分离和退出时恢复缩放。
- [选章用例](../../tests/browser/fullscreen-fit.spec.ts)先在 960 × 540 的裁切画面点击，再改成 640 × 480，最后关闭缩放。三次都要选中游戏坐标 `(60, 90)`。确认保存后在新页面重新选择相同的游戏文件。要从 `Chapter.cf` 恢复外接缩放，在 800 × 600 画布的 `(150, 225)` 读到书签标记的颜色。
- [弹窗用例](../../tests/browser/window-modal.spec.ts)把全屏视口从 800 × 480 调整到 1000 × 600。检查主窗口被阻止时的点击、子窗口第一次拒绝关闭和键盘输入，第二次关闭后核对主窗口收到的 `(500, 300)` 与图层收到的 `(80, 48)`。退出全屏应恢复 160 × 96。

## 上两批的托管结果

[第 374 批 Tests 458](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727) 对应 `548db087`。取回时 7 个作业成功、16 个运行中、7 个排队。[独立类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/job/157290708192)的[四份日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17501897724)覆盖浏览器应用、测试与工具、引擎和 Worker。第 373 批启动按钮的错误未重现。原版[启动配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17501927764) 12/12，[注册表](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17501399022)三行均匹配且已清理。生产构建、KAG 读档和影片显示等运行结果待收。

[第 373 批 Tests 457](https://github.com/fenghengzhi/krkr2-web/actions/runs/50947829749) 对应 `3ae972b3`，最终失败。33 个作业成功、3 个失败、18 个跳过。[生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50947829749/artifacts/17501845144)因 `app.ts` 第 339 行 TS2322 停止。旧的独立类型检查没有覆盖该应用配置。另两项失败为 Windows 多组对照和汇总。应用浏览器套件未执行。

- [Windows 原版](https://github.com/fenghengzhi/krkr2-web/actions/runs/50947829749/artifacts/17501720514)的返回对象组执行至 `done`，退出码 0，匹配 19/20。新增 `window-close-answer` 读到 `1|1|0|1|0|0|2|1,0,0,0,0,0,1,1,1,1,1`，`window-close-disabled` 读到 `0|0|1,0,0,0,0,0,1,1,1,1,1`，均匹配。`window-bound-release` 和 `window-locked-registrations` 也匹配。`menu-construction` 最后四次无效构造均得到 `EAccessViolation`。Web 端的关闭行为仍待验证。
- KAG 239/240。`return-frame-containers` 收到 `object`。转场及脚本接口 291/294。`movie-action-globals` 再次读到 `1|0|0|320|240|19|1|1|1|1|1|2`，与第 374 批调整后的预期一致。`video-arguments-first` 和 `video-arguments-changed` 在无效所属对象上得到 `EAccessViolation`。
- Windows 声音 66/83，17 项未取得声音设备。[Wine 声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50947829749/artifacts/17500497708)单独记录为 83/83，退出码 0。

## 补收第 336 至 341 批

本次读取的制品均已核对 GitHub 提供的 SHA-256。第 336 至 340 批分别有 32 个作业成功、4 个失败、18 个跳过，最终均失败。失败项为类型检查、生产构建、原版多组对照和汇总。应用浏览器套件未运行。第 341 批取回时 28 个作业成功、2 个失败、4 个运行中，类型检查与原版多组对照已失败，生产构建待收。

| 批次与运行 | 提交 | 类型日志 | 构建日志 | Windows 原版 | KAG | 转场及脚本接口 |
| --- | --- | --- | --- | --- | ---: | ---: |
| [336 · 420](https://github.com/fenghengzhi/krkr2-web/actions/runs/50812542219) | `58b05c97` | [类型](https://github.com/fenghengzhi/krkr2-web/actions/runs/50812542219/artifacts/17499791914) | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50812542219/artifacts/17498968600) | [制品](https://github.com/fenghengzhi/krkr2-web/actions/runs/50812542219/artifacts/17499312817) | 204/204 | 240/244 |
| [337 · 421](https://github.com/fenghengzhi/krkr2-web/actions/runs/50817006027) | `2c956ab3` | [类型](https://github.com/fenghengzhi/krkr2-web/actions/runs/50817006027/artifacts/17500731517) | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50817006027/artifacts/17498874713) | [制品](https://github.com/fenghengzhi/krkr2-web/actions/runs/50817006027/artifacts/17500052207) | 204/205 | 240/244 |
| [338 · 422](https://github.com/fenghengzhi/krkr2-web/actions/runs/50822249078) | `9015da4c` | [类型](https://github.com/fenghengzhi/krkr2-web/actions/runs/50822249078/artifacts/17501291382) | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50822249078/artifacts/17501001397) | [制品](https://github.com/fenghengzhi/krkr2-web/actions/runs/50822249078/artifacts/17500683505) | 204/205 | 240/244 |
| [339 · 423](https://github.com/fenghengzhi/krkr2-web/actions/runs/50827927507) | `b8661c8e` | [类型](https://github.com/fenghengzhi/krkr2-web/actions/runs/50827927507/artifacts/17501506229) | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50827927507/artifacts/17501840969) | [制品](https://github.com/fenghengzhi/krkr2-web/actions/runs/50827927507/artifacts/17501636845) | 204/205 | 240/244 |
| [340 · 424](https://github.com/fenghengzhi/krkr2-web/actions/runs/50834841412) | `7c52f23b` | [类型](https://github.com/fenghengzhi/krkr2-web/actions/runs/50834841412/artifacts/17501583192) | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50834841412/artifacts/17500753806) | [制品](https://github.com/fenghengzhi/krkr2-web/actions/runs/50834841412/artifacts/17500772925) | 204/205 | 246/249 |
| [341 · 425](https://github.com/fenghengzhi/krkr2-web/actions/runs/50840069576) | `1055e8e5` | [类型](https://github.com/fenghengzhi/krkr2-web/actions/runs/50840069576/artifacts/17501881822) | 待收 | [制品](https://github.com/fenghengzhi/krkr2-web/actions/runs/50840069576/artifacts/17500269879) | 204/205 | 247/252 |

- 六批均有 `transitions.ts` 第 297、352 行 TS2355。第 339 至 341 批的工具检查另报 `clock-seek.ts` 第 672、674 行缺少 `ended` 和 `seekable`。第 374 批独立检查未复现。
- 六批的透明转场均为 102/102，窗口对象 12/13，差异是 `menu-construction`。Windows 声音各 60/77，另 17 项均无声音设备。第 337 批起 KAG 多出 `return-frame-containers` 一项，均读到 `object`。
- 第 336 至 339 批转场及脚本接口的差异为前述两项影片参数和 `system-touch-index`、`system-touch-void`。第 340 批的差异中没有 `video-arguments-first`。第 341 批的五处差异包括上述四项及 `movie-action-globals`。保留每批当时的判定。
