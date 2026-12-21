# 第 319 批　散装文件启动和播放中切换配音

本批实现和新增检查待 GitHub 托管验证。历史运行的失败和缺失分组单列。

## 大量散装文件的导入

[上批记录](318-layer-choice-and-opening-retry.md)中，WebKit 在拖入 301 个文件后崩溃。尚未确定具体原因。以下调整针对源码中可以确认的重复读取和线性查找，仍需复测页面崩溃。

- [游戏标识](../../src/player/game-identity.ts)继续按原始路径排序，写入记录时再替换分隔符。保留文件长度、前后最多各 64 KiB 的不重叠样本和原有远程标识格式。对于不超过 128 KiB 的本地文件，原有两段相邻时一次读完。其余大文件仍跳过中间部分。每轮最多处理四个本地文件，按路径顺序收集结果，出错也要等本轮已发出的操作结束。取消检查逐次执行。远程来源按标识处理，游戏库和外部提供的读取器保留串行读取。
- [本地文件](../../src/backends/files/source-files.ts)从样本单独复制最多 11 字节，供[挂载后的范围读取](../../src/backends/files/import-resources.ts)判断 XP3、ZIP 和程序文件头。每次返回独立副本。按 1 万个文件上限计算，保留的文件头内容最多 110000 字节，另有对象开销。重新计算标识、复制到游戏库和完整文件读取仍从原始文件取数。
- [存储解析](../../src/engine/storage/resolver.ts)给自动搜索路径和归档别名建立名称索引。先查精确名称，再查小写名称和其他拼法。仅额外记录转换为小写后不同的名称。同名补丁替换目标时不增加冲突，多个候选仍须用精确拼法区分。构建期间每处理 256 个条目检查暂停或取消。挂载发生变化时，旧表不能发布，已开始的查找也要重新检查散装文件和补丁优先级。

[游戏标识检查](../../tests/conformance/game-identity.test.ts)用原始输入独立生成旧格式标识，检查边界长度、相同路径、远程标识、取消、乱序失败和返回子视图的读取器。另在低内存模式下查找改名的压缩 XP3，要求 300 个普通文件完成取样后，查找脚本、缺失配音及列目录均不再读取其物理文件头。[归档查找检查](../../tests/conformance/archive-search.test.ts)覆盖大小写、Unicode、1 万个名称、挂载变化和取消后的重建。两者并入 `game-loading-and-playback.tap`。

[浏览器拖放检查](../../tests/library-browser/game-import-drop.spec.ts)保留原来的启动脚本，记录 Worker 建立与退出、WASM 响应、页面崩溃和就绪时刻。首次启动后由 TJS 读取第 300 个普通文件并写入存档。停止后反向拖入同一批文件，要求读回原文，之后继续错误包、原版 KAG 目录与游戏库重开的检查。事件用真实 File 和 DataTransfer 构造，未模拟操作系统文件管理器。

## 播放中切换配音

[第 296 批 WebKit 普通第 6 组附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/artifacts/17410187145)的 JSPI 字节码用例中，分片影片初次测得 445.3125 Hz。脚本设置 2000 毫秒，切换前读到 2007，切换后读到 2000。控制台输出 `test-result-992:1,play,0`，音轨编号和播放状态正确，时钟断言失败。未执行第二种配音的频率断言。

| 页面经过毫秒 | 观察 | 播放位置（秒） |
| --- | --- | --- |
| 2462 | 原解码器结束定位 | 2.0020550416666083 |
| 2463 | 图层读图，画面时间为 2 秒 | 2.003186541666537 |
| 2486 | 原解码器暂停事件 | 2 |
| 2811 | 新解码器结束定位 | 2 |
| 2836 | 新解码器开始播放 | 2 |

[第 293 批](293-opening-clocks-and-zip-launch.md)处理暂停事件之后的倒退。本例在暂停事件送达时已经退回定位点。附件没有记录调用 `pause()` 之前最后一刻的双精度读数。

[影片宿主](../../src/backends/video/browser/host.ts)现对仍在播放且已经就绪的换轨读取暂停前时钟。[确认逻辑](../../src/backends/video/browser/first-frame-recovery.ts)要求暂停前的读数位于同一幅可唯一确定的画面内部，且与暂停事件读数的差异超过原有取整容差。沿用原有 32 毫秒稳定期。如果时钟继续前进、跨到别的画面或请求被撤销，就不按这个早先读数回写。需要恢复时，三个读数必须在同一可定位区间，先定位和检查原解码器，再把未经取整的秒数交给新解码器。

[时钟检查](../../tests/conformance/video-first-frame-recovery.test.ts)覆盖回退、自然恢复、向前播放、撤销、跨帧、时间戳重复、取整和断开的可定位区间。[浏览器检查](../../tests/browser/video-host-lifetime.spec.ts)在真实分片影片定位之后控制暂停前后两次读数，保留真实暂停事件、定位写入、换轨和恢复播放。另保留[未经注入的换配音场景](../../tests/browser/video-audio-tracks.spec.ts)和原时钟容差。

## 历史结果增量

接续[第 318 批](318-layer-choice-and-opening-retry.md)的记录。新增五份分组事件日志、两份详细报告，均按 GitHub 公布的 SHA-256 核对。日志中的提交、运行号与首次尝试一致，计划、开始和结束编号匹配，无重试。

- [第 277 批 Tests 361](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284) `7f46492b` 取回时 41 个作业成功、24 个失败、3 个跳过、11 个未结束。新增 [Firefox 普通第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284/artifacts/17409336759)通过 268 项、失败 4 项，[游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50291652284/artifacts/17409796696)通过 114 项、失败 8 项。涉及原版存档目录和 ZIP、自选入口的 PKZIP 分卷，以及追加 CloneCD 和 Nero 光盘。按浏览器、套件、文件和完整用例名对照，这 12 项在第 296 批均有唯一同名通过记录。累计普通浏览器 12/20 组，3436 项通过、97 项失败、5 项跳过。游戏库 3/5 组，454 项通过、16 项失败。离线应用 2/3 组，通过 46/46。
- [第 296 批 Tests 380](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842) `3fdfbbb0` 取回时 57 个作业成功、21 个失败、3 个跳过、1 个未结束。新增 WebKit 普通[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/artifacts/17410003386)通过 237 项、跳过 1 项，[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/artifacts/17410040128)通过 225 项、失败 1 项，[第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/artifacts/17410570586)通过 232 项、失败 1 项。累计普通浏览器 18/20 组，5041 项通过、19 项失败、10 项跳过。游戏库通过 742/744，离线应用通过 68/68。
- [WebKit 普通第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/job/156509624534)的 Playwright 摘要报告 247 项通过，用时 28.4 分钟。两份附件均在创建阶段报 `ETIMEDOUT`，作业失败。缺少用例级日志，这 247 项未计入上面的合计。[第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/job/156509624804)取回时尚未结束。
- [第 2 组字体附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50669704842/artifacts/17409940321)中，24 像素、45 度、下划线和阴影的 Canvas 对照只在 (275,275) 的红通道差 1。参考为 `[110,132,154,209]`，实际为 `[109,132,154,209]`，边缘与字框外无差异。与[第 293 批记录](303-title-shadows-and-fallback-spacing.md)一致。第 296 批尚未包含第 303 批引入的相同画布大小对照。原始失败保留。

取回时第 278 至 283 批、第 297 至[第 318 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50735943400)待调度。本批使用现有 GitHub 托管应用测试，后续批次取回结果。
