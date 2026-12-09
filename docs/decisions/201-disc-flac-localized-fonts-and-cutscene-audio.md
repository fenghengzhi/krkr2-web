# 光盘配乐、对白字体与过场配音

## 播放 CUE 引用的 FLAC 音轨

玩家可以一起导入 CUE、数据轨和单独的 `.flac` 文件。即使有多个音乐文件，游戏仍按 CUE 的音轨号和 `INDEX` 定位。此处使用 CUE 中已有的 `FILE "Score.flac" WAVE` 写法，播放器根据文件内容选择解码器。默认导入也会识别带 FLAC 的启动盘，游戏库保留这些文件，以便刷新后启动和读档。[光盘识别](../../src/engine/storage/distribution.ts) · [游戏库验收](../../tests/library-browser/disc-boot.spec.ts)

音频读取器按范围读取 FLAC，使用文件内的定位表或帧头中的采样位置查找目标。托管用例用 FFmpeg 独立制备 16 位和 24 位立体声，并对照原始采样，检查分轨边界、远距离跳转、曲尾和循环。浏览器用例通过实际游戏按钮选轨、暂停和恢复，录取左右声道。[FLAC 文件格式](https://www.rfc-editor.org/rfc/rfc9639.html) · [音轨读取器](../../src/formats/audio/flac-source.ts) · [游戏配乐验收](../../tests/browser/cdda-flac.spec.ts)

目前虚拟光驱接受带原生 `fLaC` 标记的 8、16、24、32 位音轨，每个编码帧上限为 524,280 字节。离线版本随应用提供解码器。整轨采样校验和库内启动、书签恢复分别有验收用例。[采样对照](../../tests/conformance/flac-source.test.ts) · [解码器版本与许可](../../public/licenses/flac-0.2.12.txt)

## 按游戏使用的名字找到对白字体

同一款字体可以在文件中同时写入英文和本地化家族名。此前游戏用本地化名称指定随包字体时，播放器有时会跳过它，改用候选列表中的另一款字体，连带改变对白的字宽和换行。现在播放器把同一字体的家族名关联到对应字体和字重，兼顾日文名称及旧中文、韩文命名记录的编码。菜单仍列出各个家族，脚本使用本地化名称时，选择字体对话框会预选对应的一项。[OpenType 命名表](https://learn.microsoft.com/en-us/typography/opentype/spec/name) · [Windows 字体选择](https://learn.microsoft.com/en-us/windows/win32/gdi/font-creation-and-selection)

托管场景在同一套游戏中切换 TTC 的常规、等宽和粗体成员。每次玩家翻页，都把对白图层的全部像素和字宽与单独打开的参考字体比较。最后以韩文名称打开对话框，分别检查取消后保留脚本原名、确认后使用所选字体。[字体元数据](../../src/formats/font/metadata.ts) · [游戏对白验收](../../tests/browser/font-collection.spec.ts)

## 从暂停位置切换过场配音

Firefox 的独立对照在同一段影片上收到了第 0 秒和第 0.083333 秒的真实呈现回调，随后暂停并返回第 0 秒时，浏览器报告定位完成，却没有新的呈现回调。此前换轨所用的新解码器经过静音预热后，总要回到片头，再跳到玩家原先的位置。现在，若换轨目标在首个样本之后，新解码器可直接定位到目标。切换仍需验证候选画面和准确的暂停时钟，暂停状态下仅换配音还会比较完整图像。[换轨实现](../../src/backends/video/browser/host.ts) · [换轨验收](../../tests/browser/video-first-frame-recovery.spec.ts)

## 已取回的托管结果

第 190 批 Firefox 第 4 分片报告 369 项，320 项通过、49 项失败。八项播放中换轨检查通过，仍有首帧恢复、大文件播放、音视频流选择、窗口失焦和其他失败。其中一项影片准备验收已经取得相同的解码画面与图层像素，但测试在首帧之后才另外注册回调，漏记了呈现时间。本批让验收监听播放器实际收到的回调，并检查初始媒体时间为零。取回时第 190 批仍在运行，第 191 至 200 批仍在排队。[Firefox 分片报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/48195012058/job/147973735401)

第 201 批实现提交 `0044c1b` 已登记，初始状态为 `Waiting`，结果留到下一批取回。[第 201 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48218933718)
