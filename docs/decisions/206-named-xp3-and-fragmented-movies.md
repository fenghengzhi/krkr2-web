# 第 206 批　按项目包启动与分片过场换轨

## 从自行命名的 XP3 启动

原版 KRKR2 可以把玩家指定的归档当作项目。启动程序把归档分隔符加到文件名后，将该位置设为当前目录。Web 播放器现在也能在自动识别模式下从 `Novel.xp3` 之类的项目包启动。在没有常规项目入口时，它查看候选 XP3 的文件索引，寻找玩家填写的相对入口，默认是 `startup.tjs`。选择阶段无需执行脚本。同次导入的常规 KAG 补丁和素材包由游戏打开。[原版项目选择](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/win32/SysInitImpl.cpp#L890) · [原版设置当前目录](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/win32/SysInitImpl.cpp#L1092) · [Web 项目识别](../../src/engine/storage/named-xp3.ts)

如果同一目录有两个都带入口的 XP3，可在“游戏程序名或发行包”填写要玩的包。对于 ZIP 或自解压 ZIP 中的合集，可直接指定 `Game.zip>Release/Novel.xp3`。若还需指定读取配置的 EXE，可切换到“指定游戏目录或包”，在项目根填入 `Game.zip>Release/Novel.xp3>`，另在程序名中选择同目录的 EXE。程序目录默认取项目包的父目录，因此原版 KAG 能在程序旁找到补丁和配置。游戏库保存所选项目根和发行包，重开时使用同一套存档。自动识别也接入了已有的游戏光盘读取器。[发行包与光盘选择](../../src/engine/storage/distribution.ts) · [项目选择验收](../../tests/conformance/distribution.test.ts) · [光盘验收](../../tests/conformance/boot-project.test.ts)

浏览器验收先自动启动改名的原版 KAG 模板，再把另一款能独立启动的 XP3 放到同一目录，明确选择两款游戏并核对各自的画面。回到原版 KAG 后实际点击选项、保存进度、刷新浏览器，从游戏库恢复并读档。光盘制片另用 `genisoimage` 写入原版模板和补丁，通过 `isoinfo` 逐文件独立读回。[游戏库玩家路线](../../tests/library-browser/named-xp3.spec.ts) · [光盘制片](../../scripts/generate-boot-disc.mjs)

## 分片 MP4 中的配音和画面

分片 MP4 可以省略轨道片段的绝对数据地址。后一条轨道可接在前一条轨道的最后一组样本之后。此前播放器在同一分片包含多条这种轨道时会拒绝选择。现在保留原文件和选轨后两套地址计算，修订保留轨道的样本偏移，使它们仍指向原有媒体字节。托管验收用 FFmpeg 制作含两条配音的影片，逐包比较选轨前后的地址与内容，再用独立解码器逐帧比较画面及音频采样。[FFmpeg 轨道片段读取](https://github.com/FFmpeg/FFmpeg/blob/n5.1.9/libavformat/mov.c#L4889) · [FFmpeg 分片制片](https://github.com/FFmpeg/FFmpeg/blob/n5.1.9/libavformat/movenc.c#L4753) · [选轨实现](../../src/formats/video/mp4-audio.ts) · [音视频样本验收](../../tests/conformance/video-audio-track.test.ts)

## 原版 Introduction 的阅读方式

新增浏览器路线在未修改的 Introduction 游戏中使用键盘开启或取消自动阅读，返回标题后再快进已读对白。验收要求游戏在选择处停下，取消后继续手动阅读，并核对实际显示的内容和历史记录。两条现有完整剧情路线仍单独运行。[阅读方式验收](../../tests/browser/kag-intro-reading-modes.spec.ts) · [完整剧情验收](../../tests/browser/kag-intro-complete.spec.ts)

## 已取回的结果

第 191 批 Firefox 第 3 分片共 332 项，311 项通过、21 项失败。与第 190 批同一分片相比，一项从失败转为通过。剩余失败中，7 项在切换配音后收不到首帧呈现通知，8 项无法在换轨后恢复到先前位置，4 项报告视频时间线不同，2 项远程下载验收停在旧的请求次数断言。首个呈现失败的记录显示 Firefox 已解码 72 帧，播放器仍未收到所要求的画面回调。相关修订须分别以其托管结果核对。取回时第 192 至 205 批仍在队列中。[Firefox 托管报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/48197036028/job/148015565118)

第 207 批取回了本批提交 `be3c897` 的结果。生产构建在 Worker 类型检查失败，依赖构建的游戏启动、过场和浏览器路线均跳过。独立运行的原版 SDK 提供了转场事件的对照结果。[第 206 批托管运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/48229951649) · [后续修订](207-hosted-build-and-stock-gameplay.md)
