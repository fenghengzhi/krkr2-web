# 第 355 批　XZ 压缩的游戏发行包和桌面书签

本批实现和用例待 GitHub 托管验证。导入方式与已有 ZIP 游戏一致。发行包可以保留原来的目录、启动脚本和 XP3。玩家也可以从压缩的桌面备份中只选一个书签。

## 读取范围

[PKWARE APPNOTE 4.4.5](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT) 将 XZ 列为 ZIP 方法 95。[ZIP 目录](../../src/formats/zip/archive.ts)按每个文件的压缩方法选择解码器。普通 ZIP 和 ZIPX 可混用存储、Deflate、LZMA、XZ 等方法。这次增加的是包内成员读取，单独的 `.xz`、`.tar.xz` 和加密 ZIP 仍不在支持范围内。

- [解码入口](../../src/formats/zip/lzma.ts)复用 ZIP LZMA 的延迟加载、分块读取和取消清理。方法 14 继续读取 ZIP 专用属性与结束标记。方法 95 从 XZ 文件头开始，单次输入和输出各不超过 64 KiB。
- [原生接口](../../native/zip-lzma/decoder.c)使用 [7-Zip 24.09 的流式接口](https://github.com/ip7z/7zip/blob/24.09/C/Xz.h)。在 ZIP 给出的压缩范围内，选择按[完整 XZ 文件](https://tukaani.org/xz/xz-file-format.txt)读取，包括多个流和四字节对齐的零填充。需要完整的索引和结尾。允许无块校验、CRC32、CRC64 和 SHA-256，拒绝无法核验的类型。每个文件仍需通过外层 ZIP 长度和 CRC32 检查。
- 每块 LZMA2 字典最多 32 MiB。较小文件按完整解压长度选择够用的字典档位，避免为短脚本预留发行工具声明的巨大窗口。文件和所需窗口都超过 32 MiB 时拒绝打开。整个编解码模块沿用 64 MiB 内存上限。
- [范围读取](../../src/formats/binary/deflate-ranges.ts)首次读取需要完成校验，即使调用方只请求文件尾部。大文件只保留所需范围和有限的预读数据。之后的回读可能需要从头解压。超过 64 MiB 的文件仍须使用分段接口。
- [构建](../../scripts/build-zip-lzma.mjs)从同一版本获取[列出的公共领域源文件](../../native/zip-lzma/source.json)，核对各文件 SHA-256，编译进现有的 `zip-lzma` 模块。源码清单、模块和[署名文件](../../public/licenses/zip-lzma/LICENSE.txt)进入托管构建记录。玩游戏时无需联网获取解码器。

## 托管验证范围

1. [独立样本](../../scripts/generate-xz-game-fixtures.py)用 Python `lzma` 生成 XZ 数据，`zipfile` 负责目录、名称与偏移。写入方法号、原始长度和 CRC 后重新读取目录，按压缩范围用 liblzma 逐项解压，对照原始输入。保存源码和字节码两套发行包、桌面存档以及一个 72 MiB 加 257 字节的编号资源。
2. [解码检查](../../tests/conformance/zip-xz.test.ts)比对全部原始字节摘要和原版书签。另用[系统 xz](https://tukaani.org/xz/man/xz.1.html)生成多块、空流、Delta、x86 过滤器及四种校验模式。检查尾部损坏、无效索引、未支持的校验、错误长度、字典限制及相邻 Deflate 文件。大资源检查取消、重试、并发请求、回读和清理缓存后的重新打开。
3. [游戏库](../../tests/library-browser/custom-entry.spec.ts)用原版 KAG 模板启动，选择章节并保存，暂停后从乱序三卷中只导入原版书签。检查解析器的宏参数、调用栈与返回，重开后检查游戏标识、入口和存档字节，再读档回到第 7 章。源码和字节码分别覆盖 Asyncify 与可用的 JSPI。
4. [离线应用](../../tests/pwa-browser/bzip2-game.spec.ts)先缓存站点并关闭服务器，再重新载入页面，首次打开 XZ 压缩的 ZIPX 游戏。要求进入第 7 章、存档、切到第 99 章、读档恢复和停止后释放 Worker。

## 历史托管记录

取回时，[第 354 批 Tests 438](https://github.com/fenghengzhi/krkr2-web/actions/runs/50882182632) 的提交 `e857b2e5` 仍在等待调度。[第 332 批 Tests 416](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273) 仍在运行，144 个制品均已登记。[第 282 批 Tests 366](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957) 处于排队状态，122 个制品均已登记。没有新增分组，保留[此前的失败、超时和缺报记录](354-dialogue-pen-and-decoration-width.md)。
