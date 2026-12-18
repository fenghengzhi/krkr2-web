# 第 271 批　分片过场的总时长和最后一段画面

## 为什么游戏在出现片头后报错

[第 245 批 WebKit 的第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17213132714)有四项分片游戏在进入语言菜单前抛出 `Incomplete cutscene duration: 12333`。两种脚本后端的源码和字节码均收到约 0.166667 秒的真实画面，播放器时长和可定位终点都为 12.333 秒。相同输入的独立校准读取到 6.166 秒。交错的双画面影片另有两份选轨记录为 12.042 秒，两份独立参考均为 6.022 秒。

[同一批 Chromium 的第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17207594237)通过了原有的分片游戏检查。归档中的独立校准为 6.166667 秒，选轨游戏则读到 6.333334 秒，相差约两个 12 fps 帧周期。双画面影片选轨后的 6.021387 或 6.021403 秒与独立参考的 6.037333 秒还有约 16 毫秒的差异。该数值和 AAC 末包额外解出的 768 个采样点相近，未确认二者的因果关系。

[第 165 批](165-disc-files-and-fragmented-movies.md)曾解决 Firefox 只报告第一段 1.510666 秒的问题。新实现先沿用完整索引推算的时长，再根据本次选轨的实际结果决定是否撤销补写。此处比较的是选轨前后观察到的时间，不推断浏览器内部的计算方式。

## 恢复原来的时长字段

1. [选轨](../../src/formats/video/mp4-audio.ts)核对每条保留轨从零开始的连续解码时间、正样本时长、最后一个样本的呈现终点、音频尾段和电影时间单位取整。要求片头没有普通样本、没有生效的编辑列表，且电影、轨道、媒体和已有的分片时长字段原先都为零。保留本次补写的字段位置和宽度。若视频最早的呈现时间与呈现终点减去解码终点完全相等，还可识别同一片头偏移重复计入的情况。
2. [编码资源](../../src/backends/video/browser/encoded-source.ts)比较实际时长与上述时间。超出片源总长且匹配两次计入完整时长或片头偏移时，允许一次恢复。完整时长的比较包含按电影时间单位向上取整的值。匹配误差采用 1 毫秒及 1 微秒的余量。片头偏移重复计入的结果必须与正常时长相距超过两倍余量。无法辨认的差异保留原处理。
3. 对已经选好轨的 Blob 做切片，只有上述 4 或 8 字节字段改回零。保留偏移修正、轨道选择、分片时钟、原包和总字节数。新分配的字段另计入编码内存，成功创建新地址后才撤销旧地址。后续换轨沿用该影片已成功使用的方式，每次仍重新检查新轨道的适用条件。
4. [播放器](../../src/backends/video/browser/host.ts)在加载数据时和完成片头定位后检查时长。重新打开时断开旧解码器，清除其提交计数、时间和样本记录，新元素从零增益开始。恢复后的时长未覆盖最后一个样本时，在首帧期限内等待索引更新。重复报出异常时长则失败。候选影片仍须有真实画面通知，暂停换语言仍需对照整幅图像。一次打开最多一次时长恢复和一次无画面静音预播后的重建，共用 15 秒首帧期限。取消、关闭或换轨失败沿用原来的清理与回退。

范围限于经过选轨的有限 MP4。单画面单音轨直通、原有非零时长、开放式编辑和不连续分片不进入此恢复路径。媒体元素在打开完成后才改变时长的情况、Firefox 后续播放器一直收不到画面回调的问题仍需跟踪。

## 本次托管验证

- [四种文件布局](../../tests/conformance/video-fragment-duration.test.ts)与 [Blob 选轨](../../tests/conformance/video-resource-source.test.ts)在 `game-chapter-and-media.tap` 对照 FFmpeg 逐包记录、整份选轨字节、原始索引、非零时长、断续解码时间、内存上限和 URL 释放。
- [真实播放器](../../tests/helpers/web-video-lifetime.ts)使用原生解码、画面通知和 Blob 地址，分别注入重复时长、暂时不完整的索引、第二次仍重复和关闭后迟到的画面。正常切换一次配音后，再在下一台播放器提交画面时注入错误，核对原播放器、配音和暂停位置仍保持不变。`video-host-ownership` 保存报告时长与实际时长、切换轨道、地址和连接计数。
- [分片游戏](../../tests/browser/video-fragment-duration.spec.ts)要求播放器及游戏报告的总长一致，继续检查两块图层、语言选择按钮、两种语言的音调和时钟。再定位到 6.025 秒，检查脚本按平均帧率报告的总帧数为 74、当前语言为第二条配音、两块图层都呈现蓝色片尾。观察见 `fragment-cutscene-observations`、`closing-blue`。[双画面影片](../../tests/browser/video-stream-selection.spec.ts)与独立参考比较时长时允许一个完整 AAC 包和时钟舍入，保留逐字节画面检查。
- [回调缺失测试](../../tests/browser/video-readiness.spec.ts)让首次打开与暂停定位的受遮挡静音预播可以取得画面，正式播放后仍扣住全部回调，验证时钟驱动的事件与片段循环。保留 `readiness-and-callbacks`。[图层位置用例](../../tests/browser/video-layer-geometry.spec.ts)在最初的绿色像素断言失败时也保存 `layer-geometry-frame-six.json.gz`，包括实际读回、解码器和画布像素。

第 271 批待 GitHub 托管验证，以上检查均未据此计为通过。

## 第 245 批普通浏览器结果

[第 329 次 Tests](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120)第 1 次尝试，提交 `e46d280863c15678ee36160a88eddc422cebdd09`。上次回收后补到 WebKit 普通[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17211894449)通过 204/204、[第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17212963523)通过 168/196，失败 28 项。两份日志的 SHA-256 与发布值一致。计划、开始、结束编号相同，无重试。和[第 268 批](268-xa-movie-tracks.md)、[第 269 批](269-cross-version-bookmarks-and-layer-dumps.md)、[第 270 批](270-kag-message-layer.md)合并后，普通套件 20 组均有记录。各浏览器内没有重复编号。

| 普通浏览器 | 计划 | 通过 | 失败 | 超时 | 跳过 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium | 1641 | 1631 | 6 | 0 | 4 |
| Firefox | 1641 | 1565 | 75 | 0 | 1 |
| WebKit | 1641 | 1546 | 90 | 4 | 1 |
| 合计 | 4923 | 4742 | 171 | 4 | 6 |

- [WebKit 第 2 组完整附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17213256128)的 SHA-256 与发布值一致。原版教程两种后端分别用时 100808、95448 毫秒。按 F 后都到达 `*about_kirikiri4` 第 151 行第 3 列，跳过模式为零，页面有一条链接，两次都正常退出。Firefox 另有两项[缺少回复](270-kag-message-layer.md)。
- WebKit 第 7 组的现场取自 ZIP 成员 `out/ci/results.json`，已核对该成员 CRC，解压后 SHA-256 为 `0de280336af3410def80cef94b39590ff7cfeb27c52568f88203ef6df2adbb8b`。未核对整包摘要。24 项影片失败包括上文四项分片时长、6 项大影片、4 项流选择、3 项首帧恢复、2 项就绪检查，以及颜色控制、帧事件、宿主资源、图层位置、打开各 1 项。图层用例第 6 帧在 (8,8) 读到 [255,1,0,255]。大影片中四项报告 IndexedDB 准备 Blob 出错，参见[第 260 批](260-large-cutscene-storage-and-selection.md)。另有四项失焦音量失败。
- 离线应用 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17207800985) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17205809554) 各通过 23/23，[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50188738120/artifacts/17210429006) 通过 22/22。游戏库仍缺 WebKit 两组。回收时整批尚未结束。后续各批仍待按提交检查，包括[第 270 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50266656611)。
