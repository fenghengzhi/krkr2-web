# 第 225 批　从光盘重开游戏与恢复剧情

## 第 223 批已取回的结果

[运行 50102150338](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338)使用提交 `023b488`。[生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/job/154479879021)通过，游戏加载和媒体作业已实际执行。原版焦点、声音和 KAG 的早期报告保留在[上一批记录](224-packaged-updates-and-choice-controls.md)。

| 托管作业 | 已核对的结果 |
| --- | --- |
| [游戏加载、绘制及播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/job/154484444203) | 15 份 TAP 共 567 项，556 项通过，10 项失败，1 项超时取消。计数按报告行汇总 |
| [过场转档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/job/154484444167) | 主报告 25/26，VC-1 最后一幅画面的时间不匹配。分片 MP4 轨道继承另有 4/4 通过 |
| [原版书签与 Web 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/job/154484444389) | 两种脚本模式共 306/310 匹配，导入原版书签均成功。源码和字节码都在 `eof-finalize` 与 `live-condition` 两项重复出现差异，清理记录无错误 |
| [独立制盘与读回](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/job/154484444401) | UDF 2.01 空目录对照通过。UDF 1.50 的 `udfinfo` 可读，Linux 内核只读挂载失败，原有流程未执行 Web 读回 |

以上是部分作业的结果。过场压缩包整包传输中断后，按原归档的目录偏移分别取回主日志、分片轨道 TAP、VC-1 对照和时间记录。第 223 批完整 Node 与浏览器套件还要另外核对。回收时[第 224 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812)仍在排队。第 225 批的修订也尚待 GitHub 托管验证。

## 光驱根目录、压缩光盘与换盘

从游戏库重开时，`file://./g/` 在盘内的相对路径是空串。此前把这个空串当成未指定程序位置，UDF 1.50 和 2.01 两个用例都把 `System.exePath` 从盘根移到了 `data/`。本批保留显式指定的根目录。验收让同一游戏从 `data/` 读取最新章节、从盘根读取旁边的文件，再通过游戏按钮保存进度 7、推进到 99，刷新后比较游戏标识和存档字节，最后读回 7。[选择光盘项目](../../src/engine/storage/boot-disc.ts) · [重开与书签](../../tests/integration/udf-vat-game.test.ts) · [游戏库点击验收](../../tests/library-browser/udf-vat.spec.ts)

第 223 批中，直接导入的 Nero DAOX 通过，包在 ZIP 中的 ETNF 在 60 秒时超时。盘内的压缩章节可能需要读取外层压缩镜像，原先同一条解压队列会把外层读取排到等待它的章节之后。本批让两层各自排队，继续共享缓存上限、清理和停止信号。保留原超时、音频样本和换盘断言，新增冷缓存、并发访问盘内 ZIP 与 XP3、中途停止的验收。[解压队列](../../src/formats/binary/deflate-ranges.ts) · [盘内读取](../../tests/conformance/nero-disc.test.ts) · [完整换盘流程](../../tests/integration/nero-game.test.ts)

独立制盘的 UDF 1.50 镜像有 300 个已写入的扇区，第 299 号扇区的文件条目内含 220 字节扩展属性，后面才是 44 字节虚拟分配表。原版镜像的 Web 读回、`udfinfo` 元数据和 Linux 挂载现在分别记录，Linux 失败仍会使验收失败。核对挂载问题可参考 [mkudffs 写入卷名扩展](https://github.com/pali/udftools/blob/2.3/mkudffs/mkudffs.c#L1355-L1387)、[Linux 的 UDF 1.50 表起点](https://github.com/torvalds/linux/blob/v6.8/fs/udf/super.c#L1132-L1135)及[内嵌表读取](https://github.com/torvalds/linux/blob/v6.8/fs/udf/partition.c#L58-L62)。现有挂载错误本身无法证明具体内核原因。[独立读回](../../tests/conformance/udf-vat-reference.test.ts)

## 读档、文字与按钮

原版 KAG 可以从仅实现 `curLabel` 的脚本对象恢复到另一个标签，保留当前章节和调用栈。顶层可选字段逐项读取，缺失字段留空，读取函数主动抛出的异常继续传回。六项新增对照包括跨两层调用返回、从磁盘书签恢复调用栈、缺少宏参数和读取失败后的恢复。通用临时对象的释放时机仍在调查。[原版 Restore](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L728-L906) · [脚本对照](../../tests/helpers/kag-partial-state.ts) · [支线读档与返回](../../tests/browser/kag-partial-bookmark.spec.ts)

Canvas 系统字形和缺字回退会带外围透明留白。按原版字框绘制时，保留空格步进和字形内部空洞，在裁剪和阴影前去除额外边缘，避免半透明标注擦掉按钮的命中区域。FreeType 与预渲染字框继续使用原值。浏览器字形轮廓仍受本机字体影响。另修复两项字体集汇总断言，原有 12 组宽度和图像均逐项检查，汇总串曾漏掉最后一组。[原版字框与步进](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/LayerBitmapImpl.cpp#L2461-L2542) · [按钮点击](../../tests/browser/layer-color-opacity.spec.ts) · [字体集](../../tests/integration/font-collection.test.ts)

## 配乐与定位

- 条件配乐在播放中跳转，若玩家在等待读取时暂停，原有跳转继续准备目标音频。已暂停时重新发起跳转仍保留先前排队的声音。第 223 批读到的位置为 160，目标为 16384。[定位和替换](../../tests/conformance/audio-source-seek.test.ts)
- 两项条件配乐和两项 IMA 音轨验收曾把多条语句交给只求一个表达式的控制台，导致后面的创建或定位没有执行。本批用游戏脚本函数或分次调用完成全部操作，保留逐采样和曲末断言。IMA 末块多出 3 个字节时，FFmpeg 给出了有效采样并报告残余包错误。保留这份输入，另用完整分组要求严格解码成功，比较两份有效采样。[条件音乐](../../tests/integration/wave-conditional-unit.test.ts) · [音轨控制](../../tests/integration/cdda-ima.test.ts) · [独立制片](../../scripts/generate-cdda-ima.mjs)
- FLAC 顺序读取超出预算。原测试通过共享底层数据的 Buffer 切片改写了音频头，实际同时清除了采样总数和最大帧大小。现在分别覆盖单项未知和两项未知。播放器从短尾段开始寻找带有效校验的末帧，必要时再向前扩大读取范围。两种情况都需核对全部采样及原来的额外 64 KiB 读取上限。[读取器](../../src/formats/audio/flac-source.ts) · [独立对照](../../tests/conformance/flac-source.test.ts)

## VC-1 过场末帧

第 223 批的原始 ASF 最后一个视频包只有 3960 毫秒的解码时间。独立 FFmpeg 的参考时钟为每秒 50 个单位，补出 20 毫秒时长和 3980 毫秒显示时间。Web 转换器的时钟为每秒 25 个单位，解封装时补出 40 毫秒，解码、编码和写入 MP4 时均为 4000 毫秒。

本批在 ASF 的 VC-1 流需要推算显示时间、缺少包时长且已有解码时间时，参考 FFmpeg 6.1 的场时钟。保留原有编码画面速率及容器明确给出的时间。验收对照解封装时的时间、全部 100 幅画面的编号与显示时间、正常转档和诊断转档的包摘要。其他画面速率与隔行素材仍需更多实际输入。[VC-1 能力声明](https://github.com/FFmpeg/FFmpeg/blob/n6.1.1/libavcodec/codec_desc.c#L531-L536) · [推算时钟](https://github.com/FFmpeg/FFmpeg/blob/n6.1.1/libavformat/demux.c#L2662-L2672) · [补齐末包的显示时间](https://github.com/FFmpeg/FFmpeg/blob/n6.1.1/libavformat/demux.c#L1392-L1399) · [转换器修订](../../native/legacy-media/asf-vc1-clock.patch) · [逐帧验收](../../tests/conformance/legacy-media.test.ts)
