# 第 354 批　对白字距和装饰线

本批绘制改动和新增检查等待 GitHub 托管验证。取回历史报告时，[第 353 批 Tests 437](https://github.com/fenghengzhi/krkr2-web/actions/runs/50879882115) 的提交为 `ae3f0e3d`，运行页显示等待调度。

## 逐字绘制

[原版 LayerBitmapImpl](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/LayerBitmapImpl.cpp#L1064-L1107)从常规字重取得绘制步长，粗体按字宽除以 50 取整再加一个像素的规则增加步长。斜排时，先把字宽投影到横纵两轴，再把两个分量分别向零取整。[下一字的起点](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/LayerBitmapImpl.cpp#L2438-L2472)按这个向量累加。

[Web 字体服务](../../src/engine/graphics/fonts.ts)逐个 UTF-16 单元放置字形。原先普通横排的下划线和删除线使用浏览器返回的当前字重的小数字宽。两个字之间可能露出背景，连续空格和粗体尤其容易看见。四倍和八倍采样时，放大后的字体还会再次按新字号计算粗体增量。

[浏览器字体后端](../../src/backends/text/browser/graphics.ts)现在按下列方式处理。

- 单个系统字形的装饰线使用实际绘制步长。整行的线使用同一字体基线。画布放大时先按原字号计算步长，再乘以放大倍数。横排、纵排和游戏字体缺字时的 Canvas 替代路径都采用这项规则。
- 斜线沿排版方向的边与下一字的整数起点对齐，线的偏移和厚度仍按原角度旋转。纵排直立字先区分字形方向和书写方向，避免把汉字底部当作下一字的起点。
- `getGlyphDrawRect` 按新线宽包含当前装饰，累计下一字仍按查询自己的常规字重步长。`getTextWidth` 的粗体增量继续取决于字格高度。保留独立 Canvas 整串排版、游戏文件中已有的 FreeType 轮廓和 TFT 位图。系统字体和抗锯齿效果依赖运行环境，本批没有取得 Windows 显示设备的像素对照。

## 托管检查

1. [单字装饰](../../tests/browser/font-backend.spec.ts)组合四个直角方向、两种字重、三种装饰和三档采样。72 个空格逐行检查第一和最后一个像素、连续宽度、装饰线条数与查询矩形。另用缺少 Z 的游戏字体验证 6 个替代字形的步长和下划线。
2. 同一份检查使用已有的 `vert.ttf` 对照 90 个斜排字形。40 像素下拉丁字母的常规步长为 24，直立汉字为 40。按这两个已知值分别计算 37°、45°、135°、225°、315° 的落点，并在同尺寸画布逐像素核对透明度。
3. [字幕游戏](../../tests/helpers/text-decoration.ts)保留前十个画面，追加四个方向的粗体 `A   V`。由[真实鼠标输入](../../tests/browser/text-decoration.spec.ts)逐步切换，检查脚本报告的装饰空格宽度和整幅 384 × 224 RGBA。[独立 Worker](../../tests/helpers/text-decoration-observation.ts)根据常规字宽计算粗体步长。页面仍保存按 Canvas 自身字宽绘制的参考图和原始字宽，便于比较不同上下文。源码和字节码分别进入两套内核。

## 取回的历史结果

本轮从 GitHub 运行页取得制品列表和 SHA-256。下载的两份逐项日志及两份浏览器详细报告均与 GitHub 公布的摘要相符。逐项日志另核对首次尝试编号、运行、提交、构建来源和用例身份。两组计划、开始和结束编号一致，无重试。

### 第 282 批

[Tests 366](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957) 对应 `81de5bad`。[WebKit 普通第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17469914353) 有 199 项通过、18 项失败。[WebKit 游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17472550258) 通过 114/114。新增的 331 个用例均可按套件、文件、行号和完整标题在同批 Chromium 找到。

- 16 项 KAG 失败涉及条件栈、控制属性、宏书签和宏目录。另两项是系统字体宽度和斜向装饰。[详细记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17469689962)中字体冷测量 9 次，重复测量增加 0 次。切换到外部字体后的宽度为 13，预期为 18。装饰检查首先在 24 像素、45°、单下划线、无阴影的 (295,255) 发现透明度差异。
- 合并[上一批记录](353-wave-device-frames-and-menu-input.md)，普通浏览器已收 15/20 组，4242 项中 4091 项通过、145 项失败、1 项超时、5 项跳过。游戏库 4/5 组，570 项通过、16 项失败。离线应用 2/3 组通过 46/46，独立兼容清单通过 96/96。保留工具检查、原版对照失败和 Node 中断。
- 按浏览器、套件、文件与完整标题匹配第 332 批。新增 18 项失败有 17 项通过，斜向装饰仍失败。累计 161 项普通浏览器和游戏库失败中，145 项通过、7 项仍失败、2 项跳过、7 项缺记录。另列的影片超时缺对应记录。

### 第 332 批

[Tests 416](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273) 对应 `47df7083`，取回时仍在运行。144 个制品编号均已登记，普通浏览器仍为 18/20 组、游戏库为 4/5 组。此前的通过、失败和未启动分组数没有更新。

[WebKit 普通第 1 组详细记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17461324262)里，切换到外部字体后宽度为 18，卸载后恢复为 13。整串 `AV` 装饰检查通过 72/80，8 项差异都在 45°。40 项带阴影的同画布读回均一致，改变画布尺寸有 6 项差异。另两项是 96 像素无阴影删除线和双线在 (314,314) 的透明度差异。这两批记录均早于[第 341 批](341-compiler-pools-and-movie-events.md)的画布尺寸调整。本批保留原有 80 组整串检查，单字场景另行核对。
