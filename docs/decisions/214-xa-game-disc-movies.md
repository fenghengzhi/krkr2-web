# 第 214 批　从游戏光盘打开 Video CD 过场

游戏可以把过场地址写成 `D:/MPEGAV/AVSEQ01.DAT`。Video CD 的文件名在第一轨的 ISO 目录里，电影可以录在第二轨。此前从游戏目录打开提取出的 DAT 已有播放入口，本批把光盘目录、CUE 轨道和该播放入口接在一起。[第 213 批](213-vcd-movies-and-name-editing.md) · [盘符解析](../../src/engine/storage/cdda.ts)

## 游戏读到的文件

Windows CDFS 按选中卷描述符的 `CD-XA001` 标记和目录中的 XA 属性识别 Form 2 文件。它在开头生成 44 字节 RIFF/CDXA 头，把原始 XA 属性字节与文件编号填入头内，随后返回完整的 2352 字节扇区。每段包含的扇区数由该段目录长度除以 2048 后向下取整。目录列出的文件大小和游戏按偏移读取的字节遵循同一规则。[卷识别](https://github.com/microsoft/Windows-driver-samples/blob/main/filesys/cdfs/strucsup.c#L685-L695) · [文件大小](https://github.com/microsoft/Windows-driver-samples/blob/main/filesys/cdfs/dirsup.c#L1454-L1465) · [文件头填充](https://github.com/microsoft/Windows-driver-samples/blob/main/filesys/cdfs/deviosup.c#L764-L777) · [Web 读取实现](../../src/formats/disc/xa-file.ts)

CUE 映射按数据轨的 INDEX 01 定位，支持连续 BIN 和分文件存放的 MODE2/2352 影片轨。文件内部可以有多个区段和交错间隔。读取会跳过目录声明的间隔，按需读取对应原始扇区。MODE2/2336 镜像缺少扇区开头的 16 字节，本批的原始影片读取限于具有完整扇区的输入。[轨道映射](../../src/formats/disc/cue-sectors.ts) · [ISO 文件读取](../../src/formats/disc/filesystem.ts)

## 托管验收

GitHub-hosted Actions 的制盘步骤用 vcdimager 把一段带 MP2 立体声的 352×288 PAL 影片写成 BIN/CUE，再用 vcdxrip 提取影片并与源素材核对全部 100 帧和 PCM 音频。Node 用例通过游戏的盘符解析器打开 DAT，将整段影片与 BIN 中独立定位的原始扇区逐字节比较。浏览器用例从盘符打开同一影片，核对首帧、跳转后的帧、播放中的声音和返回剧情后的画面。[制盘步骤](../../scripts/generate-vcd-disc-fixture.mjs) · [文件字节验收](../../tests/conformance/video-cd.test.ts) · [浏览器游玩验收](../../tests/browser/video-cd.spec.ts)

另有用例覆盖交错存放、多段文件、非整数扇区尾长和 Joliet 描述符单独判定 XA，也检查前置音轨、非零 INDEX 01 和跨多个物理读取批次的定位。第 207 至 214 批仍待托管验证。[光盘文件系统用例](../../tests/conformance/disc-filesystem.test.ts) · [轨道映射用例](../../tests/conformance/cue-sector-map.test.ts)
