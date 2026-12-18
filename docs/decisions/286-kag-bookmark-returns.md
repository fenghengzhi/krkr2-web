# 第 286 批　KAG 书签返回与 64 位路线标志

## 第 284 批实际到达的位置

[Tests 368](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702) 第一次尝试，对应提交 `d43866e2bfafa3b4d316f6a38cc82859ad78f2dc`。本次读取时整批尚无结论。下列数字来自已经发布并核对 SHA-256 的报告。

[Windows 原版与 Web 的同提交书签对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17234134839)中，原版 2.32.2.426 正常退出。190 项中 181 项与原期望一致。原版另有四项普通字典释放观察，四项均匹配。两份路线存档及两层返回的船票都已生成。

| 存档 | 原版恢复后读到的内容 |
| --- | --- |
| `flags-east.tjs` | 东线，标志 `-9214364837600034779` |
| `flags-west.tjs` | 西线，标志 `-9214364837600034778` |
| `return-frame-ticket.tjs` | 票号 `9007199254741029`，从 WEST 经 HILL 回到 STATION，栈深 2、1、0 |

两条路线的计数器同为 `-9223372036854775808`，奖励为 `-1`，返回时栈深从 1 变为 0，随后退出宏。东线原件的 `callStack[0].lineBufferUsing` 是整数 1，`pos` 是 54，返回点位于展开的宏内。

- Web 的源码和字节码各执行 190 项。每种模式中 147 项同时匹配原版和原期望，另有 8 项符合 Web 期望但缺少原版对照。20 项报告无法把整数 1 转为对象，14 项报告无法把整数 0 转为对象。`trace-assignment` 另报方法或属性调用错误。
- 两种模式都在首份原版书签导入处抛出 `script exception : object`。报告仅有 380/388 行，四份原版书签的导入与普通字典的 Web 结果均缺失。
- 同包 Chromium 的 8 项原版读档全部失败。4 项宏书签没有等到 Alice 的结果，4 项菜单读档没有到达 WEST，并记录了整数 0 转对象的错误。
- [跨后端读档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17234927822)中，两个方向的移位存档都通过，源码编译后的指令、文本存档、读回重写及二进制存档摘要在两端一致。两项路线切换只留下 `Route transfer or cleanup failed`。缺少内部异常，无法单凭这条日志确定出错的阶段。

## 返回栈的转换

[原版 Restore](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L795-L821)按顺序读取 13 个字段，`lineBufferUsing` 按布尔值转换。[Web 桥接](../../native/tjs2/bridge.cpp)复用一个可写的 TJS 值。[变体类](../../third_party/tjs2/tjsVariant.h)上有可写对象的指针转换和只读的布尔转换。直接对可写值做 `static_cast<bool>` 可能先选中对象指针转换，普通整数会在这里抛错。本批指定调用 `operator bool()`，保留字段顺序、缺失属性处理和下一次读取前的转换时点。

[共享脚本](../../tests/helpers/kag-return-frames.ts)让同一份书签的两层调用栈正序和逆序各读 11 个值。包含整数 0 和 1、`void`、`null`、两种数字字符串、负数、小数、数组、字典和 `4294967296`。每次恢复后重新存储，按顺序比较两层的标志。Windows 与 Web 都运行此项。[Web 生命周期测试](../../tests/integration/kag-return-lifetime.test.ts)还要求释放后回到原有资源数。

## 整数边界

同一份[原版整数报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17234134839)里，原版 8 份结果有 6 份符合既有期望。`shifts.tjs` 和 `shifts-restored.tjs` 各有 108/972 项不同。Web 对原件的导入重写一致，两种脚本模式直接计算和再次保存时都有相同的 108 个差异，合计匹配 20/24 份。

以 `81985529216486895` 为例，原版左移 255 得到 `-4263247521557512192`，算术右移 255 得到 `38177487`，左移 256 保持原值。移位次数 `2147483647` 与 255 的结果相同。原来的 32 位次数规则把这三个正数都归为至少 64 位。

[运行时](../../third_party/tjs2/tjsInteger.h)改用次数的有符号低字节。负值取低五位，0 至 63 正常移位，64 至 127 移尽。对未观察的次数，这是由上述结果推得的规则，仍须用原版验证。[整数脚本](../../tests/helpers/integer-shifts.ts)保留原 27 个次数并新增 18 个边界，两个操作数、三种运算、六种表达式共 1620 项。独立期望以无符号低字节和精确乘除法计算。[原生算术测试](../../tests/native/tjs-integers.cpp)按显式距离表检查 624 个额外组合。保留既有的 256 个操作数对和 1024 个常规移位组合。

## 如何复核存档和日志

1. [原版对照](../../tests/probes/kag-sdk.ts)保留原来的 190 项，新加 `return-frame-buffer`。四份原版文件分别捕获 TJS 异常，异常消息写入对应行并判失败，其余文件继续读取。每种脚本模式需要 191 个共同场景、4 个导入结果及 4 项字典观察。另查 `failures` 和 `cleanup`。
2. 原版 9 项 `trace-*` 均报告找不到 `Debug.addLoggingHandler`。本批对共同接口使用[原版日志位置](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/DebugIntf.cpp#L418-L451)与[文件输出](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/DebugIntf.cpp#L235-L288)。[同一段 TJS](../../tests/helpers/kag-notifications.ts)在解析器回调中记录标记，回调改变日志级别和换章的两项从 `onScenarioLoaded` 发起。比较各自原始日志的 SHA-256 与报告、每项唯一的首尾标记、回调结果和两端完整的行序列。只去除时钟前缀与换行差异，保留尾空格。跨文件调用还须包含压栈前深度及返回到 `*gate` 后的行偏移。Web 单独保留原有 9 项同步日志处理器回调，仍在输出过程中改级别和换章。复制解析器时从 `global.KAGParser` 取得类，避免子类中的同名构造函数干扰。
3. [跨后端读档](../../tests/probes/route-transfer.ts)分别记录每个存档的操作、期望与实际值。检查传输前后编译脚本的文件头、各文件摘要、停止后的存储和句柄。若写入时出现异常，另记已有的存档和清理失败，保留首个异常。查看 `route-transfer.tap`。
4. [Chromium 原版导入](../../tests/browser/kag-route-flags.spec.ts)在 `original-kag-bookmark-comparison` 中与宏书签、船票一同执行。先按提交号、SHA-256 和原版返回值核对东西两条路线，再只改文件名，通过播放器的原版存档选择器一次载入两份文件。恢复游戏后点击两次读档，检查路线、完整整数、栈深与画面。停止、刷新、重开原 XP3 后逆序读档，两次导出均逐字节检查两个槽位。普通浏览器套件保留 Web 自行写出文本和二进制存档的流程。

## 影响游戏验证的两个样本

- [过场报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17235611099)中主组通过 37/37，继承轨道通过 4/4，带字幕和章节的 4 项均失败。分片样本有 4 组选轨记录，普通文件未通过制片后的独立读回。[MP4 原件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17235009598)的 `chpl` 中两个标题均为零长度，四个 `tref/chap` 引用没有对应的 QuickTime 章节轨。[构建日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17234149321)也报告找不到章节轨。根据 [FFmpeg 的元数据开关](https://github.com/FFmpeg/FFmpeg/blob/n6.1.1/fftools/ffmpeg_mux_init.c#L2020-L2029)和[章节轨写入逻辑](https://github.com/FFmpeg/FFmpeg/blob/n6.1.1/libavformat/movenc.c#L6286-L6312)，[制片脚本](../../scripts/generate-mp4-text-fixtures.mjs)改为分别禁止自动复制全局与流元数据，保留输入 2 的章节标题。报告增加 `chapterReadback`，要求 ffprobe 仍读出 Opening、Arrival 和 0、3、6 秒边界。
- [追加光盘样本](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17235711274)在首段执行 `isoinfo -J -T 0 -f` 后没有找到 `/discgame/data.xp3`，两张更新盘均未生成。原始 `base.iso` 的 Joliet 目录扇区 30、31 含 `DiscGame` 与 `data.xp3`。旧报告没有原始列表，暂时无法断定漏项原因。[制盘脚本](../../scripts/generate-disc-sessions.py)对首段沿用普通启动盘的参数，只在追加段使用 [isoinfo 的 -T 偏移](https://github.com/Distrotech/cdrkit/blob/master/genisoimage/diag/isoinfo.c#L774-L779)。另用 [Linux ISOFS 的 sbsector](https://github.com/torvalds/linux/blob/v6.8/fs/isofs/inode.c#L624-L631)选择目录，在完整镜像上只读挂载 Joliet。分别保留列表、挂载信息和两种读回的文件摘要。两种读取都齐全才标记 `complete`。[独立对照](../../tests/conformance/disc-sessions.test.ts)要求三处目录均匹配。若 isoinfo 漏列文件，制盘和独立对照仍然失败，游戏可以继续使用 Linux 已逐字节核对的两张盘。读取到错误字节时立即中止制盘。

## 同批其他已取回的结果

- [Windows 2025 窗口移动](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17234556428)有效观察 7/7，退出码 0，清理完成。两个左键场景各按下一次，窗口移动 (37,23)。[Windows 2022](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17235057057)也有 7 项有效观察。两组都是受控窗口实验。
- [Node 专项结果](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17235802281)与[对应报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17234927822)中，除上述跨后端读档外的七组共通过 152 项。两次对象生命周期各 46 项，其余五组分别为 1、4、16、25、14 项。主套件有退出码 143 的记录，读取时缺完整结果。专项不代替主套件。
- [原版对照包](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17234134839)中返回对象 16/16 匹配，十进制数值的 `web`、`rounding-web`、`scale-web`、`frontier-web` 四份报告均完整。[AIFF 参考录音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17234818192)有 8 份完整变体。独立 UDF/CD 和原版存档迁移作业仍有失败，须另查。
- [Chromium 兼容清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17236625248)和 [Firefox 兼容清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17236286721)各通过 32 项。[Chromium 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17235746009)与 [Firefox 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17236051105)各通过 23 项。[活动切换](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17235527028)通过 25 项，[直接运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17236840163)通过 6 项。[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17234618067)仍以该提交的失败为准，待复核[第 285 批](285-low-memory-scenes.md)修订。

## 第 248 批补收结果

[Tests 332](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149) 第一次尝试，提交 `a48631a0db038ca2d74b788bd9ca142fa9c08992`。新收四份事件 ZIP，均已核对发布的 SHA-256、提交、运行、尝试、计划、开始和结束编号，无重试。累计包括[前次读取](285-low-memory-scenes.md)，各浏览器和套件内已收编号无重复。

| 套件 | 新收组 | 累计已收 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium 普通 | 已收齐 | 1644 | 1631 | 9 | 4 |
| Firefox 普通 | [3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17235141962) | 1644 | 1567 | 76 | 1 |
| WebKit 普通 | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17236260383)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17235404923) | 1041 | 1007 | 33 | 1 |
| 普通合计 | 17/20 组 | 4329 | 4205 | 118 | 6 |
| 游戏库 | [Firefox 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17235476713) | 426 | 424 | 2 | 0 |
| 离线应用 | 已收齐 | 68 | 68 | 0 | 0 |

Firefox 和 WebKit 普通第 3 组各有 4 项 KAG 路线失败。WebKit 该组另有 25 项旧影片和 1 项缩略图失败，第 1 组有 1 项旋转文字装饰和阴影失败、1 项旧文件拖放接口跳过。Firefox 游戏库另有 1 项大影片失败。尚缺 WebKit 普通第 2、6、7 组与游戏库两组。第 248 批早于[路线脚本修订](250-route-shifts-and-saves.md)，与第 284 批的返回栈问题分开记录。

取回时第 248、284 批尚无整批结论，第 249 至 283 批和[第 285 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50317709342)仍在等待。本批沿用 `[checkpoint]` 共享队列，应用与兼容性验证合并推送。没有在本地运行测试和探测，所有本批修订均待 GitHub 托管机验证。
