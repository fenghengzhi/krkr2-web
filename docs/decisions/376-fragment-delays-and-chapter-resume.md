# 第 376 批 分片过场的延迟开场与剧情读档

本批实现与检查待 GitHub 托管验证。已收结果来自第 341 至 343、374 和 375 批。

## 音乐先响，画面稍后出现

[第 374 批格式测试](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17504035435)中，`fragment-open-edit.mp4` 在选择音轨时抛出 `MP4 random access entry references an invalid fragment`。另两项给普通分片文件手动加上 AAC 编辑，读到 6146 个电影刻度，旧用例预期 6000。两类文件的初始音轨时间不同。

- [FFmpeg 6.1.1 的分片索引和解码时间](https://github.com/FFmpeg/FFmpeg/blob/n6.1.1/libavformat/movenc.c#L5016-L5081)使用不同的起点。`tfdt` 以第一帧解码时刻为零，`tfra` 可以记录原始显示时间，负值记为零。它还会把[三个序号都写成 1](https://github.com/FFmpeg/FFmpeg/blob/n6.1.1/libavformat/movenc.c#L5325-L5349)。共用一个分片的第二条音轨可能不是其中第一条轨道。
- [选轨](../../src/formats/video/mp4-audio.ts)仅在三个序号都是 1、实际位置的轨道不符且分片中恰有一个匹配轨道时尝试恢复。仍须核对第一组的首个样本。每张索引表中所有需要恢复的条目必须符合相同的时间基准。在画面延后时，先从索引反推精确的轨道起点，向下取整到电影时基核对等待时间。之后必须保持同一个偏移。被丢弃的轨道也要检查。改写序号时保留时间、媒体地址和内容。
- [FFmpeg 的编辑表写入](https://github.com/FFmpeg/FFmpeg/blob/n6.1.1/libavformat/movenc.c#L3537-L3632)允许一段空白后跟覆盖后续分片的播放项。[编辑表解析](../../src/formats/video/mp4-source.ts)和 [MP4Box 读取的字段](https://github.com/gpac/mp4box.js/blob/v2.4.1/src/boxes/elst.ts#L10-L23)共同支持两种字段宽度。只对单位速率、非负媒体起点、零时长尾项推导后续内容。可选的前一项必须是正时长的空白。多段真实剪辑、非法起点、停帧与变速不做这种推导。
- [时间轴](../../src/formats/video/mp4.ts)先按轨道刻度裁去预解码部分，再加上按电影刻度计的等待时间。按此处理画面、分片同步点和结束位置。`mdhd` 使用原始媒体时长，`tkhd` 计入等待时间并向上取整到电影刻度，`mvhd` 取保留轨道的最晚结束时间。已有的非零时长保持原值。
- 旧的手工 AAC 场景使用 `empty_moov`。它在编码媒体中已经包含给重排画面留出的偏移。现在按同一文件的独立 ffprobe 记录核对轨道终点，减去 1024 个预留样本再换算头部时长。真实 `delay_moov` 样本继续单独要求六秒。

[生成脚本](../../scripts/generate-video-track-fixtures.mjs)在托管机制作第三种片头。第一条配音立即开始，视频和第二条配音偏移 500 毫秒。预期第二条音轨的第一个 AAC 包位于 22976/48000 秒，电影时基下的等待为 478 毫秒。

1. [格式测试](../../tests/conformance/video-fragment-duration.test.ts)比较 72 幅画面的时间、12 个同步点、保留的编辑表、完整内存与仅读元数据的 Blob 选轨，以及按样本切开的 32 位和 64 位编辑。另查提前结束、等待为零、变速和缺失媒体起点。
2. [音轨测试](../../tests/conformance/video-audio-track.test.ts)按原始包检查每个媒体地址，分别用 FFmpeg 解码选轨前后的图像和声音并逐字节比较。篡改一个音轨刻度，即使电影时基下的毫秒数不变也应拒绝。
3. [浏览器游戏](../../tests/browser/video-fragment-duration.spec.ts)从 XP3 打开影片，检查两块画面、实际播放的 440 和 880 Hz、暂停与播放时切换配音、片尾帧号和书签。延迟开场的用例在 6350 毫秒保存，重开游戏后核对第 76 帧、第二条配音和整幅蓝色画面。

## 重开游戏时要恢复的内容

[第 374 批加载与播放日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17503428507)的多份 TAP 共 3683 条测试记录，3632 条通过、51 条失败。这里包含在不同套件、执行后端或脚本输入方式下重复运行的场景。

| 失败记录 | 取回时的现象与本批处理 |
| ---: | --- |
| 24 | [检票](../../tests/helpers/layer-input-route.ts)、[车站](../../tests/helpers/window-ticket.ts)、[明信片](../../tests/helpers/transition-postcards.ts)读档后读到 `TICKET`、`PLATFORM` 和 `QUAY`，调用深度仍为 1。[原版 Restore](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L851-L871)重新载入场景并回到保存的标签。游戏脚本现先核对这个场景，再执行 `@return`。原有分支与深度 0 的要求保留。 |
| 10 | [分卷 XP3](../../tests/integration/xp3-index.test.ts)的游戏调用不存在的字典实例方法。[预加载选章](../../tests/helpers/preloaded-chapter.ts)和[跨文件音乐书签](../../tests/helpers/flac-speakers.ts)在同一写法后没有保存通知。这三处和片尾存档都改用 `Dictionary.saveStruct incontextof` 绑定数据字典。 |
| 8 | [窗口测试](../../tests/integration/window-receiver.test.ts)在 `close()` 后的析构回调读到空标题和零尺寸。现在对照直接失效和程序关闭两条路径。另在[原版共用脚本](../../tests/helpers/window-lifetime-script.ts)增加登记对象的析构观察，单独验证这两个时点的标题与尺寸。 |
| 4 | [岛屿地图](../../tests/integration/image-recovery.test.ts)在第一次画标题时缺少字体后端。为无头会话接入已有的 FreeType WASM 和测试字体，并要求发生字形栅格化。浏览器继续用原来的显示路径。 |
| 3 | 上述分片索引和两种宽度的手工 AAC 编辑。 |
| 1 | [条件配乐](../../tests/conformance/wave-conditional-unit.test.ts)输出 2000 帧时，已选的 400 至 1200 跳转使下一帧位于 1200。保留原有双声道逐样本要求，增加预览、暂停时双声道静音、恢复后首个样本与标签时点的检查。 |
| 1 | [旧版字体后备路径](../../tests/integration/font-result-use.test.ts)遇到语法错误。用括号限定新建矩形的表达式后再读宽度，仍须逐个核对四种版本。 |

[输入位置用例](../../tests/integration/layer-set-pos.test.ts)另有一次在移动回调结束后收到离开事件。现在控制独立的窗口定时器，核对调整尺寸时没有重入，1000 毫秒时保持原样，1050 毫秒时才报告最终矩形的离开。[隐藏菜单](../../tests/integration/menu-modal.test.ts)脚本返回六项，其中一项是命令号。现逐一检查其余五个结果。

[运行时浏览器记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17503552674)的六个组合均进入了影片窗口断开场景，在捕获重新打开影片的错误之后，未通过旧的内部函数名检查。失败前已清空日志数组，旧制品无法证明当时的具体文件名。[虚拟机的绑定调用栈](../../third_party/tjs2/tjsInterCodeExec.cpp#L738-L770)会把诊断定位到游戏调用点。现在由[带文件名的游戏函数](../../tests/helpers/video-disconnect.ts)触发错误，检查解释或编译后的文件、行号、一次异常、指令地址和 `open` 调用。检查完才移走日志。仍要求断开时保留影片对象、关闭资源、没有多余回调，并在停止时核对所有资源。

## 已取得的托管证据

[第 375 批 Tests 459](https://github.com/fenghengzhi/krkr2-web/actions/runs/50955398310) 对应 `39debbc9`。取回时仍待调度，首次尝试尚无作业。第 375 批的全屏、弹窗和选章没有运行结论。

[第 374 批 Tests 458](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727) 对应 `548db087`。此次快照列出 89 个作业，49 个成功、12 个失败、19 个执行中、9 个排队。已取得[生产构建成功](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/job/157293036811)及[构建记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17502178013)。独立类型检查的四个配置也均通过。读取的 ZIP 制品均比对 GitHub 发布的 SHA-256。未使用下载不完整的文件判定结果。

| 第 374 批 | 收到的记录 |
| --- | --- |
| 独立兼容清单 | [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17503935623)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17503632256)、[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17502694619) 各 32/32，提交与运行相符，无缺报。 |
| 离线应用 | [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17502433579)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17503582084)各 24/24。两份构建和事件记录的提交、运行和尝试均一致，计划和结束逐项对应。WebKit 未取得结果。普通浏览器和游戏库也未取得分组结果。 |
| [Node 格式](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17504035435) | 文件覆盖完整，3506 项通过、4 项失败、7 项跳过。失败见分片影片与条件配乐。另有[独立诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17502193668) 215 条通过。 |
| Node 集成 | [第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17502919134) 474 项通过、8 项失败。[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17503512495) 607 项通过、1 项失败。[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17501504892) 645 项通过、5 项失败。三份文件覆盖完整。[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/job/157296880889)执行步骤以 143 退出，未上传报告，74 个计划文件待核对。 |
| [Windows 原版](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17502123978) | KAG 245/245，包括 `return-frame-containers` 和五项游戏字段。返回对象 19/20，透明转场 102/102，转场及脚本接口 293/295。`movie-action-globals` 和 `movie-collapsed-rectangle` 匹配。菜单与两项影片构造在部分错误参数上出现 `EAccessViolation`。同一影片参数在两轮的差异位置有变化。 |
| [原版与 Web 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17502028687) | KAG 508/508，返回对象 38/40。关闭确认及禁用事件的源码与字节码均匹配，两个 `menu-construction` 仍不符。[Chromium ERI 像素](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17502308323) 4/4。 |
| 游戏文件 | [原版读取 Web 存档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17503675459)四行齐全，记录到 `done`。[原版读取挂载游戏光盘](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17503795331)完成并清理。[UDF](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17503387759)七种比较中有六种完成，`vat-150` 在 Linux 未挂载成功，保留原失败。该镜像的 udfinfo、Web 与补齐长度读取均完成。 |
| 声音 | Windows 66/83，另 17 项无声音设备。[Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50951188727/artifacts/17501449127) 83/83，退出码 0。另七组缓冲的队列、暂停和路线观察均匹配。 |

### 较早的运行

[第 341 批 Tests 425](https://github.com/fenghengzhi/krkr2-web/actions/runs/50840069576) 和[第 342 批 Tests 426](https://github.com/fenghengzhi/krkr2-web/actions/runs/50844469921) 均已结束并失败，分别有 32 个作业成功、4 个失败、18 个跳过。类型、构建、Windows 多组对照和汇总均失败，应用浏览器套件未执行。第 341 批[构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50840069576/artifacts/17502682619)出现两处 `clock-seek.ts` TS2339 和两处 `transitions.ts` TS2355，[Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50840069576/artifacts/17501777972) 77/77。其余观察见[第 375 批记录](375-fullscreen-queries-and-modal-resize.md)。

- 第 342 批 `d90c6b81` 的[类型](https://github.com/fenghengzhi/krkr2-web/actions/runs/50844469921/artifacts/17502476541)和[构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50844469921/artifacts/17502429985)只余两处转场 TS2355。[Windows](https://github.com/fenghengzhi/krkr2-web/actions/runs/50844469921/artifacts/17501908652) 的 KAG 204/205，返回对象 12/13，转场及脚本接口 251/256，透明转场 102/102，声音 60/77。
- [第 343 批 Tests 427](https://github.com/fenghengzhi/krkr2-web/actions/runs/50848252960) 对应 `3e27caea`，取回时 27 个作业成功、2 个失败、5 个排队。[类型](https://github.com/fenghengzhi/krkr2-web/actions/runs/50848252960/artifacts/17501239879)有两处转场 TS2355。[Windows](https://github.com/fenghengzhi/krkr2-web/actions/runs/50848252960/artifacts/17502749773) 的 KAG 204/205，返回对象 15/16，转场及脚本接口 252/256，透明转场 102/102，声音 60/77。生产构建待收。

两批均有 `return-frame-containers`、`menu-construction`、`movie-action-globals`、`video-arguments-changed`、`system-touch-index`、`system-touch-void` 差异。第 342 批另有 `video-arguments-first`。两批 Windows 声音各 17 项无设备。
