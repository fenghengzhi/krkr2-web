# 让旧过场按原片时刻显示画面

## Firefox 中提前出现的 WMV1 画面

第 180 批 Firefox 的四个配置都在游戏时钟 1 秒时显示了编号 24 的画面。原片第 23 帧始于 963 毫秒，第 24 帧始于 1003 毫秒。媒体元素、播放器读回和游戏的两个图层在该时刻显示同一幅画面。托管 FFmpeg 对同一份转码输出独立解码时，全部 100 帧的编号和呈现时间都与源片一致。[Firefox 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/45878405974/job/140270675115) · [独立逐帧验收](../../tests/helpers/legacy-picture-reference.ts)

文件把开头 43 毫秒的画面延迟记在 MP4 编辑列表中。影片每秒 1000 个刻度，视频轨每秒 16000 个刻度。Firefox 的首帧回调记录为 2.687 毫秒，与按视频轨的单位解释这 43 个刻度相符。Mozilla 已确认其 MP4 解析器存在这个单位换算问题，并已合入修复。[Mozilla 缺陷记录](https://bugzilla.mozilla.org/show_bug.cgi?id=2082877) · [解析器修复](https://github.com/mozilla/mp4parse-rust/commit/37e349c80cb11b475e46eed163edef891a82108d)

转换器现在按每秒 720000 个刻度写入影片和视频轨。这个时基可以精确表示毫秒、MPEG 的 90 kHz 时钟和常见的分数帧率。托管验收会直接读回 MP4 的开头编辑、视频轨时基和 AAC 的 1024 样本编码延迟，再分别核对声音、逐帧时间和实际浏览器画面。[转换器](../../src/backends/video/legacy/convert.ts) · [容器与解码验收](../../tests/conformance/legacy-media.test.ts) · [游戏内播放验收](../../tests/browser/legacy-video.spec.ts)

## VC-1 和 DivX 3 的独立制片

第 180 批这两组素材在进入浏览器前就没有通过制片检查。Windows 生成的 VC-1 片尾有两个相连的 20 毫秒画面，原始时间戳为 3960 和 3980 毫秒，终点恰好是制片设定的 4 秒。读回现在依据各帧的整数时间戳、持续时间和片尾时刻确认这种情况，保留 3980 毫秒用于对照转码结果。[制片与读回](../../scripts/generate-legacy-video-fixtures.mjs)

DivX 3 原始 AVI 的独立解码结果中，第 8、40 帧的一个编号色块在固定取样点上亮度都为 145，落在原有黑白判别区间之间。AVI ADPCM 组现在将制片色块边界对齐到 8×8 编码块，仍在原来的坐标检查 100 个编号及其时间戳。原先的失败记录保留。[第 180 批托管记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/45878405974)

## 导入存档后再次保存

同一份 Firefox 报告中，两个文件夹导入用例都从书签读到了剧情进度 7，随后再次点击「保存」时，原版 KAG 没有接受选择。两次点击落在相同坐标。KAG 会锁住刚选过的位置，直到鼠标移开。验收现在让鼠标移开后重新进入链接，确认 KAG 命中目标再点击，并继续核对访问次数和槽位内容。[浏览器存档验收](../../tests/browser/native-saves.spec.ts)

第 187 至 189 批已合并推送至 GitHub。托管运行对应提交 `622565fefe94e43517cb653b0f1fe6c33a811502`，登记时为 `queued`，结果留到下次取回。[合并验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48192809837)
