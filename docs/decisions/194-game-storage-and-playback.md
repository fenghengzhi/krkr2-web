# 游戏资源的相对路径与播放兼容性

## 从子目录读取共用资源

KRKR2 游戏脚本可以用一段连续的点返回多级目录。例如，项目位于 `games/A/` 时，`.../root.tjs` 指向导入根的 `root.tjs`。原版按点数减一计算要返回的层数，XP3 的成员路径在包内单独计算。此前 Web 会把三个点当作目录名，导致脚本找不到上级目录里的共用资源。[原版路径处理](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/StorageIntf.cpp#L396-L453)

本批将这条规则接入脚本使用的存储地址。托管验收覆盖从项目子目录读取脚本、从 XP3 内读取共用脚本，以及光盘地址和带点文件名的解析。[路径验收](../../tests/conformance/storage-public-paths.test.ts) · [游戏项目验收](../../tests/integration/project-root.test.ts)

## 用键盘打开游戏菜单

在游戏窗口单独按下并松开 Alt 时，焦点移到菜单栏首项。玩家可以用方向键选择存档或读档，再按 Enter 确认。在菜单内再次单按 Alt 会返回游戏。按住 Alt 操作快捷键时仍执行对应命令。原版 KAG 浏览器验收用这条键盘路径保存章节、重开游戏并读取书签。[原版窗口菜单命令](https://learn.microsoft.com/en-us/windows/win32/menurc/wm-syscommand) · [KAG 键盘验收](../../tests/browser/kag-menu-access.spec.ts)

## 长音符与双语过场

MIDI 弦乐配乐可以让踏板在松键后继续延音。此前 Web 合成器会在音符起音 30 秒后直接移除它，乐谱即便仍踩着踏板也会静音。此次修订让乐谱的踏板消息决定松键后何时开始衰减。验收将踏板保持的音与持续按键的音逐样本比较，并检查浏览器中抬起踏板后的声音。[微软合成器踏板处理](https://github.com/microsoft/MIDI/blob/4db4520bd0e95ed224bb4458ad810091df783aac/src/in-box/Libs/MidiSynthLib/SynthEngine.cpp#L1196) · [声音样本对照](../../tests/conformance/midi-sustain.test.ts) · [浏览器配乐验收](../../tests/browser/midi-sustain.spec.ts)

Firefox 报告中的双语 MPEG 使用同一条视频轨，两种配音选中后的媒体总时长分别为 4 秒和 4.005333 秒。播放器此前把音频尾部的差异当作视频画面变化，拒绝换轨。修订保留对视频尺寸和实际定位的检查，暂停时还会逐像素比较换轨前后的画面。[浏览器影片播放](../../src/backends/video/browser/host.ts) · [双语过场验收](../../tests/browser/video-audio-tracks.spec.ts)

## 取回的托管结果

第 187 至 189 批合并运行的 Firefox 浏览器第 3 分片共 332 项，311 项通过、21 项失败。两项远程游戏验收停在请求数断言，第 192 批已修订该断言，复验仍待结果。七项暂停时换音轨的验收在等待首帧时超时，八项分段或交错 MP4 在换轨后无法定位到原播放位置，四项双语 MPEG 报告换轨前后的视频时间线不同。[Firefox 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48192809837/job/147930469563)

取回报告时，第 190 至 193 批都还在排队，工作流尚无作业或产物。[第 190 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/48195012058) · [第 191 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/48197036028) · [第 192 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/48198736519) · [第 193 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/48201018897)

第 194 批实现提交为 `bdbfd3c8eb9202af0ef1e9df3924b1bbe95e64eb`。对应的托管运行登记时为 `pending`，下批再取回结果。[第 194 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48202887344)
