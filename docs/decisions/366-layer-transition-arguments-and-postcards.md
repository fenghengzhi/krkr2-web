# 第 366 批　图层转场参数与翻页读档

本批实现和新增用例待 GitHub 托管验证。

## 转场从哪个图层开始

游戏可以把一个图层的 `beginTransition` 借给另一个图层使用，还能分别绑定转场来源、选项和时钟的接收对象。原来的脚本入口直接访问可变参数数组的元素，传入 `&property` 时可能意外执行取值函数。若时钟选项的取值函数又返回一个属性对象，读时钟和释放时钟时也可能执行额外的游戏代码。

- [原版入口](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L7971-L8013)先取得实际接收图层，再检查参数数量。省略子图层开关或传入 `void` 时默认随子树切换。属性对象用作开关时为真，用作来源时应报缺少图层。来源由闭包的 `Object` 确定，选项读取保留原来的 `ObjThis`。
- [原生入口](../../native/tjs2/layer-transitions.inc)按[原版启动顺序](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L6275-L6350)先判定能否开始转场，再读取 `selfupdate` 和 `callback`。在读取时长、规则图或滚动方向前，取得图层或图像尺寸与显示类型。取值函数可能调用另一个脚本、启动转场或销毁图层。[场景管理](../../src/engine/scene/transitions.ts)仍在每次恢复请求时核对图层和正在运行的转场。
- [时钟和完成通知](../../src/engine/tvp/transitions.ts)保留原始回调。取值按[原版时钟调用](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L6779-L6796)处理，清除回调不经过属性写入函数。[手动停止](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L6447-L6534)同步交换图层并通知游戏，重复停止不再次通知。
- [运行时](../../src/backends/script/tjs-wasm/runtime.ts)按可选导出 `krkr_layer_transitions_version` 安装原生入口。缺少该导出时，[脚本入口](../../src/engine/tvp/layer.ts)用 `&args[i]` 直接读取参数。范围限于内建的交叉淡化、规则图和滚动。

## 托管检查

[Windows 原版与 Web 共用的对照](../../tests/helpers/transition-options.ts)增加八项，覆盖错误接收对象与转换顺序、属性对象所在参数位置、缺省子树开关、回调返回属性对象、借用方法及绑定上下文。[会话用例](../../tests/integration/transition-options.test.ts)在可直接查询原生状态、经普通宿主查询、隐藏新导出三种情况下运行相同断言。只在 Web 测试取值期间销毁来源或目标，避免 Windows 对照程序继续使用已失效的图层指针。[对象释放检查](../../tests/integration/layer-transition-lifetime.test.ts)和选项检查均纳入 Asyncify 与 JSPI 两套内核的源码和字节码验证。

[明信片剧情](../../tests/helpers/transition-postcards.ts)在读取时长时加载另一个脚本。三层的公开编号相同，翻页来源还绑定了另一枚邮票。完成通知必须在画面交接后保存 `harbor.ks` 的调用现场。会话分别检查手动停止和时钟到达终点，半途不得生成剧情书签。

[浏览器用例](../../tests/browser/transition-options.spec.ts)用真实点击翻页，核对 160 × 80 画布的所有通道。翻至中间时，月亮和太阳的左边缘分别位于第 40 和 100 列，列号从零开始。完成后点击月亮应回到灯塔。停止播放器，在新页面打开同样的文件，读回书签后再点月亮，应回到同一地点且调用深度为零。

## 历史托管结果

[第 365 批 Tests 449](https://github.com/fenghengzhi/krkr2-web/actions/runs/50918119809) 对应 `007ecdb8`，取回时显示等待，首次尝试列出零个作业。没有测试结论。

### 第 283 批

[Tests 367](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071) 对应 `0fdf7117`，取回时仍在运行。新增两份日志和一份失败附件，均与 GitHub 公布的 SHA-256 一致。运行编号、首次尝试、提交和构建对应，计划和已结束用例编号逐一一致。

| 套件 | 补收分组 | 该组通过 | 该组失败 | 累计分组 | 累计通过 | 累计失败 | 累计跳过 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 普通浏览器 | [WebKit 3/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17488425880) | 227 | 21 | 17/20 | 4586 | 154 | 5 |
| 游戏库 | [WebKit 2/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17488555057) | 114 | 0 | 5/5 | 684 | 24 | 0 |
| 离线应用 | [上批已收齐](365-layer-input-and-route-actions.md) | — | — | 3/3 | 68 | 0 | 0 |

[失败附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17488066615)中，通知与调用帧各四项报告整数 0 无法转成对象，路线标记四项报告整数 1 无法转成对象。逐字阅读八项的快照、测宽和绘制计数之和为 2，断言要求至少 94。另有一项 Asyncify 字节码版 Windows Media 用例，预期源帧 0，读到 1。

按浏览器、套件、文件和完整标题与[第 333 批 WebKit 3/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17478811213)逐项匹配，上述 20 个 KAG 用例在该提交通过。同名影片用例[当时读到第 2 帧](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17477723013)，两次失败均早于[第 360 批暂停倒回修改](360-paused-opening-and-offline-media.md)。后续修正仍待验证。

第 283 批仍缺 WebKit 普通浏览器[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100313792)、[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100313892)和[第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/job/157100314126)。既有失败、取消和中断保留。

### 第 333 批

[Tests 417](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689) 对应 `a8c27886`，取回时仍在运行。[普通浏览器 1/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070645864)和[游戏库 2/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070646065)还没有新日志。沿用[第 365 批汇总](365-layer-input-and-route-actions.md)，普通浏览器 19/20 组，5605 项通过、44 项失败、9 项跳过。游戏库 4/5 组通过 636 项，离线应用 67 项通过、1 项失败。两批的工具类型检查均有失败，不计作整体通过。
