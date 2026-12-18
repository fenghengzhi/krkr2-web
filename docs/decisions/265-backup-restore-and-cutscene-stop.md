# 第 265 批　按原路径恢复备份，验证换轨中停止

## 玩家如何恢复进度

在“存档与备份”中选择“浏览器备份（JSON）”，暂停游戏后按需要选择操作。

| 操作 | 文件放到哪里 | 适用情况 |
| --- | --- | --- |
| 导入存档 | 按同一游戏备份中的原路径合并全部文件 | 从先前导出的整份备份恢复 |
| 从本游戏备份挑选文件 | 按原路径恢复所选文件，保留其他进度 | 单独恢复一个章节和游戏目录下的图鉴，保留较新的笔记或设置 |
| 从浏览器备份选择存档目录 | 将所选目录下的相对路径放进当前游戏的 `System.dataPath` | 在安装目录或游戏身份变化时迁移旧版存档 |

前两项要求游戏标识相同。所选槽位需要的配套文件由玩家勾选。导入覆盖同名文件，其他文件保持原样。正在显示的章节会保留到玩家通过游戏菜单读档。

### 写入与取消

- [文件选择器](../../src/app/save-picker.ts)为每次选择绑定一次响应。玩家继续游戏、切换格式、停止或另开选择器后，之前的选择无法授权下一次导入。若旧对话框还未返回，再次打开时更换其输入节点，避免迟到的取消事件关掉新选择。
- [控制面板](../../src/app/app.ts)等待当前暂停请求得到确认后才启用导入。点击继续时立即撤销尚未提交的选择和读取。已交给会话的写入仍按已有事务完成。停止时使未返回的暂停请求失效。
- [浏览器备份](../../src/player/save-backup.ts)沿用第 1 版 JSON。文本读取与 JSON 解析仍需要整份文档，文件上限 96 MiB。Base64 按每 48 KiB 原始字节分块编码，解码保留跨块的小组和填充，分块间检查取消。打开备份先验证路径与编码，确认后只解码所选内容。同一游戏的文件保留大小写区别，标准化后完全相同的两个路径会导致整次恢复失败。
- [写覆盖层](../../src/engine/storage/save-overlay.ts)在 IndexedDB 事务中读回当前游戏已有的存档，计入其他标签页刚提交的文件。合并后检查 10000 个文件和 64 MiB 限额，同时核对本页内存里的文件。只在事务成功后发布导入文件，保留此后发生的游戏写入。自定义存储若没有实现 `update`，仍依赖本会话的视图。

### 新增验收

[格式与事务用例](../../tests/conformance/save-backup-exact.test.ts)对照独立 Base64 编码，覆盖跨块空白、补位、空文件、路径冲突、取消和另一页占满容量。结果随 `game-split-saves-and-disc-audio.tap` 上传。[浏览器用例](../../tests/browser/player.spec.ts)通过实际导入按钮恢复计数器，刷新后再次核对，还会单独检查迟到的选择器事件。

[游戏库用例](../../tests/library-browser/save-backup-exact.spec.ts)在原版 KAG 模板中保存进度 7，重开后改存进度 99。仅选回 `portable0.kdt` 和游戏目录的 `gallery-state.txt`。核对整份导出，然后通过真实链接读档、重开游戏再读档，要求剧情和图鉴回到 7，笔记仍为 99。另查错误游戏标识与跨暂停返回的选择。覆盖源码、字节码和两种执行后端。

## 第 244 批已发布的记录

[Tests 第 328 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727)的第一次尝试对应 `ec614d6b7506249e9ccb4fbe21787efdb429460d`。本次取回 17 份归档，SHA-256 均与 GitHub 公布的值一致。回收时该批仍在执行，第 245 至 [264 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50246692036)仍在等待。下表每组的计划、开始和结束用例编号均相符。

| 归档 | 计划 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| [Chromium 普通 1/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17202173039) | 412 | 412 | 0 | 0 |
| [Chromium 普通 2/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17202633425) | 407 | 403 | 4 | 0 |
| [Chromium 普通 3/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17201222940) | 418 | 417 | 1 | 0 |
| [Chromium 普通 4/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17202322034) | 400 | 392 | 4 | 4 |
| Chromium 普通合计 | 1637 | 1624 | 9 | 4 |
| [Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17202033079) | 209 | 205 | 4 | 0 |
| [Chromium 离线](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17200786762) | 23 | 23 | 0 | 0 |
| [WebKit 游戏库 2/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17203985561) | 99 | 94 | 5 | 0 |

### 存档和读档

[Chromium 第 3 组跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17201502297)记录 JSPI 恢复计数器的失败。暂停点击命令结束于 84137.333 毫秒，设置隐藏文件输入框的命令始于 84138.884 毫秒。后者结束时仍未记录导入按钮启用，最后快照显示已暂停。日志停在 `persistent-count=2`，没有导入完成通知。旧用例绕过了导入按钮，本批改为立即请求点击实际按钮，等待可用后通过其文件选择器返回备份。保留导入日志和脚本读回要求，增加再次刷新后对持久化结果的检查。

Chromium 和 WebKit 游戏库各有四个 WORM 首屏失败。[WebKit 详细报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17203037943)的四份页面快照均含 `UDF: inconsistent directory flag`。[第 246 批](246-midi-clocks-and-object-release.md)修订了样本。WebKit 还有一项 JSPI 命名书签失败。首次保存后的导出已含 23588 字节的 `Release/savedata/Chapters/旅のしおり.kdt`。从游戏库点击启动后出现“正在载入”，尚未等到 `named-bookmarks-ready`，读取日志和清理时报告页面崩溃。此记录无法确定崩溃原因或重开后能否读回书签。[命名书签用例](../../tests/library-browser/kag-named-bookmarks.spec.ts)现在由托管测试进程记录各阶段、Worker 创建与关闭、页面崩溃及首次导出书签的校验值。

Chromium 普通第 2 组的四个案例在等待东线保存标志时失败。Node 的两种执行模式也报 `Expected flag tag choose`。见[第 250 批的剧本修订](250-route-shifts-and-saves.md)。

### 换轨时按停止

[Chromium 第 4 组详细报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17202466247)的四项失败都发生在取消阶段。第二轮被拒绝时记录了第 2、3 条音频通路。第三轮的第 4 个视频元素在预热后约 94 至 110 毫秒提供了媒体时间 0.083333 秒的画面，测试暂扣了回调。此后播放器按已有策略重建了解码器。预热开始约 1601 至 1619 毫秒后，第 5 个元素完成同一来源的加载并定位到 0.833333 秒。脚本打印了 `cutscene-recovered:2:pause:10`，观察时仅剩第 5 条音频通路，原计划的停止操作尚未执行。

[过场用例](../../tests/browser/video-first-frame-recovery.spec.ts)现在区分预载和静音预热的实际通知，收到预热画面后并行采集图像和两条音频通路，在逐像素比较前按停止。[页面观察器](../../tests/helpers/video-first-frame-recovery.ts)在实际停止事件中记录候选来源、静音、旧时钟以及等待的画面。检查要求当时仍有一个私有回调在等待，停止后交付迟到的回调也无法提交换轨。[画面传输](../../tests/helpers/video-handoff-capture.ts)使用一份 JSON 文本传回完整通道值，保留画面、两张图层、截图、静音和清理检查。解码器重建仍由独立场景覆盖。本批未调整播放器的重建条件和超时。

### 其他报告

- [构建日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17200223687)记录应用打包完成，[工具类型检查日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17199778145)没有列出错误。[Node 主套件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17200861651)5027 项中 4998 项通过、25 项失败、4 项跳过。同一归档另有 5 份 JSPI 专项共 60 项通过。[游戏专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17200594514)30 份 TAP 共 1543 项，1526 项通过、17 项失败。主套件与专项存在重叠。
- [直接运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17201086226)三个浏览器各两个后端均报告 `child must not retain parent`。菜单释放、配乐、绘图和字体修订见[第 246 批](246-midi-clocks-and-object-release.md)。
- [旧影片转换](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17200810894)十份比较文件均标记完成，测试进程报告 26 项通过、1 个文件级失败。分片继承检查另有 4 项通过。[UDF 独立制盘](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17200442788)的 DVD 和 DVD-R 对照完成，WORM 制盘空间不足，原始 CD-R 挂载失败。后续处理见[第 245 批](245-standalone-video-cd.md)。

以上结果仅适用于第 244 批。第 265 批的改动及新增用例待 GitHub 托管验证。
