# 游戏存档压缩、发行目录和过场首帧

## 按游戏设定的级别写出书签

原版文本写入器把小写 `z` 后紧邻的一位数字交给 zlib。原版 KAG 使用 `saveDataMode` 写章节数据，带预览图的书签还会附加 `o` 和位图的字节长度。此前 Web 版能读回这类书签，但写入时所有级别都使用浏览器的默认压缩。现在显式的 `z0` 至 `z9` 会传给随应用打包的 Pako。写入 `z0` 时仍使用原版可读的 zlib 文件结构。对于不带数字的 `z` 和 `c2`，应用继续使用浏览器默认压缩。[原版 TextStream.cpp](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/TextStream.cpp#L350-L413) · [Web 写入实现](../../src/backends/files/text-codecs.ts)

托管验收包含各级别的独立 zlib 对照、空存档和跨分块边界的写入。浏览器用例通过原版 KAG 菜单创建带缩略图的 `z9` 书签，导出文件后按位图长度找到章节数据并独立解压，再经刷新、读档和剧情选择检查人物状态。另一个用例先关闭应用服务器，离线重开游戏库中的游戏，再首次使用压缩器写下章节并重启读回。[文本流验收](../../tests/conformance/text-stream.test.ts) · [KAG 书签验收](../../tests/browser/kag-named-bookmarks.spec.ts) · [离线游戏库验收](../../tests/pwa-browser/offline.spec.ts)

## 在多个 ZIP 中选择游戏目录

游戏和手册可能都带有 `Release/`。玩家填写程序所在目录后，启动器先查实际导入的目录，需要时再检查各个 ZIP。包内必须有对应的启动脚本、游戏数据或带 XP3 的程序。两个游戏包都匹配时，界面列出两个包名。验收从同次导入的说明文件、手册、附赠游戏和本体中选择目标，运行原版 KAG，保存章节并从游戏库重开。[发行目录验收](../../tests/conformance/distribution.test.ts) · [游戏库验收](../../tests/library-browser/combined-launcher.spec.ts)

## 游戏脚本设置窗口选项

窗口的显示、内边框、滚动条和置顶属性现在按原版 TJS 布尔规则接收值。例如，游戏给 `visible` 赋数值 `0.5` 时会显示窗口。验收用另一个游戏窗口的菜单操作这些属性，观察窗口能否恢复、内容能否滚动，以及切换活动窗口后的前后次序。[原版窗口属性](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp) · [浏览器窗口验收](../../tests/browser/window-geometry.spec.ts)

## 双语影片打开时的第一帧

一部双语影片在音频开始后 5.333 毫秒才有第一幅画面。WebKit 已经定位到这幅画面，也报告解码了两帧，却一直没有向游戏提交图像。此前播放器只在解码帧数为零时尝试静音启动解码。现在，如果播放器在打开过程中确实向前定位到了首个视频样本，仍停在该处并等待呈现，也可以静音启动解码。播放器收到真实的帧回调后，还要暂停并确认首幅画面，随后才能把影片交给游戏。现有双语过场验收从脚本打开同一部影片，检查配音、选择按钮和图层。[播放器](../../src/backends/video/browser/host.ts) · [首帧恢复验收](../../tests/conformance/video-first-frame-recovery.test.ts) · [游戏内双语过场](../../tests/browser/video-audio-tracks.spec.ts)

## 已取回的托管结果

第 190 批的应用类型检查、生产构建及离线包检查通过。该批的游戏加载与播放作业共报告 230 项，224 项通过、6 项失败，分别涉及 PCM 资源关闭、四声道配乐开头无声、章节转场用例缺少字体后端。第 191 批已提交相应修订。本次取回时，第 190 批尚无整批结论，第 191 至 196 批在等待运行。[第 190 批构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/48195012058/job/147972369023) · [游戏加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/48195012058/job/147973735200) · [第 196 批运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/48207770315)

第 187 至 189 批合并运行的 WebKit 第 3 分片报告 332 项，321 项通过、11 项失败。其中四项双语过场停在第一次打开，两项分段影片在切回原配音时失败。其余五项涉及远程导入的请求计数、两项启动或存储访问，以及影片临时文件。此次临时文件验收改用独立的持久化浏览器配置，在真实存储中检查活动文件、取消与清理。[WebKit 第 3 分片](https://github.com/fenghengzhi/krkr2-web/actions/runs/48192809837/job/147930469509) · [临时文件验收](../../tests/browser/temporary-movies.spec.ts)

第 197 批实现提交为 `048a2870434ff043e53c558f4275d40f5acb4632`。登记时 GitHub 运行页显示 `Waiting`，结果留到下一批取回。[第 197 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48210132298)
