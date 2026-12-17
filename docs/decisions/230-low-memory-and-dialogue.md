# 第 230 批　低内存启动、对话文字与游戏库重开

## 第 223 批的浏览器结果

[第 223 批运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338)已结束，结论为失败。以下数据限于提交 `023b48889747904ad93abbe4a93446ec78c69a5f` 第一次尝试的普通浏览器、游戏库和 PWA 套件。按分组日志预告的测试数减去有结果的项目统计缺项。不同浏览器和后端分别计数。个别测试有结果的作业仍可能以超时取消结束。

| 套件 | 通过 | 失败 | 跳过 | 未报告 |
| --- | ---: | ---: | ---: | ---: |
| Chromium 普通 | 1516 | 42 | 4 | 0 |
| Firefox 普通 | 1379 | 104 | 1 | 78 |
| WebKit 普通 | 1359 | 128 | 1 | 74 |
| Chromium 游戏库 | 182 | 0 | 0 | 0 |
| Firefox 游戏库 | 174 | 1 | 0 | 7 |
| WebKit 游戏库 | 134 | 0 | 0 | 48 |
| [Chromium PWA](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/artifacts/17140522253) | 23 | 0 | 0 | 0 |
| [Firefox PWA](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/artifacts/17141005807) | 23 | 0 | 0 | 0 |
| [WebKit PWA](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/artifacts/17139472920) | 22 | 0 | 0 | 0 |
| 合计 | 4812 | 275 | 6 | 207 |

本次补收三份 PWA 归档和 [WebKit 普通第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/artifacts/17147079569)。PWA 逐份核对构建信息与日志。WebKit 的完整归档下载中断，按 ZIP 目录读取并校验了作业与构建标识、用例日志和部分错误现场。其余分组的依据见[第 226 批](226-packaged-chapters-and-media-seeks.md)、[第 227 批](227-returned-registers-and-cutscene-audio.md)、[第 228 批](228-boot-disc-patches-and-paused-video.md)和[第 229 批](229-movie-loops-and-label-delivery.md)。

[WebKit 普通第 1 组作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/job/154484445659)到 75 分钟上限后取消。预告 393 项，368 项通过、16 项失败、1 项跳过、8 项未报告。跳过的是旧式文件系统拖放接口。失败分布如下。

| 项数 | 场景 | 历史记录 |
| ---: | --- | --- |
| 3 | 游戏库客户端停止与恢复 | 临时上下文无法打开站点私有文件系统，未完成导入 |
| 1 | 旋转系统字形 | 24 像素、45 度、带装饰、不带阴影的图像比对失败 |
| 4 | KAG 配乐标签 | 第三次读取未得到预期结果 |
| 2 | 教程自动阅读 | 没有观察到预期的首句 |
| 2 | 教程首条路线与书签 | Asyncify 和 JSPI 都达到 180 秒时限 |
| 4 | KAG 历史面板与菜单层级 | 观察到的 `transCount` 为 `void`，原预期为 0 |

教程首条路线的 Asyncify 记录中，第 180 次读到 `*about_kirikiri4`，第 181 次找到 `*to_syokai_start` 链接，第 183 次已在该标签等待转场 `wt`。第 184 次请求没有返回。尚未证实最后的菜单和退出，现有记录也无法确定耗时来自字形、转场还是控制台。另两条独立路线分别完成长历史翻页、文字效果与竖排演示，两个后端均通过。

[多声道参考作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/job/154476318620)在安装 FFmpeg 时取消，没有执行声音对照。[原版启动配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/job/154476319229)及 KAG 发布兼容的 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/job/154484445032)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/job/154484444919)、[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/job/154484444928)作业显示成功，但本次未取回这四份明细，未追加用例数。回收时第 224 至 229 批仍在排队或等待执行。

## 低内存配置

按原版 [SysInitImpl](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/win32/SysInitImpl.cpp#L843-L869)，`-memusage=low` 选择最低内存档。游戏可在程序旁的 `.cf` 或数据目录的 `.cfu` 写入 `memusage=low`。[会话](../../src/engine/session.ts)合并启动选项后，在创建脚本引擎前确定内存档。只接受小写 `low`，采用原版字符串的首个空字符截止规则。脚本运行后调用 `System.setArgument` 仍会更新参数文字，档位在下次启动时重新确定。

- [原生桥接](../../native/tjs2/bridge.cpp)在构造 TJS 虚拟机前把对象哈希位数上限设为零。字典的枚举顺序会受影响。常规启动仍用原入口。请求低内存但缺少相应 WASM 能力时明确报告版本不兼容。
- 按[图像缓存选择](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/win32/SysInitImpl.cpp#L1136-L1178)，低内存下省略 `gclim`、填写 `auto` 或数值转换后等于 -1 时，自动上限为零。显式的 MiB 数仍生效。脚本请求 `gcsAuto` 与关闭缓存的读数都可能是零，前者仍可复用上一次实际解码的图像。Web 常规自动档仍为 64 MiB，不测量设备物理内存。
- [归档读取](../../src/formats/binary/deflate-ranges.ts)释放项目发现时留下的小型 XP3 解压段，后续对每个小段读到结尾再返回所需区间。外层发行包和游戏内的读取器一起切换。保留 ZIP 校验和大段流式读取窗口。参见[原版 XP3 段缓存](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/XP3Archive.cpp#L717-L795)。
- [图层合成](../../src/engine/scene/composer.ts)只为明确请求缓存的图层和进行中的转场跨帧保留合成结果。关闭缓存时释放无用副本。显示不透明图层时只在输出副本上补齐透明度，脚本可继续读取原图遮罩。参见[原版图层缓存释放](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L3480-L3498)。

## 对话文字与存储

[原版字形容量](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/LayerBitmapImpl.cpp#L47-L49)为常规 1300 项、低内存 100 项。[字形缓存](../../src/engine/graphics/glyph-cache.ts)按最近使用顺序淘汰。原字形和经过模糊的阴影分别计数。Web 端为缓存的遮罩数据及字符串键另设 8 MiB 上限。此限制不包括字体文件、预渲染字库、临时绘制结果和游戏其余内存。

[字体服务](../../src/engine/graphics/fonts.ts)按逻辑字体、实际字体、方向与样式、字符和抗锯齿及阴影设置区分字形。绘制时重新着色、定位。切换字体目录、替换映射、后端字体更新和[最小化级别的内存整理](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/LayerBitmapImpl.cpp#L872-L921)会使旧缓存失效。已开始的绘制可以完成，不能在整理后把旧结果放回缓存。没有声明字形版本的自定义后端仍逐次绘制。

[游戏库](../../src/player/library/service.ts)允许浏览器缺少容量估算或持久化状态接口，也处理同步拒绝。实际文件写入、刷新、索引提交和失败清理仍按原流程执行。若站点私有文件系统本身不可用，界面提示允许站点存储或直接打开游戏文件，保留浏览器原因。

## 第 230 批待验收

1. 核对 [Windows 原版](../../tests/probes/player-config-sdk.ts)的两组低内存配置和 [Web 源码与字节码](../../tests/integration/low-memory.test.ts)中的字典枚举、修改启动参数和图像缓存上限。查看 `game-low-memory-and-dialogue.tap` 的旧 WASM 拒绝、XP3 重新解压与损坏段、图层、字形复用和整理后释放。
2. [浏览器图像菜单](../../tests/browser/graphic-cache-game.spec.ts)检查预加载、重复点击、换图、关闭以及实际像素。[游戏库原版 KAG 路线](../../tests/library-browser/combined-launcher.spec.ts)保留普通档，增加低内存档。每次启动读取所选程序的配置，点击分支、保存、改变进度，刷新页面后从游戏库重开，比较存档字节并点击读档。只有辅助观察脚本使用字节码版本。
3. [客户端停止验收](../../tests/browser/client-stop.spec.ts)中的游戏库用例改用独立、用完清理的持久浏览器配置。保留临时上下文中的权限拒绝验收，另查[无法估算容量时的真实导入和移除](../../tests/library-browser/library.spec.ts)。
4. [教程首条路线](../../tests/browser/kag-intro.spec.ts)在点击控制台按钮前订阅带编号的实际回复，记录回复耗时和总耗时。保留可见性检查、首次 30 秒、后续 5 秒和整条路线 180 秒的时限。[多声道参考](../../.github/workflows/test.yml)先检查 FFmpeg 和 ffprobe，仅在缺失时安装，单独保留准备日志。需要取得实际对照结果才能判定通过。
