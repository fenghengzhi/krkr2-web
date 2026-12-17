# 第 224 批　从更新包选用剧情补丁

## 打开游戏与重读书签

选择“自动识别游戏目录、ZIP 或光盘”或“指定游戏目录或包”，在“外置 XP3 补丁”每行填写一项，再把游戏和所有补丁文件一起导入。

| 填写内容 | 导入时的选择 |
| --- | --- |
| `patch2.xp3` | 沿用单独导入的补丁 |
| `Update.zip` | 取出各目录中名为 `patch.xp3`、`patch2.xp3` 等的补丁 |
| `Update.zip>中文/patch2.xp3` | 只取这一份翻译。若分为 `.001`、`.002` 等卷，填写合并后的名称 |

同一编号有多份补丁时，需指明要使用的完整路径。优先匹配大小写相同的文件，忽略大小写后仍有多个候选时报告冲突。支持 ZIP、ZIPX 和带 ZIP 内容的自解压 EXE。播放器仅读取压缩包，不执行安装程序。若本体和可选补丁恰好在同一个包里，同时在“游戏程序名或发行包”选定该包。只读启动光盘仍不能安装外置补丁。

独立更新包的启动脚本和 EXE 不参与寻找游戏程序。玩家另行指定的注册表文件或光盘仍可从更新包中读取。补丁按文件名放到程序目录，覆盖同名旧补丁。原版 KAG 决定注册顺序，缺少 `patch3.xp3` 时不会自动注册 `patch4.xp3`。游戏库存储选定的实际文件路径，重开时不再扫描其他编号。不同选择使用各自的存档。[选择与挂载](../../src/engine/storage/external-patches.ts) · [程序与配置](../../src/engine/storage/distribution.ts) · [分卷、重开和注册表](../../tests/integration/packaged-patches.test.ts)

浏览器验收将同一套原版 KAG 剧情分别配上独立 XP3 和两份更新包。在游戏中点击选项、保存进度 7、推进到 99，刷新后从游戏库读回进度 7，核对脚本来源和书签字节。[原版模板验收](../../tests/library-browser/kag-external-patches.spec.ts)

## 剧情选项与鼠标释放

原版 KAG 遇到 `[endmacro]` 时先结束宏录制，再把宏体写入字典。脚本定义的写入函数此时可读取当前标签、继续读剧本或抛出异常。读取只写属性时没有可展开的宏体，写入只读属性时保留原属性。新增五项原版与 Web 共用的对照，覆盖属性、重入和异常，另在原版模板中检查选章、存档和返回。[原版宏字典操作](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/KAGParser.cpp#L1647-L1698) · [宏字典对照](../../tests/helpers/kag-macro-directory.ts) · [选章与书签](../../tests/browser/kag-macro-directory.spec.ts)

剧情按钮的点击回调隐藏或禁用父层后，原按钮仍应收到本次鼠标抬起。脚本主动释放捕获或转场交换图层时，捕获随之解除。保留原有双击记录，另用四次单击检查隐藏、禁用、主动释放和点击露出的剧情层，核对 24 条窗口与图层事件。[原版鼠标事件](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerManager.cpp#L337-L410) · [单击场景](../../tests/helpers/mouse-choice-capture.ts) · [转场与按钮](../../tests/browser/kag-layer-order.spec.ts)

## 光盘配乐

CUE 的 WAVE 音轨可使用 Microsoft ADPCM，支持单声道、双声道、七组标准预测系数和附加系数。按音块定位，只缓存当前解码块，末块采用有效采样数。普通 `WaveSoundBuffer` 的原版格式限制保持不变。托管运行用 FFmpeg 分别编码和解码，保存四份对照，逐采样核对并在浏览器中验收换曲、定位和暂停。[微软音频格式说明第 22 至 26 页](https://billposer.org/Linguistics/Computation/riffnew.pdf#page=22) · [FFmpeg 解码器](https://github.com/FFmpeg/FFmpeg/blob/n5.1.9/libavcodec/adpcm.c#L533-L552) · [生成参考音轨](../../scripts/generate-cdda-ms-adpcm.mjs) · [解码与定位](../../tests/conformance/cdda-ms-adpcm.test.ts)

## 托管证据

[第 223 批运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338)对应提交 `023b488`。本次只取回部分报告，尚未取得应用构建、过场转换、游戏加载、浏览器套件和本次 Web 书签对照的完整结果。

| 已取回的项目 | 记录 |
| --- | --- |
| [工具、引擎和 Worker 类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/job/154476318706) | 通过 |
| [旧影片转换器构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338/job/154476318104) | 补丁已应用，清单记录 WASM 大小为 4,319,469 字节。影片颜色和时间另待核对 |
| Windows 原版图层与转场 | 178/178 匹配，含此前缺少记录的 22 项。原有鼠标对照 24 项匹配 |
| Windows 原版 KAG | 152/154 匹配。新增的四项属性写入和三项释放时机对照均匹配。原有两项仍有差异 |
| Windows 原版条件配乐 | 55/72 匹配。两个音频服务已启动，DirectSound 没有枚举到实际播放设备，17 项报告无声音驱动 |
| Wine 原版条件配乐 | 72/72 匹配。暂停定位并恢复后先收到 `middle`，定时器读到 480。上次读到 400，保留两次观测值 |

`eof-finalize` 的原版记录为 `|ch|1:1|1|E`，预期为 `1:0|interrupt|1:0|1|S`。`live-condition` 的原版记录为 `if|YES|1|0|done|0`，预期为 `if|YES|1|1|done|0`。第 224 批继续按原值判定。另用普通 TJS 字典分别观察临时值、局部变量、主动清空局部变量和提前清理内存。报告单列清空字典前后、再次调用赋值函数后和清理内存后的终结次数，逐项比较原版、Web 源码与字节码。暂不改变虚拟机回收寄存器的方式。[纯 TJS 对照](../../tests/probes/tag-release.ts) · [双端报告](../../tests/probes/kag-sdk.ts)

第 224 批按合并批次交给 GitHub 托管运行器，新增行为等待验证。未运行、跳过和中断的项目均不计为通过。
