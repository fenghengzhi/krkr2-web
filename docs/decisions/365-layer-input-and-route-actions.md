# 第 365 批　图层事件和分支选择

本批实现和新增用例待 GitHub 托管验证。

## 选项事件里的属性对象

原版 [Layer 的命中查询](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L6985-L7012)、[焦点和输入方法](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L7866-L7971)直接读取 TJS 变体。比如，游戏传入 `&property`，作为坐标时应尝试转换这个对象，作为布尔开关时检查对象是否存在。[事件字典](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/EventIntf.h#L195-L224)逐字段复制原参数。脚本包装在访问可变参数数组时可能先触发取值函数，导致游戏还没收到事件就抛错。

[原生图层方法](../../native/tjs2/layer-input.inc)处理 30 个原版入口和 4 个 Web 触摸入口。

- 从调用时的接收对象检查原生图层身份，再检查参数个数。借给别的图层时，使用借用方的窗口、坐标和焦点。`getLayerAt` 的结果即使被丢弃也要执行命中回调。[原版 onHitTest](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L8048-L8070)只转换第三个参数，不调用窗口的 `action`。
- [事件分发](../../native/tjs2/action-events.inc)保留目标、属性对象、闭包、整型低位、字节序列和显式 `void`。`onFocus` 手工传一个参数时，Web 给缺少的方向填入 `void`。原版只检查一个参数但读取两个，Windows 对照避开该调用。Web 触摸事件继续允许缺少字段。
- 按[原版按键和焦点事件顺序](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L8254-L8477)，先调用窗口动作，后检查 `process` 或候选焦点。玩家按下回车时，动作可以拒绝、抛出异常、暂停执行、调用另一图层或关闭目标。返回后重新确认接收对象仍然有效，再执行默认行为，保留动作返回值。
- [运行时](../../src/backends/script/tjs-wasm/runtime.ts)按可选导出 `krkr_layer_input_version` 选择方法。缺少该导出的旧内核沿用[脚本包装](../../src/engine/tvp/layer.ts)，显式属性参数仍有提前求值的限制。

## 点击、改选、保存和重开

1. [Windows 与 Web 共用脚本](../../tests/helpers/layer-controls.ts)覆盖 30 个方法绑定到错误对象，检查坐标转换、忽略的参数、禁用图层查询、原始事件字段和动作调用次数。对照入口见 [Windows 原版](../../tests/probes/transition-sdk.ts)。
2. [集成用例](../../tests/integration/layer-controls.test.ts)使用 Asyncify 和 JSPI，分别运行源码与字节码，并通过正常状态查询及可直接读取状态的宿主检查同一脚本。另在新旧两种调用方式中，按键动作借用鼠标方法并丢弃一次命中查询的结果。正常返回、抛错后重试、销毁按钮、关闭窗口时，分别核对命中次数、父图层收到的按键次数和停止后的对象释放。
3. [分支场景](../../tests/helpers/layer-input-route.ts)先点击港口，可以直接确认，也可以用右方向键切到森林。点击事件携带属性对象，确认键的 `process` 也使用同一个属性对象。父图层在回车事件中载入 KAG 章节，从两条路线调用同一个检票子剧情并保存二进制书签。新会话读档后执行 `@return`，要求分别回到 `PORT` 或 `GROVE`，调用栈清空。属性取值次数必须为零。
4. [浏览器用例](../../tests/browser/layer-province.spec.ts)执行真实鼠标和键盘输入，持久化后用相同文件重开游戏。检查森林路线的返回标记及整幅 160 × 80 画面。

## 取回的历史结果

[第 364 批 Tests 448](https://github.com/fenghengzhi/krkr2-web/actions/runs/50915287142) 对应 `0e197f5c`，取回时为等待状态，首次尝试尚无作业。以下均为较早提交的结果。

### 第 283 批

[Tests 367](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071) 对应 `0fdf7117`，取回时仍排队。新增三份浏览器日志和两份失败附件，均核对 GitHub 所列摘要。三份日志的构建、运行、首次尝试和提交一致，计划与结束的用例编号逐一对应。下表按套件累计，仍缺 WebKit 普通第 1、2、3、7 组及游戏库第 2 组。

| 套件 | 本次取回 | 该组通过 | 该组失败 | 累计分组 | 累计通过 | 累计失败 | 累计跳过 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 普通浏览器 | [WebKit 4/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17485928177) | 243 | 4 | 16/20 | 4359 | 133 | 5 |
| 游戏库 | [WebKit 1/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17487221281) | 114 | 8 | 4/5 | 570 | 24 | 0 |
| 离线应用 | [WebKit](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17486850493) | 22 | 0 | 3/3 | 68 | 0 | 0 |

- [原版存档附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17486951115)中四项都停在 `first.ks` 的第 24 行，报告整数 1 无法转成对象。等待状态读回的标记超时，清理时状态仍为运行中。
- [游戏库附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50311522071/artifacts/17486138264)中四项 PKZIP 自选入口也记录了整数 1 无法转成对象，未等到状态读回标记。另外四项 CloneCD 追加章节与 Nero 音乐盘后续数据区段用例缺少 `source.iso` 或 `bytecode.iso`，在测试读取素材时失败。
- 按浏览器、套件、文件及完整标题逐项对照第 333 批，对应的[普通浏览器四项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17479455089)和[游戏库八项](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17482377932)均通过。保留第 283 批的失败、中断与缺报。

### 第 333 批

[Tests 417](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689) 对应 `a8c27886`，取回时仍排队。[系统 WKWebView 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070645073)成功。[六份记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/artifacts/17486935684)均与运行、首次尝试、提交和构建对应。Asyncify、JSPI、自动选择各跑源码与字节码，6/6 通过。自动模式两次均进入 JSPI，每次有四次切页、七段观察。前台与恢复播放时振幅约 0.5000，后台约 0.01563。回到待机后活动会话为零，未报告丢弃或错误。

这六项独立记录不重复计入普通浏览器。普通浏览器仍为 19/20 组，5605 项通过、44 项失败、9 项跳过。游戏库 4/5 组通过 636 项。离线应用 67 项通过、1 项失败。尚缺 [WebKit 普通 1/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070645864) 和 [游戏库 2/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50799482689/job/157070646065)。之前的类型检查、Node 和浏览器结果见[第 364 批](364-flac-speakers-and-concert-bookmarks.md)。
