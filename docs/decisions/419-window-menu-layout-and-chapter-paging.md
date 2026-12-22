# 第 419 批　缩放窗口里的长章节菜单

本批实现和新增用例等待 GitHub 托管验证。

## 窗口菜单栏的可用空间

[原版 MenuItem](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/MenuItemImpl.cpp#L25-L85)把窗口的根菜单交给 VCL，菜单点击进入输入队列。脚本还可以单独调用 [TrackPopupMenuEx](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/MenuItemImpl.cpp#L221-L244) 等待选择。网页端同样保留两种入口。展开菜单栏不会产生脚本弹窗请求。

[游戏窗口](../../src/app/game-windows.ts)可能整体缩小，还可以设置[不规则窗口区域](../../src/app/window-region.ts)。此前菜单栏的下拉列表在窗口内部绝对定位，多级菜单始终向右展开。长列表没有自己的滚动区域，按 End 可以把焦点送到被裁掉的章节。

- [菜单布局](../../src/app/game-menu-layout.ts)用手动弹出层把展开的第一层列表放到浏览器顶层。菜单节点仍在原来的 `details` 里，事件仍归原窗口，脚本重排时保留已有按钮。标题下方放不下且上方空间更多时向上展开。按可用空间限制高度，最长为视口的 70%。窗口移动、缩放、页面滚动和菜单重排后重新定位。
- 菜单栏和单独弹出的列表共用[子菜单定位与滚动样式](../../src/app/styles.css)。每级有自己的滚动区域，空间不足时可向左展开。用户滚动父列表使标题完全离开可见范围时，收起相应分支。旧浏览器没有 `showPopover` 时，按窗口边框和缩放比例换算坐标。这条路径仍可能受到窗口本身的裁剪限制。
- [菜单操作](../../src/app/game-menus.ts)按实际行高处理 Page Up 和 Page Down。分隔线和锁定章节占用空间，只能选中可用的命令，翻到首尾后停下。游戏注册的快捷键优先。更新列表时，插入一批锁定章节虽不改变可选项中的序号，也会移动按钮。此前可见的选择仍应显示在列表内。
- 切换标题、收起上级或转入独立弹窗时清除旧分支的展开状态。收起后的命令即使仍有 DOM 引用，也不接受迟到的点击。拖动已经展开标题时，继续遵守[弹窗拖选](../../src/app/game-popup.ts)对随后一次点击的取消。

这些尺寸和翻页规则是浏览器适配，未测量 Windows 系统菜单的逐像素布局。

## 新增验证

[菜单宿主](../../tests/browser/menu-modal-host.spec.ts)在缩放为 72% 且裁剪过的窗口中，展开各有 48 项的两层列表，移动窗口并缩小视口。检查面板方向、按钮可见性、中心点命中、实际鼠标选择和返回焦点。另在禁用 `showPopover` 的页面中检查 80% 缩放时的第 60 章。其余场景检查收起三层后重开、迟到的点击、切换窗口、两种菜单的翻页和重排，以及快捷键 `PgDn` 的优先级。

[原版 KAG 模板用例](../../tests/browser/kag-menu-rebuild.spec.ts)使用自编的路线和菜单。用 Alt+Z 打开菜单栏，向右展开、翻页、按 End 和 Enter 选择第 32 项。用菜单保存进度 7，点击剧情中的 Change 切换到进度 99，再从菜单读回。要求回到 `*checkpoint`、进度 7、两个链接和一次选章记录。控制台只读取状态。源码和字节码分别在 Asyncify 和 JSPI 下运行。[第 408 批](408-chapter-popup-edges-and-bookmark-selection.md)的独立弹窗拖选与刷新后读档仍单独运行。

## 本次取回的历史结果

以下均为首次运行的快照。新增归档的 SHA-256 已与 GitHub 记录核对。浏览器按提交、构建和分组检查计划与结束事件，未执行的组不计为通过。

### [第 392 批 Tests 476](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033)　`da1f1393`　最终失败

新增 [WebKit 普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17581240062)，274/274 通过。累计核对 47 份归档。90 个作业中 65 个成功、15 个失败、10 个取消。[汇总作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/job/157918517720)失败。系统 WKWebView、WebKit 普通第 1、3、4、5、6、8 组、游戏库两组和离线应用均在执行步骤前取消。

| 范围 | 已收分组 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2174 | 6 | 6 |
| Firefox 普通 | 8/8 | 2176 | 9 | 1 |
| WebKit 普通 | 2/8 | 443 | 0 | 0 |
| 普通合计 | 14/20 | 4793 | 15 | 7 |
| 游戏库 | 3/5 | 530 | 0 | 0 |
| 离线应用 | 2/3 | 48 | 0 | 0 |

[Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17577192043)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17578332591) 和 WebKit 的 `kag-menu-access` 与当时的 `kag-menu-rebuild` 各 4/4。`kag-layer-order` 依次为 4/4、3/4、4/4。Firefox 的 JSPI 字节码画面差异见[第 418 批](418-window-output-recovery-and-picture-deadlines.md)。这些结果没有覆盖本批新增的菜单布局和存读档路线。

### [第 383 批 Tests 467](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779)　`c9eb4de3`　部分结果

取回时 89 个作业中 45 个成功、19 个失败、2 个取消、2 个跳过、12 个执行中、9 个排队。新增 7 份归档，累计 33 份。

| 新收普通组 | 通过 | 失败 | 跳过 | 失败时的观察 |
| --- | ---: | ---: | ---: | --- |
| [Chromium 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17580936754) | 427 | 4 | 6 | 长循环录音超时 |
| [Firefox 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17581520893) | 268 | 0 | 1 | |
| [Firefox 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17580593192) | 266 | 1 | 0 | 按住菜单下沿，未在 12 秒内滚到末尾 |
| [Firefox 5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17580297816) | 264 | 4 | 0 | 列车读档检查没有等到 `reopened` |
| [Firefox 8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17579828086) | 262 | 4 | 0 | 长循环录音超时 |

- 普通浏览器已收 5/20 组，1487 项通过、13 项失败、7 项跳过。后续改动分别见[录音上限](391-cutscene-audio-edits-and-chapter-scrolling.md)、[菜单边缘命中](408-chapter-popup-edges-and-bookmark-selection.md)及[列车读档](388-streamed-wave-bookmarks-and-cutscene-duration.md)。此前的离线应用 2/3 组共 48 项通过。
- [Node 集成清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17581275259)确认计划 296 个文件，收到 222 个，第 2 组没有 `node-files.json`，缺 74 个文件。[系统 WKWebView](https://github.com/fenghengzhi/krkr2-web/actions/runs/50981325779/artifacts/17579982330)的音乐前后台切换 6/6，每项记录七个阶段。

### [第 393 批 Tests 477](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750)　`90249151`　部分结果

取回时已列出 33 个作业，25 个成功、2 个失败、5 个执行中、1 个排队。核对了 6 份归档。

- [Windows 原版](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17582330174)的 ERI 49/49、KAG 252/252、透明转场 102/102。返回对象 22/23，`menu-construction` 四次错误构造均得到 `EAccessViolation`。转场与脚本 300/301，`video-arguments-first` 第 9 至 13 个字段同样出现该异常，第二轮 `video-arguments-changed` 匹配。声音 66/83，其余 17 项报告缺少声音驱动。
- [外部配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17580842034) 12/12，[游戏注册表](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17582380036)三行相符，[扬声器位置](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17581666709) 16/16，[低位深 PNG](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17582301030) 8/8。
- [工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/51028492750/artifacts/17581417409)只有 `modal-loop.test.ts` 第 55 行缺少参数的 TS2554，修订见[第 395 批](395-modal-cleanup-and-save-confirmation.md)。尚未收到[第 393 批](393-kag-branch-fields-and-chapter-returns.md)改过的 KAG 分支和跨文件返回的 Web 结果，也没有分拆后的集成第 2 组覆盖记录。

[第 418 批 Tests 502](https://github.com/fenghengzhi/krkr2-web/actions/runs/51138357489)取回时仍在排队。
