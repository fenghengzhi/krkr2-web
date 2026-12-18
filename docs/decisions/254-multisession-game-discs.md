# 第 254 批　从多次录制的光盘启动游戏

## 打开游戏

在“游戏位置”选“自动识别游戏目录、ZIP 或光盘”。CloneCD 盘同时选择 `.ccd` 和同名的 `.img`。Nero 盘直接选择 `.nrg`。若盘片在 ZIP 里，可在“游戏程序名或发行包”中填写 `Sessions.zip>Append.nrg`，并在光盘映射中填写 `G=Sessions.zip>Append.nrg`。不需要挂载系统光驱。

本批处理两类发行盘。CD Extra 的第一段录制只有音乐，游戏放在第二段。另一类把游戏主包和配乐录在第一段，之后追加章节和补丁。播放器选择最近一次含数据的录制区段，使用其中第一条数据轨的 ISO 9660 或 Joliet 目录。目录可以指回旧区段中的 XP3。同名文件按新目录解析。若新目录损坏，不自动回到旧版本。若最后一段只有音轨，保留最近的数据目录。音轨沿用盘面的轨号。

这些改动与第 235、246 批处理的 UDF 追加写入目录属于不同的格式。这里没有扩展多区段 UDF、XA Form 2 跨区段影片、纠错、子通道或物理写盘。单区段的 ISO、CUE、UDF 和影片仍沿用原有路径。多区段识别需要光盘索引，只提供最后一段的数据文件时无法还原前面的资源。

## 如何定位文件和音乐

- [CloneCD](../../src/formats/disc/ccd.ts)分别保存 TOC 中的盘面扇区和 IMG 中记录的帧号。各区段必须有 A2 结束位置。根据 `INDEX 00`、`INDEX 01` 和输入长度区分包含完整间隔的 IMG 与按录制顺序紧密排列的 IMG。索引可相对本次录制、文件或盘面，要求同一区段的所有轨道一致。缺少轨道、引出区重叠、存在多种互相矛盾的定位方式或文件长度不符时拒绝读取。保留 Mode 1、Mode 2 Form 1 和数据扰码处理。参见 [libMirage 的区段偏移和预间隙计算](https://github.com/cdemu/cdemu/blob/7e54116abe60a167aaff0385e9fff48e414e2a24/libmirage/images/image-ccd/parser.c#L301-L368)。
- [Nero](../../src/formats/disc/nrg.ts)按顺序处理多份轨道表。用 DAOI、DAOX 的字节范围和 CUES、CUEX 的 `INDEX 01` 建立对应关系。ETNF 和 ETN2 使用记录的起始扇区以及同表内先前轨道的虚拟间隔。只有字节位置的 TINF 需要额外的盘面地址。校验 SINF 提供的轨道数、全盘轨号、字节范围和扇区是否重叠。整盘最多 99 轨。参考 [libMirage 对旧版与新版 CUE 地址的处理](https://github.com/cdemu/cdemu/blob/7e54116abe60a167aaff0385e9fff48e414e2a24/libmirage/images/image-nrg/parser.c#L428-L446)、[多次录制的读入顺序](https://github.com/cdemu/cdemu/blob/7e54116abe60a167aaff0385e9fff48e414e2a24/libmirage/images/image-nrg/parser.c#L1073-L1100)及 [libcdio 的 ETN 间隔计算](https://github.com/libcdio/libcdio/blob/0451033ae49d34810c8c54c9fa17d3614899e877/lib/driver/image/nrg.c#L650-L735)。
- [跨区段读取](../../src/formats/disc/session-volume.ts)保留数据所在的绝对扇区范围。只在读取时向对应音像文件请求切片，不分配中间空洞。声轨、未记录区、跨越数据轨边界的单个连续范围均不能当作普通文件。文件的多个独立区段可以来自不同数据轨。底层全部为可借用的连续数据轨时可保留 Blob 读取。多个区段共用同一 IMG。仅支持整文件读取的 NRG 也只为挂载打开一次。原有的单次读取预算继续适用。
- [目录](../../src/formats/disc/filesystem.ts)和[卷标](../../src/formats/disc/volume-label.ts)从所选数据轨的第 16 个扇区开始读取。`genisoimage` 的[卷长度字段](https://github.com/Distrotech/cdrkit/blob/master/genisoimage/write.c#L1818-L1819)仅计算当前录制区段。按这个长度计算结束位置，同时兼容超出本段长度但在盘内的整盘计数。非空文件及目录记录都检查物理范围。目录和卷标缓存区分不同的轨道表。换盘沿用[原有的提交和失效流程](../../src/engine/storage/cdda.ts)。
- [配乐](../../src/formats/audio/cue.ts)保持同一区段内相邻音轨之间原有的间隔处理。在区段边界按当前录制的实际结束位置截断，不拼入下一次录制的预间隙，也不把数据轨提供给 `CDDASoundBuffer`。

## 托管验证设计

[制盘脚本](../../scripts/generate-disc-sessions.py)读取同一次构建的 KAG 游戏文件，使用 [genisoimage 的 -C 和 -M](https://manpages.debian.org/bookworm/genisoimage/genisoimage.1.en.html)生成追加目录。原版 KAG 模板的 SHA-256 固定为 `5a1bdb7d33b7077a47ebfb889524c381216c44b65e8dc69d6c9cbb3453458644`。第一份镜像的追加区段不得含完整模板，主包仍须能通过新目录读出。第二份使用 `-C` 单独制作增强型光盘的数据区段。两份都用 [isoinfo 的 -T 和 -x](https://manpages.debian.org/bookworm/genisoimage/isoinfo.1.en.html)独立读回原文件。命令、摘要、提交和运行编号保存在 `disc-volume-fixtures/sessions/manifest.json`，同一份清单另存为 `game-loading-and-playback/game-disc-sessions.json`。

[测试包装器](../../tests/helpers/disc-sessions.ts)把这两份独立制作的数据轨装入手写的 CCD/IMG、DAOI、DAOX、ETNF、ETN2 布局。音乐是四秒立体声方波，左右声道为 441 和 882 Hz。托管制盘仅独立验证 ISO 数据，包装器不能证明 Nero 或 CloneCD 原程序会写出完全相同的镜像。制盘失败时保留日志，其他项目可继续执行，依赖样本的用例仍要求清单完整。

1. [格式检查](../../tests/conformance/disc-sessions.test.ts)覆盖两种 IMG 布局和四种 Nero 表，各读两份目录。比较实际文件的 SHA-256、可借用切片、读请求大小、音轨结束位置。另查错误索引、扇区重叠、损坏目录、整盘计数及末段只有音乐的三区段样本。
2. [游戏会话](../../tests/integration/disc-sessions.test.ts)从普通文件及压缩 ZIP 选出正确的游戏和盘符。通过 TJS 读取新旧脚本、XP3 和压缩 ZIP 内的附加剧情。比较配乐起点及跨循环的每个立体声采样。换入损坏镜像后检查原盘与音乐。再换另一版、弹出、恢复、清理缓存并核对原来的保存值。整文件 NRG 另查打开次数。两组报告见 `game-disc-sessions.tap`。
3. [游戏库](../../tests/library-browser/disc-boot.spec.ts)用 Asyncify 和 JSPI 分别从扰码 CloneCD 和 ZIP 内的 Nero CD Extra 进入原版 KAG。核对版本标记、主包、补丁、盘符和实际双声道录音。弹出并重新插入，点击章节并存档，换分支、刷新、从游戏库重开并读档。比较游戏身份、同一份书签的全部字节、剧情进度 42 和背景像素。保留 `disc-boot-observations`、`mixed-sector-music-initial`、`mixed-sector-music-reopened`、两次画面和 `original-disc-bookmark`。

第 254 批新增实现和验收均待 GitHub 托管运行。

## 补收第 242 批的浏览器执行记录

[第一次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968)的提交为 `93d75963b2ec8f469e9cfc4e511dd88d8224cb11`。保留[上次核对的 15 份归档](253-loop-prefetch-and-decimal-boundaries.md)。本次取回时整批没有最终结论，第 243 至 253 批仍在等待。十份普通浏览器日志、一份游戏库日志和 WebKit 兼容性归档起初均遇到 HTTP 500。先从运行页面的 Playwright 汇总注释取得计数，逐一核对各组作业链接。下载服务恢复后，已取回这 11 份浏览器日志并核对 GitHub 发布的 SHA-256。各包的 `browser-job.json`、构建信息及 `browser-events.jsonl` 对应同一次提交和首次运行。每组计划、实际开始、实际结束的用例编号逐一匹配。重试次数均为零。

| 浏览器套件 | 分组 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: |
| Chromium 普通 | [1/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/job/154846703561) | 408 | 0 | 0 |
| Chromium 普通 | [3/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/job/154846703617) | 402 | 0 | 0 |
| Chromium 普通 | [4/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/job/154846703572) | 398 | 0 | 4 |
| Firefox 普通 | [1/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/job/154846703333) | 207 | 0 | 1 |
| Firefox 普通 | [4/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/job/154846703321) | 176 | 0 | 0 |
| Firefox 普通 | [5/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/job/154846703417) | 199 | 0 | 0 |
| Firefox 普通 | [6/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/job/154846703341) | 187 | 16 | 0 |
| Firefox 普通 | [8/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/job/154846703387) | 199 | 1 | 0 |
| WebKit 普通 | [1/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/job/154846703426) | 206 | 1 | 1 |
| WebKit 普通 | [6/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/job/154846703401) | 197 | 6 | 0 |
| Chromium 游戏库 | [单组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/job/154846703730) | 205 | 4 | 0 |

普通浏览器已取回的 10 组共 2609 项，2579 项通过、24 项失败、6 项跳过。跳过的分别是 Chromium 四项后台音量及 Firefox、WebKit 各一项旧式文件系统入口。还缺 Chromium 第 2 组，Firefox 第 2、3、7 组，WebKit 第 2、3、4、5、7、8 组。Firefox、WebKit 游戏库仍待补收。不同批次对用例进行了增补，不能从上一批总数推算这些分组的执行结果。

[WebKit 的独立兼容性归档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17186768594)也已补收，SHA-256 与 GitHub 发布值相符。清单 32/32 通过，未报告和证据错误均为零。与此前的 Chromium、Firefox 清单合计为 96/96，三份清单的索引摘要都是 `4f89a74dbb05bf0107bdafdbec6c16aafc288edcf64266f2cb1a0f223a9f3a1d`。该清单覆盖原版 KAG 与升级场景，普通浏览器及游戏库另计。

- 第 242 批当时的 `cdda-speaker-layout.spec.ts` 及 `decimal-reals.spec.ts` 在三种浏览器中均各有四项通过。该次结果不包含第 253 批的新数值用例。Chromium 游戏库有 42 项 `disc-boot.spec.ts` 和四项 `cdda-discs.spec.ts` 通过。
- Chromium 游戏库四项失败都停在 `launcher-map.spec.ts` 的追加 WORM 光盘。另见[第 246 批](246-midi-clocks-and-object-release.md)的样本修订。
- Firefox 第 6 组有八项冻结画面时的配音切换失败，还有八项交错轨道或双语 MPEG 失败。WebKit 第 6 组四项双语 MPEG 未出现预期输出，另有一次未收到启动标记且清理后仍为“运行失败”，一次 JSPI 调试脚本没有启动标记。当前日志不足以区分影片解码、初始化或脚本错误。WebKit 第 1 组的字形差异见下文。
- Firefox 第 8 组的 `wave-speaker-mask.spec.ts` 在检查页面错误时记录了 25 次 `Actual worklet event budget exceeded`。该错误由[测试录音器](../../tests/helpers/web-phase-vocoder.ts)在未交付消息达到 4096 条时产生。游戏的短句循环每两毫秒触发一次标签，单靠标签约 8.2 秒就能占满记录。日志未给出溢出的具体时刻，也没有证明混音器丢掉了标签。

[多声道播放验收](../../tests/browser/wave-speaker-mask.spec.ts)本批启用分段传输。在两次采样之间，每收到 256 条记录就顺序送到 Playwright 进程。尚未收到确认的部分仍计入原来的 4096 条上限。采样中保留原始时点，结束时等候先前的交付完成，按绝对序号还原间隔消息，再与录音一起保存。强制至少交付一段，检查起止序号、每个标签名、频谱、音量和页面错误。缺段、重叠、超出预算或交付失败仍会导致验收失败。游戏本身的消息队列和音频回调没有因此调整。

## 旋转字形的两个透明度差异

[WebKit 第 1 组错误现场](https://github.com/fenghengzhi/krkr2-web/actions/runs/50180692968/artifacts/17189846262)已补收并核对 SHA-256。`trace.zip` 中的 `font-backend-result` 摘要为 `49e706dd3f731b9ff02690ac3d10d02fd64da4546ca4f5780d01f31969a5ae49`。字形大小 24，旋转 45 度，带下划线、无阴影。位图边界为 `[-1,-22,43,44]`，基线 26。512 × 512 参考图中的两个内部像素有差异。在 (295, 258) 位置参考透明度为 1、实际为 2。在 (290, 263) 位置参考为 2、实际为 1。RGB 没有差异，边缘和位图外的非透明像素数均为零。

此前无阴影的对照在画布中心绘制，游戏则从位图实际原点绘制。这两个像素的位置符合斜线边缘，是否因整数平移产生差异仍待实测。[托管检查](../../tests/browser/font-backend.spec.ts)保留居中参考，并对无阴影斜线新增同原点参考。若两个独立参考有差异，必须在两张单独画线的画布上分别重现原透明度值，且两张只画字符的画布在该处均没有墨迹。其余差异仍失败。生产输出与同原点参考仍逐字节比较整幅 RGBA，居中画布继续检查裁切。`lineOriginDifferences` 保留每处差异。没有增加像素容差，也未改变游戏中的字形绘制。
