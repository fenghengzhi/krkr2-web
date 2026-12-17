# 第 235 批　光盘追加章节和 VC-1 片尾定位

## 从一次写入光盘读取最新版

以前只接受 UDF 策略 4 的直接文件记录。采用策略 4096 时，目录中仍可保留最初写入的地址，后续写入的目录或文件则由下一逻辑块指向。参考 [UDF 1.02 第 6.6 节](https://ecma-international.org/wp-content/uploads/ECMA_TR-112-7_1st_edition_december_2023.pdf#page=83)、[Linux UDF 读入文件记录](https://github.com/torvalds/linux/blob/v6.8/fs/udf/inode.c#L1284-L1313)及 [mkudffs 写入根目录](https://github.com/pali/udftools/blob/2.3/mkudffs/mkudffs.c)。

[光盘读取器](../../src/formats/disc/udf-allocation.ts)现在为目录和普通文件跟随更新记录。每一步分别映射文件条目和后继块，所以两者可以位于不同的备用区。全零扇区、结束标记或长度为零的间接项结束遍历。记录损坏、跨出分区、文件类型改变、重复访问或单文件超过 256 代时停止并报错。这个上限是 Web 读取预算。[目录缓存](../../src/formats/disc/udf.ts)区分逻辑分区和块号，内嵌目录的地址校验和短分配描述符按最终记录解析。仍只读光盘，存档写入游戏自己的存档区。

- [独立制盘](../../tests/conformance/udf-vat-reference.test.ts)增加两组 `mkudffs` 原始输出。用 UDF 1.02 WORM 检查空白尾块，用 UDF 2.01 DVD 检查结束标记。分别保存根记录布局、卷名、Linux 只读挂载和 Web 目录结果。这两张空盘只能验证制盘工具写出的格式。此前两项 VAT 对照保留。
- [追加过章节的游戏盘](../../tests/helpers/udf-revisions.ts)保留旧启动脚本和两代旧 XP3，最新版包含启动译文、图像和分支剧情。[读取验收](../../tests/conformance/udf-revisions.test.ts)核对跨区间的压缩包字节、未访问的旧文件、缓存、跨分区读取、损坏链接和换盘错误。手工编排的镜像只交给 Web 读取器。
- [源码及字节码](../../tests/integration/udf-revisions.test.ts)从盘内程序配置启动，选择东线、保存、改走西线，然后重建会话，核对存档字节并恢复东线。[游戏库](../../tests/library-browser/launcher-map.spec.ts)使用同一游戏盘和实际鼠标点击。刷新后先填写另一盘符，重开时仍要从原来的 G 盘读取。保留原有 ZIP 用例。

## 保留 VC-1 的画面速率

[第 225 批转换文件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17160598216)中的原始 ASF 末包解码时间为 3960 毫秒，独立参考推算显示时间为 3980 毫秒。转档后共有 100 幅画面，末三幅显示于 3920、3960 和 3980 毫秒，视频轨结束于 4020 毫秒。相较[第 224 批](231-split-saves-and-mixed-disc-audio.md)，末幅时间已与参考一致。

这份 MP4 的视频采样时长表依次是 98 个 40 毫秒、1 个 20 毫秒、1 个 40 毫秒。OpenH264 未写入名义帧率，读取器用平均时长 39.8 毫秒换算脚本帧号，触发了[每帧时长断言](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/job/154641755729)。该断言后的画面和声音检查尚未执行到。

[转换器](../../native/legacy-media/asf-vc1-clock.patch)在 ASF 中的 VC-1 重新编码为 H.264 时，按解码器读出的有效画面速率写入 VUI，允许不等长的显示间隔。保留原有包时间、MP4 编辑列表、音频起点和直接复制 H.264 的路径。[构建脚本](../../scripts/build-legacy-media.mjs)启用 FFmpeg 的 `h264_metadata`，离线包继续携带补丁及摘要。

[转档验收](../../tests/conformance/legacy-media.test.ts)用独立 FFmpeg 检查 H.264 时间字段、末三包时间及持续长度。保留 0.001 毫秒的帧长误差上限和 0.1 毫秒的逐帧时间误差上限。帧长失败时继续采集画面、音频和第二份带诊断的转档，最后一起报告失败。[浏览器验收](../../tests/browser/legacy-video.spec.ts)分别跳到第 99 帧、3980 毫秒和 3970 毫秒，核对脚本帧号、解码画面编号和两层完整像素。当前样本是每秒 25 帧，其他速率和隔行片源仍需实测。

## 第 225 批部分结果

[运行 50111231869](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869)第一次尝试，提交 `5dca226422100f8e264a62c30307d7ddb443b81c`。本次取回的 19 份归档均已对照 GitHub 发布的 SHA-256。回收时整批尚未结束，[Node](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/job/154641756096)和[游戏加载](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/job/154641756608)仍在执行。普通浏览器分组、游戏库和 WebKit 离线套件尚未取回。第 226 至 234 批当时均在等待。

| 报告 | 本次确认的结果 |
| --- | --- |
| [生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17160097026)与[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17158452861) | 生产构建通过。工具检查因 `udf-vat-game.test.ts` 第 23 行的 TS7022 失败。本批给重开项目变量声明与首次导入相同的类型 |
| [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17160233610)和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17158598880) 兼容性清单 | 两份均受上述类型错误阻塞，各有 32 项未报告 |
| [直接运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17161233289)与 [Chromium 真实窗口活动](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17159473102) | 三浏览器两种后端共 6/6 通过。窗口活动 23/23 通过 |
| [Chromium 离线](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17161142632)和 [Firefox 离线](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17161750451) | 各 23/23 通过 |
| [过场转换](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17159604498) | 25/26 通过，VC-1 帧长失败。分片 MP4 轨道继承另有 4/4 通过 |
| [独立 UDF](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17161236883) | 2.01 的卷名、空目录和只读挂载通过。1.50 的 Web 卷名与空目录符合预期，Linux 只读挂载无法读取超级块，该项失败 |
| [Windows 启动配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17159124491)、[光盘项目](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17161495579)和[存档回读](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17161226901) | 启动配置 5/5 匹配。原版从盘内读到模板、剧情菜单、脚本和位图，两种脚本的 Web 存档均被原版读回 |
| [Wine 声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17156709838)和[扬声器映射](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17156874678) | Wine 72/72 匹配。独立声道对照 12/12 匹配 |
| [ERI 原版对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17159875647)和 [DCT 浏览器](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17159577558) | 49/49 匹配，含一项预期错误。另有 35/35 项格式检查和 4/4 项 Chromium 画面对照通过 |

[书签与十进制实数归档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17161635258)中，Windows KAG 为 163/165 匹配，Web 源码为 164/166 匹配。两处差异仍是 `eof-finalize` 和 `live-condition`。原版普通字典首项找不到 `clear`，四项都缺完整观察。Web 字典及 KAG 字节码对照缺失。Chromium 原版书签 4/4 通过。

十进制实数的六份原版结果完整。Web 源码及字节码各 3/9 匹配。靠近双精度上限时，字面量、字符串转换和重存后的位模式均有偏差。原版存档导入及常量池检查匹配。继续等[第 231 批扩展输入](231-split-saves-and-mixed-disc-audio.md)的逐值结果。

第 235 批的实现和新增用例均待 GitHub 托管验证。
