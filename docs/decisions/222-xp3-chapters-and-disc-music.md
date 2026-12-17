# 第 222 批　XP3 章节、窗口焦点与光盘配乐

## 从补丁包进入章节

原版会把 XP3 索引里的 `/first.ks` 当作包根目录下的 `first.ks`，也会合并连续的目录分隔符。此前单个带前导斜杠的成员就可能导致 Web 播放器无法挂载整个包。现在导入、按需打开和脚本查询使用一致的包内路径，剧情链接和资源搜索目录都可以从包根寻址。读取器也按原版规则取数据段标志的低三位区分原样存储和 zlib 压缩，其余位不参与选择解码器。[原版包内名称处理](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/StorageIntf.cpp#L598-L641) · [原版 XP3 数据段](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/XP3Archive.cpp#L454-L492)

浏览器验收在原版 KAG 模板中用两种路径进入同一章，先保存进度 7，再推进到 99，刷新后从游戏库重开。验收比较书签的完整字节，再通过游戏内选项读回进度 7。原版 SDK 使用与浏览器相同的两份 XP3 输入，分别记录原样存储和 zlib 压缩时实际读到的章节和脚本值。[游戏库路线](../../tests/library-browser/xp3-paths.spec.ts) · [原版 SDK 对照](../../tests/probes/sli-sdk.ts) · [XP3 读取验收](../../tests/conformance/xp3-embedded.test.ts)

## 单图层窗口的焦点

当窗口只有一个可聚焦的根图层时，原版在向前或向后查找焦点时把空候选传给游戏脚本。此前 Web 会把根图层自身传给回调，游戏因而可能跳过创建或指定下一个选项的分支。若树中还有其他图层，搜索仍可以绕回根图层。托管验收将同一段 TJS 交给原版 SDK 和 Web 运行时比较。[原版焦点查找与回调](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L3017-L3091) · [焦点对照脚本](../../tests/helpers/layer-focus-result.ts)

## 播放 CUE 指定的 WAVE 音轨

CUE 里声明为 `FILE … WAVE` 的音轨可以采用四位 IMA ADPCM 编码（WAVE 格式标记 `0x0011`）。虚拟光驱现在可按块读取单声道和双声道文件，从指定音轨或曲中位置起播。`fact` 字段给出有效采样数时，曲长按这个数值截断。解码能力仅接入光盘音轨入口。托管工作流使用 FFmpeg 生成参考音频并独立解码，供采样和定位验收使用。[分块解码](../../src/formats/audio/wav-ima-source.ts) · [FFmpeg 参考解码](https://github.com/FFmpeg/FFmpeg/blob/n5.1.9/libavcodec/adpcm.c#L1138-L1195) · [托管工作流](../../.github/workflows/test.yml)

## 托管状态

本批准备了以上验收，尚无运行结果。最近取回的第 206 批运行以失败结束，生产构建失败后依赖构建的浏览器验收被跳过。第 207 批起的修订均待托管验证。[第 206 批 GitHub Actions 运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/48229951649)
