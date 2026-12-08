# 书签覆盖、键盘菜单与过场定位

## 从同一书签继续游戏

游戏可以先把缩略图写入 `Slot.bmp`，再把 KAG 进度追加到图像末尾。以前再次保存时，图像写入直接采用脚本传入的大小写，游戏使用 `sLOT.BMP` 时可能留下两份文件。现在图像和字典共用现有文件的写入路径。托管用例先写入旧图和旧进度，再用两种大小写覆盖，检查导出中只有一个槽位、更新后的 BMP 像素与填充字节正确、原版 KAG 能恢复追加的书签。[图像写入](../../src/engine/session.ts) · [原版存档互读](../../tests/integration/native-saves.test.ts)

原版 KAG 的玩家可以用方向键从「文字速度」的末级选项转到菜单栏的下一个可用菜单，再选择读档。独立弹出菜单的按键只在该菜单内移动，打开时焦点落在第一个可用项。命名书签的浏览器用例还检查读档后的一次 Enter 按键。此前读回的章节和进度正确，但用例立即松键并把焦点移到控制台。原版 KAG 在处理该键时会查询它是否仍然按下。现在用例确认游戏已获得焦点，让一次 Enter 保持 200 毫秒，松开后再检查章节和访问次数。[KAG 菜单](../../tests/browser/kag-menu-access.spec.ts) · [命名书签](../../tests/browser/kag-named-bookmarks.spec.ts) · [Windows 标准菜单按键](https://learn.microsoft.com/en-us/windows/win32/menurc/about-menus#standard-keyboard-interface)

## 定位过场与开始配乐

当影片有多段可定位区间时，游戏指定的位置可能落在间隙中。播放器现在采用浏览器实际可达的最近端点，并等待该时刻的画面。两个端点等距时按当前播放位置选择。播放中换轨仍需保留原来的时刻。另修订了 GS MIDI 的浏览器验收：玩家选择曲目、游戏确认开始播放后，才从真实混音器采集两个循环的声音。[过场时钟验收](../../tests/conformance/video-clock-presentation.test.ts) · [MIDI 播放验收](../../tests/browser/midi-rhythm.spec.ts) · [HTML 媒体定位规则](https://html.spec.whatwg.org/multipage/media.html#seeking)

## 已取回的结果

第 180 批 Firefox 常规验收第 2 分片计划执行 407 项。作业取消时，日志记录了 322 项通过、27 项失败，另有 58 项没有结果。MPEG-2/Xvid、QuickTime 和 Windows Media 9 三组各有四项通过。四项 GS 节奏验收都在第一首歌开始前尝试连接混音器。四项命名书签验收均已读回进度，随后停在等待 Enter 的剧情行。[Firefox 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/45878405974/job/140270675115)

四项 WMV1 浏览器验收在一秒处读出画面编号 24，源片在此时显示编号 23。同批系统 FFmpeg 解码播放器转出的 MP4，两个 WMV 文件的全部 100 个画面编号和时间戳分别匹配。Firefox 的逐帧差异仍待解决。本批改动等待 GitHub-hosted Actions 验证。[第 180 批运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/45878405974)
