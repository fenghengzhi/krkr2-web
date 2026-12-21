# 第 344 批　流式读取 XP3 索引与分卷章节

本批等待 GitHub 托管机验证。[第 343 批 Tests 427](https://github.com/fenghengzhi/krkr2-web/actions/runs/50848252960) 对应 `3e27caea`，取回时尚未开始。[第 331 批 Tests 415](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933) 仍有 [WebKit 普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/job/156803046579)在运行，62 个作业成功、24 个失败、2 个取消，沿用[此前逐组记录](342-opening-replay-and-input-actions.md)。

## 启动和切换章节

原先 Web 会把整个 XP3 索引放入内存。如果一份小章节在索引里带有很大的额外字段，解压后的索引一旦超过 64 MiB，游戏就无法打开。旧读取器还会拒绝超过 64 个索引的续接链。

[原版索引读取](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/XP3Archive.cpp#L365-L432)从签名后第 11 字节取第一个偏移，后续指针紧跟在已存储的索引数据后。每个指针和成员段地址都相对于 XP3 签名。每个 `File` 下通过[子块名称](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/XP3Archive.cpp#L433-L522)找文件名、分段表和可选的 `adlr`。原版在每段索引开头重新设置 `Count`。本批的多段合并可见性沿用 Web 行为，原版对照只使用单索引。

- [索引读取器](../../src/formats/xp3/index.ts)对未压缩索引按 64 KiB 分页。跨页字段单独拼合，分段表每次处理至多 2048 条记录。未知字段先检查父块边界，原样存储时可以越过剩余字节，压缩时继续消费解压输出。
- [归档入口](../../src/backends/files/archive-reader.ts)为压缩索引接入[流式解压](../../src/backends/files/archive-inflater.ts)。每次最多从来源读取 64 KiB，分成至多 4096 字节的输入交给解压器。字段读完还要核对解压长度和流尾。[资源列表](../../src/formats/xp3/archive.ts)在整个续接链校验完后才返回。损坏的 zlib 数据向脚本报告 `TVPUncompressionFailed`，来源读取失败和停止操作保留各自的错误。
- 每个归档最多 4096 个索引，记录已访问的偏移以检测环。存储和展开长度累计各限 256 MiB。读取的块头和已知字段累计限 64 MiB，文件名合计限 16777216 个 UTF-16 码元，文件数限 250000。分段、文件名和资源对象仍占内存。仅向 `readXp3` 提供一次性解压函数的调用方仍受单个压缩索引 64 MiB 限制。单个资源整读上限维持 64 MiB。

## 待托管验证

1. [格式用例](../../tests/conformance/xp3-index.test.ts)覆盖跨页代理对、单字节解压输出、4 GiB 后的稀疏索引、96 MiB 扩展、5107 条反序分段、87 次索引读取、循环与累计上限。另查末尾损坏、字段越界、同时等待的读者、取消和重试。
2. [会话用例](../../tests/integration/xp3-index.test.ts)用两个倒序导入的分卷组成一个含 77 个交替压缩与原样索引的合并程序。切口在第 64 个续接指针的第 3 字节之后。入口在最后一段，图片在第一段。重开时改变分卷导入顺序，两次均自动定位游戏。两种运行时分别跑源码和字节码，检查像素、章节求值、二进制存档中的大整数和重开。额外覆盖脚本捕获损坏流尾后重试、磁盘读取尚未完成时停止会话。
3. [Windows 与 Wine 原版对照](../../tests/probes/sli-sdk.ts)和[浏览器游戏库路线](../../tests/library-browser/xp3-paths.spec.ts)共用[四份章节包](../../tests/helpers/xp3-path-game.ts)。保留两份普通输入，新增两份在首个 `info` 和 `segm` 之间插入 [64 MiB 加 317 字节扩展](../../tests/helpers/xp3-index-fixtures.ts)的压缩索引。记录文件摘要和长度。原版在创建音频对象前读章节与脚本。Web 从原版 KAG 模板选章，保存进度 7，推进到 99，刷新后从游戏库重开，要求书签字节相同并能读回进度 7。

## 第 281 批新增报告

[Tests 365](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609) 对应 `97aaa753`。取回时 81 个作业中 43 个成功、29 个失败、5 个取消、3 个跳过，[WebKit 普通第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/job/156852710011)仍在运行。新增日志均为首次尝试，构建与提交匹配，用例清单与开始、结束标识一致。

- [WebKit 普通第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17458775059)共 240 项，236 项通过。4 项失败均来自 `native-saves.spec.ts`，涉及原版 KAG 缩略图、宏书签和读档进度，两种运行时各测源码目录与字节码 ZIP。四项在[第 297 批同组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514/artifacts/17416832501)和[第 331 批同组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17447126799)均有同名通过记录。
- [WebKit 游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17455489921)通过 114/114。[普通第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/job/156852709909)的作业注解说明未获分配托管机，与[上次记录](343-hidden-menu-commands-and-window-classes.md)里的普通第 3 组、游戏库第 1 组相同。按同一提交的 Chromium、Firefox 清单核对，仍有 685 个普通用例和 122 个游戏库用例缺 WebKit 结论。

| 套件 | 已收组数 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| 普通浏览器 | 17/20 | 4542 | 137 | 6 |
| 游戏库 | 4/5 | 570 | 16 | 0 |
| 离线应用 | 3/3 | 68 | 0 | 0 |

按浏览器、套件、文件和完整用例名比对 153 项失败。[第 297 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)中有 147 项通过、6 项失败。[第 331 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933)中有 118 项通过、6 项失败、29 项暂无对应结果。重复失败的 6 项包括 Firefox 背景音量 4 项、影片时钟校准 1 项和 WebKit 字形装饰 1 项。保留第 281 批的原始失败、取消和缺项。
