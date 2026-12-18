# 第 252 批　旧式 ZIP 游戏、原版书签与片头换轨

## 玩家如何使用

在“游戏位置”选择“自动识别游戏目录、ZIP 或光盘”，按原有方式打开 ZIP。如果游戏用 `boot.tjs` 启动，先填好“入口脚本”。压缩方法按文件分别读取，玩家无需指定。文件名乱码时仍可单独选择旧文件名编码。

从旧备份中恢复进度时，先暂停游戏，将存档格式切到“原版游戏存档”。点击“导入存档”，一次选齐分卷，找到存档目录，按需要挑选文件。导入后回到游戏中读档。

## 读取范围

[ZIP 读取器](../../src/formats/zip/archive.ts)按 [PKWARE APPNOTE 的 4.4.4、4.4.5 和第 5 节](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT)增加方法 1 到 6。以下逻辑只用于读取。导出存档仍用原有的无压缩 ZIP。加密条目和方法 10 仍不支持。

- **Shrink，方法 1**　[字典解码](../../src/formats/zip/legacy.ts)从 9 位开始，仅在遇到明确指令时增加码宽，最多 13 位。部分清除只移除当时的叶节点，从最小空编号开始复用。前一项在清除时可能失效，之后又被新词条引用。保留编号，展开时检查引用是否已经补齐，并限制遍历长度。参见 [Info-ZIP 对这种引用的说明](https://github.com/madler/unzip/blob/master/unshrink.c#L21-L31)。
- **Reduce，方法 2 至 5**　按中间字节流的前一字节选择后继表，转义、长度和距离字节都参与选择。再按四种压缩因子还原重复数据。单元素表也读一位索引。只允许每表最多 32 项。
- **Implode，方法 6**　支持 4 KiB、8 KiB 字典及两棵或三棵编码树的组合。与 [Deflate64](../../src/formats/zip/deflate64.ts)共用[分块读位和前缀表](../../src/formats/zip/bitstream.ts)。Implode 要求完整的树，最长 16 位。使用标准的最小匹配长度规则。没有为早期 PKZIP 1.01/1.02 的非标准长度解释增加回退。有关这些变体可参阅 [Hans Wennborg 的格式说明](https://www.hanshq.net/zip2.html)。

通过[已有分块缓存](../../src/formats/binary/deflate-ranges.ts)读取。输入每次最多 64 KiB，输出按 64 KiB 交付。初次请求即使只读 1 字节也需解码完整条目并核对大小和 CRC。拒绝多余的整字节、越界输出和截断输入。取消后可从头重试。整文件读取仍受 64 MiB 预算约束，大资源的首次访问和向后跳转可能较慢。

## 托管验收设计

[工作流](../../.github/workflows/test.yml)在 GitHub 托管的 Ubuntu 上取得 [HWZip 2.4](https://www.hanshq.net/zip2.html)，校验源码压缩包的 SHA-256 为 `5a3fecfaf362972673d40ca0611622cfa94170c70029fbd8c9aa64a9e7d387ac`。运行库不引入这个工具。[制包脚本](../../scripts/generate-pkzip-game-fixtures.mjs)生成查找表、编译[独立 C 对照](../../tests/native/legacy-zip.c)，用 HWZip 压缩并解压每个条目，核对输入消耗量、输出长度和所有字节。ZIP 目录由测试工具写入。`pkzip-game-authoring` 保留日志、命令、五个样本包及摘要。制包失败时，其他应用检查可继续，依赖这些样本的验收不能计为通过。

1. [格式检查](../../tests/conformance/zip-pkzip.test.ts)逐一比较九种配置的跨页读取、整个文件和 CRC。另手写码流覆盖部分清除、暂时缺少的前缀、循环引用、转义、最长码及损坏文件。超过 64 MiB 的条目按段写入不同数据，检查验证中途取消、重新读取、前后跳转和清缓存。[Deflate64 回归](../../tests/conformance/deflate64.test.ts)也加入同一份 `game-loading-and-playback` 的 `game-zip-pkzip.tap`。
2. [游戏会话](../../tests/integration/zip-pkzip.test.ts)读取混用六种方法的启动配置、译文、消息包、主 XP3、图像及章节。源码保存东线，字节码保存西线。切到另一分支后暂停并导入原版书签，检查当前游戏的路线不变。清缓存后还原原版宏调用、返回上层剧情，再读回先前的分支。关闭后用同一存档建立新会话，检查两份书签、图像、启动消息和退出时的句柄。结果也在 `game-zip-pkzip.tap`。
3. [游戏库](../../tests/library-browser/custom-entry.spec.ts)以 `boot.tjs` 启动未改动的 KAG 模板，源码与字节码分开运行。点击路线和存档链接后，把发行包在原版书签压缩数据内和中央目录内分成三卷，按末卷、首卷和第二卷的顺序选取，只导入 `Release/Reference/native-bookmark.tjs`。核对实际导入的文件及原存档字节。刷新重开后，读取同一份书签，从游戏中读取配套剧本，核对人物、参数、调用深度和返回标签。再通过游戏的读档链接恢复章节 7。原版参考是 [2.32r2 的 KAGParser 快照](../../tests/helpers/native-saves.ts)，游戏自身的完整进度由 KAG 保存。检查 `custom-entry-observations` 和导出的三份备份。

以上第 252 批实现尚待 GitHub 托管验证。

## 补收第 241 批

[第一次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363)对应 `606696a4b9b99de6d8d6ac6d2d70ff6cfa595fa2`。取回时整批仍在执行，第 242 至 251 批排队。新增两份执行日志和两份错误现场，四份归档的 SHA-256 均与 GitHub 发布值一致。上次的 [Chromium 结果](251-mp4-timed-text.md)和[构建、Node、普通浏览器及原版对照](250-route-shifts-and-saves.md)保留。

| 游戏库分组 | 计划 | 开始 | 结束 | 通过 | 失败 |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Firefox 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17185268192) | 99 | 99 | 99 | 94 | 5 |
| [WebKit 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17185572632) | 99 | 99 | 99 | 94 | 5 |

两组合计 188 项通过。每组均有旧文件名 8 项、分卷发行包 4 项、拖放原版存档 6 项和跨版本存档迁移 4 项通过。各有四项追加章节光盘未显示菜单，另有一项大影片未显示预期的 3 秒暂停结果。两边的第 1 组尚无报告。

- [Firefox 错误现场](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17186071643)中，四次光盘启动均报告 `UDF: inconsistent directory flag`。144 MiB 影片已完成换轨。第二个视频元素在页面计时 3068、4069 毫秒分别定位到第 3 秒，3069、4072 毫秒收到 `seeked`。到 18068 毫秒等待取消，没有目标画面通知。暂停时钟为 3 秒，最后一次提交仍是 0 秒，提交计数为 1。相关改动见[第 246 批](246-midi-clocks-and-object-release.md)和[第 248 批](248-library-cutscene-presentation.md)。
- [WebKit 详细现场](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17184673969)在下载服务一度返回 HTTP 500 后已补收。四次光盘启动都报告同一目录标志错误。影片已打开并暂停，脚本在切换视频轨时中断，尚未执行 3 秒定位。新视频元素在 9679 毫秒回报首帧。9680 毫秒从零定位到 0.014537291666783858 秒，9685 毫秒收到 `seeked`。两次画面观察的提交时间都是 9665 毫秒、计数为 1、媒体时间为 0。随后没有新提交，等待到 24682 毫秒取消。回退后保留的是 64 × 48 的原轨，暂停时钟仍在 14.537 毫秒附近。

## 片头暂停后换视频轨

第 241 批 WebKit 现场中，第二轨的第一帧从 0 延续到 100 毫秒，原来的暂停位置仍在这帧内。播放器此前等待新视频在该位置再次提交画面。[第 248 批](248-library-cutscene-presentation.md)处理了预热后回到片头和稍后暂停定位时缺少通知的问题。这里要处理的是从零前进到新轨第一帧内部的暂停位置。

[换轨逻辑](../../src/backends/video/browser/host.ts)现在可以沿用新视频已经提交的首帧，要求游戏处于暂停状态且确实变更了视频轨。新轨必须停在零，提交计数有效，首帧时间唯一并从零开始，画面尺寸与所选轨道相符。旧时钟要在第一帧内部，距两端都超过 1 微秒，且与零处于同一可定位区间。见[适用条件](../../src/backends/video/browser/first-frame-recovery.ts)。

保留旧播放器，清空读图缓冲并取出新视频的整幅画面。用旧时钟的原始秒数定位，完成后再清空缓冲并读回。两次结果必须逐字节相同。预热后需要先回零的候选视频在回零时也单独对照。新轨画面变化或时钟失效时回退。仅切换配音仍需对照原来的整幅图像。普通播放、其他时刻的换轨和第 3 秒的公开定位仍使用原有流程。

- [边界输入](../../tests/conformance/video-first-frame-recovery.test.ts)包含本次现场时钟、重复时间戳、区间缺口、尺寸变化、失效时钟和靠近帧尾的请求。见 `game-lettering-and-openings.tap`。
- [播放器用例](../../tests/helpers/web-video-lifetime.ts)的 `switch-selected-opening` 用同一部双视频影片，先在旧播放器上设置现场时钟，再按浏览器实际停止的位置换轨。比较新轨定位前后与换轨完成后独立取得的 19,200 字节。切回时给候选画面的一处通道注入一字节差异，检查原轨、时钟、图像及音视频资源。见 `video-host-ownership`。这组是受控复现，仍须对照[原始游戏库用例](../../tests/library-browser/video-large-file.spec.ts)的 `library-cutscene-stages` 及第 3 秒真实画面通知。
