# 第 388 批　分支配乐书签、过场时长和列车读档

本批修改待 GitHub 托管验证。下面的运行数据来自较早的提交，主要是[第 376 批首次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781)的 `e4b6cc68`。取回时 56 个作业成功、15 个失败、13 个执行中，5 个仍在排队。已下载结果按制品摘要核对。

## 配乐跳转时，下一段从哪里开始

[第 376 批加载与播放记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17518609910)中，条件音乐的左右声道前 2000 帧以及 `middle`、`next` 标签符合预期。第 2000 帧结束时，标志 0 已为 1，期望下一段从源样本 1200 开始，实际读到 400。[一致性报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17519549149)中这个文件也是唯一失败文件。

源文件的采样率是 8 kHz，每次解码 1000 帧。第一块选定 800 回到 0 后才执行第 100 帧的标志表达式，因此第一遍仍会听到 400 至 799。此后标志生效，400 处应跳到 1200。刚好播完第二块的时候，能否从队列读到第三块的起点决定了书签会指向哪里。

[原版 StartPlay](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L2779-L2818)在开始播放前尝试填充四块。[混音器](../../src/engine/media/mixer.ts)之前在内存播放与等待数据的 `playSource` 路径准备了启动缓冲。直接给流式音源发送同步 `play` 时跳过了这一步，已经到达的音频页也没有被排入播放队列。旧日志没有给出失败循环的分支名，以上定位依据还包括两条代码路径的对照。

- 本批让同步播放和播放中的直接定位使用相同的解码块大小及启动上限。遇到缺页时先保留已有的声音、标志和正在等待的分支。需要等待完整启动队列的后端仍按原来的方式等待。暂停中的定位仍保留已经排好的声音。
- [混音器用例](../../tests/conformance/wave-conditional-unit.test.ts)在 8、44.1、48 kHz 三种输出设备上分别检查内存、异步流、直接流。新增一个远端副歌，首段结束时目标页还没到，确认可视化只能读取已有样本，等待读取时没有声音或标签。旧选择应在数据到达后生效，中途显式定位则应进入另一段。

## 过场播放时间多出两帧

[Chromium 第 3 组日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17522385569)和[八份影片跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17521063742)都指向打开影片后的时长检查。两组影片各覆盖 Asyncify 与 JSPI 的源码和字节码。游戏从 XP3 选取两条配音中的一条，浏览器的首幅画面时间都与原片一致。

| 影片 | 解码器首帧 | 编辑后的时长 | 浏览器时长及可定位区间终点 | 失败数 |
| --- | ---: | ---: | ---: | ---: |
| `fragment-open-edit` | 0 秒 | 6 秒 | 6.166667 秒 | 4 |
| `fragment-delayed-edit` | 0.5 秒 | 6.5 秒 | 6.666667 秒 | 4 |

在 12288 Hz 的视频时基下，首个显示时间与解码起点之间相隔 2048 个刻度，恰好是 12 帧每秒的两帧。原文件的编辑表已裁去这段时间。此前[分片时长计算](../../src/formats/video/mp4-audio.ts)只识别无起始偏移、无前置等待的重复计时。本批还要求核对编码轨开头与末尾的显示和解码时间差。当两者完全相同、编辑恰好裁去该差值时，才允许按此校验解码器报出的时长。前置等待保留一次。裁掉一整幅画面的编辑不满足这个条件。

继续沿用[原有的单次恢复](../../src/backends/video/browser/host.ts)。只有所选轨的相关时长字段原本全部为零、浏览器实际时长符合重复计时特征时，才撤回补写的时长。在原来的打开期限内重新取得首帧，后续切换配音沿用该选择。原有时长、音视频包和编辑表保持不变。

[容器用例](../../tests/conformance/video-fragment-duration.test.ts)检查两个时钟、两条配音、内存与 Blob 的恢复字节、旧 URL 释放、重复恢复拒绝和更长声音的边界。[浏览器游戏](../../tests/browser/video-fragment-duration.spec.ts)保留完整画面、首帧时间、片尾书签和真实音轨检查，补充检查发生恢复时旧解码器和 URL 已退出。

## 列车读档与光盘曲尾

- [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17521063742)和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17521557155)列车场景重开后再次输出 `next,display,ready`，另有 [WebKit 四次](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17521755682)同样没有等到 `reopened`。每次调用启动助手会往游戏脚本写入新标记，改变参与游戏标识计算的文件。[列车检查](../../tests/browser/system-graphics.spec.ts)现在复用同一组输入，在新页面启动独立 Worker，导出两次备份，核对游戏标识、`train.kdt` 文件头和完整字节，并继续核对车次、票价和 192 × 96 画面。
- [Firefox 光盘跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17521217704)记录了第一轨在 1950 毫秒处的位置 85995。调用播放后再次查询时状态已是 `stop`。当时只剩 2205 个 44.1 kHz 源样本，旧日志无法证明是否完整播放。[浏览器用例](../../tests/browser/cdda-disc.spec.ts)改为在播放前开始录音，核对启动回复、实际首个状态回调、最后 50 毫秒两声道的每一个输出样本、前后静音、同一轮播放唯一的结束事件和停止位置 88200。保留后续真实按钮、循环与串轨检查。[无头测试](../../tests/integration/cdda-disc.test.ts)另用可控时钟核对到达曲尾的次序。

## 第 376 批已收记录

[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17519835260)与[生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17519284914)作业均通过。下表只列已经取得首次执行日志的分组。已核对构建与运行标识、用例编号唯一性、计划与结束记录，以及整组结束事件。

| 已收组 | 通过 | 失败 | 超时 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| Chromium 普通 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17522730625)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17522385569)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17522185470) | 1545 | 22 | 4 | 6 |
| Firefox 普通 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17521347468)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17521870423)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17521322515)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17522495574) | 956 | 12 | 0 | 1 |
| WebKit 普通 [5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17521755682) | 261 | 10 | 0 | 0 |
| 普通合计 8/20 组 | 2762 | 44 | 4 | 7 |
| 离线应用 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17520725273)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17520607572) | 48 | 0 | 0 | 0 |

- 两个浏览器中，FLAC 跨文件光盘书签、跨窗口检票读档各 8/8，Chromium 明信片返回剧情 4/4，普通分片影片 4/4。仍要单独查收缺少的浏览器和游戏库组。
- 同批另有四项宏目录选择、六项重复启动常量、十二项窗口显示失败，四项字幕超时。见[按下链接和多轮启动](377-touch-capture-and-opening-replay.md)、[全屏与窗口尺寸](383-fullscreen-players-and-menu-motion.md)、[完整字幕](384-menu-ownership-and-confirmation-keys.md)。后续修改还要用新提交的日志验收。
- 独立兼容清单 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17520400803)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17519143646) 和 [WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17520024038) 各 32/32。[系统 WKWebView](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17519658003) 的切页配乐六项通过，最终均为待机，存活会话和错误数均为零。
- [Windows 原版记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17519273375)中 KAG 245/245，透明转场 102/102，返回对象 20/21，转场及脚本 295/297。`menu-construction` 的第 9、10 号字段、`video-arguments-first` 的 8 至 12 号字段、`video-arguments-changed` 的 8、9 号字段都出现 `EAccessViolation`。[Web 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17519746978)中 KAG 508/508，返回对象 40/42，源码与字节码均在上述菜单构造用例与原版记录不同。
- 原版声音 66/83，17 项无音频设备。[Wine 声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17519496096) 83/83，三个条件跳转场景均记录 `middle|1|play`，另七组缓冲检查符合各自的队列、暂停和路线预期。
- [原版启动光盘](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17519718546)、[按卷名查找光盘](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17519642452)和[读取 Web 存档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17520585147)均记录到 `done`。[独立 UDF](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17519713103)有六种镜像完成，`vat-150` 的 Web 读取和补零版本完成，Linux 挂载仍报无法读取超级块。

### Firefox 原始影片

[第 376 批 Firefox 第 7 组跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17522166012)中，浏览器直接打开 `inherited.mp4` 的六个解码器均在读取元数据后报告媒体错误 3，消息为 `FFmpeg audio error`。六次都没取得首帧，这项独立浏览器观察失败。该观察使用原始轨道数据地址。播放器会对继承地址进行转换，[第 375 批 Firefox 第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310/artifacts/17513982739)中，继承地址的双配音切换与单配音播放各通过 4/4。两批证据分开保留，第 376 批对应的播放器用例尚待取回。

### 中断和缺报

[一致性测试](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17519549149)的 316 个文件齐全，3516 项通过、1 项失败、7 项跳过。[集成清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17520763205)收到 296 个文件中的 222 个，没有重复或额外文件。[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17519584789) 482/482，[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17519008736) 608/608，[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17520210647) 650/650。[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/job/157430506365)的执行步骤约 58 秒后以 143 退出，清单与上传步骤跳过。缺报 74 个文件，包含 `system-graphics.test.ts`。GitHub 日志下载接口返回 403，作业注解只给出退出码，原因未定。

[加载和播放的 TAP](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17518609910)合计 3692 条通过、2 条失败，其中有不同执行模式下的重复场景。除配乐位置外，`layer-set-pos.test.ts` 在字节码的鼠标移动检查完成后报告 `jit_page.has_value()`，进程收到 SIGTRAP。同一个文件在独立集成第 3 组有 16/16。[诊断组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17518883450)里既有的事件生命周期与输入用例在两种模式下各有 46/46 和 9/9。

本批在[现有诊断作业](../../.github/workflows/test.yml)里分别用默认模式和 `--no-wasm-code-gc` 执行整份图层定位文件，单独保存进程、测试事件和 TAP，保留其他组的结果。[集成报告器](../../scripts/record-node-test-events.mjs)从开始执行和每十个文件结束时向检查记录写入进度。即使后续上传步骤跳过，也可从已发出的注解缩小排查范围。最终结论仍要求完整文件报告。

[默认菜单诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17518544408)和[仅 Liftoff](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17519653597)各三次独立执行，每次登记、开始和通过均为 26，退出码 0。两份报告中的 `observedClean` 仍为假，作业失败，旧清单要求 24 项。见[第 380 批的清单修订](380-popup-chapter-drag-and-menu-coverage.md)。

## 较早批次与等待中的验证

- [第 370 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50937657109) `58d7aedc` 已结束，32 个作业成功、4 个失败、18 个跳过。[生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50937657109/artifacts/17521915977)记录 `app.ts` 的 TS2322 与 `transitions.ts` 的两处 TS2355。[工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50937657109/artifacts/17518289532)还有 `video-fragment-duration.test.ts` 的 TS7022。[原版](https://github.com/fenghengzhi/krkr2-web/actions/runs/50937657109/artifacts/17519496872) KAG 239/240、返回对象 18/18、转场 292/294、透明转场 102/102，声音 66/83，17 项无驱动。[Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50937657109/artifacts/17519222619) 83/83，七组缓冲检查均匹配。
- [第 371 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50940400939) `5dbd86d2` 取回时 25 个作业成功、2 个失败、6 个执行中。[工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50940400939/artifacts/17521597119)仍有两处 TS2355 与 TS7022。[原版](https://github.com/fenghengzhi/krkr2-web/actions/runs/50940400939/artifacts/17521088923)转场 291/294，其他上述原版项目与第 370 批相同。
- [第 377 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494)到[第 387 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50999503641)在本次快照中仍待调度。后续批次再取回这些记录。
