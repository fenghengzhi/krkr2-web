# 第 390 批　主图层、配乐控制与过场定位

本批代码和新增测试待 GitHub 托管验证。下列运行记录均来自更早的提交。

## 一个窗口能有几棵图层树

[第 388 批原版结果](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17522844043)里，`focus-staged-manager` 出现 `DrawDevice.cpp line 121` 的内部错误。相同提交的 [Web 集成第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17523704133)中，源码和字节码均能在同一窗口创建第二个主图层并切换。这暴露了[第 387 批](387-staged-chapter-focus-and-converted-audio.md)对默认绘图设备的判断错误。

原版 [DrawDevice 基类](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/DrawDevice.cpp#L106-L125)能保留多项注册，第 121 行是在移除找不到的管理器时抛错。此前遗漏了 [Window 默认选择的 PassThroughDrawDevice](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L149-L170)。这个[具体设备的添加函数](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/PassThroughDrawDevice.cpp#L2110-L2121)在已有管理器时就拒绝第二次注册。[图层构造](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L430-L447)会先连接主图层，再调用注册函数。这可以解释清理过程中出现的错误，现有跟踪未记录原版抛错的完整调用栈。

- [Web 图层构造](../../src/engine/scene/layer-objects.ts)在分配图像和登记脚本对象前检查[绘图设备](../../src/engine/scene/draw-devices.ts)。默认情况下，游戏应先释放旧主图层再创建下一个，也可以像[第 389 批](389-retained-chapter-panels-and-fragment-headers.md)一样沿用同一主图层，把菜单从旧页面移到新页面。重复构造应给出注册错误，原来的焦点、图像和另一个窗口仍然有效。未复现原版清理时的内部错误。
- [原版的主图层查询](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/WindowIntf.cpp#L1663-L1682)在没有主图层时抛出 `TVPWindowHasNoLayer`。[会话](../../src/engine/session.ts)在绘图设备仍连接且没有主图层时使用同一个可改写的消息。显式移除绘图设备仍采用现有的 Web 空值处理。
- 依赖多棵主图层树的 Web 项目可在创建第二棵树前调用 `System.setArgument("-webmultiroot","yes")`。该选项只影响此会话后续的额外注册。原有选章、焦点、绘图倍率和窗口更新场景继续覆盖这一扩展。
- [原版和 Web 共用脚本](../../tests/helpers/layer-focus-result.ts)比较第二次注册被拒、原主图层和焦点仍在、子层仍可获焦、释放后的错误消息、重新建立主图层。仅识别源码中的注册错误及原版实测的清理错误，保留诊断文字。原有十二项切换检查在 [Web 集成测试](../../tests/integration/layer-focus-result.test.ts)中单独运行。[绘图设备测试](../../tests/integration/window-draw-device.test.ts)还重复八次失败构造，比较图层数、图像占用和退出时的资源。

## 按钮还没重新挂上时，光标属于哪个窗口

[第 75 批](075-layer-script-cursor.md)将没有父层等同于没有管理器。实际[子层脱离父层](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L550-L576)后仍能用所属管理器访问[绘图设备的光标](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/DrawDevice.cpp#L337-L362)。[坐标换算](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L2618-L2689)只沿实际存在的父子关系累加位移。正在释放的图层、已退出的窗口和其他管理器仍不能移动当前窗口的光标。

[输入用例](../../tests/conformance/layer-cursor.test.ts)让未挂接的面板把指针移到画面上另一个按钮，检查悬停接收者、重新挂上后的坐标与暂存的横坐标。[浏览器用例](../../tests/browser/layer-cursor.spec.ts)用两个按键移动游戏内光标，比较位置 `105,65` 和 `59,36`，再用真实鼠标点击热点，要求交付一次点击并撤下虚拟光标。

## 音符调高后，哪条消息还能改变它

原版 [MIDIImpl](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/MIDIImpl.cpp#L485-L516)转发控制器消息。采用的 [Windows 合成器参考实现](https://github.com/microsoft/MIDI/blob/4db4520bd0e95ed224bb4458ad810091df783aac/src/in-box/Libs/MidiSynthLib/SynthEngine.cpp#L1121-L1154)收到非注册参数的任一选择字节时，都会把注册参数号的高、低两部分置为 127。此前 Web 只暂时停用该参数，下一次仅收到一个选择字节就会重新用上旧的另一半，可能把音符意外降一个八度。

[音高控制](../../src/engine/media/midi-pitch.ts)现在清除两部分选择，保留已经设置的音高。仍按[旧模式的控制器复位](https://github.com/microsoft/MIDI/blob/4db4520bd0e95ed224bb4458ad810091df783aac/src/in-box/Libs/MidiSynthLib/SynthEngine.cpp#L1183-L1202)保留当前选择。[四组乐谱](../../tests/helpers/midi-pitch.ts)交叉检查选择字节的先后顺序、精调、复位与重新选择。[浏览器](../../tests/browser/midi-pitch.spec.ts)还用游戏按钮和真实音频输出核对重播后先保持 880 Hz，补齐选择后变为 220 Hz。

### 31.2 秒时抬起延音踏板

[第 388 批 Node 集成第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/job/157469501505)执行测试的步骤从 08:00:53 UTC 到 08:02:08 UTC，以 143 退出。最后一条进度注解记录启动 52 个文件、结束 50 个文件，尚在执行 `midi-sustain` 和 `text-stream-errors`。前两条结束 30 和 40 个文件的注解显示，MIDI 延音在这两次记录之间开始，此后仍在执行。该组没有上传完整报告，无法断定哪个文件导致中断。

旧的[集成对照](../../tests/integration/midi-sustain.test.ts)在取完前 1375920 个源采样后发出踏板消息。混音器使用下一采样的时间，参考合成器却沿用了上个采样的起始时刻，松键早了 1/44100 秒。参考乐谱现在直接把松键写在第 6240 个刻度，对应 31.2 秒。两个声道逐个样本精确比较。遇到差异时仅输出首个不符的声道、采样位置和数值，避免构造两个大数组的差异报告。[独立对照](../../tests/conformance/midi-sustain.test.ts)比较 8、44.1 和 48 kHz 下按时与提前一帧松键的尾音。[托管工作流](../../.github/workflows/test.yml)另在加载和播放作业中执行 Asyncify 与 JSPI 两套延音场景。

### 暂停期间已选定的两段配乐

[第 388 批 Wine 记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17523898912)的声音用例 83/83，独立缓冲检查 7/8。`crossing-1000` 第一次读到 5 个解码单元，期望 4。22 毫秒后读到 12，光标停在源样本 125，交付的标签数仍为 0。实际听到的顺序符合四句河流曲、八句山路曲和再一句河流曲。

原版[启动函数](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L2799-L2826)同步填充后唤醒[后台解码线程](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L1794-L1836)。[对照脚本](../../tests/probes/wave-buffers-sdk.ts)先取计数再读状态和位置，首次仍严格要求 4。[乐谱](../../tests/helpers/wave-smooth.ts)增加两个互斥位置的计数。暂停结束前另存 `held-branches.txt`，逐行检查总数、河流和山路计数分别为 `12,4,8` 和 `16,4,12`。Web 继续核对具体标签、播放位置和双声道输出。

## 分片过场多出了一整段编码时间

[第 376 批 WebKit 第 6 组的八份跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17525935972)都在打开 XP3 过场后、显示菜单之前失败。游戏直接读到了以下时长，对应浏览器的 `duration` 和可定位区间终点。两种片头均覆盖 Asyncify 和 JSPI 的源码与字节码。

| 影片 | 编辑后的时长 | 编码视频长度 | 浏览器读数 | 失败数 |
| --- | ---: | ---: | ---: | ---: |
| `fragment-open-edit` | 6 秒 | 75776/12288 秒 | 12.166 秒 | 4 |
| `fragment-delayed-edit` | 6.5 秒 | 75776/12288 秒 | 12.666 秒 | 4 |

两次读数均接近前两列之和，等待画面的半秒只计入一次。[选轨器](../../src/formats/video/mp4-audio.ts)要求显示与解码时间差在首尾一致，编辑恰好裁去这段预解码时间，视频也必须达到整份选轨内容的终点。若另有更长的声音，不能据此撤回补写的时长。[浏览器判定](../../src/backends/video/browser/encoded-source.ts)保留既有的毫秒舍入界限和单次恢复期限。[格式测试](../../tests/conformance/video-fragment-duration.test.ts)还检查缺少等待时间、重复计算等待时间、裁掉完整画面和未编辑的原始分片。[过场游戏](../../tests/browser/video-fragment-duration.spec.ts)在命中此类错误时继续核对旧解码器、对象 URL、定位、配音和片尾书签。

同组还有五项暂停开场等待失败、一次混合模式定位超时和一次首帧游戏未等到启动标记。`retry-paused-opening` 在 1095 毫秒完成 43 毫秒定位，到 2138 毫秒才截获第一幅画面，此时媒体时钟已到约 56 毫秒。[第 381 批](381-paused-movie-start-and-clock-recovery.md)已修改对应的暂停请求和观察顺序，仍需在后续运行复查。

## KAG 按钮的两种画面读数

[第 376 批 Firefox 第 2 组跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17523284228)中的 `kag-layer-order` 在 Asyncify 字节码模式第一次检查按钮时失败。游戏已经返回 `2000001,button`。第一张截图请求耗时约 10.1 秒，中心取到窗口底色 `16,23,34,255`。其间录屏仍在页面下方的运行记录处，下一次请求时画布已回到视口，录屏上可见红色按钮。录屏无法证实精确的颜色或首次错读原因。

[图层顺序检查](../../tests/browser/kag-layer-order.spec.ts)现在在每次控制台操作后先把画布移回视口，等两次动画帧，再比较页面画布内部 24 × 16 区域的所有通道与截图中心像素。保留五步排序、转场、真实点击与松开事件。若颜色不符，附上第一张不符的 PNG，另记视口位置、画布、截图和耗时。

## 本次取回的 GitHub 托管结果

### 第 388 批

[Tests 472](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374) 对应 `b319aa20`。取回时 48 个作业成功、11 个失败、16 个执行中、14 个排队。累计核对 19 份制品的 SHA-256。部分大型附件下载超时，未把部分文件作为证据。

- [生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17523703693)通过。[工具检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17523612930)在菜单清单处解析失败。[一致性报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17525117565)计划 316 个文件，`node-reports.test.ts` 载入相同清单时发生转换错误，缺少该文件的完整摘要。记录 3561 项通过、1 项失败、7 项跳过。条件配乐 12 项和分片时长 21 项均通过。[第 389 批](389-retained-chapter-panels-and-fragment-headers.md)修改了清单的引号，待验证。
- [加载和播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17525048115)的 TAP 合计 3755 项通过，含不同执行模式和重复场景。[独立诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17523229534)中的图层定位在默认模式与禁用 Wasm 代码回收模式下各有 16/16。[默认菜单](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/job/157469502100)和[仅 Liftoff 菜单](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/job/157469502046)的独立诊断作业失败，注解仅有退出码 1。
- Node 集成[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17523704133)、[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17523179682)、[第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17524842606)各有 74 个文件的完整摘要，分别通过 486、611、650 项。第 2 组的 74 个文件缺完整报告，进度注解不能补齐。
- [Windows 原版](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17522844043)的 KAG 245/245、透明转场 102/102、转场和脚本 295/298、返回对象 22/23、声音 66/83。17 个声音用例没有声音驱动。除前述主图层外，两个影片参数用例的第 9 至 13 个字段和菜单构造的第 9 至 12 个字段出现 `EAccessViolation`。[Web 书签比较](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17525455083)通过 508/508，返回对象 44/46，两个菜单结果均为 Web 给出预期的参数错误、原版出现上述异常。
- [原版游戏启动盘](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17524183030)、[按卷名查盘](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17524976732)和[读取 Web 存档](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17524970712)均完成。[独立制盘比较](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17524583002)七份中六份完整。内嵌表的 UDF 1.50 CD-R 在 Linux 7.0.0-1020-azure 上仍无法挂载，`udfinfo`、Web 和补齐容量的 Web 读回成功。保留[第 245 批](245-standalone-video-cd.md)的独立检查。
- [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17524009315)和[Firefox](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17524547368)的独立兼容清单各 32/32，两个作业仍因工具检查失败。[Firefox 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/51004494374/artifacts/17525056254)通过 24/24。

### 第 376 批

[Tests 460](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781) 对应 `e4b6cc68`。取回时 66 个作业成功、19 个失败、3 个执行中、1 个排队。新增 5 份分组日志和 2 份详细记录，累计 54 份制品均已核对 SHA-256。按已收清单核对提交、构建、首次运行、独立用例和结束记录。

| 范围 | 分组 | 通过 | 失败 | 超时 | 跳过 | 总计 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2071 | 22 | 4 | 6 | 2103 |
| Firefox 普通 | 8/8 | 2077 | 25 | 0 | 1 | 2103 |
| WebKit 普通 | 5/8 | 1374 | 29 | 0 | 2 | 1405 |
| 普通合计 | 17/20 | 5522 | 76 | 4 | 9 | 5611 |
| 游戏库 | 4/5 | 661 | 0 | 0 | 0 | 661 |
| 离线应用 | 3/3 | 71 | 0 | 0 | 0 | 71 |

补收[Firefox 普通 2/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17524253131)、[WebKit 普通 2/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17525075313)、[6/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17524887991)、[8/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17524361693)和 [WebKit 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50959063781/artifacts/17525505126)。两种浏览器的第 2 组各有四次原版 KAG 选章检查提前读到 `CHAPTER 7`，此前已在[第 377 批提交](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494)调整观察时机。其余新增失败见上文。

本轮分支快照中，[第 377 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494)至[第 387 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50999503641)和[第 389 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653)仍在等待。后续按批取回。
