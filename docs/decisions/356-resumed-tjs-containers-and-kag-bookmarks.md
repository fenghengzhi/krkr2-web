# 第 356 批　恢复 TJS 执行后创建容器，复查 KAG 分支与读档

本批实现和新增用例待 GitHub 托管验证。第 332 批 WebKit 在选择剧情分支后发生原生错误。已确认当时正在创建容器，尚无法确定发生间接调用签名错误的唯一原因。

## 游戏中断的位置

[第 332 批 WebKit 游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/job/156952104562)的 ZIP 字节码用例在等待控制台按钮重新可用时超时。[详细日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17473787271)显示，游戏实际打开了 `Release/Novel.xp3>startup.tjs`，从相邻 `patch.xp3` 加载了 `first.ks`。原版 KAG 已经显示选择页，执行了把进度设为 7 的指令并跳转到 `*checkpoint`。首次保存前，JSPI 在 `krkr_value_set_container` 报告 `call_indirect to a signature that does not match`，当时宿主调用 2372 次，挂起让出 180 次。同批其余 11 项同文件用例通过。第 282 批该文件 12 项都通过。

## 改动与边界

- [宿主写入](../../src/backends/script/tjs-wasm/runtime.ts)用显式栈遍历普通记录和列表。每个响应单独保存字段和字典键。只检查当前祖先链上的循环引用。重复出现的普通记录仍会复制成独立值，脚本对象按原来的句柄保留身份。
- [原生桥接](../../native/tjs2/bridge.cpp)在宿主调用返回、检查取消和错误后，才从内向外创建 TJS `Array` 和 `Dictionary`，按每个容器原有的字段顺序写入。构造器和属性写入在恢复的虚拟机上执行。直接调用脚本回调时，在 `krkr_invoke` 的错误处理范围内完成相同工作。
- 回调参数一次分配，防止后续扩容使先前的地址失效。参数槽、待创建容器及其字段槽使用已有的 16 MiB 临时内存预算。超过一百万个实参会在分配前被拒绝。此预算不涵盖最终脚本对象、字符串内容或整个 WebAssembly 堆。
- [内核清单](../../scripts/build-wasm.mjs)增加 `deferredHostContainers`，保持 ABI 5。旧内核缺少所需导出时仍用原来的写入路径。新路径发生错误时不会重放宿主操作。原生陷阱保留首次错误，并在可用时附带本次执行中正在等待或最近返回的宿主操作名，不记录参数和存档内容。
- 这次调整限于宿主返回的普通记录、列表和回调参数。原生代理和类仍有各自的创建接口，KAG 脚本、XP3 解析及书签格式保持原样。

## 托管验证范围

1. [真实内核测试](../../tests/conformance/native-container-factories.test.ts)同时记录宿主返回前的原生对象数和临时内存。用 2048 层列表、33 个回调实参、重复记录、同一脚本对象、日文键、空值和二进制值检查源码及字节码。循环引用和超预算错误后再次读取同一棵树，检查临时存储和句柄清理。另模拟缺少一个新导出的旧内核。
2. [原生陷阱测试](../../tests/integration/native-trap.test.ts)分别在填写参数和宿主返回后注入错误，检查首次错误、操作名和停止后没有二次进入内核。
3. [游戏库测试](../../tests/library-browser/named-xp3.spec.ts)保留自动启动、指定另一版本、显式选择游戏、原版 KAG 补丁和剧情分支。保存进度 7 后切到 99，在同一局读回 7，比较书签字节，再切到 99。刷新后从游戏库重开，检查游戏标识和书签字节，再两次读回 7。仍使用真实链接、原时限和原版模板，字节码版本只编译观察脚本。失败时保留页面状态、控制台进度和错误日志。

## 历史托管结果

取回时，[第 355 批 Tests 439](https://github.com/fenghengzhi/krkr2-web/actions/runs/50884699759) 对应的 `9bdd00c1` 仍在等待调度。本轮从第 282 和 332 批取回新增的四份逐项日志及一份游戏库详细报告，核对 GitHub 公布的 SHA-256。逐项日志另核对提交、运行、首次尝试、应用来源、计划与实际开始和结束的用例编号，未见重试。WebKit 新收用例均可按套件、文件、行号和完整标题在同批 Chromium 找到。

### 第 332 批

[Tests 416](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273) 对应 `47df7083`，最终失败。[WebKit 游戏库第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50794663273/artifacts/17473991982)新增 122 项通过、1 项失败。游戏库五组已收齐，三个浏览器各 253 项，总计 758 项通过、1 项失败。离线应用通过 68/68。

普通浏览器仍为 18/20 组，5352 项通过、35 项失败、10 项跳过。保留[未分配托管机的 WebKit 作业](353-wave-device-frames-and-menu-input.md)，其中普通第 5、7 组合计缺 492 项，独立兼容清单也未取得 WebKit 结果。工具类型检查、Node 失败和集成第 1 组中断缺 72 个文件的记录继续保留。

### 第 282 批

[Tests 366](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957) 对应 `81de5bad`，取回时仍在运行。

- [WebKit 普通第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17473791139)新增 234 项通过、1 项失败、1 项跳过。失败项是 JSPI 源码小数坐标，跳过项是旧文件系统拖放。[第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17472837478)新增 224 项通过、8 项失败，包含影片换轨 5 项和停止回调时钟 3 项。[WebKit 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50308701957/artifacts/17473873089)通过 22/22。
- 合并[此前记录](354-dialogue-pen-and-decoration-width.md)，普通浏览器已收 17/20 组，4549 项通过、154 项失败、1 项超时、6 项跳过。游戏库 4/5 组，570 项通过、16 项失败。离线应用通过 68/68，独立兼容清单通过 96/96。保留工具类型检查、原版对照失败与 Node 中断。
- 按浏览器、套件、文件和完整标题对照第 332 批。普通浏览器和游戏库的 170 项失败有 154 项通过，包括本轮新增的 9 项。另有 7 项仍失败、7 项缺记录、2 项跳过。单列的影片超时也缺对应记录。两批结论分别保存。
