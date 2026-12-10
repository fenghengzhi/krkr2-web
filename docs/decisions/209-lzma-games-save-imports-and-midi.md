# 第 209 批　LZMA 游戏包、存档导入与 MIDI 音量

## 从 LZMA 压缩的 ZIP 启动游戏

ZIP 可以逐个文件选择压缩方法。此前玩家能选中一个 ZIP，但打开采用 LZMA（方法 14）的启动脚本或 XP3 时会遇到“不支持的压缩方法”。本批将该方法接到游戏发行包和桌面存档共用的读取器。解码器使用固定版本的 7-Zip SDK，读取 ZIP 的 LZMA 属性，按成员标志区分结束标记与已知解压尺寸两种写法。源文件的 SHA-256、版本和许可随构建记录。[ZIP 规范 §5.8](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT) · [LZMA SDK](https://7-zip.org/sdk.html) · [读取实现](../../src/formats/zip/lzma.ts)

游戏读取大成员时，解码器通过 64 KiB 页交付数据，有效字典上限为 32 MiB。读取器沿用成员 CRC 检查和已有的整文件 64 MiB 上限。托管验收包括用 Python 标准库制作的游戏包、用系统 liblzma 制作的不带结束标记的成员、72 MiB 资源的分段读取，以及从游戏库重开原版 KAG 后读档。[格式验收](../../tests/conformance/zip-lzma.test.ts) · [游戏库路线](../../tests/library-browser/custom-entry.spec.ts)

## 导入另一个标签页写过的存档

游戏暂停后，另一个标签页仍可能写入同一游戏的存档。此前，导入桌面存档和从备份选择目录时，只根据当前会话已知的名字处理同名文件。如果另一个标签页已写入 `Slot.KDT`，此时导入的 `slot.kdt` 可能落成第二个文件，重开游戏后脚本按其他大小写找槽位就会产生歧义。

现在，浏览器在同一个 IndexedDB 写事务中读取当前槽位、核对名称与目录冲突，并提交整批文件。同名槽沿用已经持久化的拼写。跨游戏版本复制界面也按存储层实际使用的大小写规则列出来源目录。托管用例模拟导入前有另一连接写入文件，核对成功导入和库内重开时的文件数、名称与字节，并覆盖发生目录冲突时整批回滚。[合并实现](../../src/engine/storage/save-overlay.ts) · [备份迁移验收](../../tests/library-browser/save-backup-migration.spec.ts) · [历史版本复制验收](../../tests/library-browser/save-transfer.spec.ts)

## MIDI 音量和表情控制

MIDI 乐谱可以分别用 CC7 调节声道音量、用 CC11 控制乐句渐强或渐弱。在本项目参考的 Microsoft GS/DLS 合成器中，两者分别作用于增益。此前 Web 合成器作线性相乘，减半后的乐句比参考设备更响。本批在合成器里分别使用两路控制值对应的平方增益，沿用 KRKR 对游戏音量和 MIDI 消息的整数缩放。验收比较持续音符的左右声道采样、控制器重设以及玩家点击后的实际音量。[参考合成器](https://github.com/microsoft/MIDI/blob/4db4520bd0e95ed224bb4458ad810091df783aac/src/in-box/Libs/MidiSynthLib/SynthEngine.cpp#L1674) · [采样验收](../../tests/conformance/midi-volume.test.ts) · [浏览器音量验收](../../tests/browser/midi-volume.spec.ts)

## 已取回的托管结果

第 200 批的独立 Chromium 书签互通报告有 4 项通过、0 项跳过。Asyncify 和 JSPI 都能从原版 SDK 的同一份 2,244 字节书签恢复宏参数与调用栈、继续剧情、写出新书签，并在刷新后读回。该报告使用带观测代码的 KAGParser 场景。第 200 批另外三项独立浏览器发布兼容作业在类型检查阶段失败，后续完整游戏流程跳过。[原版书签互通作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323878569)

第 207 至 209 批实现仍待 GitHub-hosted Actions 验证。本轮确认远端分支指向第 206 批提交 `be3c897`，SSH 推送认证被拒绝。
