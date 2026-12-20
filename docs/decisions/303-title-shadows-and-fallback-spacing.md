# 第 303 批　大字阴影与替补字形的步长

本批代码和新样本待 GitHub 托管验证。下文分别记录实际游戏的文字绘制、独立的 Canvas 对照，以及此前提交已经取得的结果。

## 大标题和描边

[原版字符处理](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/LayerBitmapImpl.cpp#L591-L624)按半径的绝对值扩大字框，按有符号的宽度移动原点。[预渲染字体](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/LayerBitmapImpl.cpp#L924-L971)也走这条路径。[原版整数阴影](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/tvpgl.c#L9773-L9889)先用整个核计算整数比例，然后逐个偏移确定强度。每个输入覆盖值乘上强度后先向下取整，再累加到上限 64。

例如，1024×1024 的 TFT 字框以宽度 4 绘制时，原先会为 69 个偏移计算 72,351,744 次操作。即使字框绝大部分透明，网页端也会在绘制前抛出 `Glyph shadow work exceeds 64 million samples`。

[字形处理](../../src/engine/graphics/glyph.ts)沿用 67,108,864 的单字工作量上限。先按完整权重和归一化，再跳过连满覆盖也不会贡献任何值的偏移。如果剩余逐点计算仍超出上限，改按每行相同覆盖值的连续区间处理。

- 一个区间在给定偏移下的贡献相同。按原式对单个像素取整，把这个整数加在区间左端，再从右侧第一个像素扣除。输出前沿行累加。所有实际贡献非负，逐次饱和与最后一次饱和等价。65 级覆盖和普通 8 位覆盖分别处理。
- 临时差分表只保存直径所需的行，额外留一列表示恰好结束于行尾的区间。输出一行即清空复用。输入、输出扫描和每对端点写入都计入上限。过于零碎的图案仍可能失败。全零阴影保留扩展后的字框与原点，以便正确处理裁切和 `imageModified`。
- 运算会在输出行和长循环之间让出执行权。零宽度的强度调整也分段执行。中途停止不会把半张阴影放入字符缓存。

## 自带字体缺字时的间距

[原版抗锯齿与步长](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/LayerBitmapImpl.cpp#L999-L1116)分开计算放大的轮廓与原字号的绘制步长。此前使用 `res4` 或 `res8` 时，Web 会用游戏字体对缺字报告的一个字号宽度推进，而普通绘制会使用实际替补字形的步长。举例来说，测试字体在 20 像素下缺少全角空格，绘制时使用的空格步长为 7 像素，抗锯齿模式曾使其后的文字多向右移动 13 像素。

[浏览器字体后端](../../src/backends/text/browser/graphics.ts)对放大后的替补字形额外返回原字号的步长。普通缺字使用浏览器后备字族，空白、代理码元和非字符沿用文件字体的默认字形。横排和竖排分别保留原有的朝向。[字体服务](../../src/engine/graphics/fonts.ts)仅在缩小采样时使用这个值，普通绘制仍用实际位图的步长。`getTextWidth`、`getGlyphDrawRect`、TFT 自带的位移与原有字体查找顺序保持不变。浏览器提供的具体字体和轮廓仍与系统有关。

## WebKit 第 2 组

[第 293 批最后一份普通浏览器日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17389345709)属于提交 `3d5f9c078cf2cecd0e75e0c3b22215356406cc71` 的首次运行。225 项计划、开始和结束编号一致，224 项通过，1 项失败，无重试。[详细报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17389076512)中的 `font-backend-result` 显示，字号 24、45 度、仅下划线、阴影开启，返回范围为 `(-8,-29,60,62)`，基线为 26。512×512 图上只有 (275,275) 一处不同。参考是 `[110,132,154,209]`，实际是 `[109,132,154,209]`。返回范围边缘和范围外均没有遗漏墨迹。此处测量的是 Canvas 自身的文字阴影。实际 `Layer.drawText` 会先取得无阴影轮廓，再执行上文的整数计算。

[Worker 用例](../../tests/browser/font-backend.spec.ts)保留居中参考和移动原点后的整图读回。对有阴影的 40 组，在同一张未改动的参考画布上再从零点按返回的宽高读回，同时在同尺寸的独立画布上重画。两个同尺寸结果的 RGBA 必须逐字节相等，且旧整图读回与新读回的透明度必须一致。外部区域保持原整图对照，内部用与后端相同的读取范围比较全部颜色。`shadowReads` 记录每种差异和前 16 个例子。没有设置颜色容差，尚不能确定上述差异是否来自读回范围。

归档已核对 GitHub 发布的 SHA-256。内部 `trace.zip` 的 SHA-256 为 `040b6831aef7d644632e93fa167d5a6414930c1b306260ba688436b6326a68e9`，`font-backend-result` 为 `a7f0f4e401fe901acfb2c9ce44bbea37b5f75f3f433a8024a9c37f1763112228`。

## 托管结果

**[第 293 批 Tests 377](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676) 最终失败。** 82 个作业中 59 个成功、20 个失败、3 个跳过。普通浏览器已收齐 20 组，游戏库已收齐 5 组，离线应用已收齐 3 组。按浏览器、文件和完整用例名核对，各套件没有重复记录。

| 浏览器 | 普通通过 | 普通失败 | 普通跳过 | 游戏库通过 / 合计 | 离线通过 / 合计 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium | 1837 | 2 | 4 | 244/244 | 23/23 |
| Firefox | 1836 | 6 | 1 | 242/244 | 23/23 |
| WebKit | 1831 | 11 | 1 | 244/244 | 22/22 |
| 总计 | 5504 | 19 | 6 | 730/732 | 68/68 |

- 普通浏览器中，视频相关 10 项失败，切换焦点后的声音 6 项失败，字体 3 项失败。Chromium 和 Firefox 的字体问题是同名字体替换，见[第 294 批修改](294-kag-console-and-font-replacement.md)。旧版 `mapped-text`、`glyph-resampling`、`text-decoration` 和 `vertical-decoration` 各通过 12/12。游戏库两项失败均为 Firefox 低内存组合游戏的入口路径查询，见[第 298 批](298-dialogue-fonts-and-fragment-addresses.md)。
- 独立兼容清单的 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17381231111)、[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17381335937) 和 [WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17380604357) 各通过 32/32。三个兼容作业都在类型检查失败。保留已记录的独立 UDF、Windows 原版声音、书签调试日志差异和 Node 集成作业退出码 143。

**[第 274 批 Tests 358](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301)** 提交 `339fecab`，取回时还缺 WebKit 普通第 1、2、4、6、7、8 组和游戏库两组。普通浏览器 14/20 组共 3848 项通过、112 项失败、5 项跳过。游戏库 3/5 组，453 项通过、17 项失败。离线应用 68/68 通过。

- 新收到的 [WebKit 第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17387859428)和[第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17388896418)分别为 199/219、225/226 通过，[离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17389150962)为 22/22。三份报告均已核对运行、提交、构建、计划及开始和结束的编号，无重试。第 3 组宏书签、动态目录、章节返回、路线标志和对白单元各失败 4 项。第 293 批三个浏览器里这五个文件分别通过 12、12、12、12、24 项。
- [第 5 组详细报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17388598453)中，另一页占满存档限额后，第一页等待 12 秒仍显示 3 个待保存文件，用例期待 2 个。此时还没执行后面的导出和数据库核对，不能据此判断写入丢失。内部跟踪文件 SHA-256 为 `844aa5f68a604473065fd032eee798cef228a2a0fe5bc0f9cbae3d1694117843`。[第 287 批](287-dialogue-video-and-save-recovery.md)把游戏存档和日志分开显示。第 293 批的 [WebKit 报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17383304589)已通过这两项导出场景，三个浏览器合计通过 6/6。

**[第 294 批 Tests 378](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806)** 提交 `a55206def1e154b2eed41870906a1d6c536b0696`，取回时仍在进行。[类型检查作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/job/156392232957)成功，[工具日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17389181271)已取回。构建和两项光标作业当时尚无终态。

- [Windows 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17389530475)的 `transition/comparison.json` 已有序收齐 193/193，含映射字体 13/13，没有证据错误。观察文件 SHA-256 为 `0add8675b15af589ac6e8d4abc529bde59c3612fd6a339af9bb089a4a93120fc`。尚不含本批的新字形。
- 同一归档的 `sli/comparison.json` 有 55/72 匹配。其余 17 条均记录 `DirectSoundCreate failed./HR=88780078`。在 [Wine](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17388244317) 下声音观察 72/72 匹配。分别保留两个平台的结论。
- [第 302 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50683157295)提交 `079a0aa8` 仍待调度。第 275 至 283 批、第 295 至 301 批也仍在排队。没有用旧提交的通过项替代新提交的结果。

## 下一轮核对

1. [字形计算](../../tests/conformance/glyph.test.ts)以手工列出的半径 5 权重逐个像素叠加，核对 920×800 输入的全部扩展像素、覆盖等级、正负宽度、边界、取消和复杂度上限。[步长](../../tests/conformance/glyph-resampling.test.ts)检查缓存、横向和纵向位移、阴影及关闭抗锯齿。检查 `game-low-memory-and-dialogue.tap` 和 `game-lettering-and-openings.tap`。
2. [标题样本](../../tests/helpers/title-shadow.ts)用单像素定位基线。读回前景、轮廓和阴影叠加处的 46 组颜色及透明度。[Windows 对照](../../tests/probes/transition-sdk.ts)应有 `title-shadow-0` 至 `title-shadow-2` 三项。核对文件和脚本摘要、实际观察顺序及原版退出状态。
3. [游戏会话](../../tests/integration/mapped-text.test.ts)和[浏览器点击](../../tests/browser/mapped-text.spec.ts)复查首次显示、换色与偏移、清理缓存后负宽度重画。三次都按独立计算逐字节核对 192×160 RGBA。检查源码、字节码与退出时释放资源。
4. [双行标题](../../tests/browser/glyph-resampling.spec.ts)先画一整行包含缺字、全角空格和文件字体轮廓的文字。清理后按原字号的替补字宽分别绘制下行，与上行比较所有像素。另查 Worker 横竖排的 32 条替补步长记录、40 组阴影读回和原有的无阴影斜线对照。

本批等待托管报告，不实时轮询。跳过、中断、排队和缺少报告均不计为通过。
