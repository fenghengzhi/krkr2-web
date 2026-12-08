# 恢复播放器构建，校准淡出和存档验收

## 托管结果

第 186 批的两个音频后端在 TypeScript 检查时访问了只有定位命令才携带的 `value`。运行时分支同时处理播放和定位。修订后先辨认定位命令，再读取目标位置。测试代码也在访问鼠标抬起事件的坐标、音频标签的名称前确认事件类型。第 186 批的 Node、浏览器和 MP3 制片步骤均被跳过，这些播放场景仍待重新验收。过场转换作业现在依据实际上传的素材编号启动。[第 186 批构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/45892325627)

第 186 批中，五个 Windows 原版进程都记下了参数与缓存上限，但在写入存档目录证明文件之前中断。应用批次现在继续核对配置优先级、实际写入位置和读回字节。脚本模式的原版对照在报告中明确标记为未运行，Web 端另用源码和字节码运行对应的脚本模式验收；此前的原版结果仍为失败。[Windows 配置验收](../../tests/probes/player-config-sdk.ts) · [Web 脚本模式验收](../../tests/integration/startup-script-modes.test.ts)

## 画面淡出

原版 2.32r2 在不透明绘图面上混合纯色时，用 `(源色 × 不透明度 + 目标色 × (255 − 不透明度)) >> 8` 计算每个 RGB 分量，并保留目标遮罩。恰好为零时直接返回。输入为负时，原版进入混合路径，将源色权重降至零。这两种情况产生不同的结果。在原版记录中，初值为 `#6080A0` 的像素经半透明黑色覆盖后成为 `#2F3F4F`，经负不透明度覆盖后成为 `#5F7F9F`，两次独立观察的遮罩均为 128。修订将这两个结果用于游戏画布、脚本读取和剧情继续按钮的验收。[原版混合内核](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/IA32/colorfill.nas#L348) · [游戏验收](../../tests/integration/layer-color-opacity.test.ts)

## 暂停中的存档与菜单

第 180 批的 Chromium 游戏库验收共 128 项，122 项通过。其余 6 项在玩家主动暂停游戏后等候脚本求值按钮启用。这个按钮在暂停期间禁用。验收现在使用玩家可以操作的导出功能，逐文件核对导入前后的完整存档，再恢复游戏，实际加载章节并从游戏库重开。[第 180 批运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/45878405974) · [拖放存档](../../tests/library-browser/native-save-drop.spec.ts) · [跨版本迁移](../../tests/library-browser/save-backup-migration.spec.ts)

脚本菜单和系统快捷键现在共用虚拟键名的解析规则。游戏可以把返回标题绑定到 `Shift+Esc`。已有菜单展开时，Escape 优先退出菜单层级。原版 KAG 的浏览器用例覆盖取消和确认返回标题的两条路线。[原版菜单快捷键](https://krkrz.github.io/krkr2doc/kr2doc/contents/f_MenuItem_shortcut.html) · [KAG 键盘验收](../../tests/browser/kag-menu-access.spec.ts)
