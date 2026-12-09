# 光盘配乐、旧影片配音与存档导入

## 从带压缩音轨的光盘启动

玩家可以一起导入 CUE、游戏数据轨和单独的 `.aifc` 配乐文件。此前仅凭扩展名识别光盘时会漏掉 AIFF-C，默认导入模式可能因此跳过整个启动盘。现在带该后缀的音轨会随光盘进入程序和剧本查找流程。浏览器验收从这样一组文件启动原版 KAG，打开第二条音轨，保存章节，刷新后从游戏库重新打开并读档。[光盘识别](../../src/engine/storage/distribution.ts) · [游戏库验收](../../tests/library-browser/disc-boot.spec.ts)

虚拟 CD 播放器增加了 AIFF-C 和 WAVE 中 G.711 A-law、μ-law 音轨的读取。每个声道每个采样占用一个字节。播放器按音轨索引定位到相应字节，展开为带符号的 16 位 PCM。两种编码各有一份 AIFF-C 和一份 WAVE 的双声道素材，托管用例用 FFmpeg 独立解码，逐声道比较完整输出，并通过游戏按钮换轨、定位和循环。[FFmpeg 的 AIFF-C 编码标记](https://github.com/FFmpeg/FFmpeg/blob/n5.1.9/libavformat/aiff.c#L23-L42) · [采样与边界验收](../../tests/conformance/cdda-aiff.test.ts) · [游戏选轨验收](../../tests/integration/cdda-aiff.test.ts)

## 保留旧影片的对白

相同的音频编码也出现在 QuickTime 和 AVI 中。影片转换器增加了两种解码器，并识别 MOV 的 `alaw` 与 `ulaw` 音轨。对单一 H.264 视频样本描述的 MOV，可以拷贝视频包，只把配音转为 AAC。托管素材包括配 A-law 声音的 H.264 MOV，以及配 μ-law 声音的 MS Video 1 AVI。验收检查 100 幅画面、静音段和不同时刻的音调，并逐包比较 MOV 转换前后的视频内容及时间戳。[转换选择](../../src/backends/video/legacy/format.ts) · [转换验收](../../tests/conformance/legacy-media.test.ts)

## 继续游戏后取消未完成的存档选择

从设备导入书签时，选择文件或读取内容可能要花一些时间。此前玩家继续游戏、再次暂停后，较早选中的文件仍可能覆盖当前进度。普通文件、目录和浏览器备份的导入现在归属打开选择器时的那一次暂停。已经交给存档事务的操作继续完成并报告结果。浏览器验收分别延后设备选择和文件读取，比较继续游玩后的完整存档字节，再通过游戏菜单载入一次新选择的书签。[存档导入](../../src/app/app.ts) · [KAG 恢复验收](../../tests/browser/native-saves.spec.ts)

## 已取回的托管结果

第 190 批的 Chromium 游戏库作业共报告 138 项，134 项通过、4 项失败。四项均在切换为浏览器备份后看到本应隐藏的 ZIP 按钮，尚未走到迁移后的读档。第 193 批已提交按钮样式修订。第 190 批 Node 综合作业达到 20 分钟上限后取消，取回时该批整体验证仍在运行，第 191 至 197 批均在排队。[游戏库作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48195012058/job/147973735414) · [Node 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48195012058/job/147973735222)

此前 WebKit 在分段影片切回配音时报告画面不同。旧影片刚暂停时约为 2.36 秒，定位目标为 0.5 秒，但旧记录缺少足以逐次关联帧回调与画面的信息。本批为原有分段影片验收保留两个播放器各自的定位、回调时间和实际读取的完整像素。换轨失败的具体原因仍待这些结果确认。[历史 WebKit 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48192809837/job/147930469509) · [换轨验收](../../tests/browser/video-audio-tracks.spec.ts)

第 198 批实现提交为 `e61f575d5a874283a20be70cd3da4d43dbd5ea3c`。登记时 GitHub 运行页显示 `Waiting`，结果留到下一批取回。[第 198 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48212087830)
