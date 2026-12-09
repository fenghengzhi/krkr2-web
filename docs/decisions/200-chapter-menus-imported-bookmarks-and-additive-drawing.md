# 章节菜单、版本间存档复制与图层绘制

## 在画面边缘选择章节

游戏可以通过 `MenuItem.popup` 指定菜单的客户区坐标、对齐方式和可用于选择的鼠标按钮。原版把坐标转换为屏幕坐标，再把标志传给 Windows。Web 播放器现在先根据菜单实际宽高对齐，再让整个菜单落在可用视口内。打开多层菜单时，每一级都可根据剩余空间向左或向右展开，也可独立滚动。[KRKR2 弹出菜单](https://krkrz.github.io/krkr2doc/kr2doc/contents/f_MenuItem_popup.html) · [Windows 菜单标志](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-trackpopupmenuex)

使用 `tpmRightButton` 的游戏可用鼠标右键进入子菜单并选择，也可在游戏画面按住右键、拖到菜单项再松开。托管用例从两个对角打开章节选择器，检查玩家实际能点到菜单项，先留在标题，再通过菜单把剧情进度从 7 推进到 99。另查缩小窗口、取消、游戏仍持有鼠标捕获时的拖选，以及默认菜单只接受左键的行为。[章节操作](../../tests/browser/kag-menu-access.spec.ts) · [按住右键打开菜单](../../tests/browser/menu-modal.spec.ts)

## 迁移旧版本存档时保留桌面版的进度

玩家导入的发行目录可能已经包含玩到一半的存档。此前从旧版复制存档时，默认的同名检查只考虑浏览器已经写过的文件。现在也在目标游戏的实际存档目录查找同名文件，沿用游戏读取时的大小写规则。选择保留时只查文件名，选择替换时才写入旧版本的内容。托管验收用原版 KAG 生成进度分别为 99 和 7 的书签，检查两种选择以及重开游戏后的读档结果。[游戏库存档验收](../../tests/library-browser/save-transfer.spec.ts) · [存档复制实现](../../src/engine/storage/save-overlay.ts)

## 避免重复绘制透明特效时背景变暗

原版 Windows 的普通加算 Alpha 位图绘制会保留透明黑像素后面的颜色。此前 Web 的逐像素算法有时会把背景的非零颜色分量减 1，反复绘制时，即使精灵边缘完全透明也会留下暗痕。本批对照固定版本的扫描行实现，处理整数舍入、不透明像素对和保留遮罩的情形。[原版扫描行](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/IA32/addalphablend.nas) · [Web 扫描行](../../src/engine/graphics/additive-row.ts) · [图层对照](../../tests/helpers/layer-alpha-rows.ts)

普通窗口中显示此类子图层时也使用相应的整数运算。托管验收点击游戏按钮，分别检查连续绘制 32 次的特效和作为独立子图层显示的特效，把整幅 320 × 112 画面与预期像素比较。[实际游戏画面验收](../../tests/browser/layer-alpha-rows.spec.ts)

## 已取回的托管结果

第 190 批 Firefox 第 3 分片报告 332 项，310 项通过、22 项失败。其中两项是远程游戏请求次数断言，十二项在切换影片音轨时定位失败或发现时间线不同。相关修订在后续批次排队。另有八项切换配音时超时，候选影片已解码 72 帧，浏览器仍未报告有新画面呈现，原因待查。取回时第 190 批仍在运行，第 191 至 199 批仍在排队。[Firefox 分片报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/48195012058/job/147973735495)

第 200 批实现提交 `e425384` 的托管验证已登记，初始状态为 `Waiting`。结果留到下一批取回。[第 200 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709)
