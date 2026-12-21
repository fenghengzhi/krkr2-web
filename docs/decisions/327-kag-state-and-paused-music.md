# 第 327 批　分支存档与选项菜单中的配乐

本批处理两个玩家能遇到的问题。正文与回想窗口同时读剧本时，读档应恢复各自的路线和返回位置。音乐先暂停、等玩家选择后再播放时，已解码的乐句应保持原样。下文的新增实现和预期都待 GitHub 托管验证。

## 正文、回想和跨章读档

[原版构造函数](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L325-L372)为每个解析器保留标签、宏字典和字典操作。[调用方法](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L2280-L2430)和[读取属性](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L2435-L2614)先找实际接收对象的原生实例。[赋值](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L404-L477)先复制宏和参数，再读调用栈和游标。旧宏成员释放时有机会执行游戏脚本，这个先后顺序会影响下一句对白。

- [脚本接口](../../src/engine/tvp/kag.ts)通过原生实例取得标签、宏、活动参数槽和内部编号，保留游戏可写的 `macros`、`macroParams`、`mp` 和同一个标签对象。脚本仍能读写旧的 `__kagId`，改写它不会切换解析器。字典方法在安装接口时保留，回调在实际接收对象上运行。复制行为保留嵌套值的引用，复制完成后再次核对源和目标，再读取源的当前游标。
- [解析器服务](../../src/engine/kag/service.ts)跟踪解析器和状态的弱引用。失效或销毁时清除待续操作并回收两份观察记录。每个会话仍限制 256 个解析器。[原生桥](../../native/tjs2/bridge.cpp)允许按原生编号直接读取仍然有效的状态。无法直接读取时经普通宿主调用查找。目标不合法、缺少参数和复制源不合法分别报告对应的原版错误。
- [共用剧本](../../tests/helpers/kag-text-units.ts)新增方法重绑、12 个错误接收对象与 5 个缺参调用、旧宏的终结器读取首字母三个对照。最后一项预期终结器读到 `A`，两个解析器接下来都读到 `BCDE`。[集成测试](../../tests/integration/kag-return-lifetime.test.ts)让正文持有 WEST、副本改选 EAST，复用同一个 64 位票号，依次返回山丘与车站。另一份预览保持中断，恢复后才到码头。覆盖脚本同名成员、参数引用、替换全局字典名和关闭时的清理。
- [浏览器章节测试](../../tests/browser/kag-return-frames.spec.ts)在预览中断期间通过菜单读档、返回两层和关闭正文，再检查预览。字节码版本故意把两个实例公开的编号写成一样。[连续对白](../../tests/browser/kag-text-units.spec.ts)和[集成计数](../../tests/integration/kag-text-units.test.ts)同时记录直接读取与回退情况。

## 在选项菜单停留

[WaveImpl 启动](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L2797-L2825)在判断暂停前尝试四次填充一级缓冲。设备暂停时[播放指针停住](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L2513-L2537)，[解码线程](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L1794-L1838)仍能[填充二级缓冲](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L2353-L2421)。SLI 标志表达式可能已运行，玩家还没听到该段音乐。

[混音器](../../src/engine/media/mixer.ts)对普通 Wave 的条件硬跳转沿用原有启动缓冲，在可听声部渲染完后，每经过约 125 毫秒的设备帧再尝试预读一个单元。整个应用挂起时不推进。缺页时保留已经选好的跳转和半个单元，等数据到达后续读。[播放队列](../../src/engine/media/audio-filter-chain.ts)在暂停时只解码，保留声音标签、播放位置和文件末尾事件，到实际播放时再交付。

这里使用确定的设备时钟，原版线程的瞬间调度仍可能有差异。[容量](../../src/engine/media/wave-buffers.ts)按二级缓冲配置限制，最多额外 8 个单元且每声道最多额外 48000 帧。总容量每声道不超过 192000 帧。384 kHz 的四单元启动队列已达上限。活动队列和定位时的候选队列都计入 64 MiB 会话预算。普通采样率的条件音乐可能占用更多预算。本批不推断平滑跳转或变调滤镜的后台进度。

| 一级 / 二级毫秒 | 即时计数预期 | 立即选择的前两句 | 等待后计数预期 | 等待后选择的前两句 |
| --- | --- | --- | --- | --- |
| 250 / 250 | 2 | dusk、moon | 4 | dawn、sun |
| 375 / 250 | 3 | dawn、moon | 5 | dawn、sun |
| 1000 / 1000 | 4 | dawn、sun | 12 | dawn、sun |

[原版 Wine 对照](../../tests/probes/wave-buffers-sdk.ts)保留三个立即选择输入，另开三个进程等待至少 1500 毫秒再选择，分别比较初值、等待后的计数和听到的标签。三项独立记录，初值偏差仍会使比较失败。[集成检查](../../tests/integration/wave-buffers.test.ts)逐单元核对静音、标志和位置，恢复后比较左右声道各 3840 个采样。[跨页测试](../../tests/conformance/conditional-prefetch.test.ts)覆盖冷页、逆序回复和全局挂起，[短尾测试](../../tests/conformance/wave-conditional-unit.test.ts)检查末尾标签和停止顺序。[浏览器检查](../../tests/browser/wave-buffers.spec.ts)对 250 和 375 毫秒的游戏实际录音，等待选择时检查双声道静音，点击后核对频率、标签和两处章节颜色。

## 本次取回的历史结果

以下按各自提交记录。第 299 至 302 批构建都在 `src/formats/video/mp4.ts` 第 285 行遇到 TS2698，未取得该应用的浏览器验证。工具检查还在 `nested-distribution.test.ts` 第 322、323 行报 TS7022、TS7024。各批均早于第 317 批的类型标注和[第 326 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50768382805)的 MP4 修改。两项修改的验证结论仍待取回。

| 批次与提交 | 取回时的工作流 | 成功 / 失败 / 跳过 / 未结束 | 附件 |
| --- | --- | --- | --- |
| [299 · Tests 383](https://github.com/fenghengzhi/krkr2-web/actions/runs/50677177341) `651ded4b951a19e3f10a47a1b5e144e6594b5583` | 最终失败 | 31 / 5 / 18 / 0 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50677177341/artifacts/17421374716) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50677177341/artifacts/17421761346) |
| [300 · Tests 384](https://github.com/fenghengzhi/krkr2-web/actions/runs/50678982254) `35e0357b930e56b2a59202694d869f8ac9412e59` | 最终失败 | 30 / 4 / 19 / 0 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50678982254/artifacts/17422386810) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50678982254/artifacts/17422012513) |
| [301 · Tests 385](https://github.com/fenghengzhi/krkr2-web/actions/runs/50681189210) `28aa798bc28b4fbc167a37e9ab9400c1409880ca` | 最终失败 | 30 / 4 / 19 / 0 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50681189210/artifacts/17423272098) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50681189210/artifacts/17422077830) |
| [302 · Tests 386](https://github.com/fenghengzhi/krkr2-web/actions/runs/50683157295) `079a0aa8eaf93bf41d707271109c728b64f07b89` | Windows 2022 光标作业仍运行 | 29 / 5 / 18 / 1 | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50683157295/artifacts/17423322040) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50683157295/artifacts/17422188727) |

[第 300 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50678982254/artifacts/17422366687)、[第 301 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50681189210/artifacts/17423206366)、[第 302 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50683157295/artifacts/17423341055)的 Windows 原版附件均有 191/191 项 KAG 匹配，尚不含本次新增的三项。普通转场及绑定均为 193/195，`video-arguments-first` 与 `video-arguments-changed` 在读取缺失的 `movie.status` 时中止。Windows 声音均匹配 55/72，其余 17 项缺少声音驱动。[第 300 批配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50678982254/artifacts/17422685384)和[第 301 批配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50681189210/artifacts/17422417937)均匹配 12/12，两批原版附件中没有单独的透明度转场报告。[第 302 批配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50683157295/artifacts/17422153649)12 项都遇到 `EAccessViolation`。该批透明度转场只收到 1/81 项，在 `ltAlpha-crossfade:start` 后出现访问异常。

Wine 主声音对照三批均匹配 72/72，不能替代 Windows 缺失的记录。独立的 Wave 缓冲比较中，[第 300 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50678982254/artifacts/17421014415)和[第 301 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50681189210/artifacts/17423540677)的三种配置都符合预期。[第 302 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50683157295/artifacts/17423143394)中，250 / 250 毫秒记录为 `queued|play|1|0|0|3`，预期末位为 2。随后确实收到 `heard|dusk,moon` 和 `done`，其余两种配置都匹配。该作业失败，保留初值差异。仅凭一次读数无法确定后台线程在脚本设置标志前已经完成了哪些跳转。

### 第 278 批缺失的影片结论

[Tests 362](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573)对应 `5698db68d5e3db05f6210f0c1b10434ad3fa24e6`，取回时 79 个作业成功 41、失败 30、取消 1、跳过 3，WebKit 普通第 6、7 组和游戏库两组还在运行。普通浏览器收到 18/20 份日志，其中 17 份完整。已收到的计划共 4883 项，通过 4724、失败 149、跳过 6、缺少结论 4。游戏库已收 3/5 组，通过 454、失败 16。离线应用通过 68/68。

| 新收 WebKit 普通组 | 计划 | 通过 | 失败 | 缺少结论 |
| --- | --- | --- | --- | --- |
| [第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17422179151) | 209 | 195 | 14 | 0 |
| [第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17422164061) | 251 | 221 | 26 | 4 |
| [第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17421818924) | 179 | 178 | 1 | 0 |
| [第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/artifacts/17421664314) | 220 | 216 | 4 | 0 |

[第 3 组作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50294588573/job/156602830895)被取消。启动了 248 项，结束了 247 项。`legacy-video.spec.ts` 的 MS Video 1 与 DivX 3 AVI 搭配 ADPCM 或 G.711 声音场景中，Asyncify 源码版只有开始记录，Asyncify 字节码和 JSPI 两种版本均未开始。[第 297 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)同名四项都通过，第 278 批仍缺四项。

按浏览器、套件、文件和用例名核对第 278 批目前有结论的 165 个失败项。第 297 批同名项中 157 项通过，6 项仍失败，包括 Firefox 的继承媒体地址影片、4 项焦点行为和 WebKit 旋转文字装饰。另有 2 项 WebKit JSPI 切页音量用例跳过。保留两批各自的结果。
