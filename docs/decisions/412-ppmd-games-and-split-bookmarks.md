# 第 412 批　PPMd 游戏包和分卷书签

本批新增实现和用例等待 GitHub 托管验证。下方已有运行数据来自历史提交。

## 从发行包进入游戏

玩家可以从 ZIP 或 ZIPX 打开使用 PPMd 压缩剧情、启动脚本或资源的游戏。运行中暂停，选择原版存档，再选择存档包的所有分卷，可以从里面只导入要读取的书签。游戏库重开和离线首开也使用同一个[归档读取器](../../src/formats/zip/archive.ts)。本批只增加读取，导出仍沿用原有格式。

[7-Zip 的 ZIP 解码器](https://github.com/ip7z/7zip/blob/24.09/CPP/7zip/Compress/PpmdZip.cpp#L46-L138)按小端序读取两个字节，从中取得阶数、模型大小和内存用尽时的处理方式。[适配层](../../src/formats/zip/lzma.ts)接受方法 98 的 PPMd I，阶数为 2 到 16，模型大小为 1 至 32 MiB。支持重新建立模型和裁剪模型，保留[上游对冻结模式的限制](https://github.com/ip7z/7zip/blob/24.09/C/Ppmd8.h#L49-L66)。模型大小会影响后续解码，不能按文件长度缩减。加密成员继续拒绝访问。

- [构建清单](../../native/zip-lzma/source.json)在原有 7-Zip 24.09 模块中增加四个固定摘要的公共领域文件。构建时校验，随站点缓存，游戏运行期间不下载解码器。署名见[许可文件](../../public/licenses/zip-lzma/LICENSE.txt)。
- [解码桥](../../native/zip-lzma/decoder.c)使用两个 64 KiB 缓冲区。SDK 在解码单个符号时可以连续取多个字节，不能在中途等浏览器读下一页。非末页剩余不足 128 字节时，先把剩余字节移到开头，再从压缩范围的下一个位置补充。末页按实际长度读取，越界即失败。必须读到结束标记，范围解码器结束状态、输出长度和输入消耗都要匹配。即便只请求一个字节，首次也要完成整个成员的 CRC 核对。
- 共享模块总内存上限仍为 64 MiB。两个 32 MiB 模型和各自的缓冲区无法同时驻留。PPMd 或 LZMA 首次分配失败时，[读取池](../../src/formats/binary/deflate-ranges.ts)可关闭同一模块中空闲的解码游标，保留已验证的数据窗口，然后重新分配一次。正在使用的游标和独立的 Deflate 等其他解码器不会被回收。并行嵌套读取仍有可能超限。取消、读错和校验失败不会自动重试。

## 托管用例

[样本脚本](../../scripts/generate-ppmd-game-fixtures.py)调用托管机的 7-Zip 创建并解包四份独立 ZIP，按原始输入核对每个成员的长度、CRC 和 SHA-256。Python 读取目录和本地文件头，记录实际方法、压缩字节摘要和模型参数。7-Zip 可以选择原样保存个别文件，剧情、原版书签和大资源必须确实使用方法 98。保存压缩包、清单、命令输出和内核信息到 `ppmd-game-authoring`。

1. [读取用例](../../tests/conformance/zip-ppmd.test.ts)比较原版 KAG 模板、源码与字节码游戏中的每个成员。把 SDK 书签切在压缩参数、初始编码值和末字节处，分别打乱三卷的选择顺序。另检查不支持的模式和阶数、模型超限、截断、尾随数据、错误长度及 CRC。损坏成员旁的 Deflate 文件仍需可读。
2. 72 MiB 加 257 字节的章节资源每 64 KiB 带一个编号。测试在输入换页时取消，重新读取文件尾部，并发提交远处和倒序读取，清缓存后再检查跨块字节。另用两个 2.5 MiB 的文件交替读取，检查两个 32 MiB 模型轮换时已经校验的范围能否直接返回。
3. [游戏库](../../tests/library-browser/custom-entry.spec.ts)从自选入口启动，选择第 7 章并保存，从乱序的 `.zx01`、`.zx02`、`.zipx` 中只导入原版解析器书签。检查宏参数和调用返回，切换到第 99 章，刷新后从库中重开并读回第 7 章。原版解析器书签和游戏自身的进度分别核对。
4. [离线应用](../../tests/pwa-browser/bzip2-game.spec.ts)在服务器关闭并重新载入页面后，首次打开 PPMd 压缩的 ZIPX 游戏。检查选章、存读档、停止和 Worker 释放。

## 本次取回的历史记录

### [第 381 批 Tests 465](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195)　`40eb58b9`

取回时有 46 个作业成功、13 个失败、17 个执行中、12 个排队。本次新增九份已按摘要核对的归档，累计十九份。保留[前一批](411-game-palette-recovery-and-image-fixtures.md)记录的集成中断与原版对照失败。

- [Node 一致性](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17568870351)计划 316 个文件，315 个完整结束。3536 项通过、2 项失败、7 项跳过。`node-reports.test.ts` 加载时解析 `menu-lifetime-coverage.ts` 第 11 行失败，[第 389 批](389-retained-chapter-panels-and-fragment-headers.md)已修改字符串。另一项在条件配乐跳转后读到源样本 400，预期 1200。[补丁和条件配乐](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17566189479)同样有这一项失败，该文件 74 项通过。[第 388 批](388-streamed-wave-bookmarks-and-cutscene-duration.md)已修改流式播放的初始解码。两项改动的结果按各自提交核对。
- [独立 Node 诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17567567606)的 12 份 TAP 共 215 项通过，不能补计为主套件覆盖。[原版 KAG 书签](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17567343250)245/245 匹配，字典观察完整。[直接运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17566428612)的三个浏览器和两种后端共 6/6 通过。
- [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17567362013)和[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17568532366)兼容清单各 32/32。两项作业均在类型检查步骤失败。[Chromium 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17567829051)和[Firefox 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17568256375)各 24/24，计划与结束编号一致，构建、提交和运行编号相符。尚无普通浏览器或游戏库的完整分组报告。

### [第 391 批 Tests 475](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769)　`dfce8c39`

取回时 65 个作业成功、16 个失败、7 个取消，[WebKit 普通第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/job/157751812691)仍在执行。[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/job/157751812540)的测试步骤成功，摘要为 270 项通过。两次上传均在创建归档时遇到 `ENOTFOUND`，该作业失败。没有逐项事件可以核对，270 项不计入完整报告。

普通浏览器保留 14/20 组的 4859 项通过、11 项失败、7 项跳过。游戏库已收 2/5 组，396/396 通过。离线应用已收 2/3 组，48/48 通过。这些分组均早于本批的 PPMd 用例。

[第 411 批 Tests 495](https://github.com/fenghengzhi/krkr2-web/actions/runs/51111399118)取回时仍在排队。本批不等待后台运行完成。
