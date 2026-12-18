# 第 247 批　打开合集中的游戏 ZIP 并分别读档

## 怎么打开

在“游戏位置”选择“自动识别游戏目录、ZIP 或光盘”，然后导入原始发行包。最外层可以是 ZIP、ZIPX 或带有 ZIP 目录的自解压程序。播放器只读取自解压程序里的归档数据。直接安装在外层的游戏或可启动光盘优先。如果外层只有安装工具、说明文件和一个可识别的内层游戏 ZIP，播放器会尝试启动内层游戏。

有多个版本时，在“游戏程序名或发行包”中填写对应路径。以下示例假设外层文件为 `Box.zip`。

| 目标 | 填写内容 |
| --- | --- |
| 从指定版本自动找游戏 | `Box.zip>Versions/Full.zip` |
| 选择内层分卷 `Story.zipx.001`、`.002` 和 `.003` | `Box.zip>Versions/Story.zipx` |
| 指定版本里的 XP3 或程序 | `Box.zip>Versions/Full.zip>Game/Novel.xp3` 或 `Box.zip>Versions/Full.zip>Game/Play.exe` |
| 选择内层光盘 | `Box.zip>Pressing.zip>Media/boot.cue` |

如果内层有两个安装目录，可以在选定版本后把“程序所在目录”填为 `Game/`。在“指定游戏目录或包”模式下，“游戏目录或包内根目录”也接受 `Box.zip>Versions/Full.zip>Game/Novel.xp3>scenario/`。需要指定光驱时，可填写 `G=Box.zip>Pressing.zip>Media/boot.cue`。玩家选择的注册表文件也能写成 `Box.zip>Versions/Full.zip>Game/settings.reg`。这些路径仅用于播放器设置。

## 启动和重开的规则

- [发行包识别](../../src/engine/storage/distribution.ts)最多进入一层内包。自动查找只在没有直接游戏、没有指定内层程序目录或其他入口归档时进行。无效的可选说明书 ZIP 可以跳过。取消、指定包读取失败、重名和多个可玩版本不能静默切换游戏。选择的版本只拼接它自己的分卷，另一个版本缺卷不会阻止显式选择。压缩条目仍受原有读取、解压和校验规则约束。首次检查大型压缩包可能需要读完整个内包。
- [启动路径](../../src/engine/storage/distribution-path.ts)和[项目记录](../../src/engine/storage/project.ts)保存外层和内层的实际名称。首次选择优先精确路径，只有唯一匹配时才忽略大小写。重开按保存的两层名称查找。使用现有[存档标识](../../src/player/game-identity.ts)，内层版本不同、安装目录相同的两个游戏各有自己的存档。原来单个发行包的标识保持原样。
- 内层的目录、启动配置和资源挂载到游戏空间。外层的工具、同名脚本及其他版本不会一起安装。另行指定的补丁仍按已有规则安装。外置补丁选项保留单层发行包语法。游戏中 TJS 的存储路径、归档分隔符和写入规则保持原样。没有加入第三层 ZIP 搜索或本机程序执行能力。
- [光盘映射](../../src/engine/storage/cdda.ts)和[注册表读取](../../src/engine/session.ts)会核对版本前缀。明确指定深层路径时，同名的其他版本或散装配置不能替代所选文件。

## 待托管验收

1. [归档检查](../../tests/conformance/nested-distribution.test.ts)覆盖压缩和分卷、目录记录、自动发现、同名冲突、CRC、取消、显式子目录、外置补丁和放弃第三层搜索。[游戏会话](../../tests/integration/nested-distribution.test.ts)用相同安装目录启动两个版本，分别保存东线和西线，退出后重新导入、整理缓存并检查书签字节、剧情、画面和资源释放。源码和字节码分开执行。
2. [游戏库](../../tests/library-browser/launcher-map.spec.ts)沿用实际画面上的按钮和持久化浏览器配置。源码自动选择唯一版本。字节码场景将同一个文件的两个版本分别存入游戏库，重开时故意更改界面选择，检查各自恢复的路线。
3. [光盘](../../tests/conformance/disc-distribution.test.ts)在原有独立制盘的 ISO 及逆序三卷 CUE 发行包外再包一层 ZIP，检查自动选择、显式指定和换盘符。[启动补丁](../../tests/integration/boot-disc-patches.test.ts)检查临时插盘、恢复启动盘和读档。[注册表](../../tests/integration/registry-imports.test.ts)检查安装目录、同名散装文件及另一版本之间的隔离。

## 补收第 240 批

[第 240 批首次执行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359)对应 `ee0565a7458a04174df19df340ce99510131fced`。取回时整批仍在执行，第 241 至 246 批排队。本次取回的 8 份归档 SHA-256 均与 GitHub 发布值相符。已分析过的 Wine 声音和原版存档归档不重复计数。

- Chromium 游戏库[执行记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17180690131)计划及实际结束均为 209 项，205 项通过，4 项失败。光盘启动 42 项、自定义入口 28 项、分卷 4 项均通过。启动消息组的普通 ZIP 4 项通过，追加章节的 WORM 光盘 4 项失败，覆盖 Asyncify、JSPI 各自的源码和字节码。
- [四份失败现场](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17180745007)在首次等待 `launcher-ready:menu` 时均显示 `UDF: inconsistent directory flag`，尚未进入存档与重开。与[第 246 批](246-midi-clocks-and-object-release.md)修订的 `Release` 目录标志相符，修订效果待后续报告确认。这组游戏库验收与当时未执行用例的 20 组普通浏览器作业分开统计。
- [JPEG 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17176892693)43 项、[PNG 流式对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17176296634)30 项、[PNG 调色板对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17175324048)30 项均通过，三份摘要均记录 `sourceVerified=true`。另有[低位深 PNG](https://github.com/fenghengzhi/krkr2-web/actions/runs/50173672359/artifacts/17176841241)的 Node 报告 8 项通过。

本批实现尚待 GitHub 托管机验证。下次检查 `game-launcher-map.tap`、`game-patches-and-conditional-music.tap`、游戏库实际结束数和旧失败的同名用例。未执行、取消和缺少报告的项目均不计为通过。
