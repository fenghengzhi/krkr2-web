# QuickTime 过场、光盘配乐与原版存档导入

## 保留过场画面与配音

QuickTime 文件可以把 Apple Video（RPZA）画面与 IMA4 音轨装在一起，也可以把 H.264 画面和线性 PCM 配音装在一起。此前转换器缺少前两种解码器，而且只根据视频轨决定是否转换。即使能直接播放 H.264 画面，也可能听不到随片的旧式音轨。[FFmpeg 视频与音频编码标记](https://github.com/FFmpeg/FFmpeg/blob/n5.1.9/libavformat/isom_tags.c)

播放器现在检查各条视频和音频轨的样本描述。需要解码 Apple Video 时，转换器会生成 H.264 画面和 AAC 声音。如果每条视频轨都已是单一样本描述的 H.264，而旧式音轨需要转换，则直接拷贝原有视频包，只重新编码音频。对会切换样本描述的轨道保留视频解码步骤。转换器不能处理整组轨道时，仍可使用浏览器原生播放。[轨道选择](../../src/backends/video/legacy/format.ts) · [FFmpeg 输出视频样本描述](https://github.com/FFmpeg/FFmpeg/blob/n5.1.9/libavformat/movenc.c#L2307-L2316)

新增两部有编号画面和定时音调的影片。托管验收核对每部的 100 帧和声音。对于有 B 帧的 H.264 影片，还比较转换前后各视频包的 SHA-256、显示时间、解码时间和时长。浏览器验收从游戏脚本打开影片，执行暂停、定位和播放，并读取两个游戏图层及声音输出。[真实转换验收](../../tests/conformance/legacy-media.test.ts) · [游戏播放验收](../../tests/browser/legacy-video.spec.ts)

## 光盘配乐跳转

Firefox 的四项验收都在跳到光盘音轨第 40 秒后听到了静音。目标所在的第一页已经到达，下一页仍在读取，游戏却已收到定位完成的回复。本批在播放中的虚拟 CD 音轨上预读目标位置之后的采样，再交付新的播放位置。验收从脚本发起定位后直接读取前 100 毫秒，与同一曲目的独立解码结果逐样本比较。[Firefox 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48192809837/job/147930469576) · [光盘音轨验收](../../tests/integration/cdda-mp3.test.ts)

## 从桌面备份恢复书签

原版存档 ZIP 有时在外层目录中保存实际的 `SaveData/`。此前用主“导入存档”按钮选择这样的文件，会把外层目录一并写入，游戏随后仍读到旧书签。现在 ZIP 里有子目录时，玩家可以选择根目录或其中一个目录。所有文件都在根目录时，主按钮会直接导入。验收比较书签字节，随后刷新页面并实际读回章节。[书签恢复验收](../../tests/browser/native-saves.spec.ts) · [平面目录及旧编码文件名验收](../../tests/browser/legacy-zip-names.spec.ts)

## 取回的托管结果

第 187 至 189 批的合并运行已结束，总结论为失败。本次取回的 Firefox 浏览器第 1 分片共 374 项，356 项通过、17 项失败、1 项跳过。四项 KAG 键盘用例已经走过第一次菜单、存档、读档和章节状态检查。它们在重启时读到上一次启动的就绪日志，提前检查了新窗口的菜单。本批在重启前归档并清空旧日志，再等待新菜单出现。[合并运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/48192809837) · [KAG 键盘验收](../../tests/browser/kag-menu-access.spec.ts)

第 190 批的类型检查及旧影片转换器构建已通过。取回时该批还没有完整应用和浏览器结论，第 191 至 195 批仍在排队。[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/48195012058/job/147970797151) · [转换器构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/48195012058/job/147970797072)

第 196 批实现提交为 `d9baf866971882f373236d5ef1f3a072bba26413`。对应运行登记时为 `pending`，结果留到下批取回。[第 196 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48207770315)
