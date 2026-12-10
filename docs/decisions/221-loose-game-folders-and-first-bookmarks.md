# 第 221 批　导入游戏文件夹并在空目录首次存档

## 首次保存

原版 KAG 游戏可以预先建好 `savedata/Chapters/`，让玩家第一次保存时就能从对话框中选到它。此前拖入整套游戏时，浏览器已经枚举到这个目录，播放器却只将文件交给了会话。只有目录内已经有文件的玩家能看到它。现在导入会保留无法从文件路径推断出的目录，游戏的文件选择器可以直接列出它们。目录以相对路径保存，不占用虚构的游戏文件或书签文件。[目录导入](../../src/app/game-file-drop.ts) · [路径校验](../../src/engine/storage/import-directories.ts)

“选择文件夹”在浏览器提供目录句柄时从玩家的点击打开只读选择器，并使用与拖入文件夹相同的目录枚举。只提供文件列表的浏览器仍可导入文件和它们的父目录。完全空的子目录需要浏览器实际提供目录项。[浏览器目录选择接口](https://developer.mozilla.org/en-US/docs/Web/API/Window/showDirectoryPicker) · [文件列表的相对路径](https://developer.mozilla.org/en-US/docs/Web/API/HTMLInputElement/webkitdirectory)

## 从游戏库重开

游戏库把目录记在这次导入的完整记录中。关闭或刷新后，播放器从持久化的游戏资源和目录记录恢复目录树。已有文件及所选项目相同时，存档标识沿用旧值。旧库条目仍按已有文件恢复，在支持目录枚举的入口重新导入同一项目即可带上此前缺失的空目录。[游戏库记录](../../src/player/library/records.ts) · [导入与重开](../../src/player/library/service.ts) · [会话准备](../../src/workers/session.worker.ts)

当玩家从同一次导入中选了 ZIP 里的游戏，包内目录由该 ZIP 的索引决定。发行包旁的同名空目录属于外部文件夹。合并分卷或把外置补丁放到程序目录后，如果文件占用了原本的目录路径，播放器会在挂载时报告冲突。[项目选择](../../src/engine/storage/distribution.ts) · [松散目录、归档与补丁验收](../../tests/conformance/loose-directories.test.ts)

## 托管验收

游戏库路线使用原版 KAG 的具名书签菜单。验收先在空的 `Chapters/` 中保存进度 7，再推进至 99。写入游戏库后移除作为输入的测试目录，刷新重开。此时必须仍能浏览从未写入文件的另一个空目录、逐字节读出原书签，并通过游戏菜单恢复到 7。托管浏览器使用站点私有文件系统中的真实目录和文件，目录句柄通过受控输入交给播放器。[书签游玩验收](../../tests/library-browser/kag-named-bookmarks.spec.ts) · [持久化与恢复验收](../../tests/conformance/library-resume.test.ts)

原版声音对照另外记录一个后续兼容问题。游戏在配乐暂停时定位到另一乐句，恢复后可能仍先收到定位前已排入缓冲的标签。验收记录暂停起播、定位、恢复三个阶段的播放状态和游标，再记下首个标签。需要取回原版实际结果，才能确定 Web 播放器应当怎样处理这段缓冲。[原版定位代码](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L2996-L3004) · [原版 SDK 观测](../../tests/probes/sli-sdk.ts)

目前远端最新一次运行仍为第 206 批，结论为失败。第 207 至 221 批尚待推送和托管验证。[第 206 批 GitHub Actions 运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/48229951649)
