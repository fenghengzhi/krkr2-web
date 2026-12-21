# 第 330 批　菜单动作、选项重排与章节读档

玩家打开选章或读档菜单后，计时器可能调整菜单顺序。点击时游戏也可能移除刚选中的菜单项，在回调中切换脚本并读档。这个过程中，命令归属、显示位置和脚本引用有各自的生命周期。本批实现与新增用例都待 GitHub 托管验证。

## 菜单项

- [原版基类构造](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/MenuItemIntf.cpp#L44-L74)先读取动作闭包，再把对象类型的第二个参数解释为窗口。[Windows 构造](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/MenuItemImpl.cpp#L22-L49)忽略基类缺参时返回的状态，继续创建菜单项。`new MenuItem()` 没有脚本所有者，独立时 `root` 返回 `null`。`new MenuItem(null)` 有脚本所有者，动作为空。两种形式都能操作标题。显式 `void` 是非法动作参数。传入错误窗口时使用 `TVPSpecifyWindow`。
- [原生 MenuItem](../../native/tjs2/menu-item.inc)分别为构造、增删、弹出、点击和属性访问注册入口。[原版方法](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/MenuItemIntf.cpp#L263-L331)检查实际接收对象，然后检查参数数量。插入前先检查子项类型，再转换索引。子项可以是绑定到其他上下文的真实 MenuItem，不能靠脚本字段充当菜单项。错误使用当前 TJS 或 TVP 消息。回调保留动作自身的上下文，`event.target` 指向实际接收点击的条目。
- [脚本数组](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/MenuItemIntf.cpp#L125-L202)保留登记顺序和对象身份。新实现从 TJS 内部 Array 类取得 `clear`，不依赖脚本在缓存上写的同名成员。父项另外持有子项。脚本清空或修改数组不会移除菜单。换父项时先建立新引用再放开旧引用。父项失效时按登记顺序逐个读取仍存在的子项，允许终结器移除后面的条目。若终结器抛错，重试保留未完成的部分。停止会话时，VM 可以解除动作、数组和子项的循环引用。
- [菜单服务](../../src/engine/scene/menu-items.ts)保留每个原生实例的一个弱引用、父子登记和显示信息。删除了原先用于私有状态字典的第二个弱引用和脚本清理回调。声音与菜单共用[宿主返回数组和私有引用管理](../../native/tjs2/action-events.inc)。[播放器](../../src/player/create-session.ts)和[脚本运行时](../../src/backends/script/tjs-wasm/runtime.ts)检查 `nativeMenuItem` 版本 1。
- [弹出菜单](../../src/engine/scene/menus.ts)重排同一父项下的条目时，保留等待中的请求和命令号。原来的移除再插入会提前取消弹出菜单。实际删除或跨父项移动仍关闭受影响的菜单。这个等待策略是 Web 播放器的交互选择。弹出调用仍使用同一条 TJS 调用栈和[模态循环](../../src/engine/scene/menu-modal.ts)，失败时按原请求身份清理。
- [Windows 快捷键](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/MenuItemImpl.cpp#L197-L209)先转为键码，再从键码生成显示文字。Web 端[解析和格式化](../../src/engine/input/system-shortcuts.ts)共享同一套键名和修饰键。常用键统一大小写，不能识别的键清除绑定，标题制表符后的提示文字仍独立保存。标点保留输入字符，未覆盖 Windows 所有键盘区域的本地化名称。`HMENU` 等原生插件句柄仍不在本批范围。

## 验证安排

1. [Windows 原版对照](../../tests/probes/returned-objects-sdk.ts)保留原有 8 项，增加[五项脚本](../../tests/helpers/menu-receivers.ts)，核对无参构造、两轮消息重设与错误优先级、快捷键读回和选项跨菜单调用。原版日志、输入摘要、进程退出、Web 源码与字节码结果分别记录。
2. [脚本集成](../../tests/integration/menu-receivers.test.ts)在 Asyncify 和 JSPI 下运行。游戏先把选项转到另一个菜单，借用方法打开弹窗。计时器调整显示顺序后继续选择。回调移除并失效当前条目，再载入脚本，保存二进制 KAG 书签。在新会话里走同一条菜单路径读档，核对存档字节、超过 53 位的票号、两级返回、回调顺序和清理。
3. [登记压力用例](../../tests/conformance/menu-registration.test.ts)保留 65537 次重复登记、未完成清理的重试和顺序断言。[弹出菜单](../../tests/conformance/menu-popup-tree.test.ts)分别检查同层移动和跨窗口转移。[运行时检查](../../tests/helpers/menu-actions.ts)核对四次原生参数异常的诊断位置和[脚本捕获到的消息](../../tests/helpers/menu-lifetime-script.ts)。原先的三次位置检查指向旧包装脚本，动作类型错误也已改为原生转换。
4. 浏览器通过[真实菜单与计时器](../../tests/browser/menu-modal.spec.ts)检查重排后先返回再通知的顺序。[KAG 模板](../../tests/browser/kag-menu-rebuild.spec.ts)使用与旧包装函数同名的派生类成员，借用方法重排，鼠标与键盘依次选择 Hill、Valley 和 Home。[快捷键路径](../../tests/browser/kag-menu-access.spec.ts)从混合大小写输入读回 `Shift+F7`，再核对按键、清除、提示和后续游戏输入。

## 取回的 GitHub 托管结果

### 第 279 批部分记录

[Tests 363](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285) 对应 `fce1ddcc3b0c2e6f564fec333c257fc38da80d97`。取回时工作流仍显示排队，已能读取部分附件。逐一核对附件摘要、运行、第一次尝试、提交、构建来源以及计划和起止记录。本次收到的九份浏览器日志没有重试。

| 普通浏览器日志 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [Chromium 第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17428958412) | 440 | 1 | 4 |
| [Firefox 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17428951790) | 235 | 0 | 1 |
| [Firefox 第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17428934568) | 236 | 4 | 0 |
| [Firefox 第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17429340653) | 178 | 1 | 0 |
| [Firefox 第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17429581472) | 224 | 8 | 0 |
| [Firefox 第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17429830643) | 212 | 8 | 0 |
| [WebKit 第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17428843171) | 178 | 1 | 0 |

- 已收普通组 7/20，1731 项中 1703 通过、23 失败、5 跳过。失败涉及影片生命周期 1 项、原版存档 4 项、导出 2 项、音轨 4 项、影片时钟 4 项、焦点音量 8 项。按浏览器、套件、文件和完整标题与[第 297 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)核对，19 项同名通过，Firefox 顶层切页音量的 4 项仍失败。两批均早于[第 314 批系统 Firefox 调整](314-video-selection-deadline-and-native-firefox.md)。
- 离线应用 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17427348016) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17426818218) 各 23/23。仍缺 WebKit 离线与全部游戏库分组。
- [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17427593504)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17428420111) 和 [WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17428450525) 的独立兼容清单各通过 32/32。[直接运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17427982760)有三个浏览器与两个内核共 6 组完整记录，均包含旧菜单实现的两个脚本模式。不能据此判定本批的新菜单通过。
- [工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17426922454)有 7 处错误，涉及影片时钟、连续 Vorbis、长音轨、Nero 参考和路线迁移。保留原始失败结论。

### 第 310 批最终失败

[Tests 394](https://github.com/fenghengzhi/krkr2-web/actions/runs/50698765843) 对应 `f2a4f54ee73dab4f4eb1f1023e8c25a3350665d9`。GitHub 匿名 API 返回限流，使用运行页及核对过摘要的附件，不用矩阵分组图标推算作业数。

- [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50698765843/artifacts/17427859022)的 `mp4.ts` 第 284 行报告 TS2698。[工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50698765843/artifacts/17427084116)另有 `nested-distribution.test.ts` 第 322 至 323 行的 TS7022 和 TS7024。应用浏览器回归没有运行。后续的[压缩包类型修改](317-conditional-music-and-silent-video.md)与[影片修改](326-video-receivers-and-low-memory-lookup.md)仍需核对各自运行结果。
- [原版播放器](https://github.com/fenghengzhi/krkr2-web/actions/runs/50698765843/artifacts/17427104261)完成旧对象与菜单 8/8，KAG 196/196，普通转场与绑定 199/201。两项影片参数观察读取缺失的 `status` 时报错。透明转场首项匹配后，在 `ltAlpha-crossfade:start` 报 `EAccessViolation`，合计 1/81。[原版配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50698765843/artifacts/17426154841)的 12 份记录均以同类异常结束，匹配 0/12。两处均早于[第 328 批窗口生命周期修改](328-native-timers-and-trigger-actions.md)。
- Windows 声音匹配 55/72，另 17 项为 `DirectSoundCreate` 失败，错误码 `88780078`。[Wine 播放器](https://github.com/fenghengzhi/krkr2-web/actions/runs/50698765843/artifacts/17426727731)退出码 0，匹配 72/72，三种 Wave 配置均取得队列与乐句记录并匹配。

取回时[第 311 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50700719887)排队，[第 329 批 Tests 413](https://github.com/fenghengzhi/krkr2-web/actions/runs/50782496771)等待执行。本批推送后仅确认登记。未运行、取消、跳过及缺少报告的用例均不计为通过。
