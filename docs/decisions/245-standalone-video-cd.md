# 第 245 批　独立 Video CD 影片、解码退出与光盘对照

## 从游戏目录或 XP3 播放影片

挂载 CUE 时有轨道模式和扇区位置，文件系统能重建 Windows 的 RIFF/CDXA 文件。单独提取的 `.dat` 可能只有连续的 2336 字节扇区。第 240 批[制盘归档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17176787525)中，`vcdimager` 的第二份 BIN 从第 450 块开始保存正片，共 373 块，含 247 个视频扇区、51 个音频扇区和 75 个填充扇区。首块用户区为空。

[影片读取](../../src/formats/video/video-cd.ts)保留普通 MPEG、2352 字节原始扇区和 RIFF/CDXA 三条路径。新增布局的每个扇区有 8 字节[重复的 XA 子头](../../src/formats/disc/xa-sector.ts)、2324 字节用户区和 4 字节 EDC。只向解码器提供用户区，保留全零填充的顺序和长度。读取或跳转时最多一次取 32 个扇区，每个用到的扇区都要有两份一致的 Form 2 子头。

没有同步头时，仅凭重复字节可能误认普通数据。新路径要求在用户区开头读到 MPEG 包起始码 `00 00 01 BA`。本批把允许的前导填充限制在 150 个完整的全零用户区。无法识别时交回原 MPEG 解码路径。已识别的影片若尾块不完整、底层短读或后来遇到损坏的子头，仍报错。制盘验收检查 EDC，播放器不做 EDC 校验或修复。没有加入整盘裸 BIN 自动定位章节的逻辑。

- [独立制片](../../scripts/generate-vcd-video-fixtures.mjs)从 PAL VCD MPEG-1/MP2 生成三份扇区文件。逐份提取用户区，核对原 MPEG 字节、包摘要与时间戳、100 帧标记、完整图像和声音摘要。[读取验收](../../tests/conformance/video-cd.test.ts)另取 `vcdimager` 的两份镜像逐扇区比对，检查跨批读取、逆向定位、前导填充上限、错位包头、尾块截断和损坏子头。
- [浏览器章节](../../tests/browser/video-cd.spec.ts)增加 Asyncify 和 JSPI 源码、字节码各一项。先让同一 `VideoOverlay` 打开普通文本并确认错误和 `unload` 状态，再打开独立文件或压缩 XP3 中直接从 2336 字节镜像截取的影片。检查首帧、2 秒第 50 帧、440/660/880 Hz、继续剧情的整幅画面和退出时资源释放。缺少 JSPI 的浏览器仍单列跳过。

## 解码器退出与 Node 宿主

[第 240 批转换报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177172676)中 10 组 `comparison.json` 均已写完，常规检查计 26 项通过、1 项失败。失败指向 `legacy-media.test.ts` 整个文件。最后的 `non-video.dat` 已按预期被拒绝。独立的继承偏移检查 4 项通过。VC-1 输出的 H.264 时钟为 50/1，名义帧率 25，最后三帧的显示时间为 3.920、3.960、3.980 秒，持续 40、20、40 毫秒。该项时间对照匹配。

[当批解码器](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17175998610)的 `legacy-media-326fc472bde29594.mjs` 和 [Emscripten 6.0.9 的 Node 退出处理](https://github.com/emscripten-core/emscripten/blob/6.0.9/src/shell.js#L200-L203)都在抛出退出异常前把状态写入 `process.exitCode`。旧日志没有采集进程前后状态，这一解释仍需实测。

[嵌入入口](../../native/legacy-media/post.js)在 Node 同步调用 `callMain` 期间把模块自己的退出函数临时改成只抛出原异常，返回后立即恢复。保留实际解码返回值和 Worker 的原有行为。[转换验收](../../tests/conformance/legacy-media.test.ts)核对入口摘要并记录调用前后的进程状态和解码器返回码。有效影片必须返回零，普通文本必须返回非零并让转换报错，两者均不得改写进程退出码。测试本身不重置退出码。`cutscene-comparison.log` 改用 TAP 保留文件级失败细节。

## UDF 独立读回

[第 240 批光盘报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177437070)里，VAT 2.01 与策略 4096 的 DVD 均完成卷名、空根目录和 Linux 挂载对照。两项失败在[独立制盘验收](../../tests/conformance/udf-vat-reference.test.ts)中分别处理，未改动游戏的 UDF 读取规则。

- UDF 1.02 WORM 在制盘时就报空间不足。`mkudffs` 2.3 的 [WORM 默认值](https://github.com/pali/udftools/blob/2.3/mkudffs/defaults.c#L42-L58)为主、备卷描述符序列各预留 255 块。按[备用区选址](https://github.com/pali/udftools/blob/2.3/mkudffs/mkudffs.c#L367-L401)，4096 块时从 3936 起向后搜索，剩余空间不足。本批 WORM 采用 2048 块以使用向前查找的分支，继续要求根目录使用策略 4096、后继块全零。核对主备序列长度及边界。其他三种原始镜像仍按 4096 块制盘。
- UDF 1.50 原始 CD-R 在第 299 块结束。`udfinfo` 和 Web 读到了卷名 `KRKR_VAT_150`，Web 列出空根目录，Linux `7.0.0-1020-azure` 报无法读取超级块。文件条目中 220 字节扩展属性之后才是 44 字节的内嵌表。属性首个四字节值为 131334，实际前两项映射为 0 和 1。[Linux 7.0 的文件记录读取](https://github.com/torvalds/linux/blob/v7.0/fs/udf/inode.c#L1368-L1374)、[VAT 1.50 起点](https://github.com/torvalds/linux/blob/v7.0/fs/udf/super.c#L1173-L1176)和[内嵌映射读取](https://github.com/torvalds/linux/blob/v7.0/fs/udf/partition.c#L58-L61)提示可能读到了属性头。尚未确认托管内核此次拒绝挂载的具体原因。
- 保留原盘的只读挂载要求。另建 `vat-150-external` 对照，单独保存制盘工具的原始结果，保留全部原始字节，在尾部追加一个表数据块和一个短分配描述符指向该块的文件条目。更新上一代指针、唯一标识、卷名验证标识与描述符校验。两项映射不变。[udfinfo 对外置表的处理](https://github.com/pali/udftools/blob/2.3/udfinfo/readdisc.c#L1435-L1465)按物理分区读取。派生镜像独立记录摘要和读回结果，不能替代原始镜像的挂载结果。每份镜像分开记录 `udfinfo`、Web、Linux 和结束后的摘要，任一失败仍会让任务失败。

## 补收第 239、240 批

[第 239 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50169841666) `0a908f3` 最终失败。[构建日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50169841666/artifacts/17176812055)确认 `videoReportedFrameAt` 缺少导入。第 240 批已修订。[第 240 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359) `ee0565a` 本次取回 37 份归档并按 GitHub 发布的 SHA-256 核对，未取得整批终态。第 241 至 244 批留待后续取回。

| 第 240 批归档 | 能确认的结果 |
| --- | --- |
| [应用构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17176677562) · [构建产物](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17176362680) · [工具类型](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177075756) | 应用已生成，工具检查仍有三处 `mixedCddaGame` 导出错误。修订见[第 242 批](242-disc-speakers-and-decimal-limits.md)。 |
| [Chromium 1/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17175849205) · Firefox [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177850551)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17175659375)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17176173705)、[6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177885080)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177099649)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17176113231) · WebKit [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177019735)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177089508) | 九组均在收集用例时报告相同的导出错误，计划为空，实际执行零项。其他分组待收。 |
| 兼容性 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17175903875) · [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17175878068) · [WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177069638) | 每份清单均缺 32 项，合计 96 项未报告。本批把[独立 KAG 和离线升级](../../.github/workflows/compatibility.yml)的类型检查移到浏览器流程之后，保留其失败状态和独立日志。 |
| [KAG 书签与十进制实数](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17175618660) | Windows 原版 168 项匹配。Web 源码与字节码分别 169/169，另各有 4 项普通字典匹配，清理错误为空。独立书签浏览器验收 4/4。实数扩展集每种执行模式的字面量、字符串转换、自存自读均有 70/396 个差异，读取原版存档均无差异。`1.7976931348623157e308` 在原版为 `7feffffffffffffe`，Web 为 `7fefffffffffffff`。第 242 批修订待复核。 |
| [Windows 配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177450939) · [存档传递](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17175639255) | 配置 12 项匹配。两种字形档位分别读到 `res4,res4,res4,mono` 和 `res8,res8,res8,mono`。启动脚本模式未执行。存档传递报告完成 4 条记录。 |
| [光盘启动](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17176729988) · [光盘搜索](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177880344) · [ERI](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177146927) · [DCT 浏览器](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17177343794) | 启动报告完整，卷搜索 5 条匹配且清理错误为空。ERI 49 项匹配，含 `province` 在原版报错的结果。独立 DCT 浏览器验收 4/4。 |
| [Wine 声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17175602767) | 72 项匹配。一级缓冲 250、375、1000 毫秒分别观察到 2、3、4 个排队单元，标签为 `dusk,moon`、`dawn,moon` 和 `dawn,sun`。Windows 托管环境与 Web 输出另记。 |

本批实现和验收待 GitHub 托管运行。下次按提交取回已发布的报告，优先核对工具导出、浏览器实际执行数、旧影片退出状态和原始 CD-R 挂载。未执行、中断或缺失报告的项目不计通过。
