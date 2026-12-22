# 第 408 批　长章节菜单的拖选与读档

本批实现和新增场景待 GitHub 托管验证。下列数字为本次取回的较早提交结果。

## 在列表底部按住鼠标，为什么章节没有滚动

[第 391 批 Firefox 普通第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17560778574)在第一轮向下滚动时等待 12 秒后失败。[跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17561592364)的 `f45df` 场景保存了 `chapter-drag-events`。页面视口为 960 × 480，舞台宽 1000。菜单从纵坐标 144 延伸到 480，还能向下滚动 670 个 CSS 像素。

| 页面时间（毫秒） | 事件 | 坐标 | 按键位 | 浏览器报告的命中元素 |
| ---: | --- | --- | ---: | --- |
| 181 | 指针移动及鼠标移动 | 64, 166 | 0 | 第一章的文字 |
| 186 | 左键按下 | 64, 166 | 1 | 第一章的文字 |
| 214 | 指针移动 | 57, 470 | 1 | HTML |
| 214 | 鼠标移动 | 57, 470 | 1 | HTML |

鼠标离菜单下沿只有 10 像素，按键仍处于按下状态。两次移动都送达了页面，`elementFromPoint` 却只返回文档根元素。原实现无法找到可滚动列表，后续没有滚动事件。记录没有说明浏览器为何把该点交给根元素。

[弹出菜单](../../src/app/game-popup.ts)继续先检查指针的直接命中。仅在命中根元素时，才在相同横坐标向菜单内侧检查相距 16 像素的位置。候选列表必须属于当前弹窗，原坐标仍在其可滚动边缘内，方向也要吻合。命中其他控件、遮挡层或当前弹窗之外的列表时不启动滚动。保留原来的等待时间、速度与松手终止条件。

边缘检查只决定滚动哪一个列表。新露出的章节在鼠标再次移动前没有选中高亮。[样式](../../src/app/styles.css)限制滚轮在列表边界向外传递，避免父菜单或游戏页面在子菜单到达末尾时继续滚动。松手时按原坐标核对命令。若指针捕获把点击送回已被遮住的按钮，取消这次点击，下一次按下可重新选择。

## 本批覆盖

- [菜单宿主](../../tests/browser/menu-modal-host.spec.ts)保留第 391 批的视口、鼠标位置和等待期限，记录内侧命中元素、页面可用尺寸和实际滚动位置。另用有两层长列表的菜单控制根元素命中，验证遮挡、右键拖动、停止、重新点击和键盘选中末项。通过真实指针捕获检查松手前遮挡原按钮的情况。
- [原版 KAG 模板场景](../../tests/browser/kag-menu-rebuild.spec.ts)用 Shift+F8 打开 32 条路线，从第一项拖至底部，再移动到第 32 项松手。要求回调仅执行一次，进入进度为 7 的章节。调用模板的 `saveBookMarkToFile`，停止、刷新后使用 `loadBookMarkFromFile` 读回。检查当前标签、两个可用链接和脚本状态，读档时不再触发菜单命令。覆盖源码、字节码、Asyncify 和 JSPI。

## 取回的历史结果

### [第 391 批 Tests 475](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769)　`dfce8c39`

取回时 89 个作业中 55 个成功、9 个失败、15 个执行中、10 个排队。新增归档均核对 GitHub 发布的 SHA-256，浏览器分组的计划、结束事件和构建提交一致。

| 已取回的普通浏览器分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [Chromium 第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17562476155) | 433 | 0 | 6 |
| [Firefox 第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17560778574) | 269 | 1 | 0 |
| [Firefox 第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17562950454) | 268 | 0 | 0 |
| 合计 3/20 组 | 970 | 1 | 6 |

Chromium 长循环配乐的四项检查均通过。Firefox 的 `menu-modal-host` 有 20 项通过，另有上文的拖选失败。屏幕尺寸 9/9，图片预载 8/8。离线应用补收 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17561110449)，加上 [Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17560780547)，现有 2/3 组共 48/48。

[集成覆盖](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17560148572)确认 296/296 个文件、2411 项通过。[直接运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17560585774)在三种浏览器和两种后端下均通过。[系统 WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17558909787)的六组声音与标签切换记录均回到待机，未报告错误、丢失事件或存活会话，两种自动选择都使用了 JSPI。[过场独立检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17560071023)的旧影片转换、选轨与地址、定时文字分别为 38/38、57/57、4/4。

[上次已记录](407-short-voice-and-fragment-index-clocks.md)的工具类型检查、Windows 原版与对象返回对照、独立光盘检查和三项过场一致性失败继续保留。

### [第 379 批 Tests 463](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046)　`9132a4e1`

取回时 62 个作业成功、17 个失败、9 个取消，WebKit 普通第 3 组仍在执行。新增 WebKit 普通[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17560207947)通过 268 项、跳过 1 项，[第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17561796875)通过 255 项、失败 5 项、跳过 2 项。普通浏览器累计收到 14/20 组，4711 项通过、48 项失败、4 项超时、10 项跳过。游戏库收到 3/5 组 530/530，离线应用收到 2/3 组 48/48。

[第 8 组跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046/artifacts/17562086222)中四组长循环均记录到第五次按钮操作，后续的声音采集超时。[第 391 批](391-cutscene-audio-edits-and-chapter-scrolling.md)改过采集容量，还需取回对应 WebKit 结果。

另一项为 JSPI 字节码的章节关窗。关窗后与重开时导出的两份书签附件完全相同，都含 `7|seal,ticket,save`。页面从 1309756.656 毫秒开始刷新，1309802.863 毫秒又导航到相同地址，1309809.4 毫秒出现 `Importing a module script failed.`。异常没有地址或调用栈，具体模块不明。[第 399 批](399-session-loss-and-library-reconnection.md)已把该场景改为只刷新一次，保留了页面错误和存档断言。

第 380 至 387 批和第 392 至 [407 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51094297774)取回时仍待执行。未把缺报、取消或排队计为通过。
