# 第 343 批　隐藏菜单栏后的选章与窗口内置类

本批实现和新增用例等待 GitHub 托管机验证。[第 342 批 Tests 426](https://github.com/fenghengzhi/krkr2-web/actions/runs/50844469921) 对应 `d90c6b81`，本次取回时仍在排队。[第 331 批 Tests 415](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933) 的作业与附件没有新增结论，继续保留[上次逐组记录](342-opening-replay-and-input-actions.md)。

## 打开第二个游戏窗口

游戏可能保留原版类的引用，再用全局 `Window` 或 `MenuItem` 保存自己的入口。之前的 Web 包装代码在运行时重新读取这两个名字，可能在创建绘图设备或第一次取得菜单时失败。

- [原版窗口构造](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L147-L180)直接创建默认绘图设备的类。[窗口菜单](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L596-L607)第一次访问时才调用[内部菜单工厂](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/MenuItemIntf.cpp#L582-L599)。[Web 窗口](../../src/engine/tvp/window.ts)使用宿主提供的原生类。窗口仍持有同一个菜单对象，脚本改写的全局名称保持原值。
- `new MenuItem(null,w)` 与 `w.menu` 共用窗口菜单栏。[Windows 菜单实现](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/MenuItemImpl.cpp#L22-L49)取得同一个平台菜单，[标题读取](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/MenuItemImpl.cpp#L134-L171)取本对象的字符串。[菜单记录](../../src/engine/scene/menu-items.ts)现在分别保存两个对象的标题。启用状态、显示顺序仍共享，脚本登记的子项和 `children` 数组各自独立。

## 隐藏菜单栏时打开弹窗

[原版 TrackPopup](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/MenuItemImpl.cpp#L213-L254)从根菜单查找所属窗口，再用指定菜单的句柄弹出子项。原版的[事件投递](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/MenuItemIntf.cpp#L201-L228)还要检查当前启用状态和窗口。

- [菜单树](../../src/engine/scene/menus.ts)允许脚本从已挂接的根菜单或隐藏的子菜单打开弹窗。只在本次弹窗范围内忽略标题本身和更高层的可见性。隐藏的子项、分隔符、禁用祖先下的条目、其他窗口的命令和过期请求不能完成选择。退出弹窗后，隐藏的菜单栏仍不能接受点击或快捷键。
- [浏览器视图](../../src/app/game-menus.ts)给鼠标和快捷键使用同一份弹窗状态，不修改菜单栏。父菜单在弹窗期间禁用再启用时，按钮和快捷键一同更新。
- 这项策略依据接口源码和菜单层次实现。现有[原版键盘记录](../../tests/fixtures/native-reference/README.md)覆盖以可见子菜单为入口的标志和命令行为，尚未证实所有 Windows 版本能把隐藏的根菜单作为弹窗使用。Web 保留窗口不可用、取消、递归等待和先返回再通知的处理。

## 临时菜单项的生命周期

宿主在无参命令失效时向内核返回父项及登记位置。旧内核忽略这份返回值，下一次插入可能重复占用同一位置。[内核导出](../../native/tjs2/bridge.cpp)和[构建清单](../../scripts/build-wasm.mjs)的 `nativeMenuItem` 升到版本 2，[播放器](../../src/player/create-session.ts)和[运行时](../../src/backends/script/tjs-wasm/runtime.ts)分别检查清单和实际模块。

[基类构造和失效](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/MenuItemIntf.cpp#L44-L108)区分无参数与显式空动作。[登记子项和重建列表](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/MenuItemIntf.cpp#L125-L202)只在有脚本所有者时持有其引用。

- `new MenuItem()` 有显示条目和命令号，`children` 对应位置为 `null`。[原生实例](../../native/tjs2/menu-item.inc)留出空位，父项不再强持有该对象或在自身失效时将其一起失效。游戏放弃最后一个引用后，Web 注销该位置，下一次读取会刷新同一个数组。此清理路径避免保留已销毁的条目。
- [会话](../../src/engine/session.ts)允许无参项结束弹窗或返回 `tpmReturnCmd` 指定的命令号，不向没有脚本所有者的条目派发事件。`new MenuItem(null)` 仍有脚本所有者，保留普通登记、覆写事件和释放顺序。
- [第 331 批原版与 Web 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17441427207)中的 `menu-construction` 两项仍然失败。原版执行 `new MenuItem(7,"bad")`、`new MenuItem(null,null)`、`new MenuItem(null,%[])` 都记录 `EAccessViolation`，`new MenuItem(void)` 返回重设后的动作参数错误。Web 保留动作或窗口类型错误。没有以这几次访问异常推导所有无效构造的文案，原对照及严格比较保持不变。

## 验证范围

第 331 批 [Chromium 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17442648711)、[Firefox 第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17443592379)和 [WebKit 第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17447126799)在 `menu-modal.spec.ts` 各通过 14 项，在 `menu-modal-host.spec.ts` 各通过 12 项。实际包含弹出时 Timer 调整顺序、打开子窗口和命令返回后通知等场景。这些旧日志没有覆盖本批隐藏菜单栏和无参临时项的改动。

1. [Windows 2.32 和 Web 共用的脚本](../../tests/helpers/menu-receivers.ts)增加三组公开调用。替换两个全局名称后创建窗口并更换绘图设备，核对同一窗口两个菜单对象的标题、索引和所有权，检查无参项在菜单列表中的位置。由[原版对照](../../tests/probes/returned-objects-sdk.ts)保留输入、事件、源码和字节码结果。
2. [集成场景](../../tests/integration/menu-receivers.test.ts)在两种菜单可见状态下操作同一份 KAG 章节和书签。弹出期间由计时器重排，选择后保存，重新创建会话读档，检查两次返回。另重复释放临时项八次，并检查父项先关闭时脚本保留的对象。[模态用例](../../tests/integration/menu-modal.test.ts)核对命令号、普通返回值、无回调和登记位置复用。
3. [浏览器游戏](../../tests/browser/menu-modal.spec.ts)先用 Shift+F7 选中隐藏标题下的命令，再用鼠标选择根菜单弹窗中的临时书签。[页面交互](../../tests/browser/menu-modal-host.spec.ts)验证上级禁用和恢复。[菜单树](../../tests/conformance/menu-popup-tree.test.ts)补充嵌套选择与失效请求。[登记测试](../../tests/conformance/menu-registration.test.ts)检查空位置复用及命令回收。

## 第 281 批新增报告

[Tests 365](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609) 对应 `97aaa753`。取回时 81 个作业中 42 个成功、28 个失败、4 个取消、3 个跳过，另 4 个尚无结论。本轮新增两份 WebKit 普通浏览器日志，均为首次尝试。构建、提交和作业身份一致，清单中每个标识均有开始和结束记录。

- [第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17455193581)有 235 项通过、1 项跳过。[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17455157960)有 195 项通过、18 项失败。失败包括字体测量缓存、字形装饰各 1 项，KAG 条件栈、控制属性、宏书签和宏目录各 4 项。
- [普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/job/156852709987)和[游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/job/156852709876)的注解都说明没有获分配托管机。普通第 4、7、8 组和游戏库第 2 组仍待取回。按相同提交的普通浏览器清单，Chromium 和 Firefox 的 1790 个用例完全相同，已收 WebKit 865 项均能匹配，另外 925 项缺 WebKit 结论。

| 套件 | 已收组数 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| 普通浏览器 | 16/20 | 4306 | 133 | 6 |
| 游戏库 | 3/5 | 456 | 16 | 0 |
| 离线应用 | 3/3 | 68 | 0 | 0 |

149 项失败按浏览器、套件、文件和完整用例名核对。在[第 297 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)中，143 项有同名通过，其中包括新增的 16 个 KAG 用例，见 [WebKit 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17416458926)。到[第 331 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933)，这 143 项中已取得 114 项通过，29 项未收到对应结果。另 6 项在两个后续批次均失败，包括 Firefox 影片时钟校准 1 项、背景音量 4 项和 WebKit 字形装饰 1 项。原提交的失败和缺项继续保留。
