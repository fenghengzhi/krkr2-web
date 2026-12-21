# 第 334 批 · 启动参数、应用锁和支线读档

## 从启动到读档

有些游戏把开场和追加路线放在同一个配置文件里，也会在用户配置中写入下次启动要继续的路线。新场景使用两行同名配置 `route=opening=WEST` 和 `route=bonus=EAST`。玩家选择追加路线，填写乘客名，写入二进制存档和 `krkr.cfu`。再次启动时，普通查询先得到 `continue=EAST`，按名称查询开场和追加路线仍能读出两行原始配置。

[场景](../../tests/helpers/launch-trip.ts)在写存档前申请应用锁。第二个标签页遇到已有锁时不进行编译和存档写入。取消输入后可以再选，确认后须保留中文姓名、整数车票号和两级 KAG 返回位置。只关闭游戏窗口时，持有锁的会话仍在运行。停止会话后，另一个标签页可重新申请。最后重载页面并从同一组游戏文件启动，检查用户配置和存档是否都已生效。

以上是本批的验证目标，执行结果待 GitHub 托管机返回。

## 同名配置和运行中改写

[原版启动顺序](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/win32/SysInitImpl.cpp#L1441-L1590)先选取用户目录，再按命令行、用户配置、默认配置、可执行文件内嵌配置的顺序排列选项。[读取和改写](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/win32/SysInitImpl.cpp#L1624-L1677)逐行比较请求名称，还要求其后紧接等号或字符串末尾。

- [配置读取](../../src/engine/system/project-config.ts)保留每层的重复行，包括同一文件里排在后面的值。[参数表](../../src/engine/system/program-arguments.ts)按第一段名称建立索引，常规查询直接读优先级最高的值。
- `System.getArgument("-route=bonus")` 返回 `EAST`。查询完整的 `-route=bonus=EAST` 返回 `yes`。只有部分单词的 `-route=bo` 查不到，返回 `void`。查询区分大小写。
- `System.setArgument` 只改写第一条符合条件的记录。没有匹配行时，新值排到先前选项之前。普通读取、带等号的查询、缩放和手柄重复按键时序使用同一份已生效的设置。启动时选定的存档目录保持不变，宿主传入的路径在字符串截断前接受检查。
- [Windows 原版配置场景](../../tests/probes/player-config-sdk.ts)增加同文件重复、用户覆盖和命令行重复的查询。Web 宿主传入的选项仍是每个键一个值的映射，配置文件层和脚本改写能保留多行。

## System 调用和锁

[原版通用接口](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/SystemIntf.cpp#L104-L199)、[平台接口](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/win32/SystemImpl.cpp#L611-L755)和[退出属性](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/SystemIntf.cpp#L381-L443)采用不同的值转换和返回值策略。

- [原生方法与属性](../../native/tjs2/system-methods.inc)接管此前由引导脚本提供的 13 个方法和 5 个属性的行为。方法在游戏调用处检查实参数量，保留调用方的 TJS 值、回调绑定和对话框请求身份。对话框失败时只撤销本次请求。两个退出属性先转为 32 位整数，所以写入 `0.5` 或 `4294967296` 会关闭相应选项。`eventDisabled` 使用 TJS 布尔转换。
- 丢弃 `getArgument` 和 `createAppLock` 的返回值时，实参仍求值，但不转换名称或申请锁。丢弃 `getKeyState` 的返回值时仍查询按键。重复添加同一连续回调不再读取频率。
- [原版命名互斥量](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/win32/SystemImpl.cpp#L500-L523)已存在时返回失败。[无界面后端](../../src/engine/ports/system.ts)和 [Web Locks 后端](../../src/backends/files/web-app-locks.ts)均拒绝同一会话重复获得同名锁。Web 保持同源、同游戏标识的范围。上一次申请失败的清理不能删除刚刚重试的锁。
- [原版命令调用](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/win32/SystemImpl.cpp#L680-L694)之后触发最高级别的内存整理。浏览器没有系统命令解释器。[Web 实现](../../native/tjs2/bridge.cpp)保留参数校验、字符串转换和整理步骤，返回启动失败值 `-1`，不执行命令或向宿主传出命令文本。依赖外部程序成功执行的游戏流程仍然受限。
- `nativeSystem` 提升到 9。内核不再接受旧的脚本委托。播放器拒绝旧清单，虚拟机在发布类之前检查内核版本。

## Debug 对照的前置条件

第 320 至 323 批都报告了同一个差异。新建 `Debug` 实例时，最后一个属性 `logLocation` 的类型是 `String`。当时 Windows 场景已经把目录写到 `Debug.logLocation`，Web 场景尚未写入该属性。

[TJS 属性写入](../../third_party/tjs2/tjsObject.cpp#L1605-L1628)会先根据本次操作的标志更新成员，再进入属性 setter。[原生类构造](../../third_party/tjs2/tjsNative.cpp#L340-L376)只向新实例复制没有静态标志的成员。普通赋值会清除相应标志，保留在先前实例上的成员不会因此改变。

[共同对照](../../tests/helpers/native-debug.ts)保留写入前的实例和原先的 `undefined` 预期，再检查写入后构造的实例能否读取字符串。另查只读面板赋值遭拒后新建实例的成员和面板身份。[原版采集](../../tests/probes/transition-sdk.ts)记录这两组新增脚本的文件摘要。尚需两侧实际输出确认。

## 托管检查

- [配置层与路径](../../tests/conformance/project-config.test.ts)和[参数与锁](../../tests/conformance/program-arguments.test.ts)覆盖内嵌、默认、用户、宿主四层优先级，以及锁申请失败后立刻重试和并发申请。
- [原生调用](../../tests/integration/system-native-calls.test.ts)替换脚本全局的 `__host`，检查参数、异常、同一请求的撤回、回调身份、命令失败后的整理和内核拒绝。旧委托拒绝、原版参数对照与原有的嵌套对话框检查继续运行。
- [会话场景](../../tests/integration/system-launch.test.ts)覆盖两个内核的源码和字节码，以及取消后重试、应用锁、整数转换和重启读回。[双标签页](../../tests/browser/system-launch.spec.ts)从真实指针进入输入框，保存后关闭主窗口、停止、转移锁并重新加载。

## 取回的历史证据

[第 279 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285)新增 [WebKit 游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17436621052)。提交 `fce1ddcc` 与构建一致，计划、开始、结束各 113 项，均通过。游戏库累计收到 4/5 组，567 项通过、16 项失败，尚缺 WebKit 第 1 组。普通浏览器仍为 5161 项通过、173 项失败、6 项跳过，离线应用通过 68/68。原来取消的作业保持原记录。

第 320 至 323 批最终全部失败。下表均为各自首次运行的制品。

| 运行与提交 | 构建和工具 | 原版转场与接口 | 播放器配置 | Wine 声音 |
| --- | --- | --- | --- | --- |
| [Tests 404](https://github.com/fenghengzhi/krkr2-web/actions/runs/50744586205) `b12fe247` | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50744586205/artifacts/17434203020) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50744586205/artifacts/17434393814) | [214/218](https://github.com/fenghengzhi/krkr2-web/actions/runs/50744586205/artifacts/17434139563) | [0/12](https://github.com/fenghengzhi/krkr2-web/actions/runs/50744586205/artifacts/17433584152) | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50744586205/artifacts/17435040537) |
| [Tests 405](https://github.com/fenghengzhi/krkr2-web/actions/runs/50747730023) `d41941d3` | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50747730023/artifacts/17433739882) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50747730023/artifacts/17434777676) | [214/218](https://github.com/fenghengzhi/krkr2-web/actions/runs/50747730023/artifacts/17433914413) | [12/12](https://github.com/fenghengzhi/krkr2-web/actions/runs/50747730023/artifacts/17435745887) | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50747730023/artifacts/17434413507) |
| [Tests 406](https://github.com/fenghengzhi/krkr2-web/actions/runs/50751720573) `3674d412` | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50751720573/artifacts/17434994355) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50751720573/artifacts/17434833397) | [217/221](https://github.com/fenghengzhi/krkr2-web/actions/runs/50751720573/artifacts/17435651676) | [0/12](https://github.com/fenghengzhi/krkr2-web/actions/runs/50751720573/artifacts/17435657715) | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50751720573/artifacts/17436081339) |
| [Tests 407](https://github.com/fenghengzhi/krkr2-web/actions/runs/50756018320) `f31aaf69` | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50756018320/artifacts/17437195259) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50756018320/artifacts/17435513242) | [221/225](https://github.com/fenghengzhi/krkr2-web/actions/runs/50756018320/artifacts/17435957016) | [0/12](https://github.com/fenghengzhi/krkr2-web/actions/runs/50756018320/artifacts/17436555404) | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50756018320/artifacts/17435913868) |

- 四次构建在 `mp4.ts` 第 284 行出现 TS2698。工具日志还记录 `flac-cuesheet.ts` 第 98 行的 TS2304。四次均早于[第 326 批](326-video-receivers-and-low-memory-lookup.md)和[第 331 批](331-shared-province-drawers-and-flac-tags.md)的相应修改。
- 原版 KAG 四次都匹配 196/196，类绑定 4/4，Debug 2/3。除上述 Debug 差异外，两项影片参数都在读取缺失的 `status` 时中断，`pixels-clip` 仍相差最后一个字节。第 322、323 批新增的字体方法均匹配 3/3，第 323 批图层控制匹配 4/4。
- 第 320、322、323 批配置各 12 项均记录 `fatal|EAccessViolation`，透明转场均只匹配 1/81。第 321 批没有透明转场报告。均早于[第 328 批](328-native-timers-and-trigger-actions.md)的窗口清理调整。Windows 声音每次均有 17 项没有可用声卡，匹配 55/72。Wine 四次均退出码 0。
- 取回时[第 330 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50786505963)在执行，[第 333 批 Tests 417](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689)在排队。本批推送后只确认工作流登记。下一次取回已结束的运行和新制品，跳过、取消、未执行和缺少结果的项目继续分开记录。
