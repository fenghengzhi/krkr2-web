# 第 273 批　选择存档文件导出与自动存档容量

## 玩家操作

在“存档与备份”里选好格式，点击“挑选文件导出”。可以筛选路径、跨页勾选、全选匹配项或清空选择。列表显示文件大小，确认前显示已选文件数和总量。游戏运行中也可以导出。如果脚本在此期间重写了所选文件，请点“刷新存档列表”后重新选择。直接点击“导出存档”仍能打包全部内容。

| 格式 | 可选范围 | 下载内容 |
| --- | --- | --- |
| 浏览器备份（JSON） | 当前会话的全部存档，包括游戏目录里的图鉴和设置 | 含游戏标识的第 1 版备份。保留原路径和大小写，可在同一游戏中直接导入 |
| 原版游戏存档 | 当前游戏的 `System.dataPath` 下的存档 | UTF-8 ZIP，路径以存档目录为根。书签和缩略图如果在同一文件，会一起保留 |

[导出面板](../../src/app/save-export.ts)和[文件列表](../../src/app/save-file-selection.ts)按文件操作。脚本若把同一个进度拆成书签、缩略图和其他附属文件，需要一起选择。浏览器中不同目录的存档有可能映射到相同的原版文件名，这时列表附上来源路径。不能同时打包 Windows 下重名或文件与目录冲突的条目。

## 保留当前游戏的进度

[写覆盖层](../../src/engine/storage/save-overlay.ts)在首次载入、游戏写入和导入提交后分别给文件分配版本号。打开面板时，页面只收到存储路径、导出路径、版本和长度。确认后 [Worker](../../src/workers/session.worker.ts) 在本次会话中按原始路径逐一核对，包括大小相同的重写。整批有效才复制选中的字节。修改其他文件仍可导出。开始编码后使用这一次的快照。切换游戏或格式会关闭选择并丢弃后到的结果。Worker 协议为 83。

[存档容量](../../src/engine/ports/saves.ts)沿用每个游戏 10000 个文件和 64 MiB 原始字节的限额。此前只在导入时核对合并后的文件数，普通写入只看本页的字节数。现在普通游戏写入还会检查文件数、正在提交的导入和最终持久化批次的大小。旧版已经超限的存档可以读取、分批导出和缩小，普通写入不能进一步增加已超限的项目。整份旧备份仍可能超过导入限制。JSON 和 ZIP 的输入各有 96 MiB 的文件大小上限。

[IndexedDB](../../src/backends/files/indexeddb-saves.ts)保持原有第 1 版结构。在已有的游戏资料记录里附带每次提交生成的版本标识，文件和标识一起提交。当前会话缓存各路径的长度。在新的读写事务中，标识和文件数都与缓存相符时可以复用长度。标识缺失、另一页提交或文件数改变时重新读取该游戏的记录。导入一直按实际记录计算。事务失败保留以前的文件，未提交的本地写入仍可导出。

该检查针对容量。其他标签页的内容不会自动同步到正在运行的剧本。同一路径在两个标签页中先后保存时，数据库保留最后一次成功提交的值。绕过播放器直接修改数据库、同时保持标识和条目数不变的写入无法由这项检查识别。自定义存储需要自行实现跨会话的提交检查。

## 待托管验证

- [文件选择与容量](../../tests/conformance/save-backup-exact.test.ts)覆盖重名、越出目录、路径被替换、文件等长更新、恢复期间再写入、另一会话占满限额和超限旧存档缩小。见 `game-split-saves-and-disc-audio.tap`。[脚本集成](../../tests/integration/native-saves.test.ts)分别检查源码、字节码、自定义存档目录和日文文件名。
- [浏览器](../../tests/browser/save-export.spec.ts)在游戏继续写入时跨页勾选、刷新和切换格式。另一场景让第二个标签页通过实际文件选择器填满剩余容量，再让第一页在一次脚本求值中改写旧进度并新建文件。检查两笔写入一起失败、旧内容未变、新文件可导出。留存 `updated-selection.json`、`pending-save.json` 和 `competing-tab.json`。
- [游戏库](../../tests/library-browser/save-backup-exact.spec.ts)保留整份备份挑选恢复的原有检查。在同一份原版 KAG 游戏中，选择进度 7 的书签与图鉴导出 JSON，再单独导出进度 99 的 ZIP。独立校验 ZIP 目录、CRC 和书签原始字节。重开后导入这两份真实下载，通过游戏里的读档链接检查 99、7 和再刷新后的 7，笔记保留 99。见 `chapter-7.json`、`chapter-99.zip` 和 `exact-restore`。

以上均为第 273 批新增或扩展的检查，尚未计为通过。

## 第 246 批已发布的部分结果

[Tests 第 330 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629)第 1 次尝试对应 `593d427d4823a807b9c1ab4a47b0e5086829c97e`。此次取回 22 份归档，SHA-256 均与发布值相同。取回时整批尚未结束。以下数据属于该历史提交。

| 检查范围 | 取回结果 |
| --- | --- |
| [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17215196805)、[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17214642232) | Vite 生成应用，类型检查日志中没有 TypeScript 报错 |
| [游戏加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17213958718) | 30 份 TAP 共通过 1579/1583。寄存器及菜单组通过 108/108，追加光盘组通过 30/30，包括源码与字节码启动 WORM 游戏、换分支和恢复书签 |
| [直接运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17215711457)、对象分配 [Asyncify](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17215165717) 和 [JSPI](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17215285481) | 三种浏览器和两种后端的 6 组都通过。两份分配记录各 60 条，失败列表为空 |
| [Chromium 普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17216261141)、[Firefox 普通第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17216435737) | 分别通过 417/418 和 204/204。两组的计划、开始和结束编号一致，无重试 |
| 离线应用 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17215067464) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17215391527)、[原生活动状态](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17213714699) | 分别通过 23/23、23/23 和 25/25 |
| [Web 端导出的原版存档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17213184880)、[Windows 原版读档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17215235647) | 两种脚本模式导出 ZIP 的 SHA-256 同为 `4a09d7f2ed81adcf1cc9adaa8bc01a2753890bb4e8d8cbcd31be2df03d4b7073`。原版收齐 4 条记录 |
| [原版配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17213778227)、[注册表](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17213533844)、[查找光盘](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17214891690)、[启动光盘](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17215440521) | 配置 12 项、注册表 3 行、查盘 5 行匹配，启动盘收齐 6 行 |
| [Wine 原版声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17213673537)、[过场转换](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17215037776) | Wine 匹配 72/72，过场主组与继承偏移组分别通过 27/27 和 4/4 |

[原版与 Web 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17215640128)中，Windows 2.32.2.426 的 5 种对象释放观察和 Web 源码、字节码共 10 项均匹配。菜单从函数返回时子项有效，复用寄存器或整理后失效，终结器执行一次。对象复活时脚本接到异常，显式失效再次终结。KAG 部分原版匹配 168/170，Web 匹配 338/346。游戏专项的 4 项失败也都报告 `Expected flag tag choose`。后续剧本与整数运算修订见[第 250 批](250-route-shifts-and-saves.md)。

[Chromium 第 3 组现场](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17216625565)里，Asyncify 游戏在刷新后已读到 `persistent-count=2`。跟踪记录的暂停点击结束于 79365.096 毫秒。直接给隐藏文件框设置备份的操作结束于 79374.036 毫秒，79383.068 毫秒的快照才出现“已暂停”。等待导入通知 12 秒后失败。这份记录没有证明导入完成。后续的[第 265 批](265-backup-restore-and-cutscene-stop.md)改用实际文件选择器。

[独立 UDF](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629/artifacts/17215122435)中策略 4096 的 DVD 与 WORM、VAT 2.01 和追加外置表的 VAT 1.50 完成三方读取。原始 VAT 1.50 的 Web 和 udfinfo 读取成功，Linux 只读挂载仍报无法读取超级块，退出码 32。

本次没有取得 Node 主套件、游戏库、其余 18 个普通浏览器分组和 WebKit 离线应用的完整结果。后续各批直至[第 272 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50273478107)仍待按提交取回。
