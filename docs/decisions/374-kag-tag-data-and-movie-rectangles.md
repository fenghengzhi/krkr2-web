# 第 374 批　KAG 标签、跨场景书签和影片显示尺寸

本批实现、原版对照和新增测试均待 GitHub 托管验证。

## 标签内容与属性顺序

第 372 批的 [Windows 原版 KAG 记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50943854001/artifacts/17499074060)有 239/240 项匹配。`return-frame-containers` 只返回了 `object`，进度日志显示后续 11 个返回场景都已运行。该观察临时替换全局 `Array` 和 `Dictionary`，随后对第一条文字的 `taglist` 调用 `join`。原版记录没有保留报错行。[原版文字处理](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1496-L1510)只写入 `tagname` 和 `text`。本次改用两端都支持的 `Array.assign` 取得真实字段名，排序后仍要求 `tagname,text`。Web 单独核对顺序数组。保留第一字、后一字、同一字典、重读和容器类型的原有检查。

[原版](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L2060-L2104)把宏参数复制到当前标签字典，再重写标签名。[普通属性与百分号参数](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L2190-L2236)都可以使用 `taglist` 这个名字。原先 Web 用同名字段传递属性顺序，既可能覆盖脚本数据，也可能随整份字典进入存档。

- [解析器](../../src/engine/kag/parser.ts)现在单独传递标签值、引用、顺序和游戏有无 `taglist` 字段。用字段是否存在区分显式 `void` 与缺失。中途表达式、出错时的部分标签、跳转回调、宏参数和最终返回都使用相同规则。
- [脚本绑定](../../src/engine/tvp/kag.ts)继续复用标签字典和顺序数组。游戏自己定义的 `taglist` 具有优先权。其他标签可直接读取原有顺序数组，重复属性名仍按出现顺序保留。[原生绑定](../../native/tjs2/bridge.cpp)用 TJS 隐藏成员提供顺序数组。[数组枚举](../../third_party/tjs2/tjsArray.cpp#L1093-L1111)、[字典复制](../../third_party/tjs2/tjsDictionary.cpp#L392-L417)和[文本及二进制保存](../../third_party/tjs2/tjsDictionary.cpp#L448-L565)都会略过这个辅助成员。游戏随后主动写入同名字段会[清除隐藏标记](../../third_party/tjs2/tjsObject.cpp#L1607-L1611)。
- [播放器](../../src/player/create-session.ts)要求与 `nativeKagDispatch` 第 3 版配套的 WASM 清单。[浏览器检查](../../tests/browser/kag-dispatch.spec.ts)保留缺失及第 1 版检查，再增加第 2 版。直接嵌入旧内核时保留原有可枚举顺序字段的兼容路径，接收回调结果时按数组身份过滤。该路径不能提供新内核的复制与序列化行为。

### 验证路线

[五项共用观察](../../tests/helpers/kag-tag-data.ts)覆盖复制普通标签、表达式改写、转发带读取函数的属性、显式 `void` 和真实的同名宏参数。渡船剧情先写 `WEST`，再写 `EAST`，从码头调用另一个文件。读档后在岛上读到东线和 7 号门，返回后仍为东线和 7 号门，调用深度从 1 降到 0。最后一条指令只有 `tagname`。

[SDK 对照](../../tests/probes/kag-sdk.ts)保存原版文件摘要并让 Web 读回。[集成测试](../../tests/integration/kag-tag-data.test.ts)分别保存文字、两种票据和调用中的剧情，重开虚拟机后比较文本与二进制共八份文件。[浏览器](../../tests/browser/kag-tag-data.spec.ts)从压缩 XP3 启动，点击西侧按钮先保存东线再改走西线。重新加载后点击东侧按钮，检查实际路线、两个灯笼的像素和导出文件。Chromium 的原版导入任务还会核对提交、运行编号、SHA-256 和原版结果，然后读取 Windows 书签。

## 过场动画的显示区域

第 372 批 [Windows 原版记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/50943854001/artifacts/17499074060)的 `movie-action-globals` 在 `vomLayer` 下执行 `setBounds(9,13,80,45)` 之后读到 `0,0,320,240`。这与[构造时的默认矩形](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/VideoOvlImpl.cpp#L180-L183)和[图层模式的设置规则](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/VideoOvlImpl.cpp#L510-L581)一致。Web 已经保留独立矩形。本次修正共用预期，并增加一项先改变矩形再切换模式的观察。

[原版脚本入口](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/VideoOvlIntf.cpp#L266-L305)按整数接收位置和尺寸。在图层模式之外，[Web 影片对象](../../src/engine/media/videos.ts)允许游戏写入零或负的显示宽高，脚本仍可读到原值。[浏览器](../../src/backends/video/browser/host.ts)将对应方向收至零，避免负 CSS 尺寸无效时继续显示上一幅画面。保留原可见性、连接中的解码器和媒体时钟。恢复正尺寸时重新应用缩放。原有绝对值 65536、正尺寸 4096 的输出范围限制及解码位图限制保持不变。非正尺寸下 Windows 播放器的实际画面没有实测对照。

- [原版共用脚本](../../tests/helpers/video-arguments.ts)读取未打开的影片在零宽、负高、切换到图层再切换到混合模式后的状态。
- [集成用例](../../tests/integration/video-layer-geometry.test.ts)对三种窗口模式检查打开、播放、恢复尺寸和关闭后的属性与资源身份。[浏览器用例](../../tests/browser/video.spec.ts)在 0.5 秒收起并恢复混合模式画面，核对视频元素、真实尺寸、媒体时间、帧号和中心像素，再继续缩放和分段循环。

## 应用构建与已取回的结果

[第 373 批 Tests 457](https://github.com/fenghengzhi/krkr2-web/actions/runs/50947829749) 对应 `3ae972b3`。取回首次尝试时已列出 29 个作业，8 个成功、15 个运行中、6 个排队。[类型作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50947829749/job/157279604211)通过，覆盖[工具、引擎和 Worker 三个配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50947829749/artifacts/17499863213)。前次转场与 MP4 测试的三处错误没有重现。该作业未单独执行浏览器应用配置。应用构建和浏览器结果尚未取得。另收[原版启动配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50947829749/artifacts/17500329595) 12/12 和[注册表](https://github.com/fenghengzhi/krkr2-web/actions/runs/50947829749/artifacts/17500776986)三行匹配且已清理的记录。

[第 372 批 Tests 456](https://github.com/fenghengzhi/krkr2-web/actions/runs/50943854001) 和[第 335 批 Tests 419](https://github.com/fenghengzhi/krkr2-web/actions/runs/50808495581) 都已失败，各 32 个作业成功、4 个失败、18 个跳过。失败项为类型检查、生产构建、包含多项对照的原版作业及汇总。应用浏览器套件未运行。

- [第 372 批构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50943854001/artifacts/17500405598)除了转场错误，还在 `app.ts` 第 339 行报告 TS2322。`HTMLElement.hidden` 可以是字符串，现将其转成布尔值再设置[启动配置按钮](../../src/app/app.ts)。[操作检查](../../tests/browser/system-launch.spec.ts)要求选择有效程序后可用，切换完成后隐藏并禁用。[工作流](../../.github/workflows/test.yml)把应用的 `tsconfig.json` 也放进独立类型检查作业，保留生产构建的原有类型检查。该批[配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50943854001/artifacts/17499395944) 12/12，[注册表](https://github.com/fenghengzhi/krkr2-web/actions/runs/50943854001/artifacts/17497704104)三行匹配且已清理。
- [第 335 批构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50808495581/artifacts/17499817578)有两处转场 TS2355。[工具日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50808495581/artifacts/17499941330)另有 FLAC 测试变量 `tagged` 重复声明，该处已在 `58b05c97` 修改。

| 原版记录 | [第 335 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50808495581/artifacts/17499521640) | [第 372 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50943854001/artifacts/17499074060) |
| --- | ---: | ---: |
| ERI 图像 | 49/49 | 49/49 |
| KAG | 204/204 | 239/240 |
| 返回对象与窗口菜单 | 12/13 | 18/18 |
| 透明转场 | 102/102 | 102/102 |
| 转场及脚本接口 | 238/242 | 291/294 |
| Windows 声音 | 60/77 | 66/83 |
| Wine 声音 | [77/77](https://github.com/fenghengzhi/krkr2-web/actions/runs/50808495581/artifacts/17499316468) | [83/83](https://github.com/fenghengzhi/krkr2-web/actions/runs/50943854001/artifacts/17498388957) |

两批 Windows 声音各有 17 项因 DirectSound 无设备未得到有效结果，保留原失败。两批影片参数的两项观察都曾在错误的构造参数上返回 `EAccessViolation`，Web 仍给出脚本异常。第 335 批 `menu-construction` 也有类似差异，另有两项预加载用例调用原版没有的 `getLastLog`。第 372 批普通转场选项本身 29/29，三处差异均来自影片。第 373 批新增的关闭确认不在第 372 批返回对象记录内。

### 第 334 批最后一个 WebKit 分组

[Tests 418](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336) 对应 `6dd6a25c`，已结束并失败。90 个作业中 60 个成功、28 个失败、2 个取消。本次读取的制品均核对了 GitHub 提供的 SHA-256。[WebKit 普通第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/artifacts/17497758985)构建、提交、运行和首次尝试一致，246 项计划和结束记录逐一对应，无全局错误。243 项通过，2 项 JSPI 切页配乐跳过，1 项 Asyncify 源码环绕声失败。采集报告 `Actual worklet event budget exceeded`，当时队列有 4096 项。没有据此判定扬声器混音正确或错误。该提交早于[第 353 批调整采集时间](353-wave-device-frames-and-menu-input.md)。

| 普通浏览器 | 已收分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| Chromium | 4/4 | 1957 | 12 | 6 |
| Firefox | 8/8 | 1951 | 23 | 1 |
| WebKit | 7/8 | 1786 | 19 | 3 |
| 已收合计 | 19/20 | 5694 | 54 | 10 |

普通浏览器共 5758 个唯一记录。[WebKit 第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50804184336/job/157211018430)和系统 WKWebView 切页配乐未取得托管机。游戏库 759/759，离线应用 68/68，独立兼容清单 96/96。工具检查、Node 集成中断、缺报与其他失败仍见[前一批记录](373-window-close-confirmation-and-chapter-shelves.md)。
