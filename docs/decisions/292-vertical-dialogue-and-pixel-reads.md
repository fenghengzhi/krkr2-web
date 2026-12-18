# 第 292 批　纵排对白与图层像素读取

本批应用改动待 GitHub 托管验证。保留[第 291 批](291-conditional-music-bookmarks.md)已经取回的结果，下文只增加本次收到的证据。

## 纵排对白

[系统字体绘制](../../src/backends/text/browser/graphics.ts)原先把下划线和删除线与字形一起旋转。日文纵排中的汉字需要保持直立，拉丁字母一般需要侧转。原实现会在直立字底下产生一道横线，再在侧转字旁画竖线。现在按排版方向画线。将直立字额外旋转的 90 度从线的位置和方向中扣除，再把矩形纳入整幅图的旋转和阴影边界。线段长度采用当前字的实际绘制步长，基线采用同一字体的上行高度。`getGlyphDrawRect` 沿用零角度查询，使用相同的纵排装饰尺寸。保留横排的 Canvas 宽度、游戏文件的 FreeType 画线规则及预渲染字形。

[游戏字体替换](../../src/formats/font/vertical-substitutions.ts)继续优先使用 `vrt2`，其次为 `vert`。原先除方向标志外，任何非零查找标志均会使纵排失效。按 [OpenType 的 LookupFlag 定义](https://learn.microsoft.com/en-us/typography/opentype/spec/chapter2#lookup-table)，匹配时对其他字形的筛选不改变当前输入字形。KRKR 逐个 UTF-16 单元取字。读取单字规则时计入可选的 `markFilteringSet` 字段，拒绝保留位和重叠的偏移。在这条单字路径不会用 GDEF 筛选前后字。

支持 [GSUB 第 8 类反向链式单字替换](https://learn.microsoft.com/en-us/typography/opentype/spec/gsub)及其扩展封装。检查输入覆盖表、替换数以及前后文的覆盖表。需要邻字的规则在单字请求中无法匹配，继续查找后面的子表。没有拼接来自游戏不同绘制调用的字符。其他上下文类型、变体字体的条件特性和完整段落排版仍在此范围之外。

- [独立样本](../../tests/helpers/vertical-lookups.ts)使用仓库自有 `vert.ttf` 的轮廓和字符映射，替换布局表并重算校验和。[读取测试](../../tests/conformance/vertical-font.test.ts)检查五份字体、偏移边界及释放原始字节后的替换。[FreeType 测试](../../tests/integration/vertical-font.test.ts)对比普通单字替换、需要邻字的规则和未替换的字形，检查轮廓、角度、装饰及抗锯齿。报告在 `game-vertical-font.tap`。
- 托管作业在 `vertical-lookups/` 留存五份字体、[Web 输出](../../tests/probes/vertical-lookups.ts)和[原生 HarfBuzz 结果](../../tests/probes/vertical-lookups.py)。使用与历史样本相同的 [uharfbuzz 0.56.1](https://pypi.org/project/uharfbuzz/0.56.1/)，固定 Ubuntu x64 安装包摘要。显式请求 `vert`，按水平方向排版以隔离 Unicode 纵排标点回退。检查 40 个单字。另有 6 个只在 HarfBuzz 执行的多字对照，让 `漢A` 与 `A漢` 中的 A 分别命中前文和后文规则。
- [Worker 绘制](../../tests/browser/font-backend.spec.ts)按四个直角方向、四个字符、三组线型和有无阴影，比对 96 幅完整 RGBA。独立参考按排版轴直接放置矩形。[游戏窗口](../../tests/browser/vertical-decoration.spec.ts)在 Asyncify、JSPI 的源码和字节码中实际点击换页，比较两份字体的纵排文字、全角空格和混排的连续线段。清理缓存后重画第一页，再载入游戏保存的 PNG，分别与之前的整幅画面比较。查看 `vertical-dialogue`、六张截图与失败时的原始画面。

## 第 284 批 WebKit 的两个字体现场

[第 2 组详细报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17247734190)中，字宽测试首次测量 9 次，热缓存追加测量 0 次。文件字体宽度 10，添加外部字体后宽度 13，预期 18。此记录早于[第 288 批对字体集和绘图上下文的修订](288-cutscene-clocks-and-font-changes.md)。

另一个失败发生在字号 24、45 度、下划线、无阴影。两张完整参考图仅在 (295,258) 和 (290,263) 的透明度不同，分别为 1 与 2、2 与 1。游戏对应像素为 2 和 1，与同原点的完整参考相同。旧检查会另画两张省略文字的画布。第一个位置上单独画线均得到 1，单独画文字均得到 0。检查于此终止，尚未执行完整画面的最终断言。`font-backend-result` 成员 SHA-256 为 `72328fc197d748ad70c8db72c4ca43d43b48f572ecc06291321ff1a666b6129a`。

本批保留单独画线和单独画字的观察，改用红字、蓝线在两个原点各按原顺序重绘，以颜色区分来源。斜线平移差异只允许出现在没有文字墨迹、两个彩色参考都只含蓝色、且各自透明度完全可复现的位置。普通白字白线的同原点参考仍逐字节核对整幅 RGBA，继续检查居中参考是否有像素落在返回区域之外。

## 图层像素读取与 JPEG 崩溃记录

第 284 批 WebKit 的 JSPI 源码用例在 16:12:58.498 至 16:13:02.194 UTC 之间执行。第一次没有设置 `jpegdec` 参数。脚本将公开参数改成 `low` 后，控制台收到编号 735 的结果，随后请求 `jpegPrecisionLoad()`，没有收到 736 的结果。清理报告 `Target crashed`。没有任何一轮完成完整画面采集。

同一份详细归档里的 WebContent 崩溃报告记录进程 28846 启动于 16:12:58.6642，捕获于 16:13:01.5551。故障线程为 `WebCore: Worker`，信号为 `SIGSEGV`。`.ips` 成员 SHA-256 为 `20168856c36392f9d7c8c5eded085cbfce98119ca0c9e536aa6d685c504589bd`。两份记录的时间吻合，但没有足够的调用栈和进程关联信息断定崩溃由解码、绘制或脚本读取导致。

一张 17 × 19 的图在这段游戏脚本里会产生 323 次主图读取和 323 次遮罩读取。此前即使全部像素已就绪也要逐次挂起。现在[原生桥](../../native/tjs2/bridge.cpp)对 `Layer.getMainPixel`、`getMaskPixel`、`getProvincePixel` 提供可选同步读取。[运行时](../../src/backends/script/tjs-wasm/runtime.ts)检查挂起、取消、写入和所有者错误，[会话](../../src/engine/session.ts)检查图层是否仍有效并读取当前图像。坐标按有符号低 32 位转换。只返回 RGB 整数或单字节，不缓存图层内存。对象释放、待写文件、无效参数、缺图和坐标异常均留给原来的可挂起操作。写像素行为不变。

[运行时检查](../../tests/conformance/immediate-integer.test.ts)包含待写文件、坐标截断、参数类型和数量、返回值范围、暂停及取消。[真实图层](../../tests/integration/layer-pixel-read.test.ts)使用和[浏览器](../../tests/browser/jpeg-loading.spec.ts)相同的游戏函数，分别走普通、同步和混合路径，核对两次解码、复制后修改、裁剪外读取和失效后错误。查看 `game-text-units.tap`、`game-text-units-jspi.tap`。浏览器保留原有五组参数与每组两次逐像素核对。`jpeg-startup-precision` 增加驱动侧时间记录，即使页面异常退出也能区分启动、首次读取、画面核对、重读和清理。同步路径的实际调用数和崩溃是否重现仍待验证。

## 本次新增的托管结果

[第 284 批 Tests 368](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702) 第一次运行，提交 `d43866e2bfafa3b4d316f6a38cc82859ad78f2dc`，取回时仍在执行。[WebKit 普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17248636561)通过 202 项、失败 19 项。除上述三项外，其余 16 项均是 KAG 读档时整数转对象失败。

| WebKit 场景 | 份数 | 出错位置 | 记录 |
| --- | ---: | --- | --- |
| 条件栈 | 4 | `branch.ks` 第 15 行，`stackrestore` | 整数 0 |
| 动态章节 | 4 | `control-game-chapter.ks` 第 17 行，`load` | 整数 1 |
| 宏书签 | 4 | 恢复 Alice 的书签 | 整数 1 |
| 宏目录 | 4 | `directory-game-chapter.ks` 第 17 行，`load` | 整数 0 |

前 12 项在错误现场中可见。最后 4 项的错误现场仅显示等待控制台超时，分别从四份 `trace.zip` 里的 `directory-log` 确认上述异常。与[第 286 批的返回栈修订](286-kag-bookmark-returns.md)分开记录。第 284 批普通浏览器累计 18/20 组，4800 项通过、148 项失败、6 项跳过。还缺 WebKit 普通第 3、6 组和游戏库第 1 组。游戏库已收 569/586 通过，离线应用 68/68 通过。

[第 249 批 Tests 333](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127) 第一次运行，提交 `acae5e66812e69ddb3c432dc542851af43ff9cbf`，取回时尚无整批结论。下表包含[上次收到的报告](291-conditional-music-bookmarks.md)。

| 第 249 批 | 本次新增分组 | 已收组 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium 普通 | [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17245858350) | 4/4 | 1638 | 6 | 4 |
| Firefox 普通 | [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17248180624)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17245903225)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17247112025) | 7/8 | 1349 | 71 | 1 |
| WebKit 普通 | [8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17246413853) | 2/8 | 409 | 2 | 1 |
| 普通合计 | | 13/20 | 3396 | 79 | 6 |
| Chromium 游戏库 | [全部](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17245069738) | 1/1 | 213 | 0 | 0 |
| Firefox 游戏库 | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17247012879)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17245454291) | 2/2 | 212 | 1 | 0 |

第 249 批游戏库尚缺 WebKit 两组，离线应用已收 46/46 通过，尚缺 WebKit。普通组尚缺 Firefox 3 和 WebKit 2 至 7。第 250 至 283、285 至 291 批等待取回。

| 详细报告 | 观察 | `results.log` 成员 SHA-256 |
| --- | --- | --- |
| [第 284 批 WebKit 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50314477702/artifacts/17247734190) | 两项字体、一项 JPEG 及上表 16 项 KAG 失败 | `9f6cb6ab0fe11cb680ecee8c00e29eb9f747f2bc86a2ca8d9d4c13168007ea50` |
| [第 249 批 Chromium 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17245683774) | 四项剧情标志失败，早于[第 250 批](250-route-shifts-and-saves.md) | `1287220361ce0aee4ce036f7306f49251c606f313a8f8b69b2e35b2598c16f79` |
| [Firefox 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17247254155) | 教程阅读缺少 `kag-game-read-125` 和 `kag-game-read-115` 的控制台回复 | `8acd9ee9413fd2b3c489f74b7203930360b79502ec54507d90db3a81f3b57052` |
| [Firefox 7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17247287444) | 45 项影片失败，涉及片头恢复、分片时长、大影片、校准、区间读取和选轨。另有 8 项声音焦点失败 | `cc9304c6c1ce7a0800a8773053735664567afe200de14406bca1031c2dce6a21` |
| [Firefox 游戏库 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17245009971) | 144 MiB 的 XP3 影片刷新后未见 `library-cutscene:1\|2\|3000\|pause` | `06628ee7d43e6920065fb1431e5711abfb4ffefe9edd2b7d3c71dbb449aba3cd` |
| [WebKit 8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50200684127/artifacts/17247390089) | 环绕声按钮的观察器超出事件数量限制，后续见[换曲修订](289-wave-labels-and-paused-movies.md) | `94a6583ed9e6892820c14b67d8d83076edefa496e2620f8a415615c76a62bd72` |

九份新增事件包已逐份核对 GitHub 发布的 SHA-256、运行和尝试号、提交、计划和实际起止标识。各组没有重复或重试，同一浏览器、同一套件的跨组用例标识没有重复。表中六份详细归档仅按区间读取，核对成员 CRC、作业、构建信息及与完整事件包一致的事件文件。未核对六份详细归档的整包摘要。未实时跟踪新推送的运行。
