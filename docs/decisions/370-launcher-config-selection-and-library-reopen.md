# 第 370 批　启动配置选择与游戏库重开

本批代码和新增用例待 GitHub 托管验证。

## 八项启动失败发生在哪里

第 334 批的[Chromium 附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17492833885)和[Firefox 附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17493836153)中，`system-launch.spec.ts` 的源码、字节码和两种内核共八项都停在第一次读路线。日志为 `ticket-routes:|||1|0`。游戏已经运行，应用锁也已生效，但启动脚本没读到默认选项。测试没有进入第二个标签页、售票或读档步骤。

测试把 `krkr.exe`、`krkr.cf` 和 `startup.tjs` 作为普通文件直接交给默认的“文件集合”。这个模式一直使用虚拟运行器和原来的存档标识。[项目配置](../../src/engine/system/project-config.ts)需要先确定游戏程序，才能选择同名 `.cf`、程序内嵌选项和用户存档目录的 `.cfu`。此前集成用例明确指定了 `krkr.exe`。[第 369 批](369-queued-wave-cursors-and-concert-bookmarks.md)另行补上无界面测试中的 UUID 服务。

## 选择配置重新启动

[会话 Worker](../../src/workers/session.worker.ts)准备好本地来源后，使用[文件名匹配](../../src/player/launcher-configs.ts)查找同目录、同名的 EXE 和 `.cf`。只查看文件名，不执行 EXE。先找精确拼写，再接受唯一的大小写折叠匹配。不同目录的同名设置、归档别名和无法通过项目选择框原样传回的路径不会成为选项。

- 本地文件集合仍按原有方式启动。玩家可以点“按所选配置重新启动”，改用自动识别和选定的游戏程序。项目存档与文件集合存档分开保存。切回文件集合仍可读取原来的进度。
- 在自动识别模式中，如果同目录的游戏和设置工具让程序选择不明确，使用实际挂载的目录列出候选项。ZIP 内的程序保留完整发行包路径，包括内层版本。唯一程序、已选定的程序和自带游戏数据的合并程序沿用[现有选择逻辑](../../src/engine/storage/project.ts)。多个候选项需要玩家选定后才能重新启动。
- [会话协议 89](../../src/protocol/session.ts)只在准备阶段返回一次候选名称。[客户端](../../src/player/session-client.ts)保留建立即有游戏标识的那组源文件。即使启动脚本因缺少选项而抛错，[播放器](../../src/app/app.ts)仍能在清理旧会话后提供重开入口。更改启动脚本、项目设置或文件选择会移除旧选项。选项来自导入记录，游戏日志无法生成按钮。
- 这项提示限本地文件和本地自动识别的项目。远程来源、光盘、明确指定的根目录和游戏库重开不重新询问配置。已保存的项目继续使用原有目录、程序和版本标识。

## 托管验证范围

1. [选择与配置对照](../../tests/conformance/project-config.test.ts)检查文件拼写、歧义、目录、别名、程序选择及无效路径。压缩 ZIP 合集中先选正式版，再选游戏程序，核对用户目录、用户选项、默认选项和冻结项目重开后的标识。
2. [双标签页售票](../../tests/browser/system-launch.spec.ts)保留首次文件集合缺省参数的观察，再从界面选择配置。另一路直接使用自动识别。两个标签页必须指向同一项目，继续核对窗口关闭前后、应用锁交接、票号和 KAG 读档。切回文件集合后不能看到项目中的票据。
3. [嵌套 ZIP 与 XP3](../../tests/browser/game-config.spec.ts)在发行包内同时放置游戏和工具，另在外层与 XP3 内放置同名配置。启动缺少章节选项时主动抛出异常。检查 Worker 已回收、编辑入口会清除旧列表、能重新选择 `Story.EXE`。再在选定的目录写入 `Story.cfu`，保存到游戏库并刷新重开，核对程序、存档路径、当前章节及默认支线。

## 取回的历史结果

以下均是首次尝试。引用的新附件均核对了 GitHub 公布的 SHA-256。上次推送的[第 369 批 Tests 453](https://github.com/fenghengzhi/krkr2-web/actions/runs/50934160299) 对应 `5ff54f5d`，取回时还在等待调度，作业数为零。

- [第 325 批 Tests 409](https://github.com/fenghengzhi/krkr2-web/actions/runs/50764210119) 最终失败。此前未结束的 [PNG 读取与写入](https://github.com/fenghengzhi/krkr2-web/actions/runs/50764210119/job/157216353209) 及[调色板](https://github.com/fenghengzhi/krkr2-web/actions/runs/50764210119/job/157216353318)都成功。全批 31 个作业成功、5 个失败、18 个跳过。构建和工具错误仍见[第 369 批记录](369-queued-wave-cursors-and-concert-bookmarks.md)。
- [第 326 批 Tests 410](https://github.com/fenghengzhi/krkr2-web/actions/runs/50768382805) 最终失败，31 个作业成功、5 个失败、18 个跳过。[构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50768382805/artifacts/17493133679)和[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50768382805/artifacts/17493632048)仍报告 `flac-cuesheet.ts` 第 98 行找不到 `TextDecoder`。此前 `mp4.ts` 的类型错误未再出现。
- [第 327 批 Tests 411](https://github.com/fenghengzhi/krkr2-web/actions/runs/50773273517) 取回时仍在运行。[工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50773273517/artifacts/17494506392)仍报告同一项 FLAC 错误，[应用构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50773273517/job/157232498801)尚无结论。后续修改见[第 331 批](331-shared-province-drawers-and-flac-tags.md)。

### 第 334 批

[Tests 418](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336) 对应 `6dd6a25c`，取回时 51 个作业成功、22 个失败、11 个执行中、5 个排队。新增十份普通浏览器日志中，提交、运行、首次尝试与应用构建来源一致，计划和结束编号逐一相符，未见全局异常。还没有游戏库分组报告。此前离线应用通过 68/68，工具检查失败及 Node 集成第 1 组缺 72 个文件的记录保留。

| 普通浏览器 | 已收分组 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: |
| Chromium | [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17494373628)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17492614210)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17494236939) | 1463 | 8 | 6 |
| Firefox | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17493737150)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17493966220)、[5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17492388620)、[6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17494746312)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17492618500)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17494062026) | 1465 | 23 | 1 |
| WebKit | [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17494686927) | 249 | 5 | 1 |
| 合计 | 10/20 | 3177 | 36 | 8 |

按浏览器、套件、文件和完整标题对照[第 333 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689)，36 项失败中 8 项为新增的启动用例。其余 28 项两批均失败，包括 8 项自定义光标、8 项控制台摘要、6 项切页配乐、4 项条件音乐、1 项影片时钟校准和 1 项旋转文字。Chromium 先前失败的 3 项条件音乐在第 334 批通过。

[Firefox 第 7 组附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17494545627)中四份条件音乐录音均为 48 kHz、96000 帧。第 6 次操作的事件都先出现五句 `middle`，其中两次接一句 `next`，两次接两句 `next`，之后才返回 `middle`。[第 8 组附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17493093868)中六份系统 Firefox 记录都完成两次切出和返回，收到 `focus-paused:1` 并录制暂停段，但没有等到 `focus-paused:0`。当时尚未记录浏览器的连续点击计数。后续处理见[第 338 批](338-stationary-cursors-and-smooth-choices.md)。

[Windows 启动配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17490584288)匹配 12/12。[KAG 书签](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17492042678)原版匹配 204/204，Web 匹配 416/416。同一附件中，返回对象对照仍有两项 `menu-construction` 不符，Web 匹配 24/26。[原版存档互通](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17493315070)的四行记录与预期相同。[Wine 软件音频](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17491986021)匹配 77/77，六组缓冲配置的队列、暂停和路线检查都匹配。保留之前 Windows 托管机缺少声音驱动的 17 项记录。
