# 第 369 批　配乐切换点与跨场景存档

本批实现和新增检查待 GitHub 托管验证。

## 在副歌的第一个样本前暂停

一首 8 kHz 的乐曲每个设备缓冲块有 1000 个样本帧。游戏在第 1000 帧选择副歌，从文件的第 2048 帧开始播放。随后脚本改变下一轮的路线。若在两个缓冲块交界处存档，写入 1000 会使读档后的游戏跳过原先选定的副歌。

原版 [StartPlay](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L2779-L2818) 在检查暂停之前填充首批缓冲块。[GetSamplePosition](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L2969-L3006) 用设备指针选择当前块，再按[该块的片段](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/WaveSegmentQueue.cpp#L237-L260)换算文件位置。播放中定位会重新填充缓冲区。暂停时定位只改变之后的解码位置。

- [混音器](../../src/engine/media/mixer.ts)在条件播放启动和播放中定位完成时，采用第一块实际数据的源位置。若开始位置恰好是有效的 SLI 跳转点，脚本在播放首个样本之前就能读到目标位置。流式定位等待文件页时保留原播放位置。
- [音频队列](../../src/engine/media/audio-filter-chain.ts)在恰好播完一整块时读取下一块已经排好的起点，保留指向样本零的回跳。此时不交付下一块的首个标签。未入队的旧槽位或没有样本的块不能提供新位置。下一块尚未解码时保留当前片段终点，不为位置查询提前执行条件或标签。
- [第 334 批集成第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17492597368)的普通 Wave 跳转检查有两项报告 `8192,106`，旧断言期望 `8200,106`。从 8158 开始，882 帧正好播完 34 帧前奏和 106 次八帧循环。下一帧是 8192，8200 已越过文件中最后一个样本。[定位检查](../../tests/integration/wave-seek.test.ts)改为核对可继续播放的位置，另给循环段写入独立波形。暂停并拒绝越界定位后，连续核对两段 882 帧的声音、位置 8194 和 8196、标签累计 216 和 327。普通硬跳转实现见[第 322 批](322-dialogue-fonts-and-chorus-cursor.md)。

## 托管检查

[混音器检查](../../tests/conformance/wave-conditional-unit.test.ts)使用内存和流式 WAV，在 8、44.1、48 kHz 设备上检查前进、回跳、重采样插值、可视化取样和暂停。另检查从跳转点暂停启动、播放中再次定位和远端样本页延迟到达。目标页到达前，不能发布新标签或提交播放位置。

[音乐与剧情](../../tests/helpers/wave-queued-route.ts)从礼堂调用舞台子剧情。[集成检查](../../tests/integration/wave-conditional-unit.test.ts)在第一段播放结束时保存 KAG 调用现场、音乐位置和新路线。关停后由另一个虚拟机读取同一份二进制存档，逐帧核对副歌、前奏和另一段旋律，再返回礼堂。检查读档前后的文件字节和退出时的资源释放。

[浏览器检查](../../tests/browser/wave-queued-route.spec.ts)在暂停状态从切换点启动，点击保存和播放，再停机、刷新、重开。第一次和读档后都应从副歌进入前奏。第三段第一次应为已排好的副歌，读档后应为按保存的选择新排的旋律。分别保留暂停录音、实际播放录音和日志。源码和字节码均覆盖 Asyncify、JSPI。Windows 的 DirectSound 本轮缺少驱动，无法用这份记录验证设备实测结果。

## 启动参数与应用锁

[第 334 批原版记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17492080801)的四项启动对照全部匹配，其中针对唯一名称的加锁观察为 `1|0|1|0|1`。[托管集成日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17492865903)中，Asyncify 和 JSPI 各有源码、字节码两项在 `System.createUUID()` 处报告缺少随机字节服务。四项原有双会话读档检查都通过。

[启动检查](../../tests/integration/system-launch.test.ts)现在注入与播放器相同的 `fillWebRandomBytes`，保留[缺少服务和服务抛错的专项检查](../../tests/conformance/system-core.test.ts)。[售票脚本](../../tests/helpers/launch-trip.ts)只在购票成功时创建唯一票号，写入带调用栈的存档。[两个浏览器标签页](../../tests/browser/system-launch.spec.ts)验证售票窗口关闭后原会话仍持锁，游戏停止后另一会话才可申请，新会话读档时仍使用原票号。

## 取回的 GitHub 托管结果

下列记录均来自首次尝试。引用的压缩包已核对 GitHub 公布的 SHA-256。普通浏览器、游戏库及离线应用的逐项日志核对了提交、运行、构建来源、计划与结束的唯一编号和整组结束记录。[第 368 批 Tests 452](https://github.com/fenghengzhi/krkr2-web/actions/runs/50929641661) 对应 `d012926c`，取回时等待调度，尚无作业。

### 两批已结束的浏览器结果

两批最终结论都是失败。普通浏览器的 20 个分组、游戏库的 5 个分组及离线应用的 3 个分组都收齐了。每批普通浏览器和游戏库分别按文件、行号和完整标题核对，三个浏览器的用例清单一致。

| 批次与套件 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [283 普通浏览器](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071) | 5221 | 188 | 6 |
| 283 游戏库 | 684 | 24 | 0 |
| 283 离线应用 | 68 | 0 | 0 |
| [333 普通浏览器](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689) | 5854 | 49 | 10 |
| 333 游戏库 | 759 | 0 | 0 |
| 333 离线应用 | 67 | 1 | 0 |

- 第 283 批 `0fdf7117` 共 82 个作业，42 成功、34 失败、3 取消、3 跳过。新增 [WebKit 普通 2/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17491433018) 199 项通过、18 项失败。[附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17490907841)中四组 KAG 条件与宏存档共 16 项，以及一项字体缓存检查，在第 333 批均已通过。旋转文字装饰的检查两次均失败。
- 第 333 批 `a8c27886` 共 90 个作业，62 成功、28 失败。新增 [WebKit 游戏库 2/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17489739193) 和[附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17490378089)，123 项全部通过。三种浏览器的游戏库各通过 253 项。
- 按浏览器、套件、文件和完整标题对照第 283 批的 188 项普通浏览器失败，第 333 批中 178 项通过、2 项跳过、8 项仍失败。重复失败有 4 项切页音量、1 项旋转文字和 3 项影片。游戏库原先失败的 24 项均在第 333 批通过。此前的类型检查、Node 失败和未执行项见[第 368 批](368-kag-line-callbacks-and-route-bookmarks.md)。

### 第 324、325 和 334 批

[第 324 批 Tests 408](https://github.com/fenghengzhi/krkr2-web/actions/runs/50759908135) 最终失败。[第 325 批 Tests 409](https://github.com/fenghengzhi/krkr2-web/actions/runs/50764210119) 取回时仍有两个 PNG 作业排队。两批[应用构建 324](https://github.com/fenghengzhi/krkr2-web/actions/runs/50759908135/artifacts/17491433945) 和[应用构建 325](https://github.com/fenghengzhi/krkr2-web/actions/runs/50764210119/artifacts/17491248046)均因 `mp4.ts` 第 284 行的对象展开类型错误失败。[工具检查 324](https://github.com/fenghengzhi/krkr2-web/actions/runs/50759908135/artifacts/17491516289) 和[工具检查 325](https://github.com/fenghengzhi/krkr2-web/actions/runs/50764210119/artifacts/17491357000) 另有 `flac-cuesheet.ts` 第 98 行缺少 `TextDecoder`。各有 18 个作业跳过。

[第 334 批 Tests 418](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336) 对应 `6dd6a25c`，取回时 48 个作业成功、15 个失败、20 个执行中、6 个排队。[应用构建成功](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/job/157208354434)，[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17491488789)只剩 `flac-disc.test.ts` 重复声明 `tagged`，改名见[第 336 批](336-font-measurement-and-native-rectangles.md)。下表各行独立统计，加载与播放与其他组有重叠。

| 托管记录 | 通过 | 失败 | 跳过 | 覆盖情况 |
| --- | ---: | ---: | ---: | --- |
| [Node conformance](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17491957971) | 3385 | 4 | 6 | FLAC 文件未完成，另有三项长 SLI 循环失败 |
| [Node 集成 2/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17491547585) | 578 | 6 | 0 | Vorbis 和文件拖入 |
| [Node 集成 3/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17492597368) | 506 | 43 | 0 | 事件、图像预取、Wave 定位和窗口生命周期 |
| [Node 集成 4/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17492571256) | 540 | 19 | 0 | 字体、KAG、Wave 标志和主窗口 |
| [Node 诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17491924729) | 180 | 0 | 0 | 独立诊断 |
| [加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17492865903) | 2997 | 69 | 0 | 39 份 TAP |
| 离线应用 | 68 | 0 | 0 | [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17491648827)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17491737923)、[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17493416195) |
| 独立兼容清单 | 96 | 0 | 0 | [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17492976934)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17493645786)、[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17492027649)，作业类型检查仍失败 |

[集成第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/job/157211017398)测试步骤运行 69 秒后以 143 退出，缺少文件报告。[执行覆盖清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17493037895)只收到 288 个文件中的 216 个，其余 72 个没有结论。第 333 批唯一失败的 WebKit 离线媒体用例在第 334 批通过。普通浏览器和游戏库取回时还没有逐项报告。

[原版 SDK](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17492080801)中转场与接口对照记录 242 项，匹配 238 项。两项影片参数与两项图像预取未匹配。声音对照中 60 项匹配，17 项缺少声音驱动，包括定位标签检查。
