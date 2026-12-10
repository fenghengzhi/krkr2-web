# 第 207 批　托管构建与原版游戏行为

## 已取得的结果

第 206 批提交 `be3c8975dc004f4cfdf9cc1dccf7ae8120c0904f` 已结束，整体失败。生产构建在 Worker 类型检查中引用 `KeyboardEvent` 时中断。独立引擎检查另报字体元数据对 `TextDecoder` 的依赖，测试工具检查还报两处可选值和推断问题。普通浏览器、KAG 发布兼容、影片转换与游戏加载作业均跳过。这些用例没有产生第 206 批通过结果。[206 生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/48229951649/job/148410857234) · [独立类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/48229951649/job/148406890089)

本次向前核对的第 201 至 206 批生产构建均失败，最近成功的是第 200 批。其普通游戏加载报告有 11 个完整 TAP，共 **301 项，296 通过、5 失败**，没有跳过或取消。失败为一项 WAVE 格式回退控制、两项 UDF 书签保存和两项 MIDI 游戏脚本。设备文件、CCD、光盘与键盘、鼠标与影片、远程资源及空间声音等其余分组通过。[200 生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148322163660) · [普通游戏加载报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323878305)

第 200 批 Firefox 游戏库有 **139 项通过、1 项失败**。保存、导入、跨版本迁移和各类游戏盘路线通过，剩余一项在刷新后播放 144 MiB 影片、切换视频轨并定位到 3 秒时未收到预期完成标记。影片转换对照为 **8 项通过、1 项失败**，剩余 VC-1 的末帧时间差见下文。这些是历史提交的结果，不代表第 207 批已经通过。[Firefox 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323880382) · [影片转换对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323878414)

原件保存在忽略目录 `out/verification/github-actions/`。本次复用第 206 批已有构建日志，新增取回第 200 批普通游戏加载 ZIP，22,232 字节，SHA-256 为 `694064ad0cfa9ed9a2ac48a1db9c899c01dd63480e329e47f9ea6227f3a80f30`。摘要和逐项首错分别记录于 `207-archive-summary.{json,md}` 与 `207-game-loading-summary.json`，旧原件没有覆盖。

## 构建与对白字体

修饰键读取改用实际需要的结构类型，避免 Worker 依赖页面 DOM 的 `KeyboardEvent` 声明。字体元数据读取器由宿主传入解码器，纯引擎不再直接构造 `TextDecoder`。浏览器本地字体、游戏字体目录和测试入口使用同一解码依赖，解析后仍检查取消状态。测试工具中的可选 `discImports` 和 FLAC 返回值使用明确的断言或类型。独立类型作业增加 Web Worker 检查，使这类错误不必等待生产构建才报告。[修饰键入口](../../src/backends/input/modifier-keys.ts) · [字体元数据](../../src/formats/font/metadata.ts) · [字体目录](../../src/engine/graphics/font-catalog.ts) · [托管类型检查](../../.github/workflows/test.yml)

这也让韩文 Windows-949 扩展家族名沿用已有的确定解码表。字体合集增加字节 `81 41` 对应 `갂` 的名字对照，在原有测量和实际字形验收中选择同一个物理字体成员。保留原有中文、日文、韩文别名及切换回首面的检查。[宿主解码器](../../src/backends/files/text-decoder.ts) · [字体合集夹具](../../tests/helpers/font-collection-game.ts) · [元数据验收](../../tests/conformance/font-metadata.test.ts)

## 转场完成与事件恢复

第 206 批原版 SDK 的普通图形对照完整报告 166 项，其中 163 项匹配，三项 `transition-events-*` 均与此前预期不同。原版在公开的 `System.eventDisabled` 为真时仍完成图层交换，但立即完成通知被丢弃，恢复事件后不会重发。此前把公开属性与引擎内部的 `TVPEventDisabled` 混为一谈，本批据实际原版输出修正产品及共享预期。原始失败保留，新增一项在末帧前恢复事件的正向对照。[206 原版 SDK 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48229951649/job/148406890411) · [转场实现](../../src/engine/scene/transitions.ts) · [共享对照](../../tests/helpers/transition-events.ts)

原版 KAG 浏览器路线区分两种结果。蓝色场景在末帧前恢复事件，通过正常通知结束等待。绿色场景在末帧时禁用通知，先核对实际画面已完成而 `[wt]` 仍在等待，再由玩家真实点击走作者允许的 `canskip=true` 路径。恢复事件本身不能让剧情继续。背景交换保留消息子层，原 KAG 的脚本标志和转场计数分别检查。另修正图形报告的 alpha 行分类计数，按实际 case 集合汇总，不把统计错误当作像素通过。[玩家转场路线](../../tests/browser/kag-transition-events.spec.ts) · [源码与字节码对照](../../tests/integration/transition-events.test.ts) · [原版报告汇总](../../tests/probes/transition-sdk.ts)

## 书签、章节与配乐脚本

UDF 1.50 和 2.01 两项失败发生在作者脚本保存书签时，错误为 `Member "saveStruct" does not exist`。`Dictionary.saveStruct` 是静态方法，原版 KAG 使用 `incontextof` 绑定存档对象。夹具改用同样的调用方式，原测试继续核对最新盘上章节、卷标、源码与字节码、保存文件和冷启动重开后的完整字节，并增加读档前已恢复原文件的检查。没有据此修改 UDF 读取器。[UDF 作者脚本](../../tests/helpers/udf-fixture.ts) · [保存与重开验收](../../tests/integration/udf-vat-game.test.ts) · [Dictionary 静态方法](../../third_party/tjs2/tjsDictionary.cpp)

原版 KAG 的 `routing-script-choice` 对照缺少可访问的 `openSelectedChapter`，原因是原版 `Scripts.exec` 在全局上下文执行，没有使用夹具传入的第四个参数绑定 parser。本批临时发布作者 parser 的全局引用，让章节脚本显式访问它，成功和失败后都恢复原引用，并保留章节、游标和书签预期。MIDI 的两项 VM 失败由普通事件记录定位到未声明的 `rhythmSaved`，只补齐声明，保留实际 PCM、循环和恢复音乐位置的断言。[KAG 章节对照](../../tests/helpers/kag-routing.ts) · [MIDI 作者脚本](../../tests/helpers/midi-rhythm.ts)

## 声音格式与未决影片时间

旧 WAVE 回退测试把 16 位 PCM 的格式号改成 A-law，形成了不合法的 G.711 文件。支持 G.711 后应拒绝这种输入。回退正例改为完整的 IMA ADPCM 块，并继续证明借用的原始数据可读。另新增 A-law 和 μ-law 的合法八位码字与精确有符号 PCM 对照，保留错误位深的拒绝检查。[普通声音来源验收](../../tests/conformance/audio-pcm-source.test.ts)

第 200 批 VC-1 的 100 个画面编号和音频窗口均匹配，但第 99 帧的候选时间为 4000 ms，独立参考为 3980 ms。本批没有更改转码产品或放宽时间断言。托管制片额外保留同一 SHA 原文件的容器包时间、启用 parser 与 `genpts` 后的包时间、媒体数据摘要和末尾解码帧，供下一次结果区分容器时间与推算时间。该 20 ms 差异仍未解决。[独立影片制片](../../scripts/generate-legacy-video-fixtures.mjs) · [严格影片对照](../../tests/conformance/legacy-media.test.ts)

## 本轮验证状态

第 207 批目前只有静态修改和交叉审阅，没有本机测试、浏览器探测或构建。所有验证仍由 GitHub-hosted Actions 执行。既有失败、跳过和未报告记录保留，本批修订均待验证。

本次提交推送时 GitHub 拒绝了 SSH 公钥认证，HTTPS 也缺少可用凭据。第 207 批尚未登记托管运行。
