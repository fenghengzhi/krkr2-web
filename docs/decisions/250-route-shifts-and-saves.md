# 第 250 批　剧情标志的移位与跨后端读档

## 从两个方向核对位运算

[第 241 批原版记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17181224913)中，Windows 2.32r2 进程版本为 `2.32.2.426`，正常退出。`integer/native.json` 收齐 140 个整数、12 个条件编译值和 9 个边界值及其文本重存。原版结果与当时预期有 11 处不同。`integer/web.json` 里源码和字节码都能读回并重新保存原版的三组数值，直接在 Web 上计算却出现相同的 11 处偏差。

| 表达式或赋值 | 2.32r2 | 第 241 批 Web |
| --- | ---: | ---: |
| 最小整数 `>>= 63` | 1 | −1 |
| 最小整数 `>>>= 63` | −1 | 1 |
| −1 执行 `>>>= 1` | −1 | 9223372036854775807 |
| `37 << 64` | 0 | 37 |
| `37 << 65` | 0 | 74 |
| `1 << -1` | 2147483648 | −9223372036854775808 |
| 最小整数 `>> 64` | −1 | −9223372036854775808 |
| 最小整数 `>>> 65` | 0 | 4611686018427387904 |

前三行分别发生在局部变量和字典字段上，一共 6 项。另外 5 项是越界计数。这里的最小整数为 −9223372036854775808。

原版[词法器](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/tjs2/tjsLex.cpp#L1332-L1337)按运算符识别两种赋值，但[语法文件的记号别名](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/tjs2/syntax/tjs.y#L80-L82)与[赋值规则](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/tjs2/syntax/tjs.y#L567-L569)交叉对应。因此 `>>=` 进行无符号右移，`>>>=` 保留符号。普通表达式 `>>` 仍保留符号，`>>>` 仍补零。[Web 编译器](../../third_party/tjs2/bison/tjs.y)在生成赋值节点时选择对应操作。已有 TJS2 字节码的 SAR 和 SR 指令仍按原操作执行。旧版 Web 编译的脚本若要采用修订后的赋值规则，需要从源码重新编译。

[原版运算代码](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/tjs2/tjsVariant.h#L1034-L1052)取 32 位移位计数。原版编译器越界时的行为不能由 C++ 源码单独确定。[本批实现](../../third_party/tjs2/tjsInteger.h)将计数转成有符号 32 位。非负计数达到 64 时左移与无符号右移返回 0，保留符号的右移返回符号扩展值。负计数使用低 5 位。这一推广以表中观测为依据，其余计数仍须与原版逐项核对。

## 恢复选章用例

原版和 Web 在 `flags-east`、`flags-west` 都报告 `Expected flag tag choose`。两份原版书签未生成。原版 KAG 匹配 168/170，Web 匹配 338/346，其中四项失败是源码和字节码均缺少两份可导入书签。另一组普通字典的四种释放时点已全部观测，Web 两种模式合计 8/8 匹配。

同一报告里的 `rewind-lines` 证实，`ignoreCR` 开启时行尾反斜杠会成为正文。原选章脚本同时开启了该模式并在宏定义后写入反斜杠。[修订后的场景](../../tests/helpers/kag-route-flags.ts)保留换行，去掉多余的字符，仍要求第一项就是 `choose`。[单独的宏用例](../../tests/helpers/kag-modes.ts)检查两种模式的字符差异。KAG 正文解析规则保持原样。

两条路线把第 63 位、第 53 位和低八位编号 37 或 38 写进同一个整数。读档时用普通表达式和两种右移赋值核对高位，再核对被调用剧本、返回后的宏参数与路线。源码和字节码仍须读回原版书签。

## 第 250 批验收

- [Linux 侧](../../tests/native/tjs-integers.cpp)用 128 位整数计算对照，启用未定义行为检查。保留原有 256 组操作数和 1024 组常规移位，另查 336 组边界计数。记录在 `tjs-integers-native.log`。
- [扩展组](../../tests/helpers/integer-shifts.ts)有正负两个操作数、27 个计数、3 种移位和 6 种写法，合计 972 个数值。按乘除法生成独立预期。常量、运行时表达式、局部变量、固定名和动态名字段、属性访问器均需检查。`integer/native.json` 和 `integer/web.json` 分别保留原版、源码、字节码、文本重存与导入结果。原有三组独立保留。
- [跨后端读档](../../tests/probes/route-transfer.ts)在同一托管任务内依次建立两个独立会话。读档方只取得引导脚本、剧情文件和写入方保存的文件，必须加载已有字节码。Asyncify 和 JSPI 分别充当写入方，检查文本、KBAD、两条剧情路线、全部移位结果，比较关闭前后的文件摘要和句柄。结果在 `node-reports/route-transfer.tap`。
- `game-route-flags.tap`、`game-loading-and-playback.tap` 和 [XP3 选章](../../tests/browser/kag-route-flags.spec.ts)分别检查游戏脚本读档、KAG 回归和实际点击、刷新以及画面颜色。上述新检查均待托管结果。

## 第 241 批其他已发布报告

[第一次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363)对应 `606696a4b9b99de6d8d6ac6d2d70ff6cfa595fa2`，取回时仍在执行。此次核对 42 份归档，SHA-256 与发布值一致。第 242 至 249 批当时均在排队。

- [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17182523093)已记录 256 组操作数和 1024 组常规移位匹配。[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17180423858)在三处报告 `mixedCddaGame` 导出缺失。20 份普通浏览器报告均在加载模块时遇到同一错误，用例实际执行零项。独立清单 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17182717628)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17182566842)、[WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17183250861)各缺 32 项。第 242 批已补导出，等待验证。
- [Node 主套件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17181824739)共 5008 项，4977 通过、27 失败、4 跳过。相较[第 240 批](246-midi-clocks-and-object-release.md)多出的四项失败均为上述 KAG 选章问题。五份 JSPI 专项合计 60 通过。[游戏专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17181423423)共 29 份 TAP，1477 通过、19 失败。两套计数有重叠。
- [直接运行时](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17182017956)三浏览器两后端均停在菜单子项是否持有父项的断言。独立离线验收 [Chromium 23 项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17182007886)、[Firefox 23 项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17182612292)、[WebKit 22 项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17181623742)通过。[真实窗口切换](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17181399563)25 项和 [ERI DCT 浏览器对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17183560107)4 项通过。
- [原版配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17180779308)12 项匹配，启动脚本模式未执行。[光盘搜索](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17183395526)、[注册表](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17182880041)及 [Web 存档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17182067447)的[原版读回](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17183006027)匹配。[Wine 声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17182446660)72 项匹配，另有三种缓冲配置的排队计数与前两个标签均匹配。
- [旧影片转换](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17182942400)26 项通过、1 个文件级失败，分片继承检查 4 项通过。[独立 UDF](https://github.com/fenghengzhi/krkr2-web/actions/runs/50177364363/artifacts/17181827707)的 2.01 VAT 和策略 4096 DVD 完成，1.02 WORM 制盘空间不足，1.50 VAT 有 Web 读回但 Linux 无法挂载。这些问题在[第 245 批](245-standalone-video-cd.md)另有后续检查。
