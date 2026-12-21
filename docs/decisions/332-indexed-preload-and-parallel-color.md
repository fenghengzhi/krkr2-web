# 第 332 批　按下标预加载选章图片与并行绘制半透明色块

有些游戏按当前章节动态生成预加载清单。预加载完成时，日志回调可以读入刚缓存的图片，显示可选路线。玩家选择后，游戏在原图副本上绘制遮罩并保存。这批为整条路径补充实现和测试，尚待 GitHub 托管验证。

## System 图像预加载

[原版 SystemIntf.cpp](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/SystemIntf.cpp#L196-L226) 逐个读取数字下标。旧 Web 实现要求 Array，并按 `count` 决定是否访问。一个按需产生图片名、`count` 为零的字典会在进入图像加载器之前就失败。

- [TJS 原生方法](../../native/tjs2/system-graphics.inc)保留传入对象及其调用上下文，从下标 0 读到首次查找失败或 `void`。每项先按 TJS 转成字符串，全部取完再转换有符号 32 位字节限制和 64 位超时。属性或缺失成员处理函数抛出的异常原样传回。Web 仍限制实际名称最多 4096 个，拒绝空对象指针。原版对照没有调用空指针。
- [原版 TVPTouchImages](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/GraphicsLoaderIntf.cpp#L2587-L2690) 对成功加载的每一项计费，命中缓存的重复图片也计入。每次开始加载前先检查时间，再检查字节数。单张图可以超过余量。完成后按相反顺序重新访问尝试过的条目，让靠前的图片在缓存中保留更久。
- [图像加载器](../../src/engine/storage/images.ts)补齐处理过的文件名、单项错误、提前结束原因与用时。[会话](../../src/engine/session.ts)在缓存顺序更新后通过现有 Debug 记录和回调派发。回调可移除自己、执行脚本并加载图片，完成后 `System.touchImages` 才返回 `void`。缓存关闭或没有可用预加载额度时不产生完成日志。长日志沿用引擎的 256 Ki 个 UTF-16 单元上限，截断日志不影响后续图片的读取。
- [内核清单](../../scripts/build-wasm.mjs)和[运行时](../../src/backends/script/tjs-wasm/runtime.ts)要求 `nativeSystem` 版本 7。旧的预加载脚本委托已经删除。加载器用例覆盖能力缺失和版本 1 到 6，再使用当前清单启动。

## 绘图线程设置

原版 [System 属性](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/SystemIntf.cpp#L399-L426)分别返回处理器数量和绘图线程设置。[位图实现](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerBitmapIntf.cpp#L81-L130)默认使用 1，0 表示自动，实际工作数最多为 8。Web 的 `System.processorNum` 读取会话所在 Worker 的 `navigator.hardwareConcurrency`，主机没有提供有效值时为 1。`System.drawThreadNum` 按有符号 32 位数保存，按会话隔离。负值可读回，Web 按单线程绘制。

[绘图调度](../../src/engine/graphics/drawing-threads.ts)先裁剪，再按原版 [FillColor](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerBitmapIntf.cpp#L433-L490)、[BlendColor](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerBitmapIntf.cpp#L543-L591) 和 [RemoveConstOpacity](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerBitmapIntf.cpp#L650-L692) 的面积门槛处理 `Layer.colorRect`。本批仅这一组操作使用并行路径，其他绘图操作仍保持原执行方式。

| 操作 | 需要的最少像素数 |
| --- | ---: |
| 不透明面，满强度 / 其余正强度 | 115000 / 55000 |
| 普通或加算透明面，满强度 | 148000 |
| 普通透明面，部分强度 | 25000 |
| 加算透明面，部分强度 | 147000 |
| 擦除透明度，满强度 / 部分强度 | 83000 / 50000 |

- [浏览器工作线程](../../src/backends/render/drawing-workers.ts)最多创建 7 个辅助 Worker，会话自身处理最后一段。仅传递裁剪范围内各段的像素副本。所有段就绪、会话恢复且目标版本仍相符后，[位图](../../src/engine/graphics/bitmap.ts)才一次提交修改。各段临时像素合计每个目标像素占用 4 字节。已借出可写视图的位图保留同步路径。
- 改变线程设置或停止会话时释放辅助线程。浏览器不支持嵌套 Worker、请求失败、返回长度不符或单次等待超过 10 秒时，丢弃本轮临时结果，按原始像素在当前线程重画一次。该会话后续保留单线程路径。取消和目标失效不会重画。

## 新的托管验证

1. [Windows 原版](../../tests/probes/transition-sdk.ts)与两套 Web 内核运行[四条共用观察](../../tests/helpers/system-graphics.ts)。检查数字下标的读取顺序、首个空项、取值异常和绘图设置。Windows 发行版是否提供固定源码中这两个绘图属性，仍须看这一轮结果。
2. [集成场景](../../tests/integration/system-graphics.test.ts)从缺失成员回调里读文件取得图片名，在日志回调内打开选章底图。检查一次缓存未命中和一次命中。点击后按三段绘制 231 × 115 像素的遮罩，保存 BMP，关闭后用同一存档重新进入。核对全部 RGBA 和每条分界两侧的图层读数。
3. [浏览器场景](../../tests/browser/system-graphics.spec.ts)用源脚本和字节码点击游戏里的车票，核对画布全部像素、辅助线程的两个 35112 字节回包和释放。没有嵌套 Worker 的环境检查同步输出。另有[并行与取消用例](../../tests/conformance/drawing-threads.test.ts)检查乱序返回、暂停、共享图像、局部刷新、失败重画和取消。[缓存用例](../../tests/conformance/image-cache.test.ts)检查超时与字节数同时到达时的日志。
4. 第 316 批的 [IJG 样本准备](https://github.com/fenghengzhi/krkr2-web/actions/runs/50716462492/job/156733926167)以 100 退出，未上传样本。[构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50716462492/job/156736690105)因下载不到样本而止。摘要无法区分具体是哪次软件包操作失败。[托管准备脚本](../../scripts/prepare-image-reference.sh)在 Ubuntu 托管机先用 32 位编译、链接及实际运行确认环境。PNG 对照另检查 32 位 zlib。需要时最多三轮更新及安装，并在制品目录保留 `toolchain.log`。[工作流](../../.github/workflows/test.yml)将应用类型检查与生产构建提前到下载 JPEG 样本之前。只有样本作业成功且下载完成才可继续组装测试包，保留原版编译和比较。

## 历史记录

### [第 279 批 Tests 363](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285)

对应 `fce1ddcc` 的第 1 次运行。取回时仍在执行。继[第 331 批](331-shared-province-drawers-and-flac-tags.md)之后取得以下七份报告。已核对下载摘要、提交、构建来源、运行与尝试编号。各组计划、开始和结束的用例编号相同，无重试。

| 日志 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [Firefox 第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17431968229) | 230 | 17 | 0 |
| [Firefox 游戏库第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17432051437) | 114 | 8 | 0 |
| [WebKit 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17432523116) | 195 | 18 | 0 |
| [WebKit 第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17432213608) | 230 | 17 | 0 |
| [WebKit 第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17432815756) | 222 | 10 | 0 |
| [WebKit 第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17432857858) | 213 | 7 | 0 |
| [WebKit 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285/artifacts/17432700514) | 22 | 0 | 0 |

- 累计取得普通浏览器 20/20 组，5340 项中 5161 通过、173 失败、6 跳过。游戏库 3/5 组，470 项中 454 通过、16 失败，仍缺 WebKit 两组。离线应用三组共 68/68。已取消的游戏作业和两个 Node 作业保持取消记录。
- 按浏览器、套件、文件与完整标题比较[第 297 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50672109514)。第 279 批已取回的 189 个失败中有 178 个同名用例在该提交通过，9 个仍失败，另有 2 个 WebKit JSPI 切页音量用例跳过。仍失败的项目包括 Firefox 切页音量 4 项、影片校准 1 项，WebKit 交错影片换轨 1 项、旋转字形与阴影 1 项、环绕声按钮 2 项。两批 WebKit 环绕声都记录了 `Actual worklet event budget exceeded`，须与[后续录音传输改动](323-layer-controls-and-audio-capture.md)分开判断。

### 第 314 至 316 批

三次最终均失败。下表链接指向各自运行的制品。工具类型检查都记录了 `flac-cuesheet.ts` 的 `TextDecoder`、`mp4.ts` 的对象展开和 `nested-distribution.test.ts` 的类型推断问题。第 314、315 批应用构建均在 `mp4.ts` 第 284 行报错，第 316 批构建日志缺少应用编译结果，不能据此推断通过。

| 运行与提交 | 构建及工具 | 原版 | 配置 | Wine 声音 |
| --- | --- | --- | --- | --- |
| [Tests 398](https://github.com/fenghengzhi/krkr2-web/actions/runs/50711892428) `078bc78e` | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50711892428/artifacts/17431533510) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50711892428/artifacts/17430039671) | [播放器](https://github.com/fenghengzhi/krkr2-web/actions/runs/50711892428/artifacts/17431812435) | [0/12](https://github.com/fenghengzhi/krkr2-web/actions/runs/50711892428/artifacts/17431303699) | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50711892428/artifacts/17430254438) |
| [Tests 399](https://github.com/fenghengzhi/krkr2-web/actions/runs/50714364675) `3fa15648` | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50714364675/artifacts/17433085023) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50714364675/artifacts/17431841833) | [播放器](https://github.com/fenghengzhi/krkr2-web/actions/runs/50714364675/artifacts/17430928671) | [12/12](https://github.com/fenghengzhi/krkr2-web/actions/runs/50714364675/artifacts/17430909464) | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50714364675/artifacts/17431647250) |
| [Tests 400](https://github.com/fenghengzhi/krkr2-web/actions/runs/50716462492) `6915a0ed` | [构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50716462492/artifacts/17432791882) · [工具](https://github.com/fenghengzhi/krkr2-web/actions/runs/50716462492/artifacts/17431029327) | [播放器](https://github.com/fenghengzhi/krkr2-web/actions/runs/50716462492/artifacts/17432866804) | [0/12](https://github.com/fenghengzhi/krkr2-web/actions/runs/50716462492/artifacts/17431119821) | [72/72](https://github.com/fenghengzhi/krkr2-web/actions/runs/50716462492/artifacts/17432686007) |

三次原版 KAG 均匹配 196/196，转场与脚本接口均匹配 205/208。两项影片参数观察和 `pixels-clip` 仍有差异，后者末字节均为 35。第 314、316 批透明转场各匹配 1/81，随后与各自的 12 项配置一样以 `EAccessViolation` 结束。第 315 批没有透明转场报告。Windows 声音三次均匹配 55/72，各有 17 项没有可用声卡。Wine 三次均退出码 0，72 项匹配，三组缓冲配置均有队列和乐句结果。

取回时[第 317 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50733387181)正在执行，[第 331 批 Tests 415](https://github.com/fenghengzhi/krkr2-web/actions/runs/50790324933)待执行。本批推送后只确认登记。下次取回已有结果，取消、跳过、未运行和缺少记录的项目均不计为通过。
