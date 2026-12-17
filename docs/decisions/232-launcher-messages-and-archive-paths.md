# 第 232 批　启动消息映射与归档路径

## 游戏启动

原版 2.32 在[初始化存储和消息映射](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/win32/SysInitImpl.cpp#L778-L805)时先读取 `-arcdelim`，再以程序所在目录为当前目录运行 `msgmap.tjs`。随后才[切到游戏目录](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/win32/SysInitImpl.cpp#L1092-L1101)。玩家应保留程序、配置和相邻脚本的目录结构。Web 端读取程序里的数据，不执行 Windows 程序。

例如发行包里有 `Novel.exe`、`Novel.cf`、`msgmap.tjs`、`locale.tjs`、`data.xp3` 和 `routes.xp3`。当配置包含 `arcdelim=#` 时，消息脚本可以相对读取 `locale.tjs`，调用 `System.assignMessage` 修改原生异常。主脚本随后从 `data.xp3` 读取，能用 `System.exePath+"routes.xp3#route.ks"` 打开另一归档里的章节。播放器的项目选择框和游戏库记录仍用 `>`，不会因为脚本设置而改变存档身份。

- [配置读取](../../src/engine/system/project-config.ts)只采用已选程序旁的文件，支持大小写唯一匹配、ZIP 展开后的安装目录和[光盘项目](../../src/engine/storage/boot-disc.ts)。未选出程序时不自动执行消息脚本。存档覆盖层、归档成员别名和自动搜索路径均不能提供这个启动入口。
- [程序内的开关](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/win32/SysInitImpl.cpp#L63-L74)独立于普通参数。[读取器](../../src/engine/system/embedded-config.ts)仅在发现相邻消息脚本时检查程序前 4 MiB，按 64 KiB 分页，识别原版固定前缀和 `disablemsgmap` 字段。原版布局内的非零值会禁用消息脚本。无标记时使用默认开启值。只有整文件接口且超过 5 MiB 时会报告并跳过脚本。该读取器不校验程序签名，也未处理自定义封装的安全字段。
- [执行会话](../../src/engine/session.ts)在同一台虚拟机中依次运行两个入口。切换目录时清除按相对名缓存的 KAG 剧本，保留消息脚本注册的绝对搜索路径。异常和退出请求都会阻止进入主脚本。停止时可取消等待中的入口读取和解码。

## 脚本路径

[脚本路径转换](../../src/engine/storage/public-path.ts)在合并程序内嵌配置、`.cf`、`.cfu` 和宿主参数后固定分隔符。取第一个 UTF-16 码元，缺省或空值使用 `>`。运行中调用 `System.setArgument` 只更新参数文本。路径拆分、扩展名、自动搜索和目录边界依据[原版存储实现](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/StorageIntf.cpp#L851-L1026)处理。[KAG 书签](../../src/engine/kag/parser.ts)保留脚本使用的完整地址，内联脚本回调另取章节短名。

Web 保留单层归档、只读成员和路径边界。使用自定义分隔符后，旧的 `>` 不能再作为脚本访问归档的入口。普通文件名与新分隔符冲突时，不能无损交给脚本。控制字符 U+0000 至 U+001F、代理码元、斜线、反斜线、冒号和点不能用作分隔符。[影片打开](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/VideoOvlImpl.cpp#L235-L252)仍先分离问号后的参数，因此问号不适合用来访问归档里的影片。

## 托管验收计划

1. [Windows 原版](../../tests/probes/player-config-sdk.ts)和 [Web 会话](../../tests/integration/launcher-map.test.ts)使用[相同脚本和 XP3 字节](../../tests/helpers/launcher-map.ts)。核对系统实际抛出的消息、工作目录、配置优先级和自动搜索的加入及移除。另测关闭开关、脚本异常、停止、只读写入、文件选择器和会话隔离。
2. [游戏库验收](../../tests/library-browser/launcher-map.spec.ts)打开 ZIP 发行包，核对两份同名开场、图像颜色、遮罩和区域图。用鼠标选东线并保存，切到西线，退出、刷新、重开，再从书签回到东线。光盘路线另查程序旁脚本在初次运行和重开时看见的盘符。
3. 声音验收从 XP3 读取 WAVE 和配套 SLI，检查标签位置和混音样本。影片验收核对送到测试后端的 MP4 字节与参数，不能据此判定浏览器解码或换配音成功。

第 232 批的新增实现和验收均待 GitHub 托管运行。当前没有本批通过结论。

## 第 224 批补收结果

[运行 50106604812](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812)第一次尝试，提交 `7eb61a4a9e46e09ba742d8d2f22012b2abdcf2bf`。下列五份归档的 SHA-256 均与 GitHub 记录相符，归档内的提交、运行、构建和浏览器信息一致。回收时第 224 批仍在运行，第 225 至 231 批排队。

| 已取回报告 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [Chromium 普通 2/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17153113990) | 387 | 8 | 0 |
| [Firefox 普通 3/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17155816110) | 379 | 17 | 0 |

加上[第 231 批回收的三组](231-split-saves-and-mixed-disc-audio.md)，Chromium 普通套件共 1524 项通过、42 项失败、4 项跳过。第 2 组四项 KAG 转场在初次读取时得到空计数，四项鼠标验收没有看到预期的双击顺序。[第 226 批](226-packaged-chapters-and-media-seeks.md)已有相关调整，仍待后续实际结果。

Firefox 的 ZIP 存档导入有一项未等到确认记录。八项暂停换配音在候选播放器预热到片尾时仍没有首帧通知。四项继承分片地址的 MP4 在打开时收到 FFmpeg 音频解码错误。四项双语 MPEG 已看到 `dub-choice:1,play,1`，随后等待控制台按钮稳定时超时。相关修订见[第 227 批](227-returned-registers-and-cutscene-audio.md)和[第 229 批](229-movie-loops-and-label-delivery.md)，尚不能判定已修复。

[WebKit 普通 3/4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/job/154564592309)已取消。GitHub 注记显示托管机多次未接单，另有 macOS arm64 容量提示。该作业无运行器名称、无步骤和测试报告，未执行任何用例。还需补收 Firefox、WebKit 的其余普通分组、游戏库结果和整批终态。

独立兼容性清单的 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17151495169)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17152091324) 和 [WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812/artifacts/17152407317) 各 32 项通过，合计 96 项，无失败、缺报或证据错误。这三份清单单独计数。
