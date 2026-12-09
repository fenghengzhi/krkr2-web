# KAG 章节切换、书签与旋转字幕

## 章节正文与书签

KAG 游戏可以在标签或内联脚本回调中打开另一章，读取开头的章节标识，再显示正文。原版返回回调后沿用脚本留下的字符位置；此前 Web 会回到行首，可能把标识字符显示成对白。现在普通正文从回调留下的位置读取，内嵌表达式和宏按进入回调前的位置展开。验收从目录页进入新章，分别核对可见正文 `NOON` 和表达式生成的 `Noon`。[原版行扫描](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1076) · [章节验收](../../tests/helpers/kag-routing.ts)

原版书签会保存最近展开的行文本，并单独记录解析器是否仍在读这一行。Web 现在也保留这两项信息。新增场景从正文进入附录，将书签写入文件，清空解析器，再读档并返回正文。验收同时核对调用者书签中的 `Dawn`、附录中的 `Map` 和返回后的 `HOME`。[原版书签字段](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L606) · [Web 解析器](../../src/engine/kag/parser.ts)

## 字幕与光标

Firefox 旧报告中，旋转 90° 的删除线边角读到透明度 38，参考图为 40。系统字体绘制直角时现在使用精确的 0、1 和 −1 旋转系数，位图边界计算使用同一组系数。验收用独立矩形描出装饰线，逐字节比较 RGBA，同时记录浏览器原先的旋转结果。字幕场景新增 90°、270° 两次实际点击切换，旧差异是否消除仍待托管结果。[字体绘制](../../src/backends/text/browser/graphics.ts) · [字体像素验收](../../tests/browser/font-backend.spec.ts)

另四项 Firefox 光标用例在影片调色后截到了宿主页面文字。每轮现在都重新测量游戏画布的位置，再由游戏的 F6 处理函数放置光标并核对热点和像素。[光标验收](../../tests/browser/custom-cursor-composition.spec.ts)

## 本次取回的结果

第 187 至 189 批的 Chromium 第 3 分片通过 330 项、失败 2 项。两项都已选中章节 7 并写出书签；服务器收到 3 个完整的 HTTP 206 响应，已覆盖远端剧本。旧验收要求至少 4 次请求，提前结束了刷新读档场景。现在直接核对日期条件、实际传输字节、启动脚本与章节资源的字节范围。重开后仍须读回原书签并验证剧情进度。[第 3 分片](https://github.com/fenghengzhi/krkr2-web/actions/runs/48192809837/job/147930469479) · [远程读档验收](../../tests/browser/remote-date-game.spec.ts)

同批第 4 分片通过 357 项、失败 8 项、跳过 4 项。四项空间声音验收将 TJS 返回的实数零 `+0.0` 按整数字符串比较，尚未执行到录音。新版按数值检查脚本和混音器的三维坐标，并继续核对七个阶段的实际声音。另四项过场验收中，解码器已呈现时间戳为 0.166667 秒的红色首帧，两块暂停的游戏图层仍显示原画面。原版只在播放状态下交付图层更新。新版分别验证打开后保留的两块标题画面、显式定位后的双图层像素，以及通过游戏按钮切换两条语言音轨。样片在 2 秒处再次出现红色，新增 2.5 秒的绿色画面用于区分实际跳转。[第 4 分片](https://github.com/fenghengzhi/krkr2-web/actions/runs/48192809837/job/147930469583) · [原版影片图层更新](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/VideoOvlImpl.cpp#L679)

第 187 至 189 批取回时仍在运行。三种浏览器的原版 KAG 兼容作业均已通过，WebKit 离线应用作业失败。第 190、191 批在本次快照中均为 `pending`。[第 187 至 189 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/48192809837) · [第 190 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/48195012058) · [第 191 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/48197036028)

第 192 批实现提交 `3fdc46d98ecbb7e1227b17350299caafc0bffc04` 已推送。托管运行登记时为 `pending`，结果留到下一批取回。[第 192 批托管运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/48198736519)
