# 第 231 批　分卷存档、光盘曲目与原版脚本对照

## 从分卷备份继续游戏

暂停游戏，选择“原版游戏存档”。用“导入存档”一次选齐所有卷，或者把它们一起拖入存档卡片。支持按字节分割的 `.zip.001`、`.zipx.001` 系列，以及带盘号的 `.z01` 加 `.zip`、`.zx01` 加 `.zipx` 系列。后两种要选中最后的目录卷。核对文件名与卷数，在包内逐层选择存档目录，再点“导入此目录”。混入其他文件、重复编号或缺卷会报错。要原样保留游戏自己写入的 ZIP，可选择整个存档目录。

[存档读取](../../src/player/native-saves.ts)复用[发行包的分卷读取器](../../src/backends/files/archive-volumes.ts)。字节切片按合并后的偏移读取，带盘号的中央目录和本地文件头则按各自的盘起点换算。只索引一套存档包，保留桌面文件名编码选项。浏览目录时无需将全部分卷连成内存副本。提交前按所选子树检查 10000 个文件、64 MiB 上限、路径冲突和每个成员的 CRC。单个平铺 ZIP 仍可直接导入，整包直接导入限 96 MiB。

[目录选择](../../src/app/native-save-zip.ts)和[拖放](../../src/app/native-save-drop.ts)共用当前暂停会话。恢复游戏会关闭待确认目录并放弃尚未提交的读取。已交给会话的事务仍会报告结果，不能把未提交的分卷写成多个独立存档。

待托管核对的路径包括 [Info-ZIP 将原版 SDK 书签切到两个卷上](../../tests/conformance/archive-volumes.test.ts)、[跨卷压缩内容和目录、坏 CRC 与取消](../../tests/conformance/native-saves.test.ts)、[从文件选择器恢复进度](../../tests/browser/native-saves.spec.ts)和[游戏库内拖入缺卷再重新选择](../../tests/library-browser/native-save-drop.spec.ts)。原版 KAG 模板先保存进度 7，再用进度 99 覆盖同一槽位，确认前检查 99 仍在，确认后比较缩略图、书签和附属文件，刷新再通过游戏读档。

## 光盘音乐

播放范围由当前曲目的 `INDEX 01` 到下一曲目的 `INDEX 01` 决定。当前曲目末段可能有生成的静音，也可能含下一文件里实际录制的 `INDEX 00`。原先两份文件的采样率或声道数不同就会中止打开。

[播放器](../../src/formats/audio/cdda-source.ts)在同一曲目跨不同采样率时使用 44.1 kHz，每秒 75 个 CD 帧。采样率相同的曲目继续使用原采样率。单声道和双声道相接时，单声道同时送到左右声道。三声道以上的文件如需改变声道数仍会拒绝。实际录音的起止点按各自文件的采样率验证，物理文件末尾可以不足一个扇区。

[采样率转换](../../src/formats/audio/cdda-rate.ts)从请求的绝对位置计算相位，保留 CD 帧边界对应的不足一个采样的偏移。使用 Blackman 窗 sinc 滤波，降采样前限制带宽。滤波窗口不越过选定的录音范围。按页读取时只保留下一页需要的末尾样本，每段最多缓存 512 组、256 KiB 系数。原有去加重按合成后的播放时间线处理。

[读取验收](../../tests/conformance/cdda-mixed.test.ts)独立计算正弦采样、检查高频混叠、分段定位和取消。[游戏脚本](../../tests/integration/cdda-disc.test.ts)与[浏览器录音](../../tests/browser/cdda-disc.spec.ts)检查 32 kHz 单声道、一个静音扇区、48 kHz 双声道前奏相接的两秒循环，再打开下一首曲目核对左右声道。浏览器输出仍可能按设备采样率再次转换。

## 第 224 批补收的托管结果

回收时[第 224 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812)仍在运行，第 225 至 230 批等待执行。本次读取第 224 批第一次尝试，提交 `7eb61a4a9e46e09ba742d8d2f22012b2abdcf2bf`。下载的下列归档均与该次运行列出的 SHA-256 相符。浏览器归档还核对了内含的运行编号、提交和分组。[类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/job/154556311498)和[构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/job/154559747038)通过。

| 已取回的浏览器分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [Chromium 普通 1/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17153521330) | 382 | 11 | 0 |
| [Chromium 普通 3/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17151501368) | 395 | 1 | 0 |
| [Chromium 普通 4/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17150199364) | 360 | 22 | 4 |
| [Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17153241183) | 186 | 0 | 0 |
| [Chromium PWA](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17152025118) | 23 | 0 | 0 |
| [Firefox PWA](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17151056827) | 23 | 0 | 0 |
| [WebKit PWA](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17153215053) | 22 | 0 | 0 |

Chromium 游戏库的八项 KAG 外置补丁路线通过。普通第 1 组的四项动态宏、八项 IMA 和 Microsoft ADPCM 按钮验收通过，旋转字形、配乐标签、自动阅读和图层顺序仍有失败。第 3 组的 ZIPX 存档用例未等到导入完成，旧用例漏了确认目录，见[第 226 批](226-packaged-chapters-and-media-seeks.md)。第 4 组失败涉及分片影片、暂停图层恢复、校准清单、条件配乐及窗口几何。还需收取第 2 组以及 Firefox、WebKit 普通和游戏库的结果。

| 原版和独立对照 | 已取得的证据 |
| --- | --- |
| [Windows 原版](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17149980659) | 图层与转场 178/178 匹配。鼠标捕获的 24 条事件匹配。声音 55/72 匹配，两项音频服务已启动，DirectSound 设备数为零，17 项报告无声音驱动 |
| [Wine 原版声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17148637492) | 72/72 匹配，暂停定位后恢复，观察到 `middle` 和位置 480 |
| [多声道参考](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17149437834) | 12/12 匹配。第 223 批的安装超时记录保留 |
| [原版启动配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17148702355)与[存档迁移](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17149213768) | 配置 5/5，应用批次未执行独立脚本模式对照。存档迁移 4/4 |
| [过场转换](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17149323452) | 25/26，VC-1 末帧显示时间为 4 秒，参考为 3.98 秒。分片轨道继承另有 4/4 通过 |
| [UDF 参考](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17150782664) | 2.01 通过，1.50 的 Linux 只读挂载无法读取超级块 |

[游戏加载作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/job/154564591521)达到 10 分钟时限。[八份有汇总的 TAP](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17151222581)共 205 项通过、3 项失败、1 项取消。三项失败是条件配乐定位和两种 UDF 重开，取消的是 ZIP 内的 Nero ETNF。另一个更新包与条件配乐步骤只留下 9 项通过和未结束的 TAP。未计入其余步骤的结果。

[Node 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/job/154564591316)到 20 分钟上限后取消。[逐项执行事件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17150284207)中 512 个测试文件出队，510 个有文件结束记录。缺少结束记录的两个文件分别停在 ZIP 中的分卷 XP3 重开和 ZIP 更新包中 XP3 成员重开。另一组独立的四项分卷翻译和注册表验收通过。共有 39 条失败用例记录，未重复计算文件汇总。此处没有全套通过数。第 226 批已调整解压队列，本批另给更新包重开用例独立的 30 秒上限。

[直接运行时作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/job/154564591487)在安装浏览器时达到 15 分钟上限，六项运行时检查均未执行。现拆开安装系统依赖和浏览器，各保留日志。[运行时探测](../../tests/probes/vm-runtime-browser.ts)逐项记录浏览器启动、执行和退出失败，并核对六项完整性。即使其余步骤能执行，安装失败也会使作业失败。

## 原版观测与本批修订

[原版与 Web 报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17148634423)中，Windows KAG 157/159 匹配。Web 只取得源码的 158/160，含原版书签导入。两端仍在 `eof-finalize` 与 `live-condition` 上有差异，原版书签另在 Chromium 通过 4/4。普通字典的第一项出现找不到 `clear` 的错误，原版四项均未取得有效观察，Web 的字典及字节码对照也没有记录。

- [TJS 字典](../../third_party/tjs2/tjsDictionary.cpp)把 `clear` 注册为静态方法。[释放观察](../../tests/probes/tag-release.ts)和[寄存器回收验收](../../tests/conformance/variant-stack.test.ts)改用 `Dictionary.clear incontextof box` 指定接收者。[原版与 Web 对照](../../tests/probes/kag-sdk.ts)分开记录各项错误，继续后续模式。缺项、异常和清理失败仍会令比较失败。
- [鼠标事件验收](../../tests/conformance/mouse-event-order.test.ts)的通用窗口回调记录坐标和修饰键。两种脚本模式的隐藏、禁用和交换面板共六项预期漏写了抬起时的 `0`。按原版事件记录补齐，保留图层归属、悬停、光标和事件顺序检查。
- 原版十进制实数的六份存档均与原有参考一致。Web 两种脚本模式共 18 组，仅 6 组匹配，分别为两种原版存档的读回和常量池对照。字面量、字符串转换及其重新存档在接近双精度上限时仍有差异。例如 `1.7976931348623159e308` 在原版得到最大有限值，Web 得到正无穷。本批不改舍入算法。[新增 396 个输入](../../tests/helpers/decimal-scale.ts)用整数构造有限值上界及相邻舍入中点，另改变指数、符号、小数点和尾零。[独立报告](../../tests/probes/decimal-sdk.ts)核对原版与 Web 源码、字节码各次保存的位模式。

第 231 批所有新增行为和修订均待 GitHub 托管验证。
