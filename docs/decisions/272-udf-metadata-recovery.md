# 第 272 批　从两份局部损坏的 UDF 元数据读取游戏

## 可恢复的范围

同一张盘上，主副本可能保留了文件集，备用副本保留了根目录入口。此前打开备用副本时需要从文件集开始重新遍历路径，其中任何一份都可能无法单独启动。现在沿已验证的逻辑地址读取，某条记录损坏时再取同一位置的备用记录。读取器不会改写原盘。

- [卷识别与分区](../../src/formats/disc/udf-volume.ts)在主元数据文件入口损坏时仍可读取备用入口。两份入口都指向同一批扇区的盘无需重复读取。只有声明了独立副本，且备用分区与主分区逻辑长度一致时，才按记录恢复。备用布局在首次需要时读取。并发读取共用一次请求，失败后可重试。参见 [UDF 2.50 第 2.2.13 节](https://ecma-international.org/wp-content/uploads/ECMA_TR-112-3_1st_edition_december_2023.pdf#page=48)。
- [文件入口与目录](../../src/formats/disc/udf.ts)按分区号和逻辑块号缓存。分段目录可以依据同一份已校验的分配表访问两份不同的物理布局。目录项跨扇区时，标签、地址、长度、CRC 和名称一起检查。只按成功解析的长度前进。一个目录中可以有多处损坏，各自保留完整记录即可。仍限制目录为 8 MiB、最多 65536 项。
- [分配续表](../../src/formats/disc/udf-allocation.ts)独立检查地址、标签和 CRC。即使文件入口取自备用副本，续表仍优先读取主副本。检查实际扇区和逻辑地址是否重复，原有的续表长度和数量限制继续生效。
- 直接打开文件、逐级查找和列目录都会检查文件类型。若标志矛盾，备用目录项必须在相同偏移，名称、分区号、块号和入口长度也要相同。两份标志都与主文件入口冲突时，首次缓存前可再核对备用文件入口。已打开的文件保持原来的身份。
- 两份记录都损坏、未声明独立副本或地址不符时不能靠此方法恢复。该机制不能修复 XP3 等普通文件的内容。底层读取失败与取消仍向上传递。桥接盘在 UDF 挂载失败时沿用 ISO 回退规则，已经挂载 UDF 后不会在读取某个章节失败时改用另一套名称。

## 本批托管验证

1. [分段盘与交错损坏](../../tests/conformance/udf.test.ts)保留健康盘不访问备用入口的检查。新增跨扇区名称、错误的记录长度、指向其他文件的备用项、不同步的文件类型、两份都损坏、重复续表、取消重试和并发读取。[WORM 测试](../../tests/conformance/udf-revisions.test.ts)要求按路径打开、列出子目录和根目录都能拒绝相同的错误标志。见 `game-recorded-chapters.tap`。
2. [损坏盘生成](../../tests/helpers/udf-game-discs.ts)先核对 Windows IMAPI 产物的提交和 SHA-256，另复制到内存，直接从盘面定位两份文件集和根目录入口。纯 UDF 盘清除主根目录入口与备用文件集，桥接盘清除主文件集与备用根目录入口。[独立光盘作业](../../tests/conformance/udf-metadata-game.test.ts)对照原盘的 [7-Zip 解盘清单](../../scripts/verify-metadata-disc.py)检查全部路径、文件大小与内容摘要。再清除剩下的文件集或根目录入口，检查纯 UDF 拒绝打开、桥接盘退回 ISO 且不再有日文章节名。
3. [游戏库](../../tests/library-browser/disc-boot.spec.ts)保留两张完整盘，加入两张受损副本。用 Asyncify 和 JSPI 启动原版 KAG、读取 `Routes/開幕.tjs`、保存进度 42、改到 99，刷新后从游戏库重开再读回 42。核对卷标、路径、到访次数、画面、书签和退出。附件 `disc-boot-input` 的 `damage` 记录清除的位置及副本摘要，`disc-boot-observations` 记录两次读取，`original-disc-bookmark` 保存原始书签。

第 272 批待 GitHub 托管验证。以上是待核对的行为。

## 第 245 批最终结果

[Tests 第 329 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120)第 1 次尝试对应 `e46d280863c15678ee36160a88eddc422cebdd09`，最终失败。补收的 WebKit 游戏库两份日志和 WebKit、Firefox 游戏库第 2 组完整归档的 SHA-256 均与 GitHub 发布值一致。WebKit 两组的计划、开始和结束编号一致，无重试，分别通过 110/110 和 95/99。三种浏览器各自的 209 项游戏库编号均无重复。

| 游戏库日志 | 计划 | 通过 | 失败 |
| --- | ---: | ---: | ---: |
| [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17209027757) | 209 | 203 | 6 |
| Firefox [第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17210457850)、[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17211082185) | 209 | 204 | 5 |
| WebKit [第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17214351343)、[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17214126944) | 209 | 205 | 4 |
| 合计 | 627 | 612 | 15 |

- [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17209327750)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17211345425) 和 [WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17213048947) 的 `launcher-map` 各有 4 份失败快照。源码与字节码在两种后端都没有到达菜单，页面显示 `UDF: inconsistent directory flag`。这张 WORM 盘由测试代码生成，`Release` 子目录的标志已在[第 246 批](246-midi-clocks-and-object-release.md)修订。上述失败发生在该修订之前，与本批另测的 UDF 2.50 备用副本无关。
- Chromium 另外两项换盘保存时未观察到第二次到访，参见[第 269 批](269-cross-version-bookmarks-and-layer-dumps.md)。该次 Chromium 完整 UDF 2.50 游戏盘四项均通过。
- Firefox 的 `library-cutscene-stages` 记录了 151152358 字节的 Blob。选择配音后，第 2 个播放器在 3941 和 4946 毫秒请求定位到 3 秒。4947 毫秒收到 `seeked`，位置是 3 秒，最后提交的画面时间仍是 0。之后没有新画面回调，18941 毫秒取消请求，脚本报 `Video frame seek presentation timed out`。仍需核对[后续定位恢复](261-cutscene-rewind-and-language.md)。
- [普通浏览器和离线应用](271-fragmented-cutscene-duration.md)分别通过 4742/4923 和 68/68。普通浏览器失败 171 项、超时 4 项、跳过 6 项。[Node 主报告](268-xa-movie-tracks.md)通过 4995/5025，失败 25 项、跳过 5 项。进程提前结束后缺少的观察仍未计为通过。

回收时[第 246 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50191857629)在排队，后续直至[第 271 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50270841312)仍待取回。
