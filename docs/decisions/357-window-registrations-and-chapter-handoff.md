# 第 357 批　窗口关闭时依次释放绑定对象与写入章节书签

本批实现和用例待 GitHub 托管验证。一个窗口可以登记带有独立接收者的方法或对象。如果第一个登记项持有接收者的最后一个引用，后面的存档逻辑需要看到接收者已经执行的清理。

## 原版依据和实现

- [原版接口](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L736-L754)先取窗口实例，再检查参数个数并把第一个参数转为对象闭包。[登记与移除](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L625-L645)对整个闭包查重，同一对象配上不同接收者可以分别登记。移除时仅释放窗口持有的引用。
- [窗口失效](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L181-L255)先注销窗口并断开影片，再锁定登记表。顺序处理每个登记项，在成功使该对象失效后立即释放该项，然后处理下一项。原版捕获脚本错误并写日志。菜单和绘图设备在登记项之后处理。
- 之前的[脚本包装](../../src/engine/tvp/window.ts)将对象和身份键分开存在两份数组中，全部对象失效后才统一清空。现在[原生窗口](../../native/tjs2/bridge.cpp)直接保留闭包，按 `Object` 和 `ObjThis` 查找，直接安装 `Window.add` 和 `Window.remove`。登记不再经过 `Window.identity`，游戏覆盖脚本中的同名辅助函数不会改变登记。`__windowObjects` 仍返回一份独立快照。
- 每一项沿用[原生引用清理机制](../../native/tjs2/action-events.inc)。在可能重新进入脚本前先从集合移出当前项，局部引用保护调用所需的对象和接收者。正常失效时逐项释放。脚本报错时记录首次错误并继续下一项，释放最后一个引用时再次出现的脚本错误不应转移到后一个对象。虚拟机停止时解除包括窗口自引用在内的循环。已保留影片关闭失败后重试的路径。
- [内核](../../scripts/build-wasm.mjs)增加 `nativeWindowRegistration`。启动时按实际版本导出选择实现，ABI 保持 5。缺少该导出的内核仍使用脚本数组，无法保证本批新增的逐项释放顺序。

## 待托管验证的游戏流程

1. [双窗口场景](../../tests/helpers/window-bookmark.ts)以进度 99 开局。阅读窗口先登记带有第 7 章票据的对象两次，再登记存档对象和页面图层。只有先释放票据，存档对象才能写入 `7|seal,ticket,save`。笔记窗口和图层须继续可用。
2. [浏览器](../../tests/browser/window-main-window.spec.ts)点击实际关闭按钮，核对窗口、图层、写入次数和标题。导出备份，重新加载页面并启动相同文件，核对章节、游戏标识和书签字节。另用[两个独立会话](../../tests/integration/window-receiver.test.ts)检查同一脚本与存储。源码和字节码均覆盖 Asyncify 与可用的 JSPI。
3. [原版对照](../../tests/probes/returned-objects-sdk.ts)将两条[共同脚本](../../tests/helpers/window-lifetime-script.ts)追加到 Windows 返回对象项目中。观察第一项、绑定接收者和第二项的顺序，以及清理期间尝试增删登记的结果。原版和 Web 各自写出实际值，保留旧的菜单异常对照。
4. [生命周期检查](../../tests/integration/window-lifetime.test.ts)交替测试显式失效和最后引用释放，另让绑定接收者的清理主动抛错。[浏览器内核检查](../../tests/helpers/window-lifetime-runtime.ts)保存登记前后资源计数。[托管流程](../../.github/workflows/test.yml)让窗口生命周期与主窗口组都在两套内核运行，覆盖脚本清理失败后重试、异步影片关闭、注册表锁定和主窗口替换。

## 已取回的历史托管记录

取回时，[第 356 批 Tests 440](https://github.com/fenghengzhi/krkr2-web/actions/runs/50887683897) 对应 `d6d6c0f5`，仍在等待调度。以下为旧提交各自的首次尝试。新增下载的归档均按 GitHub 公布的 SHA-256 核对。浏览器逐项日志另核对运行、提交、应用构建来源、计划、开始和结束的用例编号，两份新日志都没有重试。

### 第 333 批

[Tests 417](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689) 对应 `a8c27886`，取回时显示排队，已登记 94 个制品。[应用构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17475295577)已产生清单。[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17472399057)在 `flac-disc.test.ts` 的 240 和 277 行发现同一作用域重复声明 `tagged`。保留该错误，[后续改动](336-font-measurement-and-native-rectangles.md)另行验证。

| 记录 | 通过 | 失败 | 跳过 | 覆盖 |
| --- | ---: | ---: | ---: | --- |
| [Node conformance](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17474347587) | 3382 | 4 | 6 | 308 个计划文件中，FLAC 文件未完成，另有 3 项 Wave 失败 |
| [Node 集成第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17475626447) | 627 | 14 | 0 | 72 个文件，Wave 路线重置 2 项及主窗口 12 项失败 |
| [Node 集成第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17475800193) | 474 | 5 | 0 | 71 个文件，事件动作 4 项及图片预载 1 项失败 |
| [Node 集成第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17473744343) | 480 | 11 | 0 | 71 个文件，字体、KAG、Vorbis 与拖放有失败 |
| [Node 诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17474434510) | 180 | 0 | 0 | 10 份 TAP |
| [游戏加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17475526039) | 2962 | 65 | 0 | 39 份 TAP，部分项目与其他组重叠 |
| [Chromium 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17474387975) | 23 | 0 | 0 | 其余浏览器待收 |

- Node 集成第 1 组的 72 个文件还没有报告。集成第 2 组的 12 项主窗口失败和加载与播放中的 36 项窗口生命周期失败，均观察到 `scriptObjects` 比基线多 25 个。临时句柄和窗口注销不能单凭这一差值判断。[第 337 批](337-kag-containers-and-game-diagnostics.md)已让测试在记录基线前使用共享数组工厂。第 333 批早于那次改动，本批继续要求逐项回归基线。
- [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17475816800) 与 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17474697392) 独立兼容清单各通过 32/32，WebKit 尚未取得。普通浏览器与游戏库也尚无逐项日志。
- [原版 KAG 与返回对象](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17474293378)中，KAG 原版匹配 204/204，Web 匹配 416/416，书签浏览器通过 12/12。[原版存档互通](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17475975152)中的开始、源码、字节码和结束四行均符合预期。返回对象的 Windows 记录匹配 12/13，Web 与原版匹配 24/26。`menu-construction` 的三个无效参数在原版产生 `EAccessViolation`，Web 返回参数错误。本批未更改菜单判断。

### 第 282 批

[Tests 366](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957) 对应 `81de5bad`，取回时仍在运行。[WebKit 普通第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17475916286)新增 182 项通过、2 项失败。按套件、文件、行号和完整标题可在同批 Chromium 找到 184 项。两次失败保留在[详细记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17474503242)。

- 跨标签页配额用例希望看到 2 个等待保存的文件，界面显示 3 个。旧记录没有逐个列名。当前用例另查日志文件、待保存的两个游戏文件和 IndexedDB 中的原值。
- 恢复过程中第 2 次写入失败后，页面仍处于暂停状态。旧导出助手等待控制台启用而超时，未完成回滚验证。两项后续调整见[第 287 批](287-dialogue-video-and-save-recovery.md)。
- 合并[此前记录](356-resumed-tjs-containers-and-kag-bookmarks.md)，普通浏览器已收 18/20 组，4731 项通过、156 项失败、1 项超时、6 项跳过。游戏库 4/5 组，570 项通过、16 项失败。离线应用通过 68/68，独立兼容清单通过 96/96。保留工具检查、原版对照失败和 Node 中断。
- 按浏览器、套件、文件及完整标题匹配第 332 批，172 项普通浏览器和游戏库失败中有 154 项通过、7 项仍失败、2 项跳过、9 项缺对应记录，包括这次新增的 2 项。单列的影片超时也没有对应记录。
