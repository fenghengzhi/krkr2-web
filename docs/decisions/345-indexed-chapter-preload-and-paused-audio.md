# 第 345 批　动态预加载章节图片与暂停配乐

本批改动等待 GitHub 托管机验证。取回时[第 344 批 Tests 428](https://github.com/fenghengzhi/krkr2-web/actions/runs/50852502496)对应 `0eef74f5`，仍在排队。以下结果属于此前的提交。

## 动态读取图片名

[原版 System.touchImages](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/SystemIntf.cpp#L196-L226)按数字下标逐项读属性，遇到 `void` 或查找失败就停止。属性读取期间可以运行游戏脚本，脚本会改变后续下标。名字收集完毕后才能决定本次读入多少图片。[原版图像缓存](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/GraphicsLoaderIntf.cpp#L2587-L2690)按每次加载成功的主位图计费，包括命中的重复图片。达到上限时，下一张不再加载。

[第 332 批 Node 第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17460376325)中，取第一项的脚本向数组追加了一张图片，实际有 2 个缓存条目，旧断言要求 1 个。[第 332 批的下标读取](332-indexed-preload-and-parallel-color.md)已经符合上述循环。此次保留该行为，更新[集成检查](../../tests/integration/image-cache.test.ts)，同时检查追加项的实际像素和命中数。长度 4097 的数组在第一项为 `void` 时应立即结束。Web 对实际读取的名称保留 4096 个上限，即使加载预算只够一张图片，出现第 4097 个名称时也要在加载前拒绝。

### 缓存与暂停

- [处理后图像缓存](../../src/engine/storage/processed-image-cache.ts)为预加载返回主位图的字节数。之前每次成功都为调用方额外复制整个像素平面和元数据，随后仅用其宽高计算费用。两条路径仍共用一次解码、相同的缓存键和淘汰顺序。图层和其他需要像素的调用方各自获得独立副本。此改动省去预加载的输出副本，首次解码、遮罩、缓存本身和画面显示仍需要内存。
- [图像加载器](../../src/engine/storage/images.ts)在暂停期间遇到最后一张图读取失败时，等待恢复后再格式化错误和发送完成日志。日志处理函数可以立即执行脚本，因此直接停止时不再通知它。[缓存检查](../../tests/conformance/processed-image-cache.test.ts)和[加载检查](../../tests/conformance/processed-image-loading.test.ts)覆盖共享解码、独立元数据、失败重试、暂停与停止。
- [选车场景](../../tests/helpers/preloaded-chapter.ts)将昼夜两幅图和返回下一班车图片名的脚本装入压缩 XP3。访问数组第一项时执行包内脚本，追加夜间画面，再追加昼间画面。完成回调显示昼间画面。点击后先检查改写的像素不会污染缓存，再切换到夜间画面，保存文件名、像素和超过 53 位精度的整数。[两种脚本运行时](../../tests/integration/system-graphics.test.ts)检查命中次数、存档字节和重开，[浏览器](../../tests/browser/system-graphics.spec.ts)用实际点击和整幅 192 × 96 像素比较检查选择与刷新后的读档。

## 修正 Windows 对照的日志来源

[第 332 批 Windows 原版制品](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17459940171)中，`transition/comparison.json` 记录到全部 234 项，229 项匹配。`system-touch-index` 和 `system-touch-void` 都在成功调用后因 2.32r2 缺少 `Debug.getLastLog` 而失败。`transition/game/krkr.console.log` 分别留下了以下两条消息。

```text
(info) Touching route-panel.bmp ... aborted [limit bytes exceeded] (elapsed 0ms)
(info) Touching route-panel.bmp (elapsed 0ms)
```

另外三项差异是两条影片参数记录和 `debug-native-class`。Windows 发生过 DirectSound 初始化失败，声音对照另行记录。

[共享脚本](../../tests/helpers/system-graphics.ts)现在为每次预加载写一对边界标记。[原版对照](../../tests/probes/transition-sdk.ts)和 Web 集成用例从各自的 UTF-16 控制台文件读取区间，保留区间内全部消息。要求标记唯一且顺序正确，核对处理的文件名和提前结束原因，单独记录变化的毫秒数。新增数组增长、缩短、重复命中预留字节和缓存禁用四项。Web 额外核对在线日志与文件内容。

## 切换音乐分支后暂停

[第 332 批 Node 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17459279896)中两种脚本都完成了原分支和新分支的双声道比对。暂停后的 20 毫秒里各输出 20 个零样本，旧断言要求零个样本。[混音器](../../src/engine/media/mixer.ts)在有二级解码任务时仍使用设备时钟，每 125 毫秒可推进一次解码。加载数据和触发可听位置的标签由不同的时点控制。

[更新的用例](../../tests/integration/wave-flags-reset.test.ts)在播放及暂停期间各发送一次整体重置，确认每次只有一条 `resetFlags` 指令。在 1000 Hz 的受控设备时钟上，分别核对命令回复时的 20 帧和累计 140 帧全为静音，播放位置和标签序列保持不变。恢复后左右声道各核对 20 个样本，并检查下一次 `next` 标签。此处调整了验证，没有改动混音器。

[原版 Wine 软件声卡](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17458567633)的主比较文件共 77/77，包含停止和暂停两项重置观察。[Windows 原版](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17459940171)停止项匹配，暂停项在初始化 DirectSound 时报 `88780078`。以上原版用例观察脚本状态、标志和其他缓冲区，不覆盖 Web 的逐帧声音检查。

## 历史验证记录

### 第 332 批

[Tests 416](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273) 对应 `47df7083`。取回时 88 个作业中 44 个成功、5 个失败、39 个未得结论。[应用构建成功](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/job/156947742963)，[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17459865714)仍报告 `flac-disc.test.ts` 的 `tagged` 重复声明，修正在[第 336 批](336-font-measurement-and-native-rectangles.md)，等待托管结果。

三份 Node 集成附件的构建、运行号和提交匹配，每组 71 个计划文件均有执行记录。第 4 组的附件已可读取，作业快照仍为运行中。

| 组 | 通过 | 失败 | 失败场景 |
| --- | ---: | ---: | --- |
| [第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17459279896) | 604 | 2 | 暂停后重置 Wave 标志 |
| [第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17460376325) | 444 | 7 | 事件 4、文件拖入 2、图片清单 1 |
| [第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17458914519) | 552 | 45 | 窗口生命周期 36、KAG 4、Vorbis 4、旧字体内核 1 |

第 4 组原有的 Asyncify 源码及字节码预加载、点击绘图和重开共 4 项通过。这些结果不包含本批的新场景。后续仍要取回第 1 组及其他套件。

### 第 331 批

[Tests 415](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933) 对应 `6f2ec897`，最终失败。90 个作业中 63 个成功、25 个失败、2 个取消。新取回的 [WebKit 普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/artifacts/17459765480)通过 235/235。普通[第 5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/job/156803046581)、[第 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933/job/156803046536)组没有获分配托管机。按与 Chromium、Firefox 一致的文件、行号和完整标题清单，WebKit 缺 487 项结论。游戏库唯一失败为[旧版 KAG 存档转移](341-compiler-pools-and-movie-events.md)启动时的常量引用异常。

| 套件 | 已收组数 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| 普通浏览器 | 18/20 | 5331 | 49 | 10 |
| 游戏库 | 5/5 | 758 | 1 | 0 |
| 离线应用 | 3/3 | 68 | 0 | 0 |

### 第 281 批

[Tests 365](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609) 对应 `97aaa753`。取回时 82 个作业中 43 个成功、30 个失败、5 个取消、3 个跳过，[汇总作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/job/156953258825)排队中。[WebKit 普通第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50305488609/artifacts/17460108096)通过 207/217，10 项失败涉及影片宿主时钟 5 项、视频流选择 4 项及叠加、混音和循环 1 项。合并[前次记录](344-streaming-xp3-indexes.md)后，WebKit 缺普通用例 468 项和游戏库用例 122 项。

| 套件 | 已收组数 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| 普通浏览器 | 18/20 | 4749 | 147 | 6 |
| 游戏库 | 4/5 | 570 | 16 | 0 |
| 离线应用 | 3/3 | 68 | 0 | 0 |

两份新增 WebKit 日志都核对了下载摘要、提交、作业与构建来源，计划中的每个标识都有对应开始和结束记录，均无重试。按浏览器、套件、文件和完整标题比对 163 项失败，[第 297 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)有 157 项通过、6 项失败，第 331 批有 144 项通过、6 项失败、13 项没有对应结论。重复失败的 6 项为 Firefox 背景音量 4 项、影片时钟校准 1 项和 WebKit 字形装饰 1 项。各批的失败、取消、跳过和缺项按原状态保留。
