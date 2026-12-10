# 第 218 批　首次保存书签与章节菜单状态

## 从游戏包进入空的存档目录

有些发行包会预先创建存档子目录。例如，ZIP 中有 `Release/savedata/Chapters/` 这一项，目录内还没有存档。此前导入只保留文件，原版 KAG 第一次打开保存对话框时就找不到这个目录。现在 ZIP 索引单独记录实际的目录项，选作发行包时把它们挂到游戏目录，从游戏库重开时再根据原包恢复。空文件仍作为文件读取。若 ZIP 是游戏内打开的素材包，目录可浏览，包内内容仍只读。[ZIP 索引](../../src/formats/zip/archive.ts) · [发行包选择](../../src/engine/storage/distribution.ts) · [目录选择器验收](../../tests/browser/storage-selector.spec.ts)

新游戏库验收使用没有占位文件的 `Chapters/`。玩家在原版 KAG 菜单里进入空目录，用日文文件名保存进度 7，再把游戏推进至 99。刷新后从游戏库重开，回到该目录，双击书签，核对恢复后的章节和进度，也逐字节比较书签内容。两项验收分别使用 Asyncify 源码和 JSPI 字节码。[首次保存和重开读档](../../tests/library-browser/kag-named-bookmarks.spec.ts)

目录查询还修订了一个会截断本地化文件名的问题。浏览器已有的大小写匹配可将不同长度的拼写视为同一目录，例如 `İ` 和 `i` 加组合点。现在按实际存储路径的分隔符取子项，列举目录、登记 AutoPath 以及打开书签时都保留原来的文件名。不同目录同时匹配时，精确拼写优先。[资源解析](../../src/engine/storage/resolver.ts) · [松散文件、归档与存档覆盖的对照](../../tests/conformance/lazy-archives.test.ts)

## 剧情脚本启用章节菜单

原引擎给 `MenuItem.enabled`、`visible`、`checked` 和 `radio` 赋值时使用 TJS 的布尔转换。游戏把实数进度 `0.5` 赋给菜单状态时，原版将其视为真；此前 Web 版会截成整数 0，导致已解锁的菜单项仍被禁用或隐藏。新增 SDK 和 VM 对照涵盖实数、字符串、对象与单选组，浏览器路线继续用真实菜单打开章节、保存和载入。[原版 MenuItem 接口](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/MenuItemIntf.cpp#L350-L470) · [菜单值对照](../../tests/helpers/window-option-booleans.ts) · [原版 KAG 菜单验收](../../tests/browser/kag-menu-access.spec.ts)

## 已取回的结果

第 200 批 Firefox 游戏库报告为 139 项通过、1 项失败。该失败已经完成刷新重开并显示第二视频轨，随后游戏等待 3 秒处的目标帧时超时。第二轨的所有画面颜色相同，截图无法确认定位进度。第 203 批已增加逐阶段的媒体事件记录，仍需新托管结果确定原因。[第 200 批 Firefox 游戏库作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323880382)

远端最近的提交仍为第 206 批 `be3c897`，该次运行结论为失败。第 207 至 218 批均待推送和托管验证。[第 206 批运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/48229951649)
