# 第 405 批　音频先开始的 WMV 和旧影片分块读取

本批实现与新增用例待 GitHub 托管验证。以下观测均来自较早提交。

## 画面已跳到第二帧，时钟仍为零

[第 390 批 WebKit 普通第 3 组跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17554192697)中，`45d74` 是 Asyncify 字节码启动的 WMV1。独立转换已完成。交给播放器的 MP4 为 91,188 字节，100 帧，音频从零开始，首个画面在 43 毫秒。`legacy-video-runtime` 记录了 34 次回调登记、提交、取消与定位事件。

| 页面时间（毫秒） | 媒体时钟与提交 |
| ---: | --- |
| 8810 | 静音预热时，时钟约 57.44 毫秒，首个画面为 43 毫秒，提交计数 1 |
| 8867 | 回到零时仍收到计数 1 |
| 8908 | 时钟为零，已完成定位，收到 83 毫秒的画面，计数 2 |
| 8908、9915 | 分别定位到 43 和 63 毫秒，未收到对应的新画面 |
| 10927 至 10950 | 前往 123 毫秒，依次收到 43 毫秒和 123 毫秒的画面，计数为 3、4 |
| 10950 至 22470 | 回到 43 毫秒，再无提交。`open` 超时，后续影片未执行 |

[第 392 批](392-classic-avi-and-opening-recovery.md)对时钟已经超过首帧的场景增加了恢复步骤。这次的时钟已经回到音频起点，不能凭时钟判断跳帧。[开片流程](../../src/backends/video/browser/host.ts)现在把本次回退期间实际收到的后续画面时间传给[定位逻辑](../../src/backends/video/browser/paused-seek.ts)。只有新增的有效回调、唯一可辨的后续帧、正确的音频时钟和连续可定位区间同时成立，才能在此场景启用恢复。

保留原开片期限。先重试首帧中点，仍无回调才可从音频前段静音播放。途中收到的画面不交给游戏。恢复首帧的提交计数必须超过途中见过的最大值，恢复音频时钟前后整幅画面的像素必须相同。

[时序用例](../../tests/conformance/video-private-opening.test.ts)重现上述四次提交，分别检查中点成功与静音重播，拒绝重复计数、错误时钟、非画面时间和越过可定位区间的提交。[浏览器用例](../../tests/browser/video-host-lifetime.spec.ts)用能区分三幅真实图像的影片复现零时钟与第二幅画面共存的情形。保留独立的真实 WMV 播放检查。

## 暂停后的时钟又走了一帧

[第 390 批 WebKit 普通第 7 组跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17554643546)的 `353ca` 中，游戏还没有抵达两个图层显示第 12 帧的检查点。第 6238 毫秒收到画面零，随后暂停在 0.502113458 秒。第 6241 毫秒请求 0.125 秒，目标画面时间为 1/12 秒。第 7754 毫秒重发请求，定位却结束于 0.611528375 秒。第 7777 毫秒收到目标画面，提交计数为 2，时钟依然错误。此时启动脚本尚未完成，测试还没有开始扣留后续定位的回调。

12 fps 下两次暂停读数分别落入第 6 帧和第 7 帧。此前[私有试播定位](../../src/backends/video/browser/clock-seek.ts)只处理落回开头、同一暂停帧或暂停时钟退回零的情形。现在允许再写一次相同目标，但需要在上一次重发后收到准确的目标画面，回调时和检查时都已暂停并停在同一个错误时刻，且只比原暂停帧多走了一帧。前后都须在原有连续可定位区间。仍使用原等待和期限，恢复后必须收到计数更高的新画面。

[定位用例](../../tests/conformance/video-private-opening.test.ts)覆盖及时和延迟到达的定位事件、旧计数、非准确时间、持续移动、跨两帧、跨区间、取消与所有者更换。[双层播放](../../tests/browser/video-layer-recovery.spec.ts)保存启动标记和时钟事件，并检查关闭后没有残留的刷新操作。

## 普通文件、XP3 和 Video CD

同一份跟踪的 `27323` 在 JSPI 读取分段 XP3 内的 AVI 时页面崩溃。已请求转换线程和内核文件。最后几次 Blob 响应的大小包括 4,608、32,768 和 1,460,232 字节。系统报告在 13:36:48.1257 UTC 记录到 WebContent 进程 32589 的 `WebCore: Worker` 线程发生 `EXC_BAD_ACCESS / SIGSEGV`。原始报告 SHA-256 为 `946ecee5cd3bfabd00486b38821a415dd503613cd5a2c3b252f0be5e42cdd17f`。三个 Worker 线程中有两个停在等待队列。报告没有把故障线程映射到脚本 URL，不能据此确定是哪个 Worker 或哪个解码步骤造成的。

- 归档中的 WORKERFS 每次读取都会调用 `FileReaderSync`。现在[转换线程](../../src/backends/video/legacy/transcode.worker.ts)在模块加载后的独立任务中调用同步转换器。[输入缓存](../../src/backends/video/legacy/convert.ts)只装在本次转换的输入文件上。按文件偏移对齐，每块 512 KiB，最多保留两块。跨块读取复制到调用者指定的偏移，不持有会随 WASM 扩容而失效的视图。文件末尾只读剩余字节，换入失败时丢弃被覆盖的旧块。
- 物理缓存位于 Video CD 的扇区映射下方。保留 2 GiB 借用输入和 128 MiB 缓冲输入、输出上限。旧片仍需转为 MP4 后才能播放。
- [范围读取用例](../../tests/conformance/legacy-video-port.test.ts)覆盖头部小读、片尾索引、跨块、短读和接近 2 GiB 的偏移。[光盘用例](../../tests/conformance/video-cd.test.ts)用独立制作的 2336 字节扇区与 RIFF/CDXA 逐字节比较影片载荷，并检查顺序读取每块只访问一次底层文件。
- [大 AVI 浏览器检查](../../tests/browser/legacy-large-avi.spec.ts)保留原有的第 96 帧、声音频率与清理要求。将阶段、页面崩溃与浏览器可见的 Blob 响应大小放在测试端记录，页面失效后仍可附上已取得的记录。各浏览器能报告的请求不同，响应数量不直接等于转换器读文件的次数。

## 历史托管记录

[第 379 批 Tests 463](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046) 对应 `9132a4e1`。取回时共 89 个作业，53 个成功、8 个失败、15 个在执行、13 个排队。已取得并核对 22 份归档的 SHA-256，含[第 404 批](404-native-video-overlay-and-chapter-actions.md)先前取得的 4 份。

- [生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17553423908)与[工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17553846325)成功。独立兼容清单 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17554187623)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17555437001)、[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17553404330) 各 32/32。离线应用 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17553009099) 和 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17554801608) 共 48/48。尚无普通浏览器和游戏库分组结束记录。
- [Node 一致性](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17553814035) 316 个文件均有摘要，3534 项通过、1 项失败、7 项跳过。[加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17555380874)和一致性都在条件配乐的标签时点读到 400，预期 1200。后续处理见[第 388 批](388-streamed-wave-bookmarks-and-cutscene-duration.md)和[第 390 批报告](401-cutscene-audio-tail-and-prepared-playback.md)。
- 集成已收到 222/296 个文件。[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17553928219)、[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17554619651)、[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17553278433)分别通过 482、611、650 项。[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/job/157709104348)以 143 退出，未取得分组报告。另有[独立诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17554551259) 215 项通过。两项菜单诊断[默认](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/job/157709104987)和[仅 Liftoff](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/job/157709105120)均以 1 退出。[默认归档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17555575068)和[仅 Liftoff 归档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17555255326)只取得前段。可读的摘要和 TAP 中，每种模式均为三轮，每轮登记、开始、通过各 26 项，脚本预期 24 项，`observedClean` 为假。两个完整归档均未核对摘要值，未计入 22 份归档。清单修订见[第 380 批](380-popup-chapter-drag-and-menu-coverage.md)。
- [原版 SDK](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17554135812) 的 KAG 245/245、对象 20/21、转场与接口 295/297、转场透明度 102/102、声音 66/83。声音的 17 项报告缺少声音驱动，[Wine 独立作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17552579368) 83/83。无效构造的访问异常在两次影片参数对照中各出现 5 次和 1 次，在菜单中出现 2 次。次数与第 390 批不同。[Web 书签](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17555186796) 508/508，返回对象 40/42，两种脚本形式都在 `menu-construction` 与原版不符。
- [UDF 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17554252860)中，`vat-150` 的 Web、udfinfo 与补齐镜像检查通过，Linux 7.0.0-1020-azure 挂载原始镜像报无法读取超级块。其他六个镜像各自的检查完成。独立光盘作业失败。

[第 390 批 Tests 474](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752) 对应 `cfaa2df2`。取回时有 63 个作业成功、18 个失败、6 个取消、1 个在执行、1 个排队。新增 WebKit [普通第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17553239215) 273 项通过、2 项失败，[普通第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/artifacts/17555022702) 168 项通过、1 项失败。WebKit [普通第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/job/157645441983)、[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/job/157645442175)、[第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/job/157645442159)和[游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752/job/157645442359)均因未获托管机取消。先前的 WebKit 独立清单和 Firefox 离线应用取消记录继续保留。

| 范围 | 已收分组 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2148 | 14 | 6 |
| Firefox 普通 | 8/8 | 2157 | 10 | 1 |
| WebKit 普通 | 3/8 | 705 | 7 | 2 |
| 普通合计 | 15/20 | 5010 | 31 | 9 |
| 游戏库 | 4/5 | 664 | 0 | 0 |
| 离线应用 | 2/3 | 47 | 0 | 0 |

取回时 WebKit 普通第 6 组在执行，第 4 组排队。第 380 至 387 批和第 391 至 404 批仍在等待执行，均未计为通过。
