# 第 396 批　从单数据轨光盘启动与换盘

本批待 GitHub-hosted Actions 验证。下方第 377 和 389 批的记录属于早先的提交。

## 玩家怎样打开游戏

- 一张数据光盘可选 `Story.bin`、`Story.img` 或 `Story.udf`。自动识别单独的 BIN 或 IMG 时，同批文件可以有 TXT、MD、REG。ZIP 内的光盘用自动识别，也可以在“游戏程序名或发行包”指定 `Disc.zip>Media/Story.IMG`。
- 多张 BIN、IMG 同时导入时，指定启动镜像，或在光盘映射里填写 `G=Story.bin`。游戏已安装、另附剧情盘时，可以用 `H=Extras/Story.bin` 绑定，也可进入游戏后再换入。映射填“无”关闭光盘绑定。
- 只有连续数据轨时才使用无轨道表的读法。带配乐、跨多个文件或有多段录制的光盘应连同原来的 CUE、CCD 等轨道信息一起导入。播放器不会由裸文件推断 CD 音轨、不可见的间隙和后续录制起点。

## 识别和换盘

[扇区识别](../../src/formats/disc/single-track.ts)先按文件长度筛掉不可能的布局。对每种可能的起点，只读第 16 个逻辑扇区开头的 7、15 或 31 字节。最多发出五次探测读取。表中起点以文件内的物理扇区计。

| 每扇区字节 | 数据形式 | 用户区偏移 | 起点 |
| ---: | --- | ---: | --- |
| 2048 | 逻辑块 | 0 | 0 |
| 2352 | Mode 1 | 16 | 0 或 150 |
| 2352 | Mode 2 Form 1 | 24 | 0 或 150 |
| 2336 | 无同步头的 Mode 2 Form 1 | 8 | 0 或 150 |

检查模式、同步头、重复的 XA 子头、卷描述符标识和版本。遇到两个可能起点时要求提供原轨道表。后续读盘沿用[普通数据扇区检查](../../src/formats/disc/track.ts)以及 ISO 9660、Joliet 或 UDF 目录解析。2336 字节的 XA 影片从逻辑块零对应的第 150 帧起恢复地址，镜像已经保存的前置间隔只跳过一次。`.udf` 与 `.iso` 使用相同的 2048 字节逻辑块路径。这里未新增 ECC 校验或纠错。

[项目选择](../../src/engine/storage/boot-disc.ts)和[发行包](../../src/engine/storage/distribution.ts)保留已安装项目和轨道表的优先级。运行时自动搜索光驱跳过普通 BIN 和 IMG。明确选择的光盘保存在游戏库的启动项目中，换盘只改变当前会话。[光驱](../../src/engine/storage/cdda.ts)按文件内容的身份缓存布局，临时插入的同名文件会重新识别。换入裸镜像前还须读到根目录。旧请求迟到、扇区损坏或解析失败时，当前光盘继续可用。支持分段读取的来源按需读取，缺少该能力时沿用 64 MiB 的整文件上限。

## 托管检查安排

- [识别与重开](../../tests/conformance/single-track.test.ts)用同一份独立制作的 Joliet 光盘生成七种排列，比较整个 XP3 和日文章节。另查普通 BIN、畸形扇区、两处有效标识、启动脚本与光驱绑定。[换盘](../../tests/conformance/live-disc.test.ts)检查同名不同布局、坏根目录及迟到的换盘请求。[剧情与图片](../../tests/integration/disc-change.test.ts)核对光盘变化后的 KAG、ZIP、图像、存档和缓存。
- [Video CD](../../tests/conformance/video-cd.test.ts)对照制盘工具的 2352 与 2336 字节连续数据，分别按 CUE 和裸文件打开，逐字节比较整份 RIFF/CDXA 电影。只比较目录可以寻址的数据，未恢复轨道表。
- [追加章节](../../tests/integration/udf-vat-game.test.ts)保留原 ISO 用例，另在两种裸镜像中读取 UDF 1.50 和 2.01 的最新版本，覆盖单锚点 512 和尾部填充。重开源码或字节码游戏后，要求读回同一份书签。[独立制盘](../../tests/conformance/udf-vat-reference.test.ts)为六种布局各增加两种裸轨封装的卷名和空目录检查。`sheetlessComplete` 单独记录，Linux 继续挂载原来的字节，任何一项失败都会使比较失败。
- [游戏库](../../tests/library-browser/disc-boot.spec.ts)在 Asyncify 和 JSPI 下分别加入单独的 BIN、ZIP 内的 IMG 和独立 UDF 文件。启动原版 KAG，按卷标找盘，弹出并换回，选择章节、保存并改变剧情进度。重新载入页面后从游戏库启动，核对游戏标识、完整存档和读档后的进度。[补丁](../../tests/integration/boot-disc-patches.test.ts)与[另附剧情盘](../../tests/integration/distribution-disc-imports.test.ts)检查安装目录与光盘文件的边界。

## 此前运行的新增结果

在本批开始时按提交和第一次尝试取回一次已有结果。下载的归档核对 SHA-256。浏览器分组检查运行号、提交、计划、结束记录和重复项。以下两个快照都还有作业在执行。

### 第 377 批

[Tests 461](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494) 对应 `f869257c`。89 个作业中 67 个成功、14 个失败、7 个取消、1 个执行中。新增两份归档，累计 46 份。[WebKit 普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17536303878)通过 266/266，[第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17536554261)通过 263/271。

| 范围 | 已收分组 | 通过 | 失败 | 超时 | 跳过 | 已收用例 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2083 | 18 | 0 | 6 | 2107 |
| Firefox 普通 | 8/8 | 2089 | 17 | 0 | 1 | 2107 |
| WebKit 普通 | 2/8 | 529 | 8 | 0 | 0 | 537 |
| 普通合计 | 14/20 | 4701 | 43 | 0 | 7 | 4751 |
| 游戏库 | 3/5 | 530 | 0 | 0 | 0 | 530 |
| 离线应用 | 3/3 | 71 | 0 | 0 | 0 | 71 |

第 5 组的 `system-display.spec.ts` 第 32 行有四项失败，实际结果包含 1107 × 731 的全屏尺寸。`system-graphics.spec.ts` 第 10 行另有四项等待 `reopened` 失败。后续分别见[第 383 批](383-fullscreen-players-and-menu-motion.md)和[第 388 批](388-streamed-wave-bookmarks-and-cutscene-duration.md)，保留这八项失败。

新增未获托管机的作业有 WebKit 普通[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/job/157509375298)、[第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/job/157509375443)及游戏库[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/job/157509375478)、[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/job/157509375543)。加上此前的普通第 1、3、8 组，共七个取消。普通[第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/job/157509375251)还在执行。

### 第 389 批

[Tests 473](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653) 对应 `a807c02a`。89 个作业中 54 个成功、8 个失败、16 个执行中、11 个排队。新增 20 份归档，累计 33 份。

- [生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17534813610)和[加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17535683966)成功。后者的已刻录章节 62/62、换盘 10/10、JSPI 换盘 5/5、补丁与条件配乐 76/76。[Windows 原版](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17535908534)从挂载镜像读出模板、菜单、脚本值 42 和图片像素 3368601。[卷标和路径](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17536162942)对照匹配，清理错误为空。
- [Node 一致性](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17535782528)共 3580 项，3573 项通过、7 项跳过。[集成文件覆盖](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17536909288)只收到 222/296 个文件。第 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17537905401)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17536990569)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17535352918) 组分别通过 490、611、650 项。[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/job/157562661109)以 143 退出，最后一条进度注解启动 52 个文件、结束 50 个，`midi-sustain` 和 `text-stream-errors` 还在运行。无法从该注解确定中断原因。该组 74 个文件仍缺完整报告。后续调整见[第 390 批](390-passthrough-layers-midi-controls-and-movie-clocks.md)和[第 393 批](393-kag-branch-fields-and-chapter-returns.md)。
- [UDF 独立对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17535903891)完成 6/7。原始 `vat-150` 长 300 块，分区从第 257 块开始，声明结束位置为 4096。第 299 块的 VAT 有 220 字节属性和 44 字节内嵌数据，前两项映射为 0、1。Linux `7.0.0-1020-azure` 仍报无法读取超级块，退出码 32。挂载前后原始文件摘要相同，`udfinfo`、Web 直接读取、Web 补齐容量读取均成功。另两张外置 VAT 1.50 镜像、VAT 2.01、追加录制和两种策略 4096 的对照均完成。独立光盘作业失败。
- [Windows 书签与 Web 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17535218314)的 KAG 结果为 508/508，原始日志字节未完全相同。返回对象 44/46，两次 `menu-construction` 的原版错误构造均出现 `EAccessViolation`。[原版存档迁移](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17536662295)完成。[过场转换](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17536092327)的 13 份比较均标记完成。[系统 WKWebView](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17535378990)六份标签页记录最终均为待机，存活会话为零，错误列表为空。
- 兼容清单 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17535413809) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17536489125) 各有 32/32，两个作业因 `modal-loop.test.ts` 缺少参数的 TS2554 失败，修订见[第 395 批](395-modal-cleanup-and-save-confirmation.md)。离线应用 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17536801258) 与 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17536144724) 各通过 24/24。尚未收到 WebKit 离线应用、普通浏览器和游戏库分组报告。

取回时，[第 378 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108)至[第 387 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50999503641)和[第 390 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752)至[第 395 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51037033191)仍在等待。
