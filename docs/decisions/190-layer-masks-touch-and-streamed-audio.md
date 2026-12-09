# 图层遮罩、触屏选择和流式配乐

## 遮罩与游戏按钮

原版 2.32 的 `Layer.colorRect` 在 `dfMask` 绘图面上，把颜色低八位和图层原有的 `imageModified` 标志做逻辑或，将结果 0 或 1 写入遮罩。普通 `fillRect` 可以写入完整的遮罩值。此前 Web 端两条路径都写入颜色低八位，可能让按钮上方的装饰图层截获点击。现在绘图按两种方法各自的规则执行。验收检查裁剪内外的 RGB 和遮罩字节，并让玩家穿过装饰图层点击 Continue。[原版图层代码](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L3725) · [已有原版遮罩观察](065-system-colors.md) · [游戏绘图验收](../../tests/integration/layer-color-opacity.test.ts)

在普通与加法透明图层上，低不透明度的连续绘制会积累舍入差异。按原版 Win32 MMX 代码计算，在透明背景上以不透明度 1 连续绘制 100 次，普通透明图层的遮罩应为 100，旧 Web 算法得到 164。本批修订正不透明度的运算，加入独立原版播放器和 Web 两条对照路径。这些新增像素值来自源码推导，等待本批原版播放器实测。[原版像素运算](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/IA32/colorfill.nas) · [绘图用例](../../tests/helpers/layer-color-opacity.ts)

## 触摸选择与配乐定位

第 180 批 Firefox 的两个触屏用例都点中了正确按钮，但第二个按钮的按下回调仍读到上一个按钮的悬停状态。页面在一次触摸中连续发送位置移动和左键按下，较新的物理指针位置可能先到达 Worker，使游戏漏掉按下前的移动。会话协议 74 标记由主触点产生的鼠标按下。Worker 使用该次接触的位置，在同一输入操作内完成所需的悬停回调，再交付按下事件。Worker 已处理同一位置的移动时，按下事件沿用该位置。[输入实现](../../src/engine/input/controller.ts) · [触屏浏览器验收](../../tests/browser/input.spec.ts)

同一分片的两项长 WAVE 用例已播放起始片段、跳到曲尾并收到标签，随后在访问尚未返回的远程音频时等候脚本求值结束。验收现在先确认服务器收到了且仍持有目标区间的请求，再通过播放器停止游戏，检查请求取消和 Worker 退出。[流式配乐验收](../../tests/browser/audio-streaming.spec.ts)

## 已取回的托管记录

第 180 批 Firefox 常规第 1 分片计划 366 项，日志记录了 344 项通过、9 项失败、1 项跳过，12 项没有结果。已报告的 37 项 KAG 验收全部通过。同批 WebKit 游戏库计划 128 项，90 项通过、2 项失败、36 项没有结果。WebKit 两项失败都在暂停期间等候脚本控制台可用，第 187 批已改为通过导出功能检查完整存档。这两份报告均来自部分完成的作业。[第 180 批托管运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/45878405974)

Firefox 分片还有四项光标合成失败和一项旋转文字装饰失败。文字用例在字号 24、旋转 90 度的删除线上读到透明度 38，参考画面为 40。这些差异仍待核对。

第 190 批托管运行对应提交 `13bb9e0a17e9716807377f87613914e9afb668bf`，登记时为 `pending`，结果留到下次取回。[第 190 批验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48195012058)
