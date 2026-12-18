# 第 290 批　换盘后重新读取同名章节

本批改动待 GitHub 托管验证。旧用例的结果仅覆盖当时的游戏和输入。

## 阅读到一半时换盘

原有[会话用例](../../tests/integration/disc-change.test.ts)每次读章新建一个 KAGParser。[游戏库用例](../../tests/library-browser/disc-swap.spec.ts)在本地的 `first.ks` 中等待玩家换盘，再读新盘的 TJS 和图像。第 284 批 [Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17238616289)和 [Firefox 游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17236944874)各有 4 项完成了这个流程。它们没有检查同一个解析器从 A 盘读入章节，又从 B 盘打开同名章节的情况。

检查[解析器](../../src/engine/kag/parser.ts)发现，换盘之前已经读到的文本由解析器自己持有。换盘时清空共享缓存之后，`loadScenario` 仍可能因为文件名相同而把 A 盘的文本从头再读一遍。以下是本批选择的 Web 换盘行为，还没有 Windows 实机换盘对照。

- 光驱实际换入、弹出或恢复启动盘时，撤销这个盘符的旧标记。失败的插入不影响当前文本。标记只携带是否仍有效的信息，不持有镜像或文件。[目录查找](../../src/engine/storage/resolver.ts)记录直接路径以及优先级至少与命中目录相同的光盘搜索路径。高优先级盘位暂时为空时，解析器可能读到备用章节。重新插盘后仍要重查。直接命中的本地文件不受盘位影响。
- 已进入的章节、`assign` 得到的副本和章内标签可以继续读。若在子程序里换盘，普通 `[return]` 先按原有的行内容与返回位置检查恢复调用者。再次显式指定同名存储的 `loadScenario`、`[jump]` 或 `[call]` 则按新介质重新查找。书签恢复仍按存储名和标签执行，不写入盘符标记或光盘内容。跨章节返回仍要检查原有调用行。
- [共享缓存](../../src/engine/kag/service.ts)只移除受换盘影响的已读章节。尚未完成的读取留给原调用者，不能在换盘后回填旧内容。原有的 8 项容量、普通文件改写后的缓存行为、清理、虚拟章节回调和未参与本次查找的光驱各自保持独立。

## 在游戏的文件选择窗口中换盘

[打开文件窗口](../../src/app/game-dialogs.ts)也能使用“运行中换盘”。展开后可以选择设备文件、换入已导入的光盘、弹出或恢复启动盘。保存文件窗口仍禁止向只读光盘写入。

[选择器](../../src/app/storage-selector-view.ts)在换盘期间暂停文件确认，保留取消和停止。换盘失败保留现有选择。成功后清除原盘目录里的已选文件名，保留筛选项，重新读取同一目录。如果新盘没有对应目录或压缩包，依次尝试该盘根目录和游戏根目录。旧目录请求完成后再启动刷新。子对话框仍然占用游戏时，等待原请求回到前台。旧文件按钮和已经关闭的对话框均不能确认新文件。

[Worker 端](../../src/engine/storage/selector.ts)在确认期间核对光盘标记。即使两张光盘的文件名一样，也不能把换盘前对旧文件的确认交给新文件。这个保护覆盖确认时的异步归档查找和目录读取。确认后的路径仍是普通游戏路径，后续独立读取以当时的盘片为准。

## 本批验收

1. [制盘脚本](../../scripts/generate-disc-swap.py)制作两张 Joliet 镜像。使用 `isoinfo` 独立提取全部输入，再用 Python 标准库核对 ZIP 目录、CRC 和内部章节，保存两张镜像和各文件的 SHA-256 到 `swap-discs.json`。两张盘的调用行不同，只有 B 盘的 ZIP 提供 `priority.ks`。
2. [会话测试](../../tests/integration/kag-disc-chapter.test.ts)在两种脚本后端执行源码和字节码，使用默认分隔符与 `#`，检查返回栈、显式跳转、直接文件和 ZIP、同名设备镜像、双光驱、替换失败、读取中换盘、弹盘、恢复启动盘、共享缓存、文本和二进制书签。核对重开前后书签字节和退出资源。查看 `game-swap-discs.tap`、`game-swap-discs-jspi.tap` 与 `game-swap-discs.json`。
3. [选择器集成测试](../../tests/integration/storage-selector.test.ts)挂起 ZIP 打开，换盘后拒绝旧确认，在同一个请求重新选择 `bonus.tjs` 并读得 82。查看 `game-device-files.tap`。[对话框测试](../../tests/browser/system-dialog-host.spec.ts)保留迟到的目录回复和按钮，在父窗口暂停、恢复和关闭后逐次核对读取与提交记录。
4. [游戏库场景](../../tests/library-browser/kag-disc-chapter.spec.ts)实际点击游戏，在提示框或打开文件窗口中选择同名 `Story.iso`。检查旧章返回、新章入口和画面颜色。保存到游戏库后刷新并重开，检查仍由 A 盘启动，再插入 B 盘恢复书签。核对 `chapter-disc-results`、两次启动和两次换盘的截图、选择器截图与导出文件。旧游戏库的原版 KAG 场景继续运行。
5. 第 284 批[游戏专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17236690364)在影片检查的第 20 条通过记录后没有结尾。原作业时限为 10 分钟。现在先跑换盘检查，影片步骤仍以 10 分钟为限，整个作业改为 15 分钟，为其余步骤和报告上传留出时间。中断或缺少结尾不能计通过。

## 新取回的托管结果

[第 248 批 Tests 332](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149) 第一次运行已结束，整批失败，提交 `a48631a0db038ca2d74b788bd9ca142fa9c08992`。新增 WebKit [第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17241849688) 184 项通过、16 项失败，[第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17241808777) 177 项通过、22 项失败。普通浏览器已收齐。按文件、行号和去掉项目名的标题逐项比对，三个项目各有 1644 个不同用例，清单一致。

| 第 248 批普通浏览器 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| Chromium | 1631 | 9 | 4 |
| Firefox | 1567 | 76 | 1 |
| WebKit | 1572 | 71 | 1 |
| 合计 | 4770 | 156 | 6 |

游戏库 637/639 通过，离线应用 68/68 通过。此前的两项游戏库失败和游戏专项四项路线失败仍保留。

- [第 6 组详细日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17242287110)中临时分块回收 2 项、暂停交接 1 项、双语 MPEG 3 项、Video CD 10 项失败。10 项 Video CD 都没有看到 `vcd-play:play`。继续对照[片头返回](261-cutscene-rewind-and-language.md)和[私有重试](289-wave-labels-and-paused-movies.md)。
- [第 7 组详细日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50197934149/artifacts/17242018387)中分片影片 4 项、视频宿主和选项各 1 项、大影片 6 项、视频流选择 5 项、循环播放 1 项、后台音乐 4 项失败。大影片的两项持久存储检查打开数据库时被中止，四项临时会话写入 Blob/File 失败。对照[大影片存储修订](260-large-cutscene-storage-and-selection.md)。此批早于这些改动。

[第 284 批 Tests 368](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702) 第一次运行取回时仍在执行，提交 `d43866e2bfafa3b4d316f6a38cc82859ad78f2dc`。新增 WebKit [普通第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17244028746)通过 235 项，旧式文件拖放能力 1 项跳过。[离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17244161243) 22 项通过，与[详细报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17242992685)中的事件文件逐字节一致。

| 第 284 批普通浏览器 | 已收组数 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| Chromium | 4/4 | 1755 | 51 | 4 |
| Firefox | 8/8 | 1749 | 60 | 1 |
| WebKit | 5/8 | 1094 | 18 | 1 |
| 合计 | 17/20 | 4598 | 129 | 6 |

游戏库已收 586 项，569 项通过、17 项失败。离线应用 68/68 通过。仍缺 WebKit 普通第 2、3、6 组与游戏库第 1 组。工具类型检查失败和 Node 中断记录保持不变。第 249 批已进入排队状态，第 250 至 283、285 至 289 批在等待。取回结果后没有实时监控工作流。

本次新增的四份事件 ZIP 及 WebKit 离线应用完整报告均核对 GitHub 发布的 SHA-256。四组计划、开始和结束用例标识一致，没有重复或重试。三个普通组的详细报告按范围取回作业、构建、事件与日志成员，核对各自 CRC、提交、运行、尝试、构建信息，事件与完整事件包逐字节一致。未核对三个详细报告的整包摘要。`results.log` 的 SHA-256 如下。

| 报告 | 成员 SHA-256 |
| --- | --- |
| 第 248 批 WebKit 6 | `ed3cd7497a3f0e51b7cfd9b13747bffa0cf5fa159877ba8edbc99e63e797178a` |
| 第 248 批 WebKit 7 | `40905cfb8383d299b77152f541395618b79615c12ff2b6232e21b83455c11a6d` |
| 第 284 批 [WebKit 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17244335685) | `ad0190568192c2de94d11c68c83266983bd571e54666fabd53a798f864f8fd0d` |
