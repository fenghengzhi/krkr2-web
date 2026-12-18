# 第 267 批　反复更新选章菜单

## 登记、显示和清理

游戏可以在选章后移除旧选项，把新章节插到菜单顶部，或者只调整原有选项的 `index`。玩家看见的是显示顺序。脚本读取 `MenuItem.children` 和父项失效时遍历的是登记顺序。原版[添加、移除和获取子项](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/MenuItemIntf.cpp#L125-L202)使用同一个可变数组缓存。[对象列表](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/ObjectList.h#L115-L147)在最外层遍历开始时整理空位。遍历期间移除后面的对象也会[从遍历副本中移除](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/ObjectList.h#L253-L285)。

[第 043 批](043-menu-object-lifetime.md)的 Web 实现为每次登记分配下一个位置。即使始终只有三个条目，累计登记达到 65,536 次后也无法再添加。清理时还要向宿主逐一报告所有历史空位。

- [菜单服务](../../src/engine/scene/menu-items.ts)记录子项在父项中的位置，移除和换父项时归还。子项重新加入时会排在登记顺序末尾，仍然可以放到任意合法显示位置。每个父项的 65,536 限额现在只统计尚未解除的登记。4,096 个活动菜单对象和 64 层显示树的限制保留。
- [TJS 绑定](../../src/engine/tvp/menus.ts)只接收按顺序排列的位置编号。刷新 `children` 时保留数组身份。清理时到达每个位置才取得当前对象。某个子项的终结器可以移除随后才要处理的子项。清理抛错后，重试只处理还在登记的对象。正在失效的父菜单仍拒绝插入。
- 原版 Windows 实现把[单选组写入一个字节](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/MenuItemImpl.cpp#L172-L181)。现在先在 TJS 中取整数低八位，避免跨入 JavaScript 后丢掉 64 位整数的低位。`1`、`257` 和 `9007199254740993` 因而属于同一组。
- 按照原版的[弹出菜单入口](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/MenuItemImpl.cpp#L221-L235)，[会话](../../src/engine/session.ts)遇到还没有所属窗口的菜单或其子项时，直接向脚本返回整数零。无需打开等待选择的界面。
- [网页菜单](../../src/app/game-menus.ts)重排时按条目标识保留键盘焦点。条目被移除或禁用时，优先使用本层相同位置的可操作条目，必要时退到上一层。这是 Web 端的交互选择。空弹出菜单仍可按 Esc 取消，重新填充后可以继续键盘选择。其他窗口或输入框已取得焦点时不夺回键盘。

## 托管验收

- [菜单服务](../../tests/conformance/menu-registration.test.ts)反复移除和插回一个章节 65,537 次，检查保留的三个位置、显示顺序、换父项失败、清理与释放。这是对真实菜单服务的直接调用，脚本对象由测试提供。
- [脚本集成](../../tests/integration/menu-lifetime.test.ts)用源码和字节码检查终结器移除其他子项后遇到异常、重新插入、再尝试退出，以及最后的资源数。两类检查随 `game-register-lifetime.tap` 上传。
- [Windows 原版对照](../../tests/probes/returned-objects-sdk.ts)在既有五项寄存器与对象观察后追加[三段菜单脚本](../../tests/helpers/returned-objects.ts)。记录子项从 BCA 变到 CAB、显示顺序回到 ABC、清理顺序、分组、脱离窗口后的普通弹出与返回命令模式。原版记录与 Web 两种脚本执行方式分别保留。预期值仍需原版运行确认。
- [原版 KAG 模板](../../tests/browser/kag-menu-rebuild.spec.ts)进入标题，鼠标选择 Hill，回调里移除并重挂菜单，键盘选择新插入的 Valley，再回到标题。要求进度依次为 0、7、99、0，同时核对剧情链接、显示顺序、脚本缓存、单选状态及清理。查看 `chapter-menu-rebuild`。[浏览器焦点用例](../../tests/browser/menu-modal-host.spec.ts)另查重排、禁用、嵌套菜单被替换、清空后再次填充、Esc 和其他窗口取得焦点。

本批改动待 GitHub 托管验证。没有改动 TJS 寄存器的回收时点。此前的菜单父项释放和终结器复活故障仍需[第 246 批](246-midi-clocks-and-object-release.md)及后续对照。

## 第 244 批的最终记录

[Tests 第 328 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727)第一次尝试最终失败，提交为 `ec614d6b7506249e9ccb4fbe21787efdb429460d`。保留[第一部分](265-backup-restore-and-cutscene-stop.md)和[第二部分](266-video-pause-clock.md)当时的执行状态。最后补收的三份日志均已按 GitHub 公布的 SHA-256 核对。

| WebKit 归档 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [普通 2/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17206106293) | 204 | 0 | 0 |
| [普通 3/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17205678541) | 198 | 29 | 0 |
| [游戏库 1/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17206740828) | 110 | 0 | 0 |

全部 28 份日志的提交、运行编号和尝试均一致。各组的计划用例编号无重复，与开始和结束编号逐一对应，没有重试。下表不含 Node、直接运行时、独立兼容性检查或原版对照。

| 套件 | 计划 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| 普通 Chromium | 1637 | 1624 | 9 | 4 |
| 普通 Firefox | 1637 | 1561 | 75 | 1 |
| 普通 WebKit | 1637 | 1563 | 73 | 1 |
| 普通合计 | 4911 | 4748 | 157 | 6 |
| 游戏库 | 627 | 613 | 14 | 0 |
| 离线应用 | 68 | 67 | 1 | 0 |

WebKit 普通第 3 组的 29 项失败中，四项在等待东线存档。另 25 项旧影片中，18 项中心像素通道差为 34，原有上限为 32。四项未等到 `legacy-action:0:1:pause`。三项读取来源第 0 帧时，一次读到第 3 帧，两次读到第 2 帧。后续对照见[第 259 批](259-paused-cutscenes-and-avi-color.md)与[第 263 批](263-windows-quicktime-color-and-paused-seeks.md)。

[第 244 批原版 KAG 和 Web 读回](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17200188216)已核对 SHA-256。原版匹配 168/170，东线和西线都报告 `Expected flag tag choose`。Web 匹配 338/346，除两种脚本模式的相同错误外，各缺两份原版路线书签。剧本修订见[第 250 批](250-route-shifts-and-saves.md)。普通字典的释放顺序分别匹配 4/4 和 8/8，此项没有测量菜单父子对象的释放。

## 第 245 批已发布的部分结果

[Tests 第 329 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120)对应 `e46d280863c15678ee36160a88eddc422cebdd09`。取回时还在执行，第 246 至 [266 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50253052425)在排队。以下七份归档的 SHA-256 已核对。

- [构建记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17207480032)显示应用已打包。[类型检查记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17206253422)未列出诊断。
- 对象身份分配专项的 [Asyncify](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17206559626) 和 [JSPI](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17206842564) 各 60 条，失败列表均为空。
- [原版播放器配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17207005454)匹配 12/12。[注册表读取](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17206905782)匹配并已清理测试项。[Ubuntu 上的 Wine 声音对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17206631707)主表匹配 72/72，进程退出码为零。Windows 原生声音对照须另行核对。
