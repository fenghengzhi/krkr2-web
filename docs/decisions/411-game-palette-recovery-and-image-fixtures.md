# 第 411 批　启动取色、嵌入页面与 JPEG 样本恢复

本批实现与用例待 GitHub 托管验证。运行数字只适用于下文的历史提交。

## 临时画布失效时的游戏颜色

[系统色接口](065-system-colors.md)将浏览器 CSS 颜色映射到 KRKR2 的 31 个系统色位置。应用启动时，播放器在创建游戏 Worker 之前采集调色板。读取临时画布失败时，[原来的恢复逻辑](280-startup-colors-and-save-recovery.md)只能识别部分普通 sRGB 写法。浏览器若返回 `color(display-p3 …)` 或 `color(srgb-linear …)`，游戏可能停在启动阶段。

[取色器](../../src/player/system-colors.ts)仍优先使用浏览器画布。遇到 2D 上下文缺失、`InvalidStateError`、`UnknownError` 或应当不透明的背景读回透明值时，才从已经保存的 CSS 计算值恢复整组颜色。支持传统 `rgb()`、百分比、科学计数法、sRGB、Display P3 以及两者的线性形式。

转换采用 [CSS Color 4 的传递函数和 D65 矩阵](https://www.w3.org/TR/css-color-4/#color-conversion-code)。先把 P3 转到线性 sRGB，再将超出 24 位目标色域的分量限制在可显示范围，最后按 sRGB 合成透明度。这里采用逐通道裁剪，浏览器原生画布可能另有色域映射。窗口底色先与白色合成，半透明菜单高亮再叠到这一底色。保留索引 25 的零值、调用方明确提供的调色板和权限错误。未知的颜色空间仍然报错。

[数值对照](../../tests/conformance/system-color-sampling.test.ts)用分开的 P3 到 XYZ、XYZ 到 sRGB 两个步骤计算 162 组预期值。[浏览器场景](../../tests/browser/system-colors.spec.ts)只在临时取色节点上指定 CSS 输入，保留浏览器自己的样式解析。窗口底色为 `#bc89ff`，菜单文字色为 `#ff7600`，半透明高亮为 `#5ec480`。核对源码和字节码启动、系统色常量、图层像素、点击前后屏幕截图、取色节点和 Worker 释放。另验证 `SecurityError` 仍返回原始名称和消息。这些是指定输入的检查，不代表托管机当前主题恰好使用 P3。

## 嵌入页直接启动播放器

[第 391 批 WebKit 第 5 组跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17563844515)中，`89e1e` 的三组取色断言已执行，最后的页面错误检查失败。以下为同一份跟踪里的单调时钟。

| 毫秒 | 事件 |
| ---: | --- |
| 1287605.774 | 导航至完整应用 |
| 1287655.719 | 请求游戏库 Worker |
| 1287752.160 | 导航至独立嵌入页 |
| 1287756.817 | 页面报告 `Importing a module script failed.` |
| 1287778.982 | 首次请求嵌入模块 |

异常没有脚本地址或调用栈，不能据此认定出错模块。[嵌入用例](../../tests/helpers/web-system-core.ts)现在先安装观察和请求处理，直接访问独立文档。检查主页面只导航一次，创建播放器前没有专用 Worker。系统目录、菜单、多窗口显示和调色板用例共享这条路径。保留原来的页面错误和资源生命周期断言。

## JPEG 准备失败后的托管验证

[第 380 批的样本作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50972453241/job/157795551265)在生成步骤达到 15 分钟上限，没有留下可定位具体子步骤的归档。[构建日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50972453241/artifacts/17565659728)已包含生产打包结果，[构建作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50972453241/job/157807800460)随后在要求 JPEG 样本时失败。

[准备步骤](../../.github/actions/generate-jpeg-fixtures/action.yml)分开报告 32 位编译器检查与固定源码生成。[依赖安装](../../scripts/prepare-image-reference.sh)限制每次更新、安装和包管理锁的等待时间。[生成脚本](../../scripts/run-native-jpeg-reference.py)并行下载三个固定输入，每次传输最长 45 秒，进程最长 50 秒，传输错误最多尝试三次。保存每次耗时和退出信息。完整响应的长度或 SHA-256 不匹配直接失败，仍检查归档成员、原版头文件和 43 个不同样本。

[工作流](../../.github/workflows/test.yml)为上传日志预留时间。首次生成失败或作业超时、工作流仍有效时，可在新托管机用同一提交重新生成一次。应用与原版对照只读取成功作业的同一份完整样本。首次和恢复归档使用不同名称。总检查仍要求首次作业成功，恢复只为后续用例提供输入。

## 本次取回的历史结果

### [第 380 批 Tests 464](https://github.com/fenghengzhi/krkr2-web/actions/runs/50972453241)　`269c7962`　最终失败

54 个作业中 29 个成功、4 个失败、1 个取消、20 个跳过。JPEG 样本超时及其后的构建失败见上文。普通浏览器、Node 主套件及 JPEG 独立对照均未执行。[Wine 声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50972453241/artifacts/17565257827)通过 83/83，Wave 缓冲对照通过 8/8。保留[上批记录](410-midi-velocity-and-voice-priority.md)中的工具类型检查和 Windows 原版对照失败。

### [第 381 批 Tests 465](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195)　`40eb58b9`

取回时 88 个作业中 43 个成功、9 个失败、15 个执行中、21 个排队。已核对取回的十份完整归档的 SHA-256。尚无普通浏览器分组报告。

- [生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17568011540)、[JPEG 独立对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/job/157810619401)成功。[工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17567000858)仍在菜单清单的引号处解析失败，[第 389 批](389-retained-chapter-panels-and-fragment-headers.md)已修改。两种菜单生命周期诊断均在观察步骤失败。[默认模式归档](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17568495242)没有用例结果，不计为覆盖。
- [集成第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/job/157815330043)以 143 退出。[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17568001264)计划 74 个文件，完整结束 73 个，605 项通过、1 项失败。`debug.test.ts` 被 SIGTRAP 中断。`core.MainThread.5273.backtrace` 中 Node 24.19.0 在 `WasmImportWrapperCache::Free` 回收代码时经 `UnregisterWasmAllocation` 触发 `jit_page_->allocations_.erase(addr) == 1` 检查。该栈不能确定更早的原因。本批加入默认设置与 `--no-wasm-code-gc` 两组独立诊断，要求各自执行至少 12 项并全部通过，保存独立进程、事件、退出结果和回溯。诊断不能替代主套件。[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17566962384)完整结束 74 个文件，650/650。
- [原版 Windows](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17565458652)中 KAG 245/245，字典 4 项齐全。返回对象 22/23，转场与脚本 295/297，菜单构造和两组影片参数出现 `EAccessViolation`。声音 66/83，其余 17 项报告 DirectSound 初始化失败。[Web 书签对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/job/157815330291)报告 508/508，所在作业在原版对象生命周期对照步骤失败。
- [Wine 声音](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17565268595)为 83/83，独立 Wave 缓冲检查 7/8。`crossing-1000` 首次记录 5 个单元，预期 4 个。暂停时记录 12 个，光标 125，标签 0，后续顺序 `RRRRHHHHHHHHR` 符合预期。[独立 UDF 检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17567322837)为 6/7，`vat-150` 的 Linux 挂载未读到超级块，补齐视图通过。[过场对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17568576104)中的选轨与地址 57/57，定时文字 4/4。

### [第 391 批 Tests 475](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769)　`dfce8c39`

取回时 89 个作业中 65 个成功、15 个失败、7 个取消，WebKit 普通第 4、7 组仍在执行。新增 [Firefox 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17564453983) 271/271，[WebKit 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17566482265) 271/271，[WebKit 第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17566445884)通过 267 项、失败 1 项。三组的提交号、构建、计划数和结束数一致。

普通浏览器累计已收 14/20 组，4859 项通过、11 项失败、7 项跳过。游戏库已收 2/5 组 396/396，离线应用已收 2/3 组 48/48。[Firefox 游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/job/157751812453)的托管机失联，无完整用例报告。WebKit 普通第 1、3、6、8 组、游戏库两组和离线应用取消，均没有执行步骤。第 382 至 387 批及第 392 至 [410 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51107112383)取回时仍在等待。
