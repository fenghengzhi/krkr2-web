# 插件以外的实现进度

整体目标是完成 KRKR2 Web 模拟器，先实现插件以外的功能。玩家应能在浏览器里打开游戏、阅读剧情、选择分支、播放音视频、保存进度、退出，再从游戏库重开并读档。还要核对 TJS、KAG、图形、输入和系统接口与原版的差异，检查异常退出后的资源释放。当前目标未完成。

## 当前优先级

- 先恢复可信的回归结果。核对构建和类型检查，逐项查清哪些普通浏览器用例实际执行过。
- 优先解决会阻断游玩的故障。复查追加章节光盘能否进入菜单、过场能否播放到目标帧、读档后能否继续原分支。
- 继续对照原版在脚本对象释放、画面与输入、声音和系统接口上的行为。每批新增实现与托管验证结论分别记录。

## 后续工作

1. 第 240、241、242 批最终失败，游戏库 627 项中分别有 14、15、13 项失败。第 242 批 WebKit 普通第 2 组上传失败，仅有摘要。第 243 批最终失败，普通浏览器和游戏库分别有 157、13 项失败。第 244 批最终失败，普通浏览器、游戏库和离线应用分别有 157、14、1 项失败。第 245 批最终失败，普通浏览器 171 项失败、4 项超时、6 项跳过，游戏库 15 项失败，离线应用通过 68/68。第 246 批最终失败，Node 主套件以 143 退出，7 个 WebKit 作业未取得托管机。已收普通浏览器 4082 项中 87 项失败、6 项跳过，游戏库 517 项中 1 项失败，离线应用通过 46/46。第 247 批已收普通浏览器 4/20 组，离线应用通过 68/68，加载和播放组有 4 项路线相关失败。按提交取回第 247 至 278 批后续发布的结果，优先核对追加光盘首屏、菜单释放、读档路线、影片定位和循环配乐。第 226 至 239 批构建失败。第 240 批已生成应用，工具检查失败，普通浏览器 20 个分组实际执行零项，Node 主套件 23 项失败，三份兼容性清单合计缺 96 项。第 225 批 Firefox 普通和游戏库分别缺 168、30 项，WebKit 普通第 1、2、4 组合计缺 111 项，游戏库缺 73 项，第 3 组及独立兼容性清单未获托管机。第 223 批缺 207 项，第 224 批 WebKit 普通第 3 组未获托管机，另外三组缺 196 项，Firefox 和 WebKit 游戏库合计另缺 58 项。需按用例名核对后续分组。失败、取消和缺少报告的项目都不计为通过。
2. 对比第 227 批前后普通 TJS 字典和 KAG 的对象释放顺序，检查寄存器回收、终结器重入和停止时的资源清理。核对选章、鼠标捕获、从分卷更新包和光盘重开后的读档。分别记录 Windows 与 Wine 的声音结果。
3. 核对压缩光盘读取、配乐跳转和字体命中。继续追踪 WebKit 过场颜色与跳帧、Firefox 换配音。
4. 核对外置补丁在启动盘与临时插入的同名镜像间的隔离、还原启动盘后的章节与书签。对比 Firefox 的 AVI 回调时间和 QuickTime 准备播放后的真实画面。
5. 检查 Firefox 在游戏库切换音视频轨后的真实画面通知、WebKit 第二轮配音的静音段与首段音调，以及多声道短循环中按下游戏按钮后标签与输入的先后顺序。核对各分组的用例总数和实际结束数。
6. 对比 Windows 原版与 Web 低内存启动的字典顺序、图像缓存读数以及游戏库重开后的书签。复核 WebKit 教程返回菜单和退出、配乐标签顺序、旋转字形与游戏库取消后的实际文件状态。
7. 核对分卷 ZIP 中的原版书签、混合采样率光盘配乐的跨文件读取和换轨。检查普通字典四项观察是否齐全，依据原版十进制实数扩展对照定位双精度上限附近的转换差异。
8. 对照 Windows 与 Web 的启动译文、归档分隔符和自动搜索路径。检查自定义分隔符下 KAG 剧情回读和游戏库重开，复核光盘上的消息映射和程序内禁用标记。
9. 复核第 40 秒跳转前后的 MP3 读取和静音区间。比较回调内两层图像、暂停画面和片尾事件，检查第三个解码器的画面通知与旧请求释放。另查 Firefox 菜单换行后的实际点击和切换标签页时的真实失焦事件。
10. 核对实际显卡上传区域、重画后的整幅图像和原版 KAG 教程各条路线的进度。检查两种 ADPCM 过曲尾时的设备帧号、波形和频谱，核对 Video CD 开场首帧和后续章节。用浏览器用例清单检查各分组中断时的实际覆盖。
11. 对照 VC-1 帧率、末三包时长、片尾跳转的画面和两层像素。检查 UDF 策略 4096 的两张独立制盘、旧版文件读取记录和从游戏库重开后的 KAG 路线。另核对 1.50 VAT 的 Linux 只读挂载。
12. 核对按文件恢复前后的完整导出、刷新后的剧情进度和未选中的文件。检查音频设备中断、真实窗口切换和用户暂停的先后顺序。另查 Video CD 三段音调、音频与媒体时钟同时停顿的时长。
13. 对照原版和 Web 的滚轮消息坐标、定时器容量及光盘音量报错。检查游戏关闭滚轮后网页滚动与点击阅读、取消输入法控制后的文本和插入点，以及连续 40 和 41 个周期到期时的回调。
14. 对照绘图设备首选项，检查选章按钮边缘、全屏画面、缩放后的命中位置和显卡恢复。核对交错分片 MP4 在 0 秒的换配音记录，将第一帧已到达却无法跳回零的情况和第三台解码器播完仍无通知的情况分开记录。
15. 比较三种 Wave 缓冲配置在原版和 Web 中提前执行的标志次数、选中的乐句、跳转后的声音及标签。核对短缓冲的跨页读取和单声道输出。分别检查嵌入游戏与浏览器标签页真实失焦时的音量和返回后的播放进度。
16. 对照 Windows 原版和 Web 两种字形采样方式，核对抗锯齿关闭与开启、清理缓存后的字距和 XP3 自带字体。检查 WMV1 和 VC-1 开场的真实首帧、恢复前后图像和时钟。另查第二轮静音和准备播放的帧号。
17. 比较整数运算、32 位条件编译、原版存档导入和重新保存。检查负数与越界移位的实际结果，两种 KAG 书签重开后的分支、返回位置、计数器和画面。
18. 对照光盘换曲录音、十组跨文件声道及去加重。核对普通字典四次释放观察与 Web 执行顺序。检查十进制实数新旧样本的逐值差异，尤其是指数 308 中远离最大值的部分与第二十位数字的影响。
19. 分别核对默认临时会话、持久配置和拒绝 OPFS 时的大影片播放。检查原始 CUE 和压缩 ZIP 的打开、换轨、声音和退出后残留的分块。区分首个打开请求前的存储错误和解码器换轨后的画面通知超时。
20. 对照 Firefox 换配音和多影片连续打开时每个视频元素的回调、页面刷新及静音播放进度。检查重建后选中的声音、双层画面、失败回退和总等待时长。另查已收到首帧后再定位仍缺回调的情况。
21. 对比独立 DAT、XP3 和挂载光盘中的影片，检查错误后再次打开、逐帧定位、声音与退出清理。核对解码器返回值和 Node 进程退出码。分别查 WORM 制盘、原始 UDF 1.50 和追加外置表的镜像读回。
22. 逐项复核第 240 批 23 个 Node 失败和六组浏览器运行时的菜单异常。比较原版和 Web 的函数返回、寄存器复用、整理及终结器复活时点。核对 MIDI 暂停变速、短循环、跨设备读档后的音量和播放位置，以及缩放时的实际画面边界。
23. 对照 Chromium 游戏库四项 WORM 光盘的首次启动和重开。核对内层分卷的自动识别、不同版本的书签字节、刷新后的东线与西线，以及换盘符和临时插盘后的补丁与设置。
24. 对照 WebKit 首帧返回零时的画面和 Firefox 第 3 秒暂停时的画面提交记录。核对第 36 帧的编号、时钟、静音与中途关闭后的资源释放。复查三种浏览器共 12 次 WORM 光盘启动失败。
25. 对照 Ogg 配乐变换采样率、声道后的时长和音调，检查从 XP3 读取、跨段定位、重启读档及 SLI 返回。另查长曲跳转的读取范围与旧 CD 音轨的逐样本结果。
26. 复核第 241 批原版发现的 11 处整数移位差异，核对新增计数、动态字段及属性赋值。确认两条选章路线都生成原版书签，并能在 Web 端重开、读档和返回。核对 Asyncify 与 JSPI 互换后的编译脚本、存档摘要和退出清理。
27. 检查带字幕和章节的多轨影片能否打开、选择配音并恢复暂停画面。比较六种选轨组合的字幕、章节、媒体包位置和时间，核对分片文件换视频后的实际画面和声音。
28. 核对旧式 ZIP 九种压缩配置的独立读回、分卷导入和大文件取消重试。复核两条路线在清缓存与重开后的原版宏返回、游戏存档、图像和句柄，另查共享读位逻辑的 Deflate64 回归。检查 WebKit 换轨时首帧的完整图像、失败后的旧播放器及后续 3 秒定位。
29. 对比第 241 批和第 253 批 D 盘循环点的实录及在途请求，核对解除采样器循环后的尾奏。比对两组共 736 个既有十进制样本及 288 个新输入的三种存档和导入值，核实二进制指数切换时的舍入。
30. 核对多次录制的光盘是否从最新目录启动、读取第一段的主包和切换配乐。检查上一张游戏盘在换盘失败后能否继续使用，重开后核对章节和书签。复查 Firefox 短句循环标签的连续性、WebKit 启动失败和斜线透明度的同原点对照。
31. 核对两轮真实切换中 System 脚本回调、Web Audio 音量确认、播放位置和实录是否一致。分别检查 Firefox 从笔记框返回、系统 WebKit 标签切换和冻结后恢复。追查原版教程按 F 跳过已读剧情时的两次缺失回复、第一条路线超时和 WebKit 影片准备。
32. 核对 KAG 终结器打断和改读时的字符与游标，比较三种读取方式的调用数、字宽及两页完整画面。检查未修改教程在 Firefox、WebKit 按 F 后的查询时间与停止位置。另查 WebKit 重开时画布缺失、JPEG 启动标记和长 Ogg 循环的零样本。
33. 复核长 Ogg 游戏跳到第 84 秒时的七页交付、前 174 毫秒的旧音乐和回跳前 37 帧的连续输出。核对 WebKit 录音的设备帧与源位置差、连续静音和第二轮标签。检查第 243 批大影片的实际存储、解码与释放。
34. 核对 Firefox 开启 CD 音乐时的按钮、点击和实际增益，检查静音后设备恢复。比较影片换轨时两个画面回调与旧请求取消的顺序，单列第三个元素的首帧和第二个元素在第 6 帧的暂停定位。补收第 243 批 Firefox、WebKit 大影片和游戏库。
35. 对照图层影片第 6 帧定位后的媒体通知、静音预播和双层图像。检查准备回调选择第 12 帧后，游戏和解码器分别保留的画面。比较分片影片打开与指定第 0 帧时的时钟。核对 Xvid 与 DivX 3 的第 50 帧、显式颜色声明和原有连播结果。补收第 243 批 Firefox 第 3 组与 WebKit 第 1、2、3、6 组，查看两份第 7 组报告中的大影片和流选择现场。
36. 补收第 243 批 WebKit 普通第 3 组和游戏库第 1 组，跟进大影片在 Firefox 收到索引后创建播放地址、第三个元素首次呈现和游戏库 3 秒定位的结果。检查 WebKit 实际使用的分块格式、退出后的文件和事务。另查 6 项 Video CD 游戏在第 50 帧后缺少播放标记的问题。
37. 复核 Video CD 在 2 秒处的第 49 号画面、回零时的首幅通知和继续游戏后的整屏图像。核对 WebKit 暂停时钟、候选播放器的可定位区间及第 6 帧的配音切换。补收独立影片读回和双语 MPEG 归档。继续排查读档路线与原版菜单释放。
38. 对比 Windows 原版和 Web 读回两层剧本调用时的属性读取顺序、书签票号和菜单释放时点。复核 WebKit 首屏颜色、旧影片 19 项中心颜色偏差、4 项定位和 QuickTime 来源帧。
39. 核对八个独立 XP3 过场的解码颜色和图层，检查只转换音频时原视频包、配置和播放时间。跟进 WMV1 及 VC-1 在 1 秒定位时相邻帧与目标帧通知的先后，检查原版转场首屏的读图耗时和不符通道。
40. 对照 Linux 与 Web 读取的追加光盘文件，检查新目录能否沿用原版启动包、跨区段读取章节并从游戏库恢复书签。继续跟进第 246 批修订的 WORM 目录标志和 Firefox 大影片的 3 秒定位。
41. 核对暂停后从原路径恢复的书签、图鉴和保留的笔记，复查 WebKit 从游戏库打开命名书签时的页面和 Worker 状态。检查停止过场的瞬间是否仍有真实预热画面等待提交，旧图层和两路静音是否保持到停止。
42. 对照过场的暂停事件与游戏状态回调，检查页面继续、换配音途中移动、重复停止和关闭后的画面与声音。复核 Firefox 第四台播放器两轮静音播放后的首帧、交错影片的零秒画面和 WebKit 换轨失败时原播放器的恢复次数。
43. 核对重建选章菜单后的登记顺序、显示位置、关闭时的释放顺序和高位整数分组。检查键盘选择跟随仍存在的条目，跟进原版父项释放、对象复活和游戏重新进入标题后的状态。
44. 对照原始 Nero 影片的盘面时间和每个扇区的内容，检查追加光盘的跨段读取、跳转、声音和继续游戏。核对事件生命周期的主套件和两次独立执行，分别确认四项缺失结果和异常转储。
45. 检查跨版本复制个别书签后保留的笔记、刷新后的进度和重复目录名。比较 Windows 与 Web 的图层树日志，核对回调改变子层后的顺序。复查 Chromium 换盘保存后的第二次到访，补收第 245 批 Firefox、WebKit 其余分组。
46. 对比原版教程按 F 前后的文字解析、图层和字体读取、让出次数及控制台回复。复核指针停在选项时的命中和焦点。第 245 批 WebKit 普通与游戏库各组均已收齐，继续检查 Video CD 回零后的首个画面时间。
47. 对比选轨后的分片总长、切换语言后的可定位区间与最后半秒画面，检查重新打开时的资源释放。复查正式播放前的静音预播、第 6 帧绿色图层和 Firefox 换配音时的首帧通知。
48. 对照两张 Windows 制作的 UDF 盘在主副本和备用副本各损坏一处时的目录、文件摘要、日文章节及书签。第 246 批三种浏览器共 12 次 WORM 启动均通过。跟进 Firefox 游戏库换视频轨后定位到第 3 秒的画面提交。
49. 复核 JSON 与原版 ZIP 的按文件导出、重开后两次读档和保留笔记。检查两个标签页同时写入时数据库里的旧进度、未提交文件的导出以及存档总量。按名称在后续提交中复核第 246 批 WebKit 缺测的普通 841 项、游戏库 110 项、离线应用 22 项和独立兼容性清单 32 项。
50. 对照 Windows 原版和 Web 的图层识别、绘图面、裁剪与警告。核对图鉴改写原图后的三页画面，以及日志回调释放图层时的错误和像素。跟进 Firefox 影片切换配音与 WebKit 录音、字体透明度差异。
51. 核对 Firefox 大影片和多轨游戏换轨后页面刷新与视频回调的先后，检查游戏库定位到 3 秒的整幅图像、按下暂停再继续时的音画，以及停止后子文档和媒体资源的释放。对照 WebKit 两种配乐速度下的淡出指令帧号与实际录音。
52. 核对原版与 Web 的 KAG 日志顺序、回调换章、宏登记与复制解析器。检查渡船短篇首次登船、返回、从书签再次登船时的分支和栈深，以及等待信号脚本时停止后的资源释放。
53. 对照原版教程按 F 后各页的行列、单字宽度查询次数、零间隔写入次数与选项页历史。复核其他计时器在快进期间的触发时间、取消待发事件与改回正间隔后的下一次触发。
54. 复核两扇软件绘制窗口的像素、缩放与恢复，检查原版教程选项和退出。单独核对 Linux WebKit 未修改浏览器能力时的播放器重启、存档、图形与 KAG 航线。对照第 247 和 250 批的路线标签、原版书签生成及双向读档结果。

## 批次记录

第 278 批在 Worker 首次无法使用 WebGL2 时增加 Canvas 2D 绘制，待托管验证。第 247 批普通浏览器已收 4/20 组，1013 项通过、1 项跳过。离线应用通过 68/68。游戏加载和播放通过 1595/1599，未通过的 4 项都在等待路线标签。整批结论仍待取回。[278 软件绘制与第 247 批结果](decisions/278-software-window-presentation.md)

第 277 批处理原版 KAG 快进时的单字测量和反复写入零间隔，待托管验证。第 246 批最终失败。普通浏览器收到 16/20 组，3989 项通过、87 项失败、6 项跳过。游戏库收到 4/5 组，516 项通过、1 项失败。7 个 WebKit 作业未取得托管机，Node 主套件退出码 143。[277 快进与第 246 批最终结果](decisions/277-kag-fast-forward-widths-and-timers.md)

第 276 批补齐 KAG 日志通知，调整标签检查、方法参数与返回操作，待托管验证。第 246 批 Firefox 游戏库已收齐，208/209 通过。8 项外部补丁重开读档均通过，另有 1 项大影片换轨后定位超时。[276 剧情进度与第 246 批结果](decisions/276-kag-logging-callbacks.md)

第 275 批处理过场换轨后页面和影片回调同时停住的问题，待托管验证。第 246 批的 12 次 WORM 追加章节光盘启动均已恢复东线。普通浏览器已收到 15/20 组，通过 3787 项、失败 85 项、跳过 6 项，整批仍无最终结论。[275 页面刷新与历史记录](decisions/275-cutscene-page-refresh.md)

第 274 批修订图层间绘制、图像共享和旧参数警告，待托管验证。第 246 批 Chromium 游戏库通过 209/209，4 次 WORM 追加光盘均恢复东线，4 次换盘均恢复到达章节。普通浏览器收到 9/20 组，共 2425 项通过、21 项失败、6 项跳过，整批仍无最终结论。[274 图层间绘制与第 246 批浏览器结果](decisions/274-layer-transfers.md)

第 273 批支持按文件导出存档并检查不同标签页合并后的容量，待托管验证。第 246 批游戏加载与播放专项通过 1579/1583，四项失败均与 KAG 剧情标志有关。直接运行时六组通过，Windows 原版与 Web 端五种对象释放观察均一致。普通浏览器只收齐两个分组，整批尚未结束。[273 存档导出与第 246 批部分结果](decisions/273-selected-save-export.md)

第 272 批调整 UDF 镜像恢复及目录校验，待托管验证。第 245 批最终失败。游戏库通过 612/627，三个浏览器合计 12 次 WORM 启动错误均显示目录标志不一致。另有两次换盘保存观察和一次影片定位失败。[272 实现与第 245 批最终记录](decisions/272-udf-metadata-recovery.md)

第 271 批处理分片影片的重复时长，待托管验证。第 245 批普通浏览器 20 个分组已收齐，4923 项中通过 4742 项、失败 171 项、超时 4 项、跳过 6 项。离线应用通过 68/68。游戏库尚缺 WebKit 两组。[271 实现与第 245 批普通套件结果](decisions/271-fragmented-cutscene-duration.md)

第 270 批调整逐字绘制的状态读取和图层重复赋值。待托管验证。第 245 批 Firefox 普通套件通过 1565/1641，游戏库通过 204/209。WebKit 普通套件已收六组，通过 1174/1241，另有 62 项失败、4 项超时、1 项跳过。离线应用通过 22/22。[270 实现与历史记录](decisions/270-kag-message-layer.md)

第 269 批支持跨版本按文件迁移书签和脚本 `Layer.dump()`，修订换盘保存后的章节观察。待托管验证。第 245 批 Chromium 普通套件通过 1631/1641，失败 6 项，跳过 4 项。游戏库通过 203/209。Firefox、WebKit 已收部分分组。[269 实现与历史证据](decisions/269-cross-version-bookmarks-and-layer-dumps.md)

第 268 批补上光盘追加录制后跨区段读取过场影片，另加两组事件生命周期复跑，待托管验证。第 245 批 Node 主报告 4995 项通过、25 项失败、5 项跳过。一次进程中断使四项用例缺少结果。过场转换主组通过 27/27。[268 实现与第 245 批部分结果](decisions/268-xa-movie-tracks.md)

第 267 批调整章节菜单反复更新时的登记、清理、分组和键盘选择。第 244 批普通浏览器 4911 项中 4748 项通过、157 项失败、6 项跳过。游戏库 14 项失败，离线应用 1 项失败。第 245 批已发布部分结果。第 267 批待托管验证。[267 实现和历史记录](decisions/267-rebuilding-chapter-menus.md)

第 266 批调整过场暂停、停止与换轨时的进度读取，待托管验证。补收第 244 批的 18 份日志。Firefox 普通套件 1637 项中 1561 项通过、75 项失败、1 项跳过。WebKit 普通套件已收六组，仍缺第 2、3 组和游戏库第 1 组。[266 改动与逐组结果](decisions/266-video-pause-clock.md)

第 265 批支持从同一游戏的备份恢复所选原路径，修订暂停和文件选择的衔接。第 244 批 Chromium 普通套件 1637 项中 1624 项通过、9 项失败、4 项跳过。WebKit 游戏库第 2 组还出现一次重开时页面崩溃。第 244 批回收时未结束。第 265 批待托管验证。[265 改动和历史记录](decisions/265-backup-restore-and-cutscene-stop.md)

第 264 批补上多区段 UDF 卷标、启动包和章节读取。第 243 批的 12 项 WORM 游戏库失败在三种浏览器都记录了相同的目录标志错误。该样本已于第 246 批修订，两批改动均待托管验证。[264 实现与历史证据](decisions/264-multisession-udf-games.md)

第 263 批调整 Windows Media 和 QuickTime 标清过场颜色及隐藏解码器的暂停定位。第 243 批 WebKit 的 19 项颜色失败均已定位到具体影片，另 4 项在暂停定位后只收到相邻画面。改动待托管验证。[263 实现与历史画面](decisions/263-windows-quicktime-color-and-paused-seeks.md)

第 262 批调整 KAG 跨剧本读档与解析器释放，待托管验证。已收齐第 243 批浏览器日志。普通浏览器 4887 项中 4724 项通过、157 项失败、6 项跳过，游戏库 627 项中 614 项通过、13 项失败，离线应用 68 项通过。[262 实现和第 243 批结果](decisions/262-kag-return-frames-and-reader-lifetime.md)

第 261 批处理过场回到片头和换配音。第 243 批三种浏览器各有六项 Video CD 章节用例，Chromium、Firefox 全部通过，WebKit 六项都在回零时缺少画面回调。第 261 批的改动待托管验证。[261 实现和历史对照](decisions/261-cutscene-rewind-and-language.md)

第 260 批调整大影片存储、MP4 选轨与首帧恢复。待托管验证。[260 实现与现场](decisions/260-large-cutscene-storage-and-selection.md)

第 243 批普通浏览器已核对 19/20 组，4522 项通过、128 项失败、6 项跳过。游戏库已收 4/5 组，504 项通过、13 项失败。离线应用三组 68 项均通过。缺 WebKit 普通第 3 组、游戏库第 1 组与整批终态。

第 259 批调整图层影片暂停定位、准备播放后的首帧、分片影片的起始定位和未标色的标清 AVI。待托管验证。[259 实现、画面时间和历史结果](decisions/259-paused-cutscenes-and-avi-color.md)

第 243 批普通浏览器已核对 15/20 组的逐项日志，3701 项通过、109 项失败、5 项跳过。Firefox 和 WebKit 第 7 组分别有 51、33 项失败，其中大影片各有 18、7 项失败。游戏库另收两组，299 项通过、9 项失败。整批终态待收。

第 258 批拆分声音授权与静音，延后影片换轨时旧播放器的释放，改动待托管验证。[258 实现和两类影片失败](decisions/258-sound-and-video-controls.md)

第 243 批普通浏览器已收 9/20 组，共 2393 项通过、18 项失败、5 项跳过。Chromium 大影片 18/18 通过。Node 主套件 25 项失败。其余分组和整批终态待补。

第 257 批调整长配乐定位，跨越硬跳转和曲尾准备下一段，保留旧乐句的临近音频。待托管验证。[257 实现、断音位置和历史结果](decisions/257-linked-music-playback.md)

第 242 批最终失败。普通浏览器 20 组统计共 4857 项，4709 项通过、141 项失败、1 项超时、6 项跳过。19 组已逐项核对，WebKit 第 2 组只有摘要。游戏库 614/627 通过。第 243 批游戏专项 1524/1541 通过，整批终态和其余结果待收。

第 256 批调整 KAG 逐字读取、图层整数查询和 Canvas 单字测量。增加两页 XP3 的画面对照和原版教程快进记录，待托管验证。[256 实现与历史摘要](decisions/256-dialogue-and-fast-forward.md)

第 242 批普通浏览器已收 18/20 组统计，4309 项通过、110 项失败、1 项超时、6 项跳过。新增两组 WebKit 暂只有摘要，已逐项核对的仍为此前 16 组。

第 255 批调整页面恢复时的配乐和应用激活。补充真实标签切换、嵌入游戏和恢复时序验收，待托管验证。[255 实现与分组结果](decisions/255-background-music-and-activation.md)

第 242 批普通浏览器已收 16/20 组，3937 项通过、106 项失败、1 项超时、6 项跳过。Chromium、Firefox 游戏库合计 409/418 通过。三个浏览器的离线应用合计 68/68 通过。WebKit 其余分组和整批终态待补。

第 254 批增加多区段 CloneCD 与 Nero 镜像读取。游戏可从追加目录读取第一段的 XP3，也可从音轨后的数据区段启动。另调整短循环录音时的事件记录和旋转字形的像素对照。改动待托管验证。[254 实现与作业摘要](decisions/254-multisession-game-discs.md)

第 242 批补收普通浏览器 10 组，共 2579 项通过、24 项失败、6 项跳过。Chromium 游戏库 205 项通过、4 项失败。下载服务恢复后已核对 11 份日志，计划、开始和结束的编号逐一相符。独立 KAG 和升级清单三种浏览器共 96/96 通过。其余分组和整批终态待补。

第 253 批调整 CD、Wave 及单个无条件回跳的循环预读，修订 TJS 最高两个十进制数量级的输入舍入。改动待托管验证。[253 实现与历史结果](decisions/253-loop-prefetch-and-decimal-boundaries.md)

第 241 批最终失败，游戏库 627 项已全部结束，612 项通过。第 242 批已生成应用，类型检查日志无诊断，Node 主套件 25 项失败。Chromium、Firefox 独立兼容性清单各 32 项通过。WebKit 归档待补收。已核对十种跨文件声道布局，原版与 Web 新增 340 个十进制输入中有 22 个不同。

第 252 批增加旧式 ZIP 发行包和存档的读取，检查六种压缩方法混用、分卷导入原版书签和游戏库重开。另修订暂停后在首帧内换视频轨的处理。改动待托管验证。[252 实现与历史结果](decisions/252-legacy-zip-games.md)

第 241 批 Firefox、WebKit 游戏库第 2 组各执行 99 项，各有 94 项通过、5 项失败。两边都缺少四次追加光盘的启动菜单和一次影片暂停结果。Firefox 两次定位均到了 3 秒，最后提交的画面仍为 0 秒。WebKit 在换轨时停在 14.537 毫秒，尚未执行 3 秒定位。两边第 1 组待补收。

第 251 批扩展 MP4 选轨，保留字幕和章节，增加 XP3 配音切换及分片影片画面对照，待托管验证。[251 过场影片与托管记录](decisions/251-mp4-timed-text.md)

第 241 批 Chromium 游戏库完成 209 项，205 项通过。4 项追加写入光盘都在菜单前报告目录标志不一致。大影片重开和分卷发行包通过。取回时尚无 Firefox 和 WebKit 游戏库结果。

第 250 批修订 TJS 的右移赋值与超出字长的计数，修正选章场景中的多余字符，增加跨后端读档检查，待托管验证。[250 实现与原版对照](decisions/250-route-shifts-and-saves.md)

第 241 批取回时仍在执行。Node 主套件 4977 通过、27 失败、4 跳过，20 个普通浏览器分组均因导出缺失执行零项。原版 KAG 对照 168/170，东西两条路线未生成书签。4 个普通字典释放观察在两种 Web 模式中均匹配。

第 249 批增加 Ogg 配乐跨采样率、跨声道播放和跳转。压缩 XP3 中的脚本及字节码读档、循环与浏览器输出待验证。[249 分段配乐与托管记录](decisions/249-vorbis-chains.md)

第 240 批最终失败。补收 Firefox 与 WebKit 游戏库第 1 组各 110 项，均通过。三种浏览器游戏库共 613 项通过，12 项追加写入光盘启动失败，2 项过场影片失败。普通浏览器 20 个分组均未实际执行。

第 248 批修订影片回零和暂停定位，保留首帧时核对每个像素，静音恢复时要求实际提交选中的画面。新增编号影片与中途取消检查，待托管验证。[248 游戏库过场影片](decisions/248-library-cutscene-presentation.md)

第 240 批 Firefox 和 WebKit 游戏库第 2 组各完成 99 项，各通过 94 项。两边各有四项 WORM 启动失败。另有一项 144 MiB 影片，Firefox 在换轨后定位失败，WebKit 在打开时等待第 2 帧超时。第 1 组与整批终态待收。

第 247 批支持选择发行包中另一个 ZIP 里的游戏，按实际包名重开并区分各版本的存档。补充光盘、注册表和游戏库分支验收。改动待托管验证。[247 合集版本与游戏库读档](decisions/247-zip-game-editions.md)

第 240 批 Chromium 游戏库 209 项均执行结束，205 项通过。四项 WORM 光盘游戏首次启动报 `UDF: inconsistent directory flag`。JPEG 和 PNG 的三组独立对照共 103 项通过，另有低位深 PNG 专项 8 项通过。整批终态待收。

第 246 批调整 MIDI 乐谱和输出时钟，补充跨采样率的章节读档，统一字形采样限制。修订光盘与绘图验收，增加原版菜单和对象释放对照。改动待托管验证。[246 配乐、对象释放和光盘剧情](decisions/246-midi-clocks-and-object-release.md)

第 240 批 Node 主套件 4973 项通过、23 项失败、4 项跳过。游戏专项 1471 项通过、15 项失败，和主套件有重叠。普通浏览器 20 组均未执行用例，六组直接运行时都遇到菜单断言失败。离线验收 68 项、焦点和活动窗口 25 项通过。整批终态待收。

第 245 批增加独立 2336 字节扇区影片读取，隔离解码返回码，修订 WORM 制盘并补充 UDF 1.50 外置表对照。改动待托管验证。[245 影片读取、光盘对照与历史结果](decisions/245-standalone-video-cd.md)

第 239 批最终失败。第 240 批独立书签和 DCT 浏览器验收分别 4 项通过。Web 两种执行模式各有 169 项 KAG 和 4 项字典匹配，十进制扩展对照的三条转换路径各有 70 个差异。影片转换文件级检查、WORM 制盘、UDF 1.50 原始镜像的 Linux 挂载均失败。整批终态待收。

第 244 批在换轨或打开图层影片时，允许重建一次已经静音播放却没有提交首帧的解码器。保留原片源、原期限和暂停画面要求。改动待托管验证。[244 影片首帧、验收与补收结果](decisions/244-cutscene-decoder-recovery.md)

第 236 至 238 批均失败，第 239 批取回时仍在执行，工具检查已失败。第 237 至 239 批的 Windows 原版各有 168 条 KAG 记录匹配，三次受控滚轮的窗口和图层坐标均为 (115, 128)。第 239 批 Wine 的三组配乐缓冲观察与预期一致。

第 243 批为需要分段读取的大影片增加 IndexedDB 临时存储和异常退出后的清理。在默认临时会话与独立持久配置中分别验收。改动待托管验证。[243 临时存储、限制和上批报告](decisions/243-temporary-movie-storage.md)

第 233 至 235 批均失败。第 236 批回收时仍在执行，构建和工具检查已失败。第 234 至 236 批的 Windows 原版各有 167 条 KAG 记录和 49 项自制图像对照匹配，四项普通字典观察齐全。Windows 声音各 55 项匹配、17 项无驱动，Wine 各 72 项匹配。

第 242 批修订虚拟光盘的扬声器位置、跨文件声道切换、混合采样率测试和脚本实数上限转换。改动待托管验证。[242 实现、限制和回收报告](decisions/242-disc-speakers-and-decimal-limits.md)

第 230 至 232 批均失败。补收时第 233 批还在执行，构建和工具检查已失败。第 231 至 233 批 Windows 原版各有 167 条 KAG 记录匹配，四项普通字典观察和 396 项实数样本齐全。Windows 声音各 55 项匹配、17 项无驱动，Wine 各 72 项匹配。

第 241 批修订 TJS 整数计算、条件编译和 KBAD 存档，增加跨文件 KAG 路线的原版书签与浏览器重开验收。改动待托管验证。[241 实现与验收记录](decisions/241-integer-flags-and-conditional-scripts.md)

补收第 227 至 229 批构建和终态，三批均失败。第 230 批回收时仍在执行，类型检查失败，Windows 原版配置 7 项均匹配，包含两种低内存设置。第 228 至 230 批原版各 167 条 KAG 剧情匹配，普通字典各缺 4 项有效观察。Windows 声音各 55 项匹配、17 项无驱动，Wine 各 72 项匹配。

第 240 批补上视频定位函数的导入，修订首帧内暂停时的片头恢复，接入四倍与八倍字形采样。改动待托管验证。[240 实现与验收证据](decisions/240-opening-clocks-and-glyph-sampling.md)

[第 225 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869)和[第 226 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50115420820)均以失败结束。补收第 225 批 WebKit 普通第 2 组和游戏库，两组超时，合计 426 项通过、40 项失败、119 项未报告。第 226 批构建和工具检查失败。[第 227 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50119872939)回收时仍在执行，工具检查已失败。两批 Windows 原版声音各 55 项匹配、17 项缺声音驱动，Wine 各 72 项匹配。普通字典观察仍不完整。

第 239 批接入两级 Wave 缓冲长度，调整连续配乐预读、条件分支和游戏窗口音量。改动待托管验证。[239 实现、验收和补收记录](decisions/239-wave-buffers-and-focus.md)

[第 225 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869)本次取回 Firefox 普通第 2、4 组与游戏库、WebKit 普通第 1、4 组。五组均超时，1329 项通过、157 项失败、1 项跳过、263 项未报告。WebKit 普通第 3 组及独立兼容性清单均未获托管机。回收时整批仍在执行。

第 238 批支持整幅画面的平滑和最近邻缩放，接入绘图设备偏好和双缓冲设置。换配音时保留处在可定位范围之前的暂停起点。改动待托管验证。[238 实现、限制和 Firefox 记录](decisions/238-scaled-chapters-and-opening-frames.md)

[第 225 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869)本次补收 Firefox 普通第 1、3 组，共 762 项通过、26 项失败、1 项跳过。回收时整批仍在执行。

第 237 批接入定时器、窗口滚轮、输入法和 CD 音量选项，修订定时器积压处理及虚拟光驱音量计算。改动待托管验证。[237 实现与验收](decisions/237-window-input-timers-and-disc-volume.md)

[第 225 批 Chromium 游戏库报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869/artifacts/17164545126)的 190 项全部通过，包括光盘、分卷和 KAG 补丁重开。本次补收时整批仍在执行。普通套件和其他作业的失败与取消记录保留如下。

第 236 批增加按文件恢复存档、前台音频恢复和 Video CD 播放观察，待托管验证。[236 实现与第 225 批补收结果](decisions/236-selective-bookmarks-and-audio-return.md)

[第 225 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869)补收时仍在执行。Chromium 普通套件 1519 项通过、47 项失败、4 项跳过。WebKit 离线 22 项通过。Node 及游戏加载作业均超时取消。Node 已结束的用例中有 4782 项通过、26 项失败、2 项跳过，两个压缩包重开用例未结束。游戏加载 8 份完整 TAP 共 214 项通过，另一份只留下 9 条通过记录。

第 235 批支持沿 UDF 更新记录读取最新目录和 XP3，在 VC-1 转换时保留名义帧率，修订光盘重开验收的类型声明。改动待托管验证。[235 实现及报告](decisions/235-recorded-chapters-and-vc1-timing.md)

[第 225 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50111231869)回收时尚未结束。生产构建、6 项直接运行时、23 项真实窗口活动和 46 项 Chromium、Firefox 离线测试通过。工具类型错误阻塞两份兼容性清单，各 32 项未报告。过场转换 25/26 通过，VC-1 末帧已到 3980 毫秒，帧长仍有偏差。UDF 1.50 挂载、KAG 终结时点、字典和实数对照仍需追踪。

第 234 批接入图层局部纹理更新，修订虚拟光盘循环与 Video CD 开场恢复。新增行为待托管验证。[234 实现和验收依据](decisions/234-dialogue-textures-and-disc-loops.md)

[第 224 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812)终态为失败。WebKit 普通第 1、2、4 组合计 860 项通过、117 项失败、1 项跳过、196 项未报告，三份作业均超时。第 3 组未执行。本次补收的第 1、4 组分别有 14 和 64 项失败。下方各批次保留回收当时的记录。

第 233 批调整播放中跳转的缓存处理和图层影片取帧时机，补充换配音对照及窗口点击检查。改动待托管验证。[233 改动与六份补收报告](decisions/233-playing-seeks-and-movie-layers.md)

[第 224 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812)回收时仍在执行。Firefox 普通四组共 1464 项通过、105 项失败、1 项跳过。WebKit 普通第 2 组有 258 项通过、39 项失败、98 项未报告。Firefox 和 WebKit 游戏库分别有 177 和 137 项通过，另有 9 和 49 项未报告。后三份作业均超时取消。

第 232 批接入程序旁的 `msgmap.tjs` 和游戏指定的 `-arcdelim`，覆盖 XP3 分支、图像、音视频文件和书签。新增行为待托管验证。[232 启动与补收证据](decisions/232-launcher-messages-and-archive-paths.md)

补收[第 224 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812)后，Chromium 普通四组合计 1524 项通过、42 项失败、4 项跳过。Firefox 普通第 3 组有 379 项通过、17 项失败。WebKit 普通第 3 组未获托管机，取消且未执行。独立兼容性清单三浏览器共 96 项通过。回收时整批仍在执行。

第 231 批接入分卷存档恢复、CUE 跨采样率配乐，修正字典释放和鼠标事件验收，增加原版十进制实数对照。新增行为待托管验证。[231 实现与证据](decisions/231-split-saves-and-mixed-disc-audio.md)

[第 224 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50106604812)回收时仍在执行。构建和类型检查通过，Chromium 游戏库 186 项通过，普通第 1、3、4 组共 1137 项通过、34 项失败、4 项跳过，三浏览器 PWA 共 68 项通过。游戏加载、Node 与直接运行时作业超时取消。原版 KAG 157/159，Web 源码 158/160，普通字典和字节码未取得完整记录。

第 230 批接入低内存配置、对话字形复用，修订游戏库存储提示和空间估算，增加低内存 KAG 选章和存读档验收。改动待托管验证。[230 实现与证据](decisions/230-low-memory-and-dialogue.md)

[第 223 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338)以失败结束。补收的 WebKit 普通第 1 组超时取消，368 项通过、16 项失败、1 项跳过、8 项未报告。三浏览器 PWA 共 68 项通过。合并已取回的普通、游戏库和 PWA 分组，共 4812 项通过、275 项失败、6 项跳过、207 项未报告。以下保留各次回收时的记录。

第 229 批修订过场定位、预热和换配音、转码图层影片的循环播放与密集声音标签处理，待托管验证。补收第 223 批 Firefox、WebKit 各三份报告，五个作业超时取消，一个失败，共 199 项未报告。WebKit 游戏库已有 134 项通过，仍缺 48 项。[229 分组记录与待验证项](decisions/229-movie-loops-and-label-delivery.md)

第 228 批增加光盘启动时的外置补丁、换盘隔离和游戏库重开验收，修订暂停影片定位和准备播放。补收第 223 批 Firefox 普通浏览器第 2 组，380 项通过、11 项失败。新改动待托管验证。[228 实现与录像记录](decisions/228-boot-disc-patches-and-paused-video.md)

第 227 批修订游戏脚本和内置类的寄存器复用、KAG 终结器触发中断的时点、过场切换配音、预热时首帧恢复和旋转字幕。修订待托管验证。[227 实现与证据](decisions/227-returned-registers-and-cutscene-audio.md)

补收[第 223 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338)两个普通浏览器套件的第 3 组。Firefox 377 项通过、15 项失败，WebKit 378 项通过、14 项失败。其余分组仍需核对。

第 226 批修订 ZIP 内分卷 XP3 的解压队列、窗口滚动、旋转文字装饰、暂停过场定位、流式配乐与 MIDI 总音量。修订待验证。[226 实现与证据](decisions/226-packaged-chapters-and-media-seeks.md)

补收[第 223 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338)的 Chromium 游戏库报告，182 项通过。四组普通套件共 1516 项通过、42 项失败、4 项跳过。Node 作业取消，逐项事件保留了 31 条用例失败记录，分卷归档文件没有结束记录。保留以下早期回收记录。

第 225 批修订 UDF 重开、压缩光盘内的归档读取、KAG 轻量书签与文字点击区域、配乐定位、FLAC 读取和 VC-1 末帧时间。修订待托管验证。[225 实现与证据](decisions/225-disc-reopen-and-cutscene-timing.md)

补收[第 223 批结果](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338)。生产构建通过。游戏加载等专项 556 项通过、10 项失败、1 项超时取消。过场转档主报告 25/26，分片 MP4 另有 4/4。Web 与原版 KAG 对照 306/310，源码和字节码均只在两项对象释放时机上有差异。UDF 1.50 独立制盘的 Linux 挂载失败。保留以下早期回收记录。

第 224 批支持从更新包选取 XP3 补丁，修订 KAG 宏定义和鼠标捕获，接入 Microsoft ADPCM 光盘配乐。新增行为等待托管验证。[224 实现与上批报告](decisions/224-packaged-updates-and-choice-controls.md)

[第 223 批托管运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50102150338)对应 `023b488`。工具类型检查通过，旧影片转换器已经构建。原版图层与转场匹配 178/178，KAG 匹配 152/154，声音在 Windows 匹配 55/72，在 Wine 匹配 72/72。生产构建、过场和游戏验收等报告待回收。[223 实现与验收](decisions/223-kag-macro-routes-and-cutscene-recovery.md)

第 207 至 222 批的合并运行 `c7d7221` 失败。旧影片转换器和工具类型检查失败，生产构建缺少转换器，Node、浏览器与游戏加载作业跳过。原版 KAG 匹配 145/147，图层及转场有 156 项匹配、22 项未报告，声音在 Windows 匹配 55/72，在 Wine 匹配 72/72。下方保留各批最初记录。[第 222 批托管运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50095760285)

第 222 批处理带根目录分隔符的 XP3 章节、单图层窗口寻找下一个焦点，以及采用 IMA ADPCM 的 CUE 配乐。第 207 至 222 批均待托管验证。[222 实现与验收](decisions/222-xp3-chapters-and-disc-music.md)

第 221 批修复导入游戏文件夹时丢失空书签目录的问题。验收覆盖首次保存与游戏库重开，并核对相同文件和项目仍使用原有存档标识。第 207 至 221 批均待托管验证。[221 实现与验收](decisions/221-loose-game-folders-and-first-bookmarks.md)

第 220 批处理同一个 BIN 中游戏数据和 CD 配乐的不同扇区大小，并依据原版 SDK 的输入记录修订剧情按钮的双击行为。第 207 至 220 批均待托管验证。[220 实现与验收](decisions/220-mixed-disc-music-and-double-clicks.md)

第 219 批处理 Zstandard 游戏和桌面书签、ZIPX 发行包、切回窗口后继续输入姓名，以及正在播放的条件配乐定位。第 200 批 Firefox 的八项双音轨换轨验收中，两项通过、六项失败。第 207 至 219 批均待托管验证。[219 实现与验收](decisions/219-zstandard-releases-window-focus-and-music-seeks.md)

第 218 批处理 ZIP 游戏空目录里的首次存档、按本地化目录名寻找章节和原版菜单状态。第 200 批 Firefox 游戏库的剩余失败已定位到第二视频轨显示后的定位等待。第 207 至 218 批均待托管验证。[218 实现与验收](decisions/218-empty-bookmark-folders-and-menu-state.md)

第 217 批处理光盘游戏的启动目录、从游戏库重开和按路径选择 ZIP 内的光盘，并修订脚本改变条件配乐时已经解码的乐句。第 207 至 217 批均待托管验证。[217 实现与验收](decisions/217-disc-game-roots-and-conditional-music.md)

第 216 批处理 KAG 切章、书签返回、转场后可见图层及其点击归属，并修订 MIDI 配乐在左右声道间移动时的电平。第 207 至 216 批均待托管验证。[216 实现与验收](decisions/216-chapter-queue-layer-order-and-midi-pan.md)

第 215 批处理旧 ZIP 内大小写混用的存档目录、游戏窗口的鼠标进入事件和短扇区 VCD 镜像。取回的第 200 批 WebKit 游戏库作业已取消，日志记录 134 项通过，另有 6 项未报告。第 207 至 215 批均待托管验证。[215 实现与验收](decisions/215-windows-saves-window-entry-and-disc-movies.md)

第 214 批把多轨 Video CD 镜像接入游戏的盘符读取和 DAT 影片播放。第 207 至 214 批均待托管验证。[214 实现与验收](decisions/214-xa-game-disc-movies.md)

第 213 批接入 Video CD 的 DAT 过场，修订软键盘删除，并核对了弹出菜单的右键落点。新取回的第 200 批 Firefox 第 2 分片为 370 项通过、6 项失败。第 207 至 213 批均待托管验证。[213 实现与 Firefox 游玩结果](decisions/213-vcd-movies-and-name-editing.md)

第 212 批修订旧过场首帧恢复、两种 QuickTime 位图过场的颜色和含井号的影片名称，并识别以 `skip` 填充块开头的影片。已有 WebKit 报告确认 VC-1 可以打开并显示首图，但第一次跳到第 25 帧时尚未提交目标画面。第 207 至 212 批均待托管验证。[212 实现与历史播放结果](decisions/212-cutscene-opening-and-color.md)

第 211 批修订了从 KAG 标签设置剧情倒计时和异步触发器的行为，等待托管验证。第 200 批 WebKit 第 2 分片中，56 项 KAG 和原生存档验收通过，32 项旧影片验收仍有失败记录。[211 实现与 WebKit 结果](decisions/211-kag-timer-options.md)

第 210 批修订普通文字按钮在字形空白处的点击，以及定时器和异步触发器交给游戏脚本的事件对象。本批等待托管验证。[210 实现与历史游玩报告](decisions/210-text-hit-masks-and-event-actions.md)

第 209 批接入采用 LZMA 压缩的游戏 ZIP，修订跨标签页导入同名存档，以及 MIDI 声道音量和乐句渐弱。本批待托管验证。[209 实现与书签互通结果](decisions/209-lzma-games-save-imports-and-midi.md)

第 208 批修订含当前目录标记的游戏 ZIP、剧情图层的点击范围、标点菜单快捷键和 MP3 光盘配乐跳转后的预读，并补强重开游戏后的书签验收。本批待托管验证。[208 实现与历史结果](decisions/208-game-packages-layer-sizing-and-bookmarks.md)

第 207 批根据托管实报修订构建类型、字体名称解码、原版转场事件，以及 UDF、MIDI 和 KAG 的作者脚本调用。G.711 补充合法码字对照，VC-1 保留末帧时间差并增加同一源文件的独立观察。第 200 批普通游戏加载 301 项中 296 项通过、5 项失败，Firefox 游戏库 139 项通过、1 项失败，影片转换 8 项通过、1 项失败。本轮修订尚未取得托管结果。[207 实现与托管证据](decisions/207-hosted-build-and-stock-gameplay.md)

本次提交推送时 GitHub 拒绝了 SSH 公钥认证，HTTPS 也缺少可用凭据。第 207 批尚未登记托管运行。

第 206 批接入自行命名的 XP3 项目，修订多轨分片 MP4 的配音选择，并增加原版 Introduction 的自动阅读与快进路线。第 207 批回收确认，其提交 `be3c897` 已以失败结束，生产构建和独立类型检查失败，普通浏览器、KAG 发布兼容与游戏加载跳过。独立原版图形 SDK 报告 166 项，其中 163 项匹配、三项转场事件预期不匹配，本轮据此修订。此前取得的第 191 批 Firefox 第 3 分片 311 项通过、21 项失败仍属历史结果。[206 托管运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/48229951649) · [206 实现](decisions/206-named-xp3-and-fragmented-movies.md)

本轮向前一次核对确认，第 201 至 206 批生产构建均失败，第 200 批为最近一次成功构建。下方保留各批最初登记时的状态，不将后续跳过或待验的玩家路线记为通过。

第 205 批处理外置 XP3 剧情补丁、中欧与土耳其本地化编码、转场时钟和条件配乐预读。取回的第 191 批 Chromium 游戏库报告有 134 项通过、4 项失败。四项均停在应隐藏的存档 ZIP 选择按钮，第 193 批修订仍待执行。[205 实现与托管证据](decisions/205-external-kag-patches-and-playback.md)

第 205 批实现提交 `3c9b02d` 已在 GitHub-hosted Actions 登记，初始状态为 `Waiting`。下次运行时取回结果。[第 205 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48227645117)

第 204 批接入 BZIP2 游戏 ZIP 和存档，处理 KAG 在自动转场完成后一直等候的问题，并修订 MIDI 和光盘配乐循环。新取回的第 191 批 Chromium 第 2 分片有 413 项通过、5 项失败，其中四项旧 AVI 配音组合通过。Node 综合作业取消。第 204 批的实现等待托管结果。[204 实现与托管证据](decisions/204-bzip2-games-transition-events-and-music.md)

第 204 批实现提交 `f6f4b74` 已在 GitHub-hosted Actions 登记，初始状态为 `Waiting`。下次运行时取回结果。[第 204 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48225888326)

第 203 批接入 Nero 游戏光盘及盘内配乐，修订 KAG 姓名输入，并处理分片过场过早跳到错误位置的问题。游戏库过场验收增加了逐步定位记录。第 191 批游戏加载与播放作业的 268 项全部通过，Chromium 第 3 分片 330 项通过、2 项失败。[203 实现与托管证据](decisions/203-nero-discs-name-entry-and-cutscenes.md)

第 203 批实现提交 `52fa5d8` 已在 GitHub-hosted Actions 登记，初始状态为 `Waiting`。下次运行时取回结果。[第 203 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48223607097)

第 202 批处理左右修饰键与 Tab、立绘自动透明色、同名 BGM 标签和多声道 FLAC 布局，并修订第 191 批报告的音频测试类型错误。第 190 批 Firefox 游戏库报告为 133 项通过、5 项失败，包含一次游戏重开后播放影片的画面定位超时。[202 实现与托管证据](decisions/202-keyboard-portrait-and-bgm-cues.md)

第 202 批实现提交 `ca4d0e3` 登记时显示 `Waiting`，结果留到下一次运行取回。[第 202 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48220679911)

第 201 批处理 FLAC 游戏光盘音轨、字体的本地化家族名，以及过场换配音时不必要的回片头操作。第 190 批 Firefox 第 4 分片有 320 项通过、49 项失败，其中仍有首帧恢复和音视频选轨失败。[201 实现与托管证据](decisions/201-disc-flac-localized-fonts-and-cutscene-audio.md)

第 201 批实现提交 `0044c1b` 登记时显示 `Waiting`，下一批取回结果。[第 201 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48218933718)

第 200 批处理章节菜单的位置和右键选择、迁移存档时保留发行目录自带的书签，以及透明特效叠加时背景变暗的问题。第 190 批 Firefox 第 3 分片有 310 项通过、22 项失败，八项切换过场配音时仍未收到新画面的呈现回调。[200 实现与托管证据](decisions/200-chapter-menus-imported-bookmarks-and-additive-drawing.md)

第 200 批实现提交 `e425384` 登记时显示 `Waiting`，下一批取回结果。[第 200 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709)

第 199 批处理合集包内的版本选择、游戏面板关闭后的焦点交接和 MIDI 接收声道。新取回的第 190 批 Chromium 第 2 分片共 418 项，406 项通过、12 项失败。其中 58 项 KAG 验收通过。[199 实现与托管证据](decisions/199-game-editions-keyboard-focus-and-midi-parts.md)

第 199 批实现提交 `72ab01c` 登记时显示 `Waiting`，下一批取回结果。[第 199 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48214195783)

第 198 批处理带 AIFF-C 配乐的启动盘、光盘与旧过场中的 G.711 音频，以及暂停期间选择的存档迟到时覆盖新进度的问题。第 190 批 Chromium 游戏库的 138 项中有 134 项通过、4 项失败，Node 综合作业超时取消。[198 实现与托管证据](decisions/198-disc-audio-cutscene-dialogue-and-save-import.md)

第 198 批实现提交 `e61f575` 登记时显示 `Waiting`，下一批取回结果。[第 198 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48212087830)

第 197 批处理文本存档压缩级别、按目录启动 ZIP 内的游戏、窗口设置与 WebKit 过场首帧。新取回的第 190 批应用构建通过，游戏加载与播放作业 224 项通过、6 项失败。较早的 WebKit 第 3 分片有 321 项通过、11 项失败。[197 实现与托管证据](decisions/197-save-compression-and-game-startup.md)

第 197 批实现提交 `048a287` 登记时显示 `Waiting`，下一批取回结果。[第 197 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48210132298)

第 196 批处理 QuickTime 过场与配音、虚拟光盘音轨定位、ZIP 内原版书签的恢复，以及重启后的 KAG 菜单验收。第 187 至 189 批合并运行最终失败，取回的 Firefox 第 1 分片有 356 项通过、17 项失败、1 项跳过。第 190 批类型检查与旧影片转换器构建通过。[196 实现与托管证据](decisions/196-quicktime-cutscenes-disc-audio-and-save-imports.md)

第 196 批实现提交 `d9baf86` 登记时为 `pending`。[第 196 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48207770315)

第 195 批处理从多个文件中选择 ZIP 内的游戏程序、保存当前游戏的启动设置、过场换轨和长配乐定位。新取回的 Chromium 浏览器第 2 分片有 407 项通过、11 项失败。第 190 至 194 批取回时仍在排队。[195 实现与托管证据](decisions/195-game-launch-bookmarks-and-track-switching.md)

第 195 批实现提交 `8358d9c` 登记时为 `pending`。[第 195 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48206158919)

第 194 批处理脚本跨多级目录取资源、Alt 键操作存读档菜单、MIDI 踏板延音和双语过场换轨。第 187 至 189 批合并运行的 Firefox 第 3 分片有 311 项通过、21 项失败。第 190 至 193 批取回时仍在排队。[194 实现与托管证据](decisions/194-game-storage-and-playback.md)

第 194 批实现提交 `bdbfd3c` 的托管运行登记时为 `pending`。[第 194 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48202887344)

第 193 批处理顺序刻录的游戏光盘、发行包中的自定义启动脚本、影片上的点击区域和跨版本存档迁移。第 187 至 189 批的 Chromium 游戏库验收有 134 项通过、4 项失败，WebKit 离线应用验收有 20 项通过、1 项超时。[193 实现与托管证据](decisions/193-recordable-discs-movie-choices-and-save-migration.md)

第 193 批实现提交 `1f57414` 登记时为 `pending`，结果留到下批取回。[第 193 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48201018897)

第 192 批处理 KAG 选章和书签、直角旋转字幕，并修订远程存档、过场、光标和声音的验收。第 187 至 189 批的 Chromium 第 3、4 分片合计 687 项通过、10 项失败、4 项跳过。第 190、191 批取回时仍在排队。[192 实现与托管证据](decisions/192-chapter-callbacks-and-rotated-text.md)

第 192 批实现提交 `3fdc46d` 登记时为 `pending`，下批取回结果。[第 192 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48198736519)

第 191 批处理模态对话框等待启用期间的焦点、流式 WAVE 定位后的起音和旧过场的末帧时间。第 187 至 189 批的生产构建通过，Chromium 和 Firefox 的离线验收各通过 22 项；游戏加载与播放作业通过 154/160 项。第 190 批取回时仍在排队。[191 实现与托管证据](decisions/191-modal-input-wave-and-cutscenes.md)

第 191 批实现提交 `53ade17` 已推送，登记时为 `pending`，下批取回结果。[第 191 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48197036028)

第 190 批修订图层遮罩与透明颜色叠加、主触点按下前的按钮悬停，以及远程配乐定位期间的停止验收。取回的第 180 批 Firefox 和 WebKit 两份报告中，434 项通过、11 项失败、1 项跳过，48 项没有结果。[190 实现与托管证据](decisions/190-layer-masks-touch-and-streamed-audio.md)

第 190 批提交 `13bb9e0` 的托管验证登记时为 `pending`，下次取回结果。[第 190 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48195012058)

第 189 批针对 Firefox 中 WMV1 画面提前一帧的问题，统一转码输出的影片和视频轨时基，并修订了阻断 VC-1 与 DivX 3 播放验收的制片步骤。结果待托管验证。[189 实现与托管证据](decisions/189-cutscene-timing.md)

第 187 至 189 批已随提交 `622565f` 一起推送。合并验证登记时为 `queued`，下一次继续时取回结果。[第 187 至 189 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48192809837)

第 188 批修订缩略图书签覆盖、嵌套菜单的键盘导航及影片定位，再次使用真实播放和读档操作核对 MIDI 与原版 KAG。第 180 批 Firefox 第 2 分片的原始日志已取回，记录了 322 项通过、27 项失败和 58 项未报告。[188 实现与托管证据](decisions/188-bookmark-overwrites-and-playback.md)

第 187 批修订第 186 批的构建错误、原版不透明图层淡出像素、菜单快捷键及暂停期间的存档验收。第 173 至 186 批均已返回失败结论。[187 实现与托管证据](decisions/187-hosted-build-and-gameplay.md)

第 186 批处理有扰码的光盘数据轨、MP3 格式的 CD 配乐、菜单与系统快捷键。第 173 批新取回的 9 份浏览器报告有 2,757 项通过、375 项失败，另有 849 项未报告。[186 实现与托管证据](decisions/186-disc-sectors-and-game-controls.md)

第 186 批实现提交 `295b927` 登记时为 `pending`，下一批取回结果。[第 186 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45892325627)

第 185 批处理只提供修改日期的大型远程游戏包、脚本控制的空间音效和字幕像素验收。取回的第 173 批 Firefox 第 3 分片为 304 项通过、20 项失败。[185 实现与托管证据](decisions/185-dated-game-downloads-and-playback.md)

第 185 批实现提交 `d9cf611` 已推送，登记时尚未查到匹配的运行，下批取回。[第 185 批提交](https://github.com/fenghengzhi/krkr2-web/commit/d9cf611522fb953600f5c36e42511a1cce116ec5)

第 184 批处理非 Joliet 游戏盘的本地化名称、图层淡出与 MIDI 叠音。第 173 批 Chromium 游戏库为 106/110 通过，三种浏览器的原版 KAG 与发布兼容用例共 96 项通过。[184 实现与托管证据](decisions/184-oem-disc-names-fades-and-midi-notes.md)

第 184 批实现提交 `026ceca` 登记时为 `pending`，下一批取回结果。[第 184 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45887151151)

第 183 批处理 CloneCD 游戏盘启动与配乐、播放中更换影片轨道和游戏图层双击。第 172 批最终失败，第 173 批的构建、类型检查和三种浏览器的离线用例已通过。[183 实现与托管证据](decisions/183-clonecd-disc-playback-and-input.md)

第 183 批实现提交 `4eb1849` 登记时为 `pending`，结果留到下一批取回。[第 183 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45885531653)

第 182 批处理设备书签读档与另存、模态阅读区初始焦点和多声道 Vorbis 配乐。新取得的第 172 批 Firefox 游戏库报告为 109/110 通过，尚有一个大影片换轨用例超时。[182 实现与托管证据](decisions/182-device-bookmarks-modal-focus-and-vorbis.md)

第 182 批实现提交 `76a8f35` 登记时为 `pending`，下一批取回结果。[第 182 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45883191112)

第 181 批处理本地化游戏盘、姓名输入以及普通配乐起播。第 172 批 Chromium 游戏库 110/110 通过，第 171 批在该套件中的 36 项失败已逐项转为通过。第 172 批 Node 作业被取消，未报告的用例继续保留。[181 实现与托管证据](decisions/181-localized-discs-focus-and-wave-startup.md)

第 181 批实现提交 `bbfd04b` 登记时为 `pending`，下一批取回结果。[第 181 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45880484737)

第 180 批处理大过场、横向滚动误跳对白和长音轨定位。第 171 批所有常规浏览器报告已取回，Firefox 两个后端均通过原版 Introduction 的两条路线，其中一条包含保存与刷新读档。该批整体失败。[180 实现与托管证据](decisions/180-large-cutscenes-and-story-input.md)

第 180 批实现提交 `b102ad6` 登记时为 `pending`，下一批取回结果。[第 180 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45878405974)

第 179 批处理旧过场编码、双击命名书签和 GS 乐谱鼓轨。新取回的第 171 批报告确认，原版 Introduction 第二条路线已在 WebKit 的 Asyncify 后端通过。[179 实现与托管证据](decisions/179-windows-cutscenes-and-named-bookmarks.md)

第 179 批实现提交 `8bcbe5c` 登记时为 `pending`，结果留到下一批取回。[第 179 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45875774925)

第 178 批处理 UDF 2.50 游戏盘、从旧版浏览器备份迁移存档、条件循环配乐和影片暂停时钟。本次取回的第 171 批三份浏览器报告合计 692 项通过、62 项失败。[178 实现与托管证据](decisions/178-metadata-discs-and-game-restoration.md)

第 178 批实现提交 `b3974a2` 登记时为 `pending`。登记后修正了一条流式配乐测试的单采样边界预期，该修订随下一批验证。[第 178 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45873527327)

第 177 批处理双语过场、大型 AVI、原版存档导入与 Wave 四声道扩展。新取回的第 171 批 Chromium 游戏库有 70 项通过、36 项失败，四组注册表剧情全部通过。[177 实现与托管证据](decisions/177-bilingual-cutscenes-and-native-saves.md)

第 177 批实现提交 `74d2e5d` 登记时为 `pending`，下一批取回结果。[第 177 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45870448777)

第 176 批继续处理从设备导入游戏、从可擦写光盘启动、读取分段过场及游戏内释放音频。第 170 批已以失败结束，第 171 批已取得生产构建、类型检查和 Chromium 离线验收的通过记录。[176 实现与托管证据](decisions/176-rewritable-discs-and-game-imports.md)

第 176 批实现提交 `94758df` 登记时为 `pending`，下一批取回结果。[第 176 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45867808463)

第 175 批接入 Microsoft Video 1 和 DivX 3 过场与相应 ADPCM 声音，修订触屏选择和游戏库重试。此次取回的第 170 批六份报告中，1580 项通过、295 项失败、1 项跳过，三个取消作业另有 1002 项未报告。[175 实现与托管证据](decisions/175-avi-touch-and-library.md)

第 175 批实现提交 `aed119f` 登记时为 `pending`，下一批取回结果。[第 175 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45865578673)

第 174 批处理 CUE 预加重音轨和旧过场的声音延迟。第 170 批 Firefox 第 2 分片有 311 项通过、60 项失败，本批按原版行为修订了章节历史、画布像素和鼠标按钮用例。[174 实现与托管证据](decisions/174-story-history-and-disc-audio.md)

第 174 批实现提交 `972205a` 登记时为 `pending`，下一批取回运行结果。[第 174 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45863379478)

第 173 批修订触屏点击时的章节选择，以及影片起点在零秒之后的定位。第 170 批 Firefox 游戏库有 65 项通过、37 项失败，WebKit 离线验收 21 项全部通过。[173 实现与托管证据](decisions/173-touch-choices-and-movie-start.md)

第 173 批实现提交 `5c22ca8` 登记时为 `pending`，下一批取回运行结果。[第 173 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45861660259)

第 172 批修订全屏游戏的画面和点击坐标、WAVE 循环插值与外置设置文件导入。第 170 批生产构建和 UDF 制盘已通过，Chromium 游戏库 66/102 通过。本批修订了其余 36 项中发现的光盘选择、剧情素材与点击输入问题，结果待托管验证。[172 实现与托管证据](decisions/172-fullscreen-options-story-input-and-wave-loops.md)

第 172 批实现提交 `5b76122` 登记时为 `pending`，下一批取回运行结果。[第 172 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45859775217)

第 171 批接入游戏注册表设置、原版 KAG 菜单的键盘访问键与 MIDI 乐谱主音量。第 170 批的测试工具和纯引擎类型检查已经通过，取回时尚无该批应用、UDF 或游戏验收结果。[171 实现与托管证据](decisions/171-game-registry-menu-keys-and-midi-volume.md)

第 171 批实现提交 `1e20b9f` 登记时为 `pending`，下一批取回运行结果。[第 171 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45857270320)

第 170 批接入纯 UDF 游戏 DVD，修复离线打包处理许可证目录中补丁文件时的错误，并针对 Firefox 在切换影片时可能等不到第一帧的问题补上恢复路径。第 168 批的应用、Worker 和纯引擎类型检查已经通过，生产打包失败。[170 实现与托管证据](decisions/170-udf-game-dvds-and-offline-release.md)

第 170 批实现提交 `77b8934` 登记时为 `queued`，下一批取回运行结果。[第 170 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45854886668)

第 169 批接通运行中换盘，修订换盘时的 CD 音轨和存储缓存，并支持原版 KAG 的高强度描边对白。上批的纯引擎类型检查已通过，四项新 KAG 原版对照全部匹配，另有一处测试类型错误在本批修正。[169 实现与托管证据](decisions/169-live-disc-changes-and-kag-outlines.md)

第 169 批实现提交 `a37a69f` 登记时为 `queued`，运行结果在下一批取回。[第 169 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45852398659)

第 168 批支持 ZIP 游戏使用另行导入的剧情盘和 CD 配乐，修订 KAG 控制标签及 WAVE 曲尾回调，并修复上一批取证发现的 CUE 解码依赖构建错误。第 167 批的 FFmpeg 声道对照匹配 10/10。[168 实现与托管证据](decisions/168-companion-game-discs-and-story-callbacks.md)

第 168 批实现提交 `fea67c6` 登记时为 `queued`，运行结果在下一批取回。[第 168 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45849334408)

第 167 批接入 ZIP 包装的游戏光盘，修订日文明朝字体选择和多声道 WAVE 播放。上一批的托管工具类型检查通过，本批新增的游戏行为等待托管结果。[167 实现与托管证据](decisions/167-packaged-game-discs-fonts-and-speakers.md)

第 167 批实现提交 `01c253f` 登记时为 `queued`，运行结果在下一批取回。[第 167 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45846712743)

第 166 批让光盘发行的游戏从盘内项目启动、在浏览器中保存进度，并修订影片剧情提示的帧顺序。第 161 至 163 批的普通应用构建遇到 WAVE 类型检查或影片转换器补丁错误，修正等待本批托管验证。[166 实现与托管证据](decisions/166-bootable-game-discs-and-movie-cues.md)

第 166 批实现提交 `cb5e267` 登记时为 `queued`。结果留到下一批取回。[第 166 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45843758935)

第 165 批支持按盘符读取光盘内的剧情与立绘，并处理分段 MP4 切换音轨时遇到的时长差异。已取回的第 160 批记录确认，原版 Introduction 样例的第一条路线、书签和刷新恢复在三款浏览器、两个脚本后端的六个组合中通过。新批次等待托管验证。[165 实现与托管证据](decisions/165-disc-files-and-fragmented-movies.md)

第 165 批实现提交 `bb7fcd0` 登记时为 `pending`。结果留到下一批取回。[第 165 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45840946389)

第 164 批让游戏按卷标选择导入的光盘，处理换轨淡出、预渲染字幕字体和 WebKit 过场起始帧。此次取回的第 160 批六份浏览器报告共有 1,234 项通过、272 项失败、1 项跳过。第 161 至 163 批在取回时仍排队。[164 实现与托管证据](decisions/164-disc-volumes-fades-and-game-rendering.md)

第 164 批实现提交 `86c415d` 登记时为 `pending`。结果留到下一批取回。[第 164 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45837990362)

第 163 批补齐两种旧过场的播放路径，修正配乐跨页跳转和影片帧回调。第 160 批 Node 作业取消前，逐项记录已有 4,368 项通过与 37 项失败。本批结果待托管验证。[163 实现与托管证据](decisions/163-movie-playback-music-and-save-verification.md)

第 163 批实现提交 `7f7ab58` 已登记为 `pending`。下一批取回运行结果。[第 163 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45834683767)

第 162 批处理 KAG 条件与跳转中的属性读取，并修正裸 MPEG-1 过场的逐帧定位。第 160 批 Chromium 游戏库为 25/74，原始失败已按首次触发的位置归档。[162 实现与托管证据](decisions/162-game-routes-and-movie-timing.md)

第 162 批实现提交 `3a58beb` 已登记，状态为 `pending`。下一批取回运行结果。[第 162 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45832905859)

第 161 批接入多盘游戏的 CUE 配置、AIFF 配乐与旧 WAVE 读取，并修正 KAG 转发属性的赋值。第 160 批已通过应用生产构建，五项新增宏参数原版对照全部匹配，主浏览器结果在此次快照中尚未报告。[161 实现与托管证据](decisions/161-disc-music-wave-and-kag-setters.md)

提交 `9506f2e` 的托管验证登记时为 `pending`。下一批取回运行结果。[第 161 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45831107660)

第 160 批支持识别和选择带说明文件的 ZIP 游戏，从桌面备份选目录读档，并修正 KAG 宏的动态属性和配乐分支标志重置。第 159 批原版图形对照 124/124 匹配，取回时尚无主浏览器结果。[160 实现与托管证据](decisions/160-save-folders-kag-parameters-and-wave-flags.md)

提交 `58f6469` 的托管验证登记时为 `queued`。下一批取回运行结果。[第 160 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45828022404)

第 159 批补齐 Deflate64 游戏包与存档导入，改进长 Ogg 配乐的跳转和预渲染字幕的混合。第 158 批原版图形对照已取回，113/113 匹配。其主浏览器结果在此次快照中尚未报告。[159 实现与托管证据](decisions/159-deflate64-games-vorbis-seek-and-text.md)

提交 `6eb0f06` 的托管验证登记时为 `queued`。下一批取回运行结果。[第 159 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45824742294)

第 158 批增加自解压 ZIP、Windows Media 过场，并修正字体测量。第 157 批的四项原版字体差异指向丢弃返回值时的行为，本批增加针对性对照。第 155 至 157 批的主浏览器验收均被跳过。[158 实现与托管证据](decisions/158-executable-zip-windows-media-and-font-calls.md)

提交 `355ed18` 的托管验证登记时为 `queued`。结果留到下一批取回。[第 158 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45821629019)

第 157 批接入跨版本存档复制，修正影片标记和空字符串的文字度量。取回的第 153、154 批均通过类型检查和生产构建，但旧影片测试素材生成失败，依赖这些构建的网页游戏验收被跳过。[157 实现与托管证据](decisions/157-game-version-saves-and-playback.md)

提交 `b7a2dfa` 的验证已登记，登记时为 `queued`。结果留到下一批取回。[第 157 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45818780023)

第 156 批接入分卷游戏的启动、补丁读取和入库离线重开，修正新图层默认对白字号并实现 MIDI 单音声道。取回的第 151、152 批原版图形均为 93/93 匹配，KAG 均为 98/102 匹配。两批的网页游戏验收因当时的类型错误跳过。[156 实现与托管证据](decisions/156-split-game-archives-default-font-and-midi.md)

实现提交 `8f9460d` 已在 GitHub-hosted Actions 登记，登记时为 `pending`。结果留到下一批取回。[第 156 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45815768302)

第 155 批修复了游戏选不到字体合集中的后续成员、读回嵌套条件书签后走错分支，以及配乐复位或重播时声像移到中央的问题。上一次取回时，第 150 批原版 KAG 为 95/99 匹配，第 151 至 154 批仍在队列中。[155 实现与托管证据](decisions/155-font-collections-conditional-saves-and-midi.md)

实现提交 `c6e23ad` 登记时为 `pending`，下一批取回验证结果。[第 155 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45813557063)

第 154 批让中断的远程游戏入库下载可以在刷新后继续，校验已存块并重取损坏的内容。剧情表达式重入同一个 KAG 解析器后继续使用当前行，WAVE 声音在窗口失焦时采用发行包指定的音量。第 147、148 批的原版 KAG 对照均为 89/92 匹配，三项 EOF 差异和跳过的 Web 验收已保留。[154 实现、范围与托管证据](decisions/154-remote-downloads-script-cursor-and-background-audio.md)

实现提交 `8b28dac` 已进入 GitHub-hosted Actions 队列，登记时为 `pending`。下批取回结果。[第 154 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45811619796)

第 153 批修复剧情标签求值时读取旧属性、菜单图片因布尔转换丢失，以及上轮报告中的视频测试类型错误。另为混合模式过场提供亮度、对比度、色相和饱和度控制，并接入游戏的 16 位及单声道 WAVE 输出设置。第 145、146 批均因类型检查失败跳过浏览器验收。第 147 至 152 批在本次快照中仍排队。[153 实现与验收](decisions/153-live-tag-attributes-and-media-controls.md)

实现提交 `0545785` 登记时为 `pending`，结果留到下一次运行时取回。[第 153 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45808179488)

第 152 批增加部分 MPEG-1／AVI 过场影片的浏览器内转换，保留影片控制、图层输出与音画时间关系；ZIP 发行包也按玩家指定的入口定位游戏，并在游戏库重开时沿用已保存的目录和入口。转换有编码、体积与时间限制，实际构建和新增验收尚待托管运行。[152 实现与验证](decisions/152-legacy-movies-and-zip-entry.md)

本次固定取回 143–145 的 49 份新原件，并复用 20 份已校验原件。143、144 已结束，应用均因历史视频类型错误而未执行依赖构建的验收；145 在快照中尚未完成类型检查，Node 与主浏览器未报告。144、145 的原版 KAG 均 87/87 匹配，原版图形仍各有五项历史 sprite 差异。146–151 在同一次快照中仍排队，不能以原版专项通过代替这些批次的实际网页结果。完整失败、未报告与来源见 [152 证据记录](decisions/152-legacy-movies-and-zip-entry.md)。

第 152 批实现提交为 `dcaa83f`，GitHub 登记时为 `pending`。本批结果在下一次运行时取回。[第 152 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45804548247)

第 151 批修正读档时选择剧情分支的顺序，按原版实测调整立绘变换与混合，补上游戏候选字体选择和 MIDI 通道调音。第 143 批原版图形对照中有 5 项与旧预期不同，应用构建仍受历史视频类型错误影响。151 的提交 `2d1d56f` 已登记排队。[151 实现与验证](decisions/151-bookmark-restore-and-game-rendering.md) · [第 151 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45800870443)

第 150 批让 KAG 从只含标签的书签恢复章节并返回主线，修正右键或中键误选剧情选项，以及 WAVE 采样器标记导致背景音乐跳过尾奏的问题。第 140 批构建仍有此前的视频命令类型错误，应用验收跳过。150 的提交 `e2b3885` 已登记排队。[150 实现与验证](decisions/150-kag-bookmarks-mouse-and-wave.md) · [第 150 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45796411933)

第 149 批让本地文件夹和远程清单可以定位子目录中的游戏，修正图层重绘和缓存开关，以及 MIDI 循环或重播时的乐器选择。第 138、139 批的应用构建仍因视频命令类型错误失败，Windows 配置对照缺少原版进程记录。149 的提交 `5013c22` 已登记排队。[149 实现与验证](decisions/149-wrapped-directories-paint-and-midi.md) · [第 149 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45793541359)

第 148 批支持从远程目录清单打开含主包、补丁和散装资源的游戏，修正图层按钮的布尔属性与 MIDI 初始化后的首音时刻。第 135 批常规浏览器报告已收齐。136 和 137 的应用构建均在视频命令类型检查处失败。148 的提交 `22b6eaa` 已登记排队。[148 实现与验证](decisions/148-remote-games-layer-options-and-midi-reset.md) · [第 148 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45791223343)

第 147 批修正补丁文件名大小写造成的章节和贴图选错、KAG 在剧情末尾清空最后一个选项，以及 MIDI 换曲失败时旧音乐被提前切断。第 135 批已取回八份常规浏览器报告，2,985 项通过、81 项失败、2 项跳过，仍缺一份 WebKit 报告。147 的提交 `457775e` 已登记排队。[147 实现与验证](decisions/147-game-patches-scenario-end-and-midi.md) · [第 147 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45788518065)

第 146 批让旧汉化版在启动时选择脚本与剧情编码，修正普通单击和松开鼠标时的位置，以及六声道 WAVE 的中置对白声道。第 134 批完整常规浏览器结果为 3,220 项通过、87 项失败、2 项跳过。第 135 批 Node 仍有六项失败，本批修订了其中两项 KAG 宏参数用例的夹具。146 的提交 `04ba86c` 已登记排队。[146 实现与验证](decisions/146-game-text-mouse-clicks-and-wave-speakers.md) · [第 146 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45785645939)

第 145 批支持按旧 ZIP 里的日文和中文原名载入剧情与存档，修正字幕装饰线裁剪，以及图层影片的准备帧与回调顺序。第 134 批已经结束。Firefox 与 WebKit 的新增音乐用例 16/16 通过，这两个浏览器的常规报告仍有 72 项失败。介绍游戏的四项失败已定位到状态采集的分隔符。145 的提交 `67fd93e` 已登记排队。[145 实现与验证](decisions/145-zip-file-names-video-prepare-and-text.md) · [第 145 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45783361496)

第 144 批支持自动找到安装器旁的内嵌 XP3 游戏，保留 KAG 宏参数的实数类型，并补上自然播放到曲尾的声音标签。第 134 批三浏览器兼容用例 96/96 通过，游戏库与 PWA 合计 128/128 通过，常规浏览器仍有失败和未报告项。144 的提交 `dd91ffa` 已登记排队。[144 实现与验证](decisions/144-combined-games-macro-values-and-audio-cues.md) · [第 144 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45779775709)

第 143 批修正了立绘放大和镜像的像素边缘、全角 KAG 指令与参数，以及游戏用小数控制声音暂停和循环的行为。第 134 批从原版分发包启动、存档并由游戏库重开的新增场景 12/12 通过，仍有 4 项 Node 图层断言失败。143 的提交 `50edb25` 已登记排队。[143 实现与验证](decisions/143-game-sprites-script-names-and-sound.md) · [第 143 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45777718215)

第 142 批让大过场影片可以从本地文件、XP3 和游戏库的已校验文件切片打开。切换 MP4 轨道只改相应的元数据。第 133 批最终版已取回的游戏库和 PWA 用例合计 116/116 通过，该提交的常规浏览器仍有失败和未报告项。142 的提交 `fd5f66b` 已登记排队。[142 影片与验证](decisions/142-large-game-movies.md) · [第 142 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45775883723)

第 141 批允许游戏在打开过场影片前设置循环帧，并在负起点回环后继续触发剧情提示。多轨影片按时间定位时可以识别 Firefox 报告的样本内时间，并对隐藏影片的首帧和切轨后屏幕实际显示的画面分别验收。第 133 批最终版的三浏览器兼容清单已通过 96/96，同一提交仍有 4 项 Node 图层断言失败。141 的提交 `0d64d82` 已登记排队。[141 影片播放与验收](decisions/141-video-playback.md) · [第 141 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45773107877)

第 140 批接入 `-gclim`，按原版区分启动上限、脚本启用与实际预加载，并修正窗口状态重复呈现时的滚动回退。133 首版的介绍游戏路线现已 6/6 通过，全部常规浏览器分片合计仍有 98 项失败。140 的提交 `cf76147` 首次登记为 `pending`。[140 实现与验收](decisions/140-game-graphics-cache.md) · [第 140 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45771395938)

第 139 批读取游戏内嵌选项，使存档目录、图层遮罩和旧 TJS 运算符按游戏配置生效。第 133 批首版的 KAG 缩略图存读档已在 12 个组合通过，其常规浏览器分片仍有失败。139 的提交 `06ee58c` 首次登记为 `pending`。[139 范围与验收](decisions/139-embedded-game-options-and-script-modes.md) · [第 139 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45769721383)

第 138 批接入游戏自带的 `.cf`、用户存档目录下的 `.cfu` 和多个 EXE 时的程序选择。已取回第 133 批首版 WebKit 游戏库的 19 项通过结果，136 和 137 当时仍在排队。138 实现提交 `4a423e7` 的托管验证首次登记为 `pending`。[138 配置与验收](decisions/138-game-startup-configuration.md) · [第 138 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45768308104)

第 137 批修正菜单和截图中无主图图层的淡化、KAG 解析开关的取值，以及影片打开参数错误时的播放状态。132 最终常规浏览器结果为 3,160 项通过、81 项失败、2 项跳过。133 首版仍有 4 项 Node 图层断言失败，WebKit 的原 KAG 模板打开历史记录时超时。137 提交 `a969378` 的验证首次登记为 `pending`。[137 实现与验收](decisions/137-layer-groups-parser-flags-and-movie-open.md) · [第 137 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45766826621)

第 136 批加入原版存档文件、目录和 ZIP 的迁移，补齐动态剧情加载后的解析器复位与影片提示帧的重新触发。最近取回的第 132 批，原版介绍游戏已在六种浏览器与后端组合中走完菜单、读档、刷新恢复和退出。整批仍有其他失败。136 的提交 `7048acc` 在 GitHub 托管 Actions 首次登记为 `pending`。[136 实现与验收](decisions/136-native-saves-scenario-loading-and-video-cues.md) · [第 136 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45765870289)

第 135 批让多个图层共享同一张游戏背景与点击区域，修复 KAG 宏转发 TJS 对象和 Wave 平滑循环的混音比例。131 完整常规浏览器结果为 3,140 项通过、65 项失败、2 项跳过。132 已取得全部 4,036 项 Node 结果及原版书签、图片和声音的对照，133 两版和 134 在取回时仍排队。135 实现提交 `aba8404` 的托管运行首次登记为 `pending`。[135 实现与验收](decisions/135-shared-game-layers-macro-values-and-wave-loops.md) · [第 135 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45763956289)

第 134 批接入 ZIP 发行包自动识别、压缩大音乐的范围读取和游戏库恢复，校准 MIDI 音量与淡出，并修订游戏路线的只读观察、KAG 图层保存调用和截图像素验收。新增 11 个 Node 用例、每浏览器 8 个常规用例及 4 个游戏库用例，实现提交 `82a8aa0` 的托管验证首次登记为 `pending`。[134 实现与验收](decisions/134-zip-distributions-midi-and-game-playback.md) · [第 134 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45761489263)

本次取回的 131 主构建成功，Node 为 4,014 通过、11 失败、2 超时取消。原始介绍游戏六个浏览器与后端组合中五个通过。Firefox Asyncify 在完成菜单存读档和刷新恢复后，第四页返回菜单超时。132、133 首版和最终版在同次固定查询时均仍 `pending`。后续继续取回缺失结果并修复实际游戏失败，不能把修订候选或未启动作业计为通过。[131 运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/45755797755)

第 133 批修复原 KAG 关闭宏定义存档后的读档、透明图层写入截图时的颜色和遮罩，以及 Wave 的播放定位。带 8 位缩略图的书签新增实际写入、逐像素读取与刷新恢复验收。131 的主构建已通过，Node 有 11 个失败、2 个超时取消。132 取回时仍在等待运行。133 最终实现提交 `88601e3` 的验证登记为 `pending`。[133 实现与验收](decisions/133-game-bookmarks-captured-alpha-and-sound-seeks.md) · [133 托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45759226490)

第 132 批修正 KAG 存档缩略图的缩放、剧情中含方括号的名字，以及背景音乐和音效的音量与声像。131 的原版已经匹配全部 49 个 KAG 场景和 5 个新增换轨场景。取回时该提交的主构建仍在排队，浏览器验收尚无结果。132 实现提交 `653ca3b` 的验证首次登记为 `pending`。[132 实现与验收](decisions/132-game-thumbnails-embedded-text-and-wave-volume.md) · [132 托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45757288264)

第 131 批修复菜单图层的排序与命中、KAG 宏参数复用、声音换轨时的音量淡变，以及导出字节码时对多级基类名的处理。128 的介绍游戏在 Chromium 和 WebKit 的两个后端完成了菜单存读档、刷新和退出。129、130 均因同一处 XP3 测试类型错误未完成生产构建，本批已修正。实现提交 `2afe64d` 的托管运行首次登记为 `queued`，结果在下一批取回。[131 实现与验收](decisions/131-layer-order-macro-arguments-and-wave-reopen.md) · [131 托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45755797755)

第 130 批修正长十进制坐标的读取和字节码保存，扩充影片暂停定位、手柄映射到鼠标键及图层对比度调整。128 的主构建成功，原版介绍游戏出现三个链接，绘图设备和四组字体观察匹配。有损 ERI 的原版像素对照受作者工具空帧阻断，此批已调整生成方式与逐项记录。129 取回时尚在排队。130 实现提交 `c986126` 的托管验证首次登记为 `pending`，下一批取回结果。[130 实现与证据](decisions/130-decimal-values-dct-and-game-input.md) · [130 全套验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45518090473)

第 129 批让游戏可以从压缩 XP3 成员分段读取大文件，并在透明图层取图时保留低透明度像素的原始颜色。Firefox 的介绍游戏在 127 的两个后端都因标题换行提前分页，这批调整了缺少 MS PMincho 时的字体回退。声音文件名无效时会保留正在播放的音轨和渐变。127 已取回原版书签的 86 项对照，128 在本轮取回时仍在排队。[129 实现与证据](decisions/129-compressed-xp3-and-playback.md) 实现提交为 `5e198a2`，全套工作流首次登记为 `pending`，下一批取回结果。[129 全套验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45514385708)

第 128 批给游戏图层接入了 ERI 有损图像，补上 Wave 恢复原采样率的设置，以及原版读档确认窗口使用的绘图设备。127 的 Windows 原版已核实 42 个 KAG 场景，透明转场的 64 帧仍待取得原始像素。Firefox 的介绍游戏路线和跨浏览器影片换轨仍有后续工作。[128 实现与证据](decisions/128-draw-device-eri-and-wave.md) 实现提交为 `ce29b2d`，托管全套验证首次登记为 `pending`，结论待下批取回。[128 全套验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45511886991)

126 的原版书签已在 Web 源码和字节码会话中读回并继续剧情。介绍游戏的 Windows 原版能显示三个链接，Firefox 在第三个出现前自动分页。第 127 批依据原版修正了粗体字宽与绘制间距，并把透明图层的原始颜色和遮罩接入淡入淡出与规则图转场。实现提交 `f825bc2` 的全套验证已排队，游戏路线仍待验收。[127 实现与验收](decisions/127-game-bookmarks-text-and-transitions.md) · [127 托管运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/45508747480)

第 126 批修复 KAG 回调切换剧本后丢字或记错返回位置的问题，校正转场读取脚本选项的顺序与滚动画面的整数像素偏移，并补上普通立体声模式的波形声音坐标。原版书签测试也已修正一处 TJS 语法错误。125 取回时，Windows 介绍样例的首次菜单或分页观察步骤成功，书签步骤失败，应用构建和浏览器路线尚无结论。126 实现提交 `ed9628c` 的全套验证已排队。[126 实现与验收范围](decisions/126-kag-routing-transitions-and-wave.md) · [126 托管运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/45497700733)

第 125 批修正 KAG 剧情表达式的作用域，支持扩展 WAVE 的有效位数和原版时长，并修复暂停影片切轨时可能错过新画面提交的时序。123 和 124 的构建因纯引擎依赖宿主文字解码器而失败，本批已修正。原 KAG 书签对照与介绍样例准备程序也按上批原件修订。实现提交 `c96145e` 的全套验证已启动。[125 实现及证据](decisions/125-kag-expressions-wave-and-video.md) · [125 全套验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45494717147)

第 124 批针对原版 KAG 介绍样例的菜单和分页修正字体回退，修复查找可选图像时的无关文件读取，并为使用光盘音乐的游戏接入 CUE 选轨。第 122 批的原版 KAG 模板及发布兼容验收在 Chromium、Firefox 各通过 32 项，介绍样例在这两个浏览器仍有路线失败。第 123 批在取回时尚无结果。124 实现提交 `158d0e3` 的托管验证已排队。[124 实现与证据](decisions/124-kag-layout-storage-and-cdda.md) · [124 全套验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45491545439)

第 123 批接入原版 KAG 宏书签的读写，验收要求读档后能从被调用的章节继续回到入口剧本。另补游戏配乐的 SLI 条件循环、标签和脚本直接发送 MIDI。第 122 批的发布类型检查通过，原版 ERI 对照 59/59、MIDI 打开文件对照 8/8 匹配。取回时 KAG 游戏路线尚无报告。123 实现提交 `63602e7` 已推送，首次登记为等待运行。[123 实现与验收](decisions/123-kag-bookmarks-and-game-audio.md) · [123 全套验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45486961680)

第 122 批补上部分游戏素材使用的无损算术 ERI，并修正 MIDI 文件打开、节拍和音源重置的行为。121 的原版 ERI 手工对照 36/36、作者工具对照 10/10 匹配。应用构建在 JPEG 对照脚本的类型检查失败，七组下游验收跳过。本批补上了类型，并重新提交原版 KAG 介绍程序的游戏路线验收。实现提交 `03ebffb` 的首次登记为运行中，下批取回结果。[122 实现与证据](decisions/122-eri-arithmetic-and-midi.md) · [122 全套验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45482636479)

121 实现提交 `894f62165b9cc848b30aba1453be4c754329fe56` 已推送。首次登记时全套验证已排队，下批取回结果。[第 121 批 GitHub Actions](https://github.com/fenghengzhi/krkr2-web/actions/runs/45478711947)

本轮已取回并校验三个运行列出的 52 份 ZIP。一次性历史回收交付的 75 份原产物和 20 份失败日志也已逐份复核，95 份缺件全部补齐。[历史回收](https://github.com/fenghengzhi/krkr2-web/actions/runs/45473098039)

第 121 批增加 ericvt 默认生成的无损 Huffman ERI，并将未经改写的 KAG 介绍程序纳入浏览器验收。已修正连续阻断 119、120 应用构建的 PNG 参数类型。取回的 120 原版 ERI 对照里，手工场景 24/24、作者工具场景 3/3 逐像素匹配。本批新编码和游戏路线待托管验证。[121 实现与验收](decisions/121-eri-huffman-and-kag-intro.md)

120 实现提交 `a1967b78e9280c7a9591d1ca1f15c61e1c552a73` 已推送。首次登记时整套验证已排队，下批取回结果。[第 120 批 GitHub Actions](https://github.com/fenghengzhi/krkr2-web/actions/runs/45475659242)

第 120 批接入无损真彩色 ERI，让游戏图层能加载 RGB、带透明度的图像及灰度遮罩。验收包含原作者工具压缩的三幅图、Windows 原版 SDK 逐像素对照，以及原版 KAG 模板的图像存读档。119 的独立 PNG、JPEG、8 位 ERI 对照作业已成功。取回时整套应用验收尚无结果，Windows 2022 的窗口移动作业失败。后续仍需处理验证失败、其余 ERI 编码和真实游戏验收。[120 实现与证据](decisions/120-eri-truecolor.md)

119 已推送至 `7670f09f7c637a41cb8a86b21d7ab0cdb4d7ae2a`。同一次初始登记显示全套验证和历史归档回收均已开始，结论待下批取回。[全套验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45473097908) · [历史归档回收](https://github.com/fenghengzhi/krkr2-web/actions/runs/45473098039)

第 119 批接入 ERI 版本 2 的 8 位无损 RL-MTF-G 索引图与灰度图，并修正 PNG 透明度数据在 CRC 警告后的处理。已加入原版 Windows SDK 的 11 组 ERI 对照。118 的原生编译失败使应用验收与 JPEG 差分跳过，本批修复全局 `TJSReadError` 引用，并将 PNG／JPEG 的独立比较接到各自内核产物。113–117 已终态失败，118 的部分作业在取回时仍在运行。[实现与验证范围](decisions/119-eri-png-and-hosted-codecs.md)

第 118 批已推送，提交 `0ff9f1080ac82bb37258ddb96aa6045b40e284e0`。托管运行首次登记时为 `in_progress`，结论为空。43 项 JPEG 差分、20 个新增 Node 定义和每个浏览器 8 个新增定义均待结果。下一批再取回 113 未报告部分及 114–118 的结果。[Full test suite 45469186113](https://github.com/fenghengzhi/krkr2-web/actions/runs/45469186113)

第 118 批为实际播放器接入按原版配置构建的 IJG 6b 内核。游戏 JPEG 主图和遮罩可使用原生灰度、扫描行与错误码，启动精度在每个 Session 内固定。另修复第 113 批阻断构建的缓冲区转移类型错误。差分、应用回归和离线发布均待托管验证。[118 决策与验收范围](decisions/118-native-jpeg-and-hosted-build-recovery.md)

本批取回的 50 份原 ZIP 共 594,447,405 字节，均与托管摘要匹配。112 浏览器 2,733 通过、100 失败、2 跳过，先前 9 个字体失败全部通过。Node 仍有 14 个定义未报告。113 的类型检查失败使七组下游作业跳过，114–117 在冻结时仍待执行。后续继续处理已证实的失败、ERI、PNG 剩余格式边界及真实游戏验收。

最新待核验批次：[Full test suite 40805119639](https://github.com/fenghengzhi/krkr2-web/actions/runs/40805119639)，精确提交 `32a1945fc88b0acccf3aab90ab7f1d7e9548d0fd`。117的 **31个文件**已整批推送，新增15常规Node、每浏览器4定义、30项独立调色板差分，另有480项原定义崩溃对照观察计划。首次唯一查询为 **pending／conclusion=null**，仅记录身份并保存原响应。下批回收112未报告及113–117结果，没有本地执行验证，完整目标保持active。

2026-10-29 准备 [117 PNG调色板行为与托管运行时对照](decisions/117-png-palette-and-hosted-runtime-controls.md)：PNG索引键交handler解释，保文件tRNS，复现定义的packed BGR前缀和palette灰度实际三字节步长，明确排除原未初始化尾。新增15常规Node、每浏览器4定义及30项独立C对照，原77合同保留。修单场景二次Stop竞争，音轨切换直接保留DOM秒数，原阈值不变；独立固定111崩溃诊断两臂共480项既有定义观察。均待托管执行，完整目标未完成。

117固定回收 **62原ZIP、712,209,187字节**全部匹配。111终态failure，主浏览器2835为2724 pass／109 fail／2 skip，未报告0；原SIGTRAP与8未报告Node定义保留。112另发生malloc SIGABRT，完整core保留，3681实际定义中3667 pass／14未报告；build和可信生命周期19/19成功，主浏览器无结果。113–116仍pending，原PNG参考尚未执行。下一批回收112未报告及113–117，已终态111不再刷新。

最新待核验批次：[Full test suite 40801785412](https://github.com/fenghengzhi/krkr2-web/actions/runs/40801785412)，精确提交 `2f22e878502353c9c8e93e72e78c34c7d306ae1e`。116 的 **35 个文件**已整批推送，新增 **36 常规Node、每浏览器4定义**。首次唯一查询为 **pending／conclusion=null**，仅记录身份并保存原响应。下批固定回收111未报告范围及112–116结果，已终态110不再刷新；没有本地执行验证，完整目标保持active。

2026-10-29 准备 [116 原版图像短读错误](decisions/116-native-image-read-errors.md)：BMP／PNG／TLG 真实源读取不足保留精确原因，并通过当前原生 `TJSReadError` holder 返回；宿主、解码、预算和消费者错误独立保留，部分像素和原 Layer 状态不被错误完成。`nativeMessages:2`，协议42、TJS ABI5保持。新增36常规Node、每浏览器4定义，均尚待托管执行。

116 固定回收 **68 原 ZIP、909,737,714 字节**全部匹配。110已终态failure，主浏览器135 fail、421未报告。111原27个Node夹具失败已逐项通过，但出现新的Node WASM JIT **SIGTRAP**：3681实际定义中3673 pass、8未报告，另有一个失败文件容器；完整core和托管回溯保留，与旧malloc SIGABRT分开。111可信生命周期19/19、KAG96/96；Firefox两分片尚有2个font失败，七个主浏览器作业未报告。112–115仍pending，原PNG参考未执行；整体非插件目标继续active。

最新待核验批次：[Full test suite 40798634885](https://github.com/fenghengzhi/krkr2-web/actions/runs/40798634885)，精确提交 `5784993da5a6e5d48fc0e7cd92ad133ddab57930`。115 的 **47 个文件**已整批推送，新增 **17 常规 Node、每浏览器 4 定义**及30项同源流式差分。首次唯一查询为 **pending／conclusion=null**，只确认身份并保存原响应，不再查询新运行jobs、日志或产物。下批补取110未报告范围及111–115结果，没有本地执行验证，完整目标保持active。

2026-10-29 准备 [115 PNG pull 解压与原始写入阶段](decisions/115-png-pull-inflation-and-write-phases.md)：实际 Session 接独立固定 zlib WASM，按消费时点读取 IDAT／CRC，分开 raw write 和行完成，保留暂停／Stop／目的地保护并接离线资产。新增 **17 常规 Node、每浏览器 4 定义**，独立参考扩至77输入，其中30项流式逐项差分；协议42、TJS ABI5、字体 ABI2保持，图像内核 ABI1。候选均待托管执行，完整非插件目标仍未完成。

115 固定回收 **65 原 ZIP、879,147,392 字节**全部匹配。109已终态failure，主浏览器2811计划为2245 pass／136 fail／2 skip／428未报告。110 Node 3637 pass／27 fail，其中新增52成品缓存定义由独立事件逐项证实通过；可信生命周期18/1，真实错误是启动期Window geometry destination changed。111–114仍pending，原PNG参考无执行结果；原失败和未比较范围保留，下批取回，不实时刷新。

最新待核验批次：[Full test suite 40794100263](https://github.com/fenghengzhi/krkr2-web/actions/runs/40794100263)，精确提交 `cfd4ed7cc893aba8d17932d6bc84f8c85ddef96f`。114 的 **16 个文件**已整批推送，新增 **16 常规 Node、每浏览器 4 定义**，独立 C 参考含47输入且正常合同／原库错误／调查分别记录。首次唯一查询为 **pending／conclusion=null**，只确认身份并保存原响应，不再查询其 jobs、日志或产物。下批补取109未报告范围及110–114结果，没有本地执行验证，完整目标保持active。

2026-10-29 准备 [114 原版 PNG 透明规则与元数据](decisions/114-native-png-transparency-and-metadata.md)：selected RGB tRNS 保持原版不透明，oFFs／pHYs 与 vpAg 分别遵循真实阶段、警告和 signed 转换；新增固定 libpng 1.0.6 C 参考，修正已证实的 TLG 结果读取并保留菜单 Stop RPC 证据。新增 **16 常规 Node、每浏览器 4 定义**；协议 **42** 保持，均待托管执行。流式错误前缀、palette 旧库边界及整体非插件验收仍未完成。

114 固定回收 **33 原 ZIP、417,496,309 字节**全部匹配。109 三份主浏览器报告合计 **1816 pass、61 fail、2 skip**，两份第二分片未报告；三浏览器兼容各32/32、合计96/96。旧 Node 27 fail 保留，110–113 pending。菜单新失败在 Stop 清理，attention 新失败在启动 ready，不能越过原证据归因；下批回收，不实时刷新。

最新待核验批次：[Full test suite 40791060043](https://github.com/fenghengzhi/krkr2-web/actions/runs/40791060043)，精确提交 `2f38ee94b686cbfa487f6137ea44d026af53cd16`。113 的 **21 个文件**已整批推送，新增 **56 常规 Node、每浏览器 4 定义**。首次唯一查询为 **pending／conclusion=null**，只确认身份并保存原响应；不再查询新运行 jobs、日志或产物。下批补取 109 未报告范围及 110–113 结果，不实时监控，没有本地执行验证；完整目标保持 active。

2026-10-29 准备 [113 图像加载的部分写入与失败边界](decisions/113-image-load-partial-writes.md)：解码按真实完成行保留主图／mask 部分写入，区分正常处理完成、省份与最终更新；保护暂停、Stop 和更改后的目的地，partial/cache 共享驻留限额并在成功时转移 buffer 归属。新增 **56 常规 Node、每浏览器 4 定义**，另修正旧省份六项中间态断言；协议 **42** 保持，均待托管验证。PNG 流式错误前缀、JPEG 原生失败进度、ERI 和整体非插件验收仍未完成。

113 固定回收 **64 原 ZIP、832,292,225 字节**全部匹配。108 已终态 failure，主浏览器计划 **2787：2207 pass、138 fail、2 skip、440 未报告**。109 Node **3585 pass／27 fail／3612**，精确对照确认原 62 个失败中 **35 已通过、27 仍失败**；可信生命周期 19/19、Chromium／Firefox 兼容各 32/32，主浏览器和 WebKit 兼容未报告。110–112 仍 pending、零 jobs／artifacts。历史结果和 Library 勘误全部保留，下批回收，不实时刷新。

最新待核验批次：[Full test suite 40787500591](https://github.com/fenghengzhi/krkr2-web/actions/runs/40787500591)，精确提交 `22d09757467f30273546eed72255fa8f0d644f01`。112 的 **17 个文件**已整批推送，新增定义零；首次唯一查询为 **pending／conclusion=null**，只确认运行身份并保留原响应。本轮不再查询其 jobs、日志或产物，下一轮补取 108–111 未报告范围并回收本批结果，没有本地执行验证，完整目标保持 active。

2026-10-29 准备 [112 托管验证入口与失败证据](decisions/112-hosted-verification-entrypoints.md)：修正字体 Worker 路由漏依赖、截图捕获阻塞和重复 Stop 清理，补独立视频读回、菜单／OPFS／恢复启动证据；KAG 诊断按后端独立记录并继续执行。新增定义零，生产代码和协议 **42** 保持，候选尚待托管验证；原失败断言没有改为容差或 skip。

112 固定回收 **32 原 ZIP、391,071,974 字节**全部匹配。108 新主 Chromium／Firefox 第一分片合计 **1347 pass、48 fail、1 skip／1396**，另三主作业无报告；109–111 仍 pending、零 jobs／artifacts。111 的 Library 归因已勘误：回滚断言实际通过，挂起的是重载后的第二次启动，原件保留。下轮补取，不实时刷新；完整目标保持 active。

最新待核验批次：[Full test suite 40785212878](https://github.com/fenghengzhi/krkr2-web/actions/runs/40785212878)，精确提交 `de046be70c7a9517e9b9d35a0a8baaf8afcac1d1`。111 的 **31 个文件**已整批推送，新增 **17 常规 Node、每浏览器 4 定义**。首次唯一身份查询为 **pending／conclusion=null**，原响应已保存；没有查询新运行的 jobs、日志或产物。下轮补取 108／109／110 未报告范围并回收本批结果，不实时监控，没有本地执行验证；完整目标保持 active。

2026-10-29 准备 [111 浏览器生命周期与几何](decisions/111-browser-lifecycle-and-geometry.md)：修复失败启动后面板无法重开、后台几何过期及退休请求误报；保留滚动重置和新 surface 独立测量，按真实 move／leave 流修正坐标读取，保留同一游戏身份验证终止存档，迁移严格格式选择下的真实 PNG 等待夹具。新增 **17 常规 Node、每浏览器 4 定义**。协议 **42**、ABI／能力版本保持，候选尚待托管验证。Firefox／WebKit 各四个独立分片，保留单 worker 和原测试时限。

111 固定回收 **65 原 ZIP、841,856,164 字节**全部匹配。107 已终态 failure，主浏览器计划 **2775 项：2184 pass、117 fail、2 skip、472 未报告**；两取消分片只有部分控制台与 traces。108 构建成功、Node **3532 pass／62 fail／3594**，五主浏览器作业仍运行／无产物；109、110 都 pending，零执行结果。下轮补取，不实时刷新，以下历史状态全部保留。

最新待核验批次：[Full test suite 40781763654](https://github.com/fenghengzhi/krkr2-web/actions/runs/40781763654)，精确提交 `260cb0aae2ef649b62962618911bbb3fd6698383`。110 的 **24 个文件**已整批推送，新增 **52 常规 Node、每浏览器 4 定义**。首次唯一查询为 **pending／conclusion=null**，只记录身份，原响应已保存。下轮补取 107／108／109 未报告范围并回收本批结果，不实时监控；没有本地执行验证，完整目标保持 active。

2026-10-29 准备 [110 成品图像缓存](decisions/110-processed-graphic-cache.md)：实现五元 key 的查询前命中、处理后 RGBA／真实 8 位平面、分层省份缓存、原预加载重复计费及 LRU 软限额；保留独立硬限额、写入失效和迟到错误。规则带实际尺寸，写图验证后全清，新增驻留负载统计。协议 **42**，ABI／能力版本保持。新增 **52 常规 Node、每浏览器 4 定义**，尚待托管执行；整体目标未完成。

110 固定回收 **32 原 ZIP、379,883,100 字节**全部匹配。107 新主 Chromium／Firefox 第一分片合计 **1347 pass、40 fail、1 skip／1388**；另外三个主作业未报告，原 Node 和兼容失败保持。108／109 仍 pending、零 jobs／artifacts，不能预判其修复效果。下轮补取，不实时刷新；以下保留历史当时状态。

最新待核验批次：[Full test suite 40779041112](https://github.com/fenghengzhi/krkr2-web/actions/runs/40779041112)，精确提交 `35c1f3f569fa2170196be04b97f5b785f3661eba`。109 的 **30 个文件**已整批推送，新增 **18 常规 Node、每浏览器 8 定义**。首次唯一查询为 **pending／conclusion=null**，只确认身份，原响应已保存。下轮补取 107／108 未报告范围并回收本批结果，不实时监控；没有本地执行验证，完整目标保持 active。

2026-10-29 准备 [109 托管事件回归与 portable BMP](decisions/109-hosted-event-regressions-and-bmp.md)：按原 native closure 规则调用 exceptionHandler，修正新主图的显示几何及回合内失活整理顺序；补 CORE／RGB555 的真实 portable 解码，修订三类不再匹配真实调用边界的夹具。新增 **18 常规 Node、每浏览器 8 定义**，`nativeSystem:6`，协议 **41** 和 ABI 保持。完整 processed cache 的下一步合同已审计但未实现，整体目标仍未完成。

109 固定回收 **30 原 ZIP、299,316,342 字节**全部匹配。107 主构建成功，Node 完整 **3520 pass／29 fail／3549**；主浏览器仍未报告。菜单双模式六次共 144 观察完整，不代表旧 SIGABRT 根因闭合。兼容三浏览器合计 89 pass、1 fail、6 未报告；可信生命周期 18 pass／1 fail。108 仍 pending、零 jobs／artifacts。下轮补取，不实时刷新；以下保留历史批次当时状态。

最新待核验批次：[Full test suite 40776092450](https://github.com/fenghengzhi/krkr2-web/actions/runs/40776092450)，精确提交 `3e246bf771af3c2f84a1a4a94679449997a9016c`。108 的 **28 个文件**已整批推送，新增 **45 常规 Node、每浏览器 4 定义**。首次唯一查询为 **pending／conclusion=null**，只确认身份，原响应已保存。下轮补取 107 未报告范围并回收本批结果，不实时监控；没有本地执行验证，完整目标保持 active。

2026-10-29 准备 [108 原版图像选择与加载模式](decisions/108-native-image-selection-and-modes.md)：按原后缀注册顺序选择 handler，携带三种加载模式到真实 decoder，隔离模式缓存，修正伴随资源查找顺序并接原生消息；PNG 灰度按固定 libpng 调用参数处理。新增 **45 常规 Node、每浏览器 4 定义**，候选尚待托管验证，协议 **41** 和已有 ABI／能力版本保持。107 的 TouchImages 审计更正为“发现省份名但不读取像素”。完整图像缓存／部分写入、JPEG 精确解码、历史回归与非插件目标仍未完成。

108 固定回收 107 的 **9 原 ZIP、3,147,682 字节**全部匹配。run 仍 in_progress，主 build 和应用验证未报告；独立 Asyncify identity 原报告六十记录零 failure，不能代替整批结论。Win2022 beginMove 一项在 SC_MOVE 前因输入标签未确认失败，清理成功；Win2025 七项 observed。下轮补取，不实时刷新；以下保留历史批次当时状态。

最新待核验批次：[Full test suite 40773899535](https://github.com/fenghengzhi/krkr2-web/actions/runs/40773899535)，精确提交 `ff9a73ed0213b50f03b342d5cb4f3cbb44955629`。107 的 **32 个文件**已整批推送，新增四项生成／编译预检及原二十四菜单定义的双模式、各三次有界诊断；普通 Node／浏览器新增定义为零。首次唯一查询为 **queued／conclusion=null**，只记录身份。原始响应保存在 `out/verification/github-actions/40773899535/initial-run-discovery.json`。下轮取回结果，不实时监控，没有本地执行验证；完整目标保持 active。

2026-10-29 准备 [107 消息表构建修复与验证证据保全](decisions/107-message-build-and-verification-evidence.md)：修复原消息末尾行注释吞掉宏右括号的确定编译错误；新增四项生成／真实 C++ catalog 预检，独立构建也执行语法检查。菜单堆崩溃新增同次构建、双模式各三次、原二十四定义的有界诊断，保留完整原 core；不新增普通 Node／浏览器定义，不宣称根因已解决。待运行批次启用多项排队，原十四／三十天产物保存统一延长为九十天。协议 **41** 和 ABI／能力版本保持，候选尚待托管验证。

107 固定回收确认 104／105／106 均终态 failure。105／106 主 build 取消、没有步骤报告，应用验证 skipped；独立 JSPI 编译原日志明确报告本批修复的宏错误。保留 **42 原 ZIP、439,021,863 字节**，全部按对应固定 API 大小／SHA 核对。104 补回三份主浏览器文本日志后，五个主作业计划 **2721 项：2154 pass、202 fail、2 skip、363 未报告**；三份原 ZIP／trace 缺失不能用文本替代。原 Node 事件流仍 **3308 pass、157 fail、21 未报告**，历史 heap 根因未定。本轮另完成图像 handler、模式、伴随资源和错误边界的只读审计，作为后续实现依据；整体目标未完成。以下保留历史批次当时状态。

最新待核验批次：[Full test suite 37368014184](https://github.com/fenghengzhi/krkr2-web/actions/runs/37368014184)，精确提交 `e35f394d87b3aa48fd85c0281f9b9a8becd6dc1c`。106 的 **54 个文件**已整批推送，新增 **32 常规 Node、每浏览器 8 定义**，同 4 个容器工厂定义另用 JSPI。首次唯一查询为 **pending／conclusion=null**，只记录身份。下一次补取 104／105 未报告范围并回收本批结果，不实时监控；没有本地执行验证，完整目标保持 active。

2026-10-06 准备 [106 托管回归与原生错误边界](decisions/106-hosted-regressions-and-text-errors.md)：修复应用激活泵的 TJS 局部捕获失效、容器静态工厂退休后残留，补原文本流及全屏方法消息；区分 AVC 编码帧率与容器 CTS，并为各容器生成独立视频参考。新增 **32 常规 Node、每浏览器 8 定义**，同 4 个容器工厂定义另用 JSPI。协议 **41**、ABI／能力版本保持。完整目标尚未完成，本批仍待托管执行。

106 固定回收 **30 原 ZIP、361,278,446 字节**全部匹配。104 构建通过，Node 被取消且有原生进程崩溃；独立事件流记录 **3308 passed、157 failed、21 未报告**（仅该流实际排队库存），原 TAP 是较小的部分输出。Chromium 主 **845 expected／62 unexpected**，Firefox 第一主分片 **434／20／1 skipped**，其他三主分片未报告；原 KAG／兼容三浏览器各 **32/32**，不能代替整体通过。105 固定状态仍 pending、0 jobs／0 artifacts。本轮不刷新，下轮补取未报告范围；历史 core 只有 hash／backtrace，未来改为保留完整 core。以下保留此前当时状态。

最新待核验批次：[Full test suite 37364141321](https://github.com/fenghengzhi/krkr2-web/actions/runs/37364141321)，精确提交 `34aca0ddc9594618a284d8c1f29eef96eed75898`。105 的 **52 个文件**已整批推送，新增 **31 常规 Node、每浏览器 10 定义**，同 17 个原生消息定义另用 JSPI 内核执行。首次唯一查询为 **pending／conclusion=null**，仅记录运行身份。下轮补取 104 未报告结果并回收本批固定结果，不实时监控；没有本地执行验证，完整目标保持 active。

2026-10-06 准备 [105 原生 TVP 消息与真实消费者](decisions/105-native-tvp-message-consumers.md)：注册固定原版 138 个 holder 与六个 CONST，让已迁移的真实存储、图层、窗口、菜单等异常在返回 TJS 时使用最新 `System.assignMessage` 文本；补纯原生格式化与末尾错误保留，按原版证据修订菜单打开时 pending terminate 的顺序。新增 **31 常规 Node、每浏览器 10 定义**，同 17 个消息边界定义另用 JSPI 内核执行。协议 **41**、TJS ABI **5**、字体 ABI **2** 保持，新增 `nativeMessages:1`。候选尚待托管结果，完整消息消费者和整体目标均未完成。

105 固定回收 **23 原 ZIP、58,782,497 字节**全部匹配。103 已终态 failure，应用因旧构建失败 skipped；双 Windows 固定范围光标 strict 各 **1076/1076 matched、0 failure、5578 uncompared**。104 构建与双光标仍运行，随机数及其他应用结果未报告；退出参考各七个被动场景和一个经受控菜单关闭后结束的场景，不是菜单自然退出通过。Win2022 beginMove 一项标签前置失败发生在 SC_MOVE 前，保留失败及清理证据。本轮不刷新，下轮补取。以下保留历史当时状态。

最新待核验批次：[Full test suite 37359511361](https://github.com/fenghengzhi/krkr2-web/actions/runs/37359511361)，精确提交 `168126b9922ea5f2ea7a9b78fa14ad9550a51e7d`。104 的 **37 个文件**已整批推送，新增 **36 常规 Node、每浏览器 6 定义**，随机数同 16 定义另用 JSPI 内核执行。首次唯一查询为 **in_progress／conclusion=null**，只确认运行身份。下轮补取 103 光标／终态并回收本批固定结果，不实时监控；没有本地执行验证，完整目标保持 active。

2026-10-06 准备 [104 原生随机熵与光标证据](decisions/104-native-random-and-cursor-evidence.md)：补 `Math.RandomGenerator` 无参数构造／重设的真实宿主熵，保留原 MT 序列、显式种子与序列化；校验恢复索引并保护失败前的状态，新增 `nativeRandom:1`。协议 **41**、`nativeSystem:5`、TJS ABI **5**、字体 ABI **2** 保持。新增 **36 常规 Node、每浏览器 6 定义**，随机数同 16 定义另经 JSPI 独立执行，尚待托管结果。

104 固定回收 **24 原 ZIP、58,958,213 字节**全部匹配。102 双 Windows 完整 343 光标库存的 strict 各 **1076/1076 matched、0 failure、5578 uncompared**；103 双 beginMove 各 **7/7 observed**。两批应用因构建失败均 skipped；103 两条 TS7022 和退出参考的 C# CS0819 本批修订，零执行不计通过。103 光标与最终状态下轮再取，不实时监控，完整目标继续 active。下面保留历史阶段当时状态。

最新待核验批次：[Full test suite 37355736416](https://github.com/fenghengzhi/krkr2-web/actions/runs/37355736416)，精确提交 `86bab210f0b7f8b77585ee6f4df33f55848fc053`。103 的 **22 个文件**已整批推送，新增 **38 个 Node、每浏览器 16 个定义**，并更新原版菜单退出的受控观察和 beginMove 输入日志。首次唯一查询为 **queued／conclusion=null**，只确认运行身份。下一次补取 102 缺失结果并回收本批固定快照，不实时监控；没有本地执行验证，完整目标保持 active。

2026-10-06 准备 [103 视频流选择](decisions/103-video-stream-selection.md)：接通原版可写 `enabledVideoStream`，保留音轨、时钟和双 Layer 绑定；有界联合选择原 MP4 轨道，Mixer 保留初始尺寸／帧长缓存，Stop 拒绝迟到候选。协议 **41**、`nativeSystem:5`，TJS ABI **5**、字体 ABI **2**。新增完整画面／音频／生命周期验证仍待托管执行，整体目标保持 active。

103 固定回收 **20 原 ZIP、55,265,320 字节**，全部核对匹配。101 已终态 failure，七条测试类型诊断本批修订，应用验证跳过。102 原生栈池 ASan＋UBSan 和 TSan 各六场景成功，但真实 VM／应用结果尚未报告；双 Windows 退出各 7/8，菜单仍超时；beginMove 三项前置失败均未调用 SC_MOVE。102 build 最终结果与 343 光标库存下轮再取，不实时监控。下面保留历史批次当时的状态。

最新待核验批次：[Full test suite 37352789584](https://github.com/fenghengzhi/krkr2-web/actions/runs/37352789584)，精确提交 `79b7a27dd4354426bac1c17a07c31b91db513e72`。102 的 49 个文件已整批推送，新增 **29 个常规 Node、每浏览器 8 个、可信 Chromium 4 个定义**，另有同次构建的 JSPI 栈池 8 定义、双 sanitizer 原生场景和 20 个 PNG 光标样本。首次唯一查询为 **in_progress／conclusion=null**，只确认运行身份。下轮补取 101 缺失结果并回收本批固定快照，不实时监控，没有本地执行验证，完整目标保持 active。

2026-10-06 准备 [102 原生栈池、系统生命周期与光标缩放边界](decisions/102-native-pool-and-system-lifecycle.md)：回收真实空闲寄存器块，补空闲／应用失活自动整理和完整无窗口启动条件；按双 Windows 的 323 样本原件修正固定 32px 光标的 66 像素分支。原版 Timer 退出夹具与 beginMove 前置同步也已修订，历史失败保留。协议 **40**、`nativeSystem:5`，TJS ABI **5**、字体 ABI **2**；候选仍待托管执行，完整目标保持 active。

102 固定回收 **15 原 ZIP、54,247,847 字节**全部匹配。100 终态 failure：旧两处类型错误导致应用验证跳过，光标 strict 各 **539/1016 matched、477 failure、5278 uncompared**。101 快照仍 in_progress，build 未报告；双系统原版退出各 **3/8 observed、5 failure**，五项均未到待观察终止调用；Win2025 beginMove 六 observed、一前置失败，未调用 SC_MOVE。下轮补取，不实时监控。以下保留历史批次当时状态。

最新待核验批次：[Full test suite 37348226922](https://github.com/fenghengzhi/krkr2-web/actions/runs/37348226922)，精确提交 `b592f70f576d8c110c03244be848aa24f4460ddb`。101 的 31 个文件已整批推送，新增 **34 个 Node、每浏览器 12 个定义，以及八场景 × 双 Windows 的原版退出观察**。首次唯一查询为 **in_progress／conclusion=null**，只确认运行身份。下轮补取 100 缺失结果并回收本批固定快照，不实时监控；没有本地执行验证，完整目标保持 active。

2026-10-06 准备 [101 System 消息、内存整理与退出语义](decisions/101-system-messages-compaction-and-termination.md)：直接更新原生 TJS 消息 holder；按等级释放可回收缓存并保留活动读者；区分异步 `terminate` 和即时 `exit`，另以固定原版 SDK 记录模态退出顺序。修订 099 构建中的两处拖放结果类型错误及 098 菜单输入夹具。协议 **40**、`nativeSystem:4`，TJS ABI **5**、字体 ABI **2**。本批仍待 GitHub-hosted 执行，完整非插件目标保持 active。

101 固定回收 **44 个原 ZIP、611,968,120 字节**，全部匹配 API SHA-256／大小。098 终态 failure：Node **3,287/3,293 pass、6 failure**，主浏览器 **2,210 pass、191 failure、86 未报告／2,487**；Chromium library 取消且没有测试库存，另记未报告。099 终态 failure：两处 TS18046 导致应用验证跳过。100 仍 in_progress，构建及 323 光标原件未报告；下轮补取，不实时监控。历史失败、取消和未比较保留。以下保留历史批次当时的状态。

最新待核验批次：[Full test suite 37344510171](https://github.com/fenghengzhi/krkr2-web/actions/runs/37344510171)，精确提交 `2a513d4eec3b1174d7da86ec8a1625bc1b8b9592`。100 的 42 个文件已整批推送，新增 **27 个 Node、每浏览器 20 个、可信 Chromium 4 个定义及 140 个原生光标样本**。首次唯一查询为 **queued／conclusion=null**，仅确认提交与运行身份；下轮补取 098／099 缺失结果并回收本批固定快照，不实时监控，没有本地执行验证，完整目标保持 active。

2026-10-06 准备 [100 应用激活事件、Layer 整组边界与回归修复](decisions/100-application-events-and-layer-bounds.md)：补齐真实应用失活／恢复的 System 回调；修正 Layer.setPos 的精确四参数和整组提交；播放中换音轨按冻结时钟及新呈现确认，暂停换轨仍比较完整像素；修正无 alpha 光标的 64→32 平均并追加 140 个原生临界样本。协议 **40**、`nativeSystem:3`，TJS ABI **5**、字体 ABI **2**。本批尚待 GitHub-hosted 执行，完整非插件目标保持 active。

100 固定回收 **25 个原 ZIP、338,511,765 字节**全部匹配。098 仍 in_progress：Node **3,287/3,293 pass、6 failure**，直接 runtime **6/6**、原 KAG **96/96**。仅已报告的 Chromium／Firefox shard 1 为 **1,176 pass、81 failure／1,257**，三份主分片和 Chromium library 未报告；缺失不能计为通过。099 为 pending、0 jobs／artifacts，尚无构建或功能通过结论。历史失败、取消和未比较保留，下轮补取，不实时监控。以下保留历史批次当时的状态。

最新待核验批次：[Full test suite 37340665748](https://github.com/fenghengzhi/krkr2-web/actions/runs/37340665748)，精确提交 `7351c9f2b0b311fef66c8edb229a356386c9a953`。099 的 43 个文件已整批推送，新增 **29 个 Node、每浏览器 16 个定义**。首次唯一查询为 **pending／conclusion=null**，仅确认提交和运行身份；下轮补取 098 后续原件并回收本批固定结果，不实时监控，没有本地执行验证，整体目标保持 active。

2026-10-06 准备 [099 Window 文件拖放与窗口回归](decisions/099-window-file-drop.md)：真实文件／目录能力经过 DOM FIFO、Worker 和 Session，投递逆序真实 TJS Array；新增会话只读资源树、空目录、按需归档、取消及容量预留。修复 popup 期间旧 mouseleave 覆盖新脚本光标，并校准历史窗口／像素夹具。协议 **39**，TJS ABI **5**、字体 ABI **2**。本批尚待 GitHub-hosted Actions 执行，整体非插件目标保持 active。

099 冻结回收 **37 个原 ZIP、858,611,351 字节**，全部 API SHA-256／大小匹配。097 终态 failure：Node **3,225/3,257 pass，32 failure**；主浏览器 **1,938 pass、379 failure、155 未报告**；原 KAG **96/96**、直接运行时 **6/6 failure**。098 的 run 返回 queued，分别取得的 jobs 包含 7 success、18 running、3 queued；build 已成功，主应用报告尚缺，保留非原子快照差异。下轮补取，不实时刷新；以下保留历史批次当时的状态。

最新待核验批次：[Full test suite 37335381893](https://github.com/fenghengzhi/krkr2-web/actions/runs/37335381893)，精确提交 `a9e3f97802392a374a9d07e5f5c6887fc30521a1`。098 的 63 个文件已整批推送，新增 **36 个 Node、每浏览器 5 个定义**。首次唯一查询为 **pending／conclusion=null**，仅确认提交和运行身份；下轮补取 097 后续原件并回收本批固定结果，不实时监控，没有本地执行验证，整体目标保持 active。

2026-10-05 准备 [098 按访问打开归档与回归修复](decisions/098-lazy-archives-and-regressions.md)：归档索引改为按访问打开、64 容器成功 LRU、完整 AutoPath 重建和异步目录选择；修复窗口清理读取已退休几何，以及同步更新／宿主 Pad 的重复画面提交。协议 **38**。所有新改动尚待 GitHub-hosted Actions 验证，整体非插件目标保持 active。

098 固定归档 **42 个原 ZIP、889,829,711 字节**全部核对。096 终态 failure：Node **3,194/3,226 pass，32 failure**；主浏览器 **1,962 pass、383 failure、76 未报告**；原 KAG **96/96**，直接运行时 **6/6 failure**。097 冻结快照 build success，主 Node／浏览器／兼容／runtime 未报告，不刷新实时结果。原光标严格差异、取消和历史崩溃证据全部保留。以下保留历史批次当时的状态。

最新待核验批次：[Full test suite 37329111623](https://github.com/fenghengzhi/krkr2-web/actions/runs/37329111623)，精确提交 `cd05a9dd73336a6467b993b96b29f529fd8e4313`。097 的 43 个文件已整批推送，新增 **31 个 Node、每浏览器 17 个定义**。首次唯一查询为 **in_progress／conclusion=null**，只确认提交与运行身份，未实时查看 jobs／artifacts。下一轮补取 096 主应用／光标等未报告范围，再回收本批固定结果。没有本地执行验证，完整非插件目标保持 active。

2026-10-05 准备 [097 项目目录、菜单光标与视频音频控制](decisions/097-project-menu-and-video-audio.md)：新增冻结项目目录与程序目录、绝对公开路径、项目独立存档身份和库恢复；菜单的默认光标覆盖与轮询门禁保持独立于脚本逻辑；视频接通原版衰减表、32 位写入转换以及固定版本 getter 行为。会话协议 **37**，TJS ABI **5**、字体 ABI **2** 不变，候选尚待托管执行，整体目标保持 active。

097 固定回收 **20 个原 ZIP、46,049,353 字节**，全部 API SHA-256／大小匹配。095 终态 failure，双 Windows 光标 strict 各 60 失败、3,178 未比较。096 快照仍 in_progress，构建成功；可信生命周期 **11/11**，Node 24.19 的 default／Liftoff-only 有界 Layer 诊断共 **120 次观察正常**，不代表完整 Node 套件或历史宿主堆故障已解决。096 主应用／原 KAG／直接运行时与光标原 ZIP 尚未报告，下轮补取，不实时刷新。以下保留历史记录。

最新待核验批次：[Full test suite 37322347188](https://github.com/fenghengzhi/krkr2-web/actions/runs/37322347188)，精确提交 `e5b393bc56ae023df1c26ca94ee90f80136ae0eb`。096 的 26 个文件已整批推送，新增 **33 个 Node、每浏览器 16 个定义**。首次唯一查询为 **in_progress／conclusion=null**，只确认运行身份，没有实时查询 jobs／artifacts。下一轮补取 095 缺失光标原 ZIP 和终态，再回收本批固定结果。没有本地执行验证，完整非插件目标保持 active。

2026-10-05 准备 [096 归档补丁、临时隐藏光标与视频状态生命周期](decisions/096-archive-cursor-and-video-state.md)：归档裸别名退出真实文件命名空间，原 KAG 的补丁自动路径、规范资源身份和存档覆盖接通；临时隐藏光标用真实屏幕位置及客户区移动恢复；视频图控制在关闭／重开时重置，对象矩形、可见性和循环保留。修复 095 两处 Layer 记录窗口字段类型错误。协议 **36**，TJS ABI **5**、字体 ABI **2** 不变。所有本批候选尚待托管执行，整体目标仍 active。

096 固定回收 **16 原 ZIP、36,296,641 字节**，全部 API SHA-256／大小匹配。094 终态 failure（6 success、4 failure、6 skipped），双 Windows 光标 strict 各 **536/596 matched、60 failure、3,178 uncompared**。095 快照仍 in_progress（6 success、1 build failure、2 cursor running、6 skipped），光标原 ZIP 尚缺。094／095 Node、浏览器、原 KAG 与堆诊断均因构建失败未执行；修复类型错误不等于功能已通过。下轮补取缺失结果，不实时监控。以下保留历史批次当时的记录。

最新待核验批次：[Full test suite 37318168828](https://github.com/fenghengzhi/krkr2-web/actions/runs/37318168828)，精确提交 `d287d06e9c6abdc6224a55a8f03b5b62710bfbe2`。095 的 22 个文件已整批推送，新增 **40 个 Node、每浏览器 12 个定义**。首次唯一查询为 **in_progress／conclusion=null**，只确认运行身份，没有实时查询 jobs／artifacts。下一轮补取 094 终态及光标原 ZIP，再回收本批固定结果；未本地执行验证，整体非插件目标保持 active。

2026-10-05 准备 [095 同步窗口更新与视频图层路由](decisions/095-window-update-and-video-layers.md)：普通／显式更新共用有序窗口队列，补 onResize 默认 action；视频 layer 几何直接作用真实图层，支持原版跨窗绑定与可见性回调重入；修正播放中 seek 等待时钟过度严格及 KAG 手柄夹具持键过久。修复 094 六条测试类型错误。本批尚待 GitHub-hosted 执行，协议 **35**、TJS ABI **5**、字体 ABI **2** 不变，整体目标仍 active。

095 固定回收 **59/59 ZIP、629,278,564 字节**，全部 API SHA-256／大小匹配。092 终态 failure，Node **3,105/3,109**、浏览器 **2,305/2,366**；093 终态 failure，Node **3,042 pass、2 failure、74 未报告**及 3 整文件崩溃，浏览器 **2,341/2,393**、兼容 **96/96**。093 多窗口 GPU 36/36、CSS 光标 12/12、普通 popup 24/24、原生活动 11/11 已报告通过；退休组和音轨切换仍失败。094 构建失败，应用验收与堆诊断被跳过；两光标作业无终态，下次补取。历史崩溃和未报告保留。

最新待核验批次：[Full test suite 37312988058](https://github.com/fenghengzhi/krkr2-web/actions/runs/37312988058)，精确提交 `0846cd31a04c72b5a370b2dfb3de2e6dcca47a8a`。094 的 56 个文件已整批推送，新增 35 个 Node、每浏览器 20 个定义；宿主堆对照另运行既有 20 定义 × 3 次 × 2 模式。首次唯一查询为 **in_progress／conclusion=null**，只确认身份，没有实时查询 jobs／artifacts。下次补取 092 缺失结果并回收 093／094 固定快照。未本地执行验证，整体非插件目标保持 active。

2026-10-05 准备 [094 窗口五矩形与媒体公开时钟](decisions/094-window-geometry-and-media-clock.md)：区分 outer／client／inner／viewport／PaintBox，独立 MessagePort 测量真实页面 chrome 和滚动条，接通输入／光标／IME／全屏实际缩放；公开媒体属性改用平均帧时钟，回调帧独立，新增真实 VFR 与宿主堆诊断。协议 **35**、TJS ABI **5**、字体 ABI **2**。本批尚待托管执行，完整非插件目标仍 active。

094 固定回收 **49/49 原 ZIP、575,013,476 字节**，全部 API SHA-256／大小一致。091 终态 failure，浏览器 **2,278/2,339**，历史 Node 崩溃和 11 未报告子项保留；092 仍 in_progress，Node **3,105/3,109**、浏览器已报 **1,977/2,024**，缺 WebKit shard 2，兼容 **95/96**；093 pending、0 jobs／artifacts。092 已报 Chromium／Firefox beginMove **24/24** 通过，双 Windows 183 光标 strict **536/596 matched、60 failure、3,178 uncompared**。未刷新运行结果，下次补取缺失部分；以下保留历史状态。

最新待核验批次：[Full test suite 37296239220](https://github.com/fenghengzhi/krkr2-web/actions/runs/37296239220)，精确提交 `68abdf4716d3116e8d2834280dbc9d6c5b1f3118`。093 的 25 个文件已整批推送，首次唯一查询为 **pending／conclusion=null**；只确认身份，没有实时查询 jobs／artifacts。下次补取 091 缺失结果并回收 092／093 固定快照。未本地执行验证，整体非插件目标保持 active。

2026-10-05 准备 [093 共享窗口 GPU、视频画面保留与独立几何证据](decisions/093-shared-window-gpu-and-video-handoff.md)：一个 Session 共用 GPU、各 Window 独立提交；换轨比较暂停时钟与完整 RGBA；CSS 光标增加一像素周边，以整视口字节裁剪核对。popup 真实失活迁入既有原生浏览器连接，新增双 Windows User32 几何观察。新增 9 个 Node、每浏览器 9 个定义及 4 个原生生命周期定义，几何每系统 24 配置／960 行，均尚待托管执行。协议 **34**、TJS ABI **5**、字体 ABI **2** 不变，整体非插件目标继续 active。

093 固定回收：091 仍 in_progress，24 jobs 为 16 success、6 failure、2 running；092 pending，0 jobs／artifacts。**24/24 原 ZIP、266,038,696 字节**全部核对 API SHA-256／大小。091 Node 计划 **3,097 = 3,084 pass + 2 failure + 11 unreported**，另有整文件 SIGABRT／堆损坏失败；浏览器十份报告 **1,957/2,005 expected、48 unexpected**，WebKit shard 2 缺失；兼容 **95/96**、runtime **6/6**。光标 155 样本 strict **485/512**，27 失败、2,758 未比；092 的 183 样本未报告。历史失败与原始证据保留，不实时轮询。以下保留历史批次当时的状态。

最新待核验批次：[Full test suite 37292345654](https://github.com/fenghengzhi/krkr2-web/actions/runs/37292345654)，精确提交 `6ca5bcd5dfc5025ba778f5ccc86ec6ab66680e96`。092 的 15 个文件已整批推送，新增 12 个 Node、每浏览器 9 个定义及 28 个原生样本尚待托管结果。首次唯一查询为 **pending／conclusion=null**，只确认身份，没有实时查询 jobs／artifacts。下次补取 091 终态和新增产物，再回收本批固定快照；未本地执行验证，整体非插件目标保持 active。

2026-10-05 准备 [092 全屏 Window 写入限制与拖动期间的宿主控制](decisions/092-window-fullscreen-and-move-controls.md)：接入原版 33 项全屏受限写入矩阵、内部关闭／退出边界，修正 beginMove 吞掉外部 App Stop 的事件范围，并将原生光标临界库存由 155 增至 183。新增 12 个 Node、每浏览器 9 个定义尚待托管执行，协议 **34**、TJS ABI **5**、字体 ABI **2** 不变，整体非插件目标继续 active。

092 固定回收 090 终态 **failure**：Node **3,075/3,081**、6 失败；浏览器 **2,252/2,291**、39 unexpected；兼容 **95/96**。新 XP3 六个 Session、三浏览器共十二个场景通过，beginMove 剩余 12 个失败均为最后 Stop，原光标 125 样本全部严格匹配，新增样本仍 27 差异。091 固定快照仍 in_progress，构建成功但全部应用验收未报告。两运行 **32/32 ZIP、285,535,435 字节**全部核对 API SHA-256／大小；历史失败与一份 WebKit 原生 crash 保留，下次补取 091 终态和新增产物，不实时轮询。以下保留历史批次当时的状态。

最新待核验批次：[Full test suite 37289840732](https://github.com/fenghengzhi/krkr2-web/actions/runs/37289840732)，精确提交 `e054e6b48ca12c47e1c18b31373d16f3a02ec1bf`。091 的 24 个文件已整批推送，新增 16 个 Node、每浏览器 16 个定义尚待托管结果。首次唯一查询为 **queued／conclusion=null**，只确认身份，没有实时检查 jobs／artifacts。下次补取 090 终态和新增产物，再回收本批固定快照；未本地执行验证，整体非插件目标继续 active。

2026-10-05 准备 [091 窗口弹出通知与视频呈现校准](decisions/091-window-popup-and-video-calibration.md)：接通 `Window.onPopupHide` 的逆注册顺序、投递时有效性、真实页面输入和应用失活通知；修订 region 测试的有效图像位置与预期异常处理，追加独立媒体画面及 CSS 光标取证。协议 **34**、TJS ABI **5**、字体 ABI **2**；本批尚待托管执行，完整非插件目标保持 active。

091 固定回收 089 终态 **failure**：Node **3,056/3,064**、8 失败；浏览器 **61 unexpected**，兼容专项 **96/96**。090 快照仍 **in_progress**，6 jobs 成功、18 运行；构建无 TypeScript 诊断，但 Node／光标／浏览器／runtime／KAG 未发布。两运行 **32/32 原 ZIP、312,807,994 字节**均核对 API SHA-256／大小，历史失败保留。下次补取 090 终态和后续产物，再取本批固定快照，不实时轮询。以下各段保留对应历史批次当时的状态。

最新待核验批次：[Full test suite 37285720064](https://github.com/fenghengzhi/krkr2-web/actions/runs/37285720064)，精确提交 `9859a266ad69f8d77cc2aef0439b07d9859e6384`。090 的 21 个文件已整批推送，新增 17 个 Node、每浏览器 5 个定义仍待托管执行。首次唯一查询为 **in_progress／conclusion=null**，没有实时查询 jobs／artifacts。下次补取 089 终态和新增产物，再回收本批固定快照；未本地执行验证，未合入旧 main，整体非插件目标继续 active。

2026-10-05 准备 [090 EXE 内嵌 XP3、原生光标与窗口捕获](decisions/090-embedded-xp3-native-cursor.md)：按原版 MZ／16 字节对齐扫描接入内嵌 XP3 的实际游戏加载、范围源和存档流程；依据两 Windows 的 41 个完整平面修订通用 Q16 步长；修正子画布捕获丢失误取消窗口移动。新增 17 个 Node、每浏览器 5 个定义尚待托管执行，协议 **33**、TJS ABI **5**、字体 ABI **2** 不变，完整非插件目标保持 active。

090 固定回收 088 终态 **failure**：Node **3,023/3,056**、33 失败；浏览器 66 unexpected，兼容 **94/96**。089 快照仍 **in_progress**，8 jobs 成功、2 光标失败、14 运行；build 成功，应用范围未报告。两运行 **36/36 原 ZIP、344,446,513 字节**均核对 API SHA-256／大小，原失败与快照保留，未实时轮询。下次补取 089 终态和后续产物。

最新待核验批次：[Full test suite 37282816379](https://github.com/fenghengzhi/krkr2-web/actions/runs/37282816379)，精确提交 `34c91a0093706c3e4bb0cbf417d41db45abfe434`。089 的 32 个文件已整批推送，新增 8 个 Node、每浏览器 4 个定义仍待托管结果。首次唯一查询为 **in_progress／conclusion=null**，只确认提交绑定，没有实时监控 jobs／artifacts。下次补取 088 终态和新增产物，再回收本批固定快照；整体非插件目标继续 active，未本地执行验证，未合入旧 main。

2026-10-05 准备 [089 托管回归修订与原生边界校准](decisions/089-hosted-regression-repairs.md)：修订分片 MP4 的 FFmpeg 首样本索引兼容、测试多语句入口、流式 PCM 交付观测、无左键窗口移动、光标 Y 比例精度与真实输入夹具。协议 **33**、TJS ABI **5**、字体 ABI **2** 不变；本批候选尚待托管执行，整体目标仍是完成插件以外的 KRKR2 Web 模拟器。

089 已补取 087 **completed／failure**：Node **3,007 通过、29 失败／3,036**，浏览器共 43 unexpected，兼容 **94/96**。23 份 ZIP 全部核对。088 本次固定快照仍 **in_progress**，8 jobs 成功、2 光标失败、14 运行中；11 份 ZIP 全部核对，Node／主浏览器／KAG 等未报告。两运行合计 **34/34 ZIP、290,355,537 字节**，历史失败与旧快照均保留。088 两 Windows 的 beginMove 各七项观察完整，但不代表应用实现通过；下一批补取未报告结果，不实时轮询。

最新待核验批次：[Full test suite 37279350828](https://github.com/fenghengzhi/krkr2-web/actions/runs/37279350828)，精确提交 `7ebb8f65a9ecfffee8826b14a65dd3c739e14759`。088 同步移动、输入接线、光标 X 步长和新增原生观察已整批推送；20 个 Node、每浏览器 8 个新增定义尚待托管结果。首次唯一查询为 **in_progress／conclusion=null**，未检查实时作业。下次补取 087 终态和新增产物，再取回本批固定快照；历史失败与未报告范围保留，未运行本地验证，整体非插件目标保持 active。

2026-10-05 准备 [088 同步窗口拖动与光标横向精度](decisions/088-window-begin-move.md)：接通 `Window.beginMove` 的 TJS 模态泵、真实页面拖动和生命周期回报；依据完整原生 plane 修订光标 X 比例精度，保留 13×9 差异，并追加独立色场与 User32 移动观察。协议 **33**，新增 20 个 Node、每浏览器 8 个定义尚待托管执行，整体非插件目标保持 active。

088 对 087 只取一次固定快照：仍 **in_progress／conclusion=null**，22 jobs 为 6 success／2 failed／14 running；**9/9 ZIP、30,742,219 字节**全部核对大小与 SHA-256。构建成功；双 allocator 各 60/60，Chromium library／PWA／trusted 分别 19/19、20/20、7/7。主应用验收仍未报告，Windows strict 仍各 39 差异、1,858 未比较；mask 各 3,770/3,770 匹配仅覆盖对应 plane。下次补取终态和后续产物，历史记录不改写。

最新待核验批次：[Full test suite 37275964642](https://github.com/fenghengzhi/krkr2-web/actions/runs/37275964642)，精确提交 `c87bc28347dda8d9aa1d2a8e3871129408aedf97`。087 的窗口区域、构建修订和新增诊断已整批推送；新增 17 个 Node、每浏览器 7 个定义待托管执行。首次唯一查询为 **in_progress／conclusion=null**，只确认创建及提交身份，未查询实时作业或产物。下次取回本批固定快照，保留历史失败、skipped、unreported、uncompared；未本地执行验证，未合入旧 main，整体非插件目标继续 active。

2026-10-05 准备 [087 窗口形状遮罩与构建修订](decisions/087-window-mask-regions.md)：补齐 `Window.setMaskRegion/removeMaskRegion` 的主图像 alpha 快照、预算、生命周期和全窗口 clip-path 呈现；修复 086 的 5 条 TypeScript 诊断；颜色诊断保留原 158 项并增加 18 个独立混合精度候选。协议 **32**，TJS ABI **5**、字体 ABI **2**。本批尚待 GitHub-hosted 执行，整体非插件目标保持 active。

087 已回收 085／086 的 **completed／failure**，各 11 jobs 为 2 success／4 failure／5 skipped，全部 **10/10 ZIP、40,544,098 字节**核对大小与 SHA-256。086 两 Windows mask 各 **3,770/3,770 matched**，仅限已采样的 AND／单色 XOR plane；主 strict 仍各 39 mismatch、1,858 uncompared，颜色候选仍无全域零差异。Node、浏览器、原 KAG 等均因 build 跳过；不能把手柄、流式音频、音轨及新增窗口功能计为已通过。固定摘要保存在对应运行目录 `087-final-summary.md`，原快照与失败历史保留。

最新待核验批次：[Full test suite 37273929294](https://github.com/fenghengzhi/krkr2-web/actions/runs/37273929294)，精确提交 `a3272586a93a5b7f13c1812396cc5b35f313db31`。086 的键盘模拟鼠标、AND／单色双高掩码、多 trun 校验及 085 构建类型修订已整批推送；新增 30 个 Node、每浏览器 12 个定义及全部 3,770 行严格 mask 比较尚待执行。首次唯一查询为 **in_progress／conclusion=null**，只确认创建和提交身份，不监控实时作业。下一轮补取 085 终态及后续产物，再回收本批固定快照；未本地执行验证、未合入旧 main，整体非插件目标保持 active。

2026-10-05 准备 [086 键盘模拟鼠标、掩码缩放与交错视频](decisions/086-mouse-keys-and-mask-scaling.md)：接通原来仅存储属性的 `Window.useMouseKey`，在陷阱接收与输入生命周期检查之后转换键盘／PAD；按完整原生轴线和边界采样修订 AND／单色双高 mask，并为其他比例新增 2,670 行原生观察；独立计算 MP4 多 trun 地址以支持真实交错容器。协议 **31**、TJS ABI **5**、字体 ABI **2**。本批代码与定义尚未取得执行结果，完整非插件目标仍 active。

086 只取一次 085 固定快照：run 仍 **in_progress／conclusion=null**，10 jobs 为 3 failed／1 success／1 running／5 skipped；已归档固定清单 **4/4 原 ZIP** 并核对大小与 SHA-256。Build 3 条测试类型错误在本批修订，应用验收未执行。两 Windows 各 1,100 条 mask 原始观察已完成且一致，支持单色两平面共同缩放的边界解释；95 份严格加载比较仍各 62 draw 差异，颜色量化未闭合。JSPI allocator 和最终 gate 尚未报告，下轮补取；历史失败与原快照保留，未本地执行验证或持续轮询。

最新待核验批次：[Full test suite 37270916669](https://github.com/fenghengzhi/krkr2-web/actions/runs/37270916669)，精确提交 `b88247d737706177ef923edf74839dee9c798c86`。085 的真实 MP4 音轨选择、生命周期与预算、新 Windows 光标采样及 084 构建修订已整批推送；新增 20 个 Node、每浏览器 17 个视频定义尚待执行。首次唯一查询为 **queued／conclusion=null**，只确认创建与提交身份，不实时监控。下一轮取回本批结果，保留历史失败、skipped、unreported、uncompared；未本地执行验证、未合入旧 main，整体非插件目标仍 active。

2026-10-05 准备 [085 视频音轨选择与原生光标采样](decisions/085-video-audio-tracks.md)：MP4 保留媒体字节和时间轴，使用真实单元素音视频时钟切换音轨；补齐原版方法／属性 setter 的 uint32 转换和越界空操作。增加真实频谱、播放／暂停位置、取消和编码资源预算验收。协议 **30**、TJS ABI **5**、字体 ABI **2**。另增 1,100 行 Windows mask footprint 观察和 158 个颜色缩放候选；当前生产光标差异仍未解决。所有新增实现尚待 GitHub-hosted 执行，整体非插件目标仍 active。

085 已回收 083／084 的 **completed／failure** 终态，固定清单共 **10/10 原 ZIP** 大小和 SHA-256 核对一致。084 build 有 9 条测试类型错误，本批修订；Node／浏览器／原 KAG 等后续作业全部 skipped，流式音频和手柄改动不能记为通过。两 Windows strict 各 270/332 匹配、62 draw 差异、1,858 未比较，原失败保留。每次运行 allocator 均每后端 60/60，仅代表独立诊断。未实时轮询，未本地执行验证；详细终态见对应运行目录的 `085-final-summary.md`。

最新待核验批次：[Full test suite 37267857946](https://github.com/fenghengzhi/krkr2-web/actions/runs/37267857946)，精确提交 `29be5f1d12e33696ef33601754c9bb139eb402b8`。084 的范围音频源、流式 WAV／Vorbis、Worklet 分页、缺页事务、Session 取消和 083 构建修订已整批推送；新增 87 个 Node 定义、每浏览器 2 个定义均待托管执行。首次唯一查询为 **in_progress／conclusion=null**，只确认提交身份，不实时查看作业结果。下一轮补取 083 终态并回收 084 固定快照／产物；既有失败、skipped、unreported、uncompared 记录保留。没有本地执行验证，未合入旧 main，整体非插件目标仍 active。

2026-10-05 准备 [084 有界音频源与流式播放](decisions/084-streaming-audio.md)：长 WAV／Vorbis 从 Resource 范围读取，经 Worker decoder 和 AudioWorklet 有界分页输出；加入部分滤镜 hop 的缺页恢复、取消、预算与真实 Session／浏览器验收。协议 **29**，TJS ABI **5**、字体 ABI **2**。本批尚未执行，不记为通过；全量验证仍整批交 GitHub-hosted Actions，下次取回结果。整体目标是完成插件以外的 KRKR2 Web 模拟器，仍有后续任务。

084 固定快照已回收 082／083 共 **28/28 原 ZIP** 并核对 hash／大小。082 终态 **failure**：Node 2829 pass／1 fail（光标缩放一个蓝通道量化差异）、常规浏览器 13 个光标失败、WebKit compatibility 20 pass／12 unreported。083 run 快照仍 in_progress，但 jobs 均终态，build TS2339 使 Node／浏览器／KAG 等 skipped；本批修订类型收窄，手柄新增定义仍未验证。两 Windows 95 份严格比较各 270/332 匹配、62 差异，未比较部分继续保留。旧快照、崩溃和未报告证据不改写，详见 084 决策及运行目录的固定摘要。

最新待核验批次：[Full test suite 37263528041](https://github.com/fenghengzhi/krkr2-web/actions/runs/37263528041)，精确提交 `03f87925ddc707976b2ff84f3aa685183ce1db34`。083 的真实手柄链路、按键查询、原 KAG 验收、光标修订及 95 份 Windows 参考已整批推送。首次唯一查询只确认创建与提交身份，当时 **in_progress／conclusion=null**，未检查实时作业。下一轮补取 082 终态及后续产物，再回收本批固定快照；原失败、未报告与未比较范围不改写。本地未执行验证，未合入旧 main，整体非插件目标保持 active。

2026-10-05 准备 [083 Gamepad 与按键查询](decisions/083-gamepad-key-state.md)：接入真实 navigator 设备采样、原版逐键 neutral／分组重复、Window 队列和物理状态；补齐 `System.getKeyState` 第二参数与按下记录消费，首次 joypad 配置和动态重复参数使用 TJS 转换。协议升 **28**，TJS ABI **5**、字体 ABI **2** 不变。新增纯状态机 25、采样驱动 4、协调器 4、真实 TJS 查询 12、参数 6 个定义，以及每浏览器 4 个手柄定义；原 KAG cursor 的 6 个 case 扩展 Pad 阶段。全部待 GitHub-hosted 执行，非硬件实测，整体非插件目标仍 active。

083 已回收 [081／37240240034](https://github.com/fenghengzhi/krkr2-web/actions/runs/37240240034) **failure**：23/23 原 ZIP 核对通过；Node 报告 2770 pass／2 进程失败，SIGTRAP／SIGABRT 后未报告部分保留；光标 format／load／storage／Session 分别 28／12／16／20 全部报告通过。常规浏览器 14 失败，其中 13 项光标及 1 项 WebKit 启动超时。对 [082／37242235256](https://github.com/fenghengzhi/krkr2-web/actions/runs/37242235256) 只取一次快照，仍 in_progress，9/9 ZIP 核对通过，Node 和常规浏览器等 14 项作业当时仍运行。两 Windows 87 份观察中 strict 各 258/308 匹配、50 draw 差异、0 接受差异，11 份 ANI 时间元数据匹配；raw 173/173 仍是 partial，未比较范围继续保留。原始证据与下一步修订边界见 083 决策及运行目录的 `083-final-summary.md`／`083-snapshot-summary.md`。

最新待核验批次：[Full test suite 37242235256](https://github.com/fenghengzhi/krkr2-web/actions/runs/37242235256)，精确提交 `0679f6725efe9b69d6747ddd8d0026d13b89384a`。082 的选择后解码、热点、单帧 ANI、解码队列和 87 份 Windows 参考已整批推送。首次唯一查询只确认创建与提交身份，当时 **in_progress／conclusion=null**，没有查询实时作业结果。下一批补取 081 完整终态与全部后续产物，再回收本批固定快照；原失败与未比较范围继续保留。未本地执行验证，未合入旧 main，完整非插件目标保持 active。

2026-10-05 准备 [082 光标选择顺序与解码预算](decisions/082-cursor-selection-decode-budget.md)：Session 改为先选目录项再解码，修订矩形选图和 signed SHORT／DWORD 热点，页面以有符号坐标放置；存储改为并发读取、单个活动解码，并补齐 Stop 早结算、共享调用者和失败 flight 重入清理。补上 ANI 每步 rate／steps／总时长的原生严格比较，并校准一帧一步 ANI 的静态加载元数据。光标加载／存储／真实 Session 分别新增 12／7／6 个定义，总计 24／23／26 个，browser host 从 3 增为 4 个／浏览器，全部待托管执行。Windows 参考扩为 87 份，另加 128 组原生 color-plane 缩放诊断；完整平滑量化及 mask 行差仍未闭合，严格加载比较继续保留失败。协议 27、TJS ABI 5、字体 ABI 2 不变，整体非插件目标仍 active。后续明确功能缺口包括长音频流式播放、真实手柄输入和视频多音轨，见本批决策末尾。

本批已补齐 [080／37238793190](https://github.com/fenghengzhi/krkr2-web/actions/runs/37238793190) 的 **completed／failure**：5/5 ZIP 大小及 SHA-256 匹配，allocator **120/120**；原 build 13 条 DOM 错误、最终 gate failure 和 Node／浏览器等 skipped 保留。对 [081／37240240034](https://github.com/fenghengzhi/krkr2-web/actions/runs/37240240034) 只取一次快照，仍 **in_progress／conclusion=null**：5/5 已发布 ZIP 核对通过，build success、trusted **7/7**，两 Windows failure，其余 18 个 job 当时仍运行且尚无用例报告。两系统各 81/81 份原生观察；每系统 raw 为 173 比较／170 匹配／3 mismatch／2 接受差异，load 为 284／236／48／2，另各有 1,729／1,618 个未比较 draw。原始失败、快照及后续待回收边界分别保存在两个运行目录的 `082-final-summary.md`／`082-snapshot-summary.md`，没有实时轮询或本地执行验证。

最新待核验批次：[Full test suite 37240240034](https://github.com/fenghengzhi/krkr2-web/actions/runs/37240240034)，精确提交 `669fe105cbe4eed1523ca899a07e1f0cbbc10b20`。081 加载策略、逐帧选择／缩放、Worker 类型图修复和 81 份 Windows 严格参考已整批推送。首次唯一查询只确认创建与提交身份，当时 **in_progress／conclusion=null**，没有检查实时作业结果。下一轮补取 080 尚缺终态与 JSPI 产物，再回收本批完整证据；已知候选边界和历史失败保持原记录，整体非插件目标仍 active，未合入旧 main，未本地执行验证。

2026-10-05 准备 [081 光标文件加载、选图与缩放](decisions/081-cursor-native-loading.md)：Session 将完整 CUR/ANI 原格式解码交给固定 32×32／32 位／96 DPI 加载策略，逐帧选图、缩放热点与像素后才缓存／发布；多图目录不再由页面直接报告未支持。协议升 **27**，TJS ABI **5**、字体 ABI **2** 不变。新 12 个加载定义、真实 Session 共 20 个定义、浏览器加载呈现与实际非整数 CSS 背景对照随完整批次执行。32 位平滑缩放仍是逐字节待校准候选，目录一般排序、先选再解码、高位热点和零 rate 墙钟等缺口继续保留；新增独立加载比较及 81 份 Windows 参考，不能缩小必比范围来取得通过。

本轮对 [080／37238793190](https://github.com/fenghengzhi/krkr2-web/actions/runs/37238793190) 只取一次固定快照：**in_progress／conclusion=null**，4 份已发布原 ZIP 全部核对 SHA-256 与大小。两套 Windows 各 **57 份完整观察、170/170 限定比较匹配**；另各 1,372 个未比较 draw 与 7 个接受差异不能算全面通过。Build 出现 13 条 cursor.ts DOM 类型缺失，静态定位为漏排 Worker include；本批补 `tsconfig.worker.json` 的 DOM 文件 exclude，不放开 Worker lib。Node／浏览器／兼容等全部 skipped，080 应用与新增回归没有执行结果。Asyncify allocator **60/60**；JSPI 当时仍运行，终态与后续产物下轮补取。原快照及产物在 `out/verification/github-actions/37238793190/081-snapshot-summary.md`，未轮询。

最新待核验批次：[Full test suite 37238793190](https://github.com/fenghengzhi/krkr2-web/actions/runs/37238793190)，精确提交 `baa6de2667fe2fb926d4656e8cecf983377e436f`。080 自定义光标接入、原生证据修正、57 份 Windows 参考矩阵及剩余 Node 夹具修订已整批推送；首次唯一查询只确认创建与提交身份，当时 **in_progress／conclusion=null**，没有查询实时作业结果。下一轮取回本批完整证据，继续选图／加载缩放、零 rate 播放和其他非插件兼容缺口；078／079 的完整历史失败已归档。整体目标保持 active，未合入旧 main，未本地执行验证。

2026-10-05 准备 [080 自定义光标资源与浏览器呈现](decisions/080-cursor-storage-presentation.md)：接入严格 String 资源路径、Session 解析路径缓存／稳定 ID／预算／Stop 清理，以及真实 canvas/video 背景上的 AND/XOR、完整非零 rate ANI 和物理／虚拟位置呈现。协议升至 **26**，TJS ABI **5**、字体 ABI **2** 不变。新增 16 个缓存、16 个真实 Session、每浏览器 6 个呈现定义；根据回收原生结果再新增 5 个格式定义（共 28），参考矩阵从 47 扩至 57。所有本批定义待托管执行，当前不是通过记录，整体非插件目标仍 active。

本批保留明确缺口：Windows 加载时的多图选择、源图缩放及 DPI，零 rate ANI 的墙钟策略，非整数 CSS pixelated 过滤，以及原生拒绝但通用解码器接受的格式加载政策。079 实测单图 13×9／256×256 都被 Windows 加载为 32×32；当前浏览器按源尺寸呈现因此不是原生尺寸兼容的完成状态。新增 alpha 全 256 阶／奇数背景和选图缩放样本用于继续补齐，不用窄范围通过代替这些要求。

已完整回收 [079／37236286963](https://github.com/fenghengzhi/krkr2-web/actions/runs/37236286963) **failure**：23/23 原 ZIP 大小与 SHA-256 匹配；Node **2744 通过、6 失败、2 超时取消／2752**，有 reporter finish／最终 plan；CUR 格式 **23/23**。Firefox **658/658**（cursor/hint **8/8**），常规三浏览器 **1972 通过、2 失败／1974**，剩余两项 WebKit 为 Target crashed 和视频 first-frame ready 超时。Windows 两系统各 **135 比较、117 匹配、18 像素差异**，另 3 项原生接受／候选拒绝；1,017 个未比较 draw／系统及 7 项相反接受差异另记。080 根据原始像素修正 16-bit 展开、alpha 预乘量化、图外热点及 ANI 边界；目的项全部舍入规则仍由新矩阵确认。终态与原失败在 `out/verification/github-actions/37236286963/080-final-summary.md`，旧快照原样保留。

也已完整回收 [078／37234602267](https://github.com/fenghengzhi/krkr2-web/actions/runs/37234602267) **failure**：20/20 ZIP 核对通过，Node **2720 通过、7 失败、2 超时取消／2729**，终于具备完整终态。selector native **26/26**、abort-entry **10/10**、integration **38/38**、browser **48/48**，原 bounded source/bytecode 均到 dispose 返回；字符串自追加 **2/2** 且原生 ASan/UBSan 日志 PASS，identity allocator **120/120**。这些成功不改写旧失败。080 修订 identity 非法操作名、invalidate 后 Scripts 全局查找和提前结束诊断；079 几何剩余的浮点差异用小于 `1e-10` 的尺寸误差界验证，整数原点和脚本光标仍精确。原证据在 `out/verification/github-actions/37234602267/080-final-summary.md`。

最新待核验批次：[Full test suite 37236286963](https://github.com/fenghengzhi/krkr2-web/actions/runs/37236286963)，精确提交 `ae42bf93fddc6c0bada0483bb3556a4629a1a855`。079 格式候选、Windows 原生对照、Firefox display 隔离和几何夹具修订已整批推送；首次唯一查询确认创建与提交身份，当时 **pending／conclusion=null**，没有检查实时作业或当作已执行。下一批先补取 078 的完整终态／后续产物，再取回本批全部证据；失败、取消及未比较范围继续保留。协议 25、TJS ABI 5、字体 ABI 2 不变，完整非插件目标仍 active，未合入旧 main。

2026-10-05 准备 [079 CUR／ANI 格式与参考证据](decisions/079-cursor-format-reference.md)：新增有界多图 CUR 和完整逐步 ANI 资产解码、热点、RGBA／AND-XOR 两种操作及整数比例动画采样；新增 23 个格式验收定义，以及 Windows 2022／2025 上 47 份独立二进制夹具的 User32 加载／离屏像素对照。所有定义尚未运行，字符串 cursor 的 Session 资源缓存和浏览器实际呈现仍未接入，自定义光标及整体非插件目标均未完成。并修正 077 的公开 transition／绘制坐标夹具；Firefox 改为每个 headed display 一个 worker、常规测试分两台 host，并新增被动输入时间线，不放宽断言或时限。

本轮已完整回收 [077／37233070087](https://github.com/fenghengzhi/krkr2-web/actions/runs/37233070087)：终态 **failure**，Node **cancelled**，18 份原 ZIP 的 SHA-256 与大小全部一致。Node execution 已报告 **2645 通过、8 失败／2653**，缺 reporter finish；TAP 仅 **1047 通过、2 失败**、无最终 plan，二者不能相加。新增明确失败为 source／bytecode 几何夹具调用不存在的脚本 exchange，以及一个旧客户区坐标；其余五项是 078 已修订的 selector／Vocoder／存储夹具，不能追认旧结果通过。selector 仍在 execute call 115 越界后进入 dispose 117 而未返回。常规浏览器 **1958 通过、4 失败／1962**，四项均在 Firefox cursor／hint；compatibility **96/96**、library **57/57**、PWA **59/59**、trusted **7/7**。完整索引和原 trace 在 `out/verification/github-actions/37233070087/final-summary.md`；额外保留的 079／080 快照没有覆盖此前证据，080 仅为归档避重前缀。

对 [078／37234602267](https://github.com/fenghengzhi/krkr2-web/actions/runs/37234602267) 本轮只回收一次快照及当时产物：仍 **in_progress／conclusion=null**，build 未结束；两个 identity allocator 作业分别 **60/60**，合计 **120/120** 已报告通过，2 份原 ZIP 的 SHA-256 与大小全部一致。这是独立分配诊断的结果，不覆盖 Node、浏览器、兼容性和最终 gate；不继续轮询。下一批仍须补取该运行完整终态和全部后续产物。

最新待核验批次：[Full test suite 37234602267](https://github.com/fenghengzhi/krkr2-web/actions/runs/37234602267)，精确提交 `05bb6552fa0d5f05a242596092ecb9efc670ad8c`。078 的对象身份、输入 capture、自追加字符串及诊断工作流已整批推送；唯一首次查询只确认运行创建和提交身份，当时 **in_progress／conclusion=null**，未查询实时作业结果。下一批补取 077 的完整终态与全部原 ZIP，再取回本批执行证据；失败、取消与未报告保持独立。整体目标仍是完成插件以外的 KRKR2 Web 模拟器，尚未完成，也未合入旧 main。

2026-10-05 准备 [078 原生对象身份](decisions/078-object-identity.md)：补齐首次 down 回调 self-invalidate 后、对象尚未真正析构时的 capture 取得路径；独立 native identity 不拥有对象、不延长回调引用，也不改变资源 WeakObject 在 invalidate 时失效的合同。输入泵在 VM 实际赋值成功后确认 capture，并在完成、异常、Window 退休和 Stop 时撤销临时 identity。会话协议仍为 **25**、TJS ABI **5**、字体 ABI **2**；新增强制能力 `objectIdentity:1`。另修复真实文件选择器边界用例暴露的字符串自追加别名错误。源码、字节码、三浏览器及独立分配失败诊断定义已接入完整托管批次，尚未执行，不是通过记录。整体非插件目标仍 active，CUR／ANI、剩余图形／系统及音视频兼容继续在范围内。

对 [077／37233070087](https://github.com/fenghengzhi/krkr2-web/actions/runs/37233070087) 本轮只取一次快照：仍为 **in_progress／conclusion=null**，Node 未结束，Firefox 常规作业已 **failure**；其余已结束作业为 success，但本次没有下载报告或换算用例数量。清单有 17 份产物且尚无 node-results，原快照保存在 `out/verification/github-actions/37233070087/`。完整终态、原 ZIP 和 Firefox 具体失败留待下一批取回，不继续轮询；此状态不能算整批通过。

本轮补取 [076／37231345437](https://github.com/fenghengzhi/krkr2-web/actions/runs/37231345437) 终态 **cancelled**，汇总 All tests **failure**；18 份原 ZIP 已全部核对 digest，此前部分证据保留。新 execution-order 记录确认 Node 独立用例 **2606 通过、7 失败／2613**，但没有 reporter finish，不能当作完整终态库存；TAP 仅送达 **1011 通过、2 失败**，两种口径不能相加。selector 的 bounded source 用例先在 `vm.execute` 报 WASM memory access out of bounds，随后 dispose 无终态；静态源码确认 `value += value` 的重叠 NUL 拷贝和扩容后旧指针风险，本批按显式长度拷贝并在搬移后恢复内部偏移，分配失败保留原字符串。原 selector 测试不绕开该算法。另修正已证实的 save 字符串布尔转换、TJS real 零格式和大小写歧义存储夹具；原失败继续保留。

076 常规浏览器 **1940 通过、10 失败／1950**；compatibility **96/96**、library **57/57**、PWA **59/59**、trusted **7/7**。Firefox 的七项 cursor／hint 失败尚未闭合，WebKit 的媒体位置、多窗口启动和 trace 启动失败也分别保留。Node 的 layer-neutral-color 原生 SIGTRAP 回溯涉及 V8 的 Wasm code allocation 回收，不能据此归因于 selector 的线性内存越界。原始归档与终态索引保存在 `out/verification/github-actions/37231345437/`；本批新增的测试及修订仍需新的 GitHub-hosted 结果。

最新待核验批次：[Full test suite 37233070087](https://github.com/fenghengzhi/krkr2-web/actions/runs/37233070087)，精确提交 `567da391e9172c38c1683b9b897899b2fd42f78d`。077 的事件顺序、共享绘制几何、捕获引用与主 manager 选择已整批推送；首次查询仅确认创建和提交身份，当时 **in_progress／conclusion=null**，未取实时作业结果。下批补取 076 尚未报告的 Node／常规浏览器和本批执行证据。完整非插件目标保持 active；原版 self-invalidate 后首次 capture 的寿命身份、CUR／ANI 等仍是后续要求。

2026-10-05 准备 [077 鼠标事件与绘制几何](decisions/077-mouse-manager-geometry.md)：按固定原版分开 Window 回调、PaintBox 整数快照、DrawDevice 投影和 manager 事件；修正 down 额外 move、up 尾部坐标、capture 释放时点及失效目标路由。画面、cursor、attention 和 touch 统一使用取整后的显示矩形，鼠标按原版整数转换，touch 保留实数。主图层交换后按稳定 manager 注册顺序选择显示对象。协议候选升 **25**；新增和调整的验收定义尚未执行，完整非插件目标仍 active。

本批补取 [075／37229833481](https://github.com/fenghengzhi/krkr2-web/actions/runs/37229833481) 终态 **failure**，18 份 ZIP 全部核对 digest。Node 已报告 **983 通过、4 失败／987**，无最终 plan：两个 Help 缺分号旧失败、两个 cursor 夹具图像偏移越界；后者未到光标断言，本批先扩图像，再按固定原版几何更新独立手算期望。selector-native 确认到作业取消仍未退出；event-lifetime 没有 exit 是 **SIGABRT 原生崩溃**，回溯为堆一致性检查失败，不能归为同一挂起。两份 integration 的 code 1 仍缺具体用例。常规浏览器 **1925 通过、1 失败／1926**；cursor 24/24、Help 24/24、Vocoder 21/21 已通过。唯一 Pad 失败与 WebKit JSPI Worker SIGILL 时间吻合，尚未确定根因。旧 Firefox Help compatibility 截图失败也保留。原始归档、backtrace、crash 和最终摘要在 `out/verification/github-actions/37229833481/`，没有覆盖此前 partial 证据。

对 [076／37231345437](https://github.com/fenghengzhi/krkr2-web/actions/runs/37231345437) 本批只回收一次，当时仍 **in_progress**。13 份已发布 ZIP 全部核对 digest；compatibility **96/96**、library 57/57、PWA 59/59、trusted 7/7，六组 direct runtime 的 failures 为空。Node 与全部常规浏览器尚无报告，因此本次无法取得新 execution-events／selector journal，仍不能确定 selector 内部卡点或补造未报告失败。下批继续补取，不实时轮询。

最新待核验批次：[Full test suite 37231345437](https://github.com/fenghengzhi/krkr2-web/actions/runs/37231345437)，精确提交 `3443f9fc6beaf1f1c79c60d7421587c482486d01`。076、帮助夹具分号和 Node 诊断采集已整批推送；首次查询只确认运行创建及提交绑定，当时 **in_progress／conclusion=null**。不实时监控，不记为通过。下一批先补取 075 剩余 Node／WebKit／终态，再取回本批结果；全部测试及可执行验证仅在 GitHub-hosted runners 运行。整体非插件目标仍 active，未合入旧 main。

2026-10-05 准备 [076 stock cursor／hint 通知语义](decisions/076-layer-cursor-hint.md)：候选补齐数值光标继承、提示继承开关、原版通知时点、共享重入保护、异常恢复及缩放后的旧主坐标重查。新增真实 VM 源码／字节码和浏览器验收定义，尚未执行。自定义 CUR／ANI、完整鼠标入口顺序等仍在范围内，整体非插件目标保持 active；协议 24、TJS ABI 5、字体 ABI 2 不变。

准备本批时已补取 [074／37227951808](https://github.com/fenghengzhi/krkr2-web/actions/runs/37227951808) 终态 **failure**，18 份原 artifact ZIP 均核对 digest 并保留。Node 超过 20 分钟被取消，已送达 **967 通过、2 失败**，没有最终 plan；进程记录确认 `storage-selector-native.test.ts` 是唯一未退出文件，具体用例仍未知。另有 `integration/phase-vocoder.test.ts` 与 `integration/storage-selector.test.ts` 以 code 1 退出，但具体用例被前序文件的 TAP 缓冲阻挡，不能补造失败数量。常规浏览器 **1894 通过、8 失败／1902**；兼容 **89 通过、1 失败／90**。最终摘要、原错误、部分快照与全部归档分别保留在 `out/verification/github-actions/37227951808/`。

074 的两个已报告 Node 帮助失败已确定为 statement 模式调用缺少分号，本批保持丢弃结果语义并补分号。六个浏览器帮助夹具失败和两个 WebKit Vocoder 时间失败继续保留，075 修订的结果单独回收。selector 的根因尚未证明；本批增加仅在 Actions 使用的被动用例／VM／host 调用阶段 JSONL，不改变原 60 秒用例预算或 20 分钟作业上限。

本批对 [075／37229833481](https://github.com/fenghengzhi/krkr2-web/actions/runs/37229833481) 仅回收一次：当时仍 **in_progress**，Node 和两份 WebKit 常规分片待结束，未再轮询。已有 15 份 ZIP 全部核对 digest；Chromium／Firefox 常规各 **642/642** 通过，兼容 **95 通过、1 失败／96**，新增原 KAG 键盘光标六项全部通过。失败仍是 Firefox Help 首次打开截图超时，本次为 JSPI；完整阶段未完成，保留失败。Node、WebKit 常规和整批终态下一批补取，不能用当前结果宣称整批通过。本批另接入 Node 第三个 execution-order reporter，以保存被前序挂起文件阻挡的实际完成事件及错误；spec/TAP、并发和超时保持。

最新待核验批次：[Full test suite 37229833481](https://github.com/fenghengzhi/krkr2-web/actions/runs/37229833481)，精确提交 `d4bfabb593a598d8999da74dfe5467f512910555`。075、音频观测顺序及帮助控制台夹具修正已推送；首次查询仅确认创建和提交身份，当时 **in_progress／conclusion=null**，未检查实时作业。后续准备批次时先补取 074 的未决终态/缺失产物，再取回本批完整结果；失败、取消和未报告继续独立保留。整体非插件目标仍 active，未合入旧 main。

2026-10-05 下一批实施 [075 Layer 光标写入](decisions/075-layer-script-cursor.md)：原 KAG 键盘链接导航确实写 `cursorX/cursorY`，候选补齐每层暂存 X、Y 提交、setCursorPos、可见虚拟光标、既有鼠标事件路径与真实输入接管；协议候选升 24，新增原 KAG 键盘探针，兼容库存预期 96 项。尚未执行该候选。

准备 075 时仅查询一次 [37227951808](https://github.com/fenghengzhi/krkr2-web/actions/runs/37227951808)：当时仍 **in_progress／conclusion=null**，Node 和两份 WebKit 常规分片尚在运行，不再连续轮询。该快照已发布的 15 份 ZIP 已全部取回、核对 GitHub digest 并归档；它们不是整个运行的完整归档。已完成 Chromium／Firefox 常规报告各 **632 通过、2 失败**，四项都在帮助测试的多行表达式填入单行输入框后、提交前失败；本批仅把同一表达式整理成单行，保留原断言。兼容 Chromium／WebKit 各 **30/30**，Firefox **29/30**，后者原 KAG Help Asyncify 在第一阶段截图超时，仍独立保留。此记录不代表整批通过，余下终态及产物需后续取回。

旧 `36455312915` 的全部 14 份原始 ZIP 和 `37162952459` 的 build-logs ZIP 已补回，均与 GitHub artifact digest 一致；完整产物分别保留在各 run 目录的 `recovered-artifacts/`，原 Markdown 摘要与失败/未报告状态保持。旧 Node 超时的静态检查尚未证明卡点；加强 selector 的已有双错断言，不宣称修复产品缺陷。WebKit Vocoder 旧 trace 显示大 PCM 回传延迟污染终点观察，候选将终点 inspect 移至 PCM 序列化前，保留 0.75 秒输入、1.5 秒上限和全部比例断言，见 [068 追加记录](decisions/068-phase-vocoder.md)。

最新待核验批次：[Full test suite 37227951808](https://github.com/fenghengzhi/krkr2-web/actions/runs/37227951808)，精确提交 `a0ec1b9d7abc11a9abf6b82a31889b5aa1ce5edc`。2026-10-05 已推送 074、上一批夹具修正及整批兼容工作流接线，首次查询仅确认 push 创建运行，当时 **in_progress／conclusion=null**；没有查询实时作业或宣称通过。下一批前取回终态、全部原始 artifacts、Node 进程记录、两份 WebKit 分片及三浏览器兼容报告；兼容库存 **90 项**仅表示预期范围。默认 SSH 22 连接被关闭后，通过校验既有 GitHub 主机密钥的 SSH 443 完成推送。

2026-10-05：整体目标仍是完成插件以外的 KRKR2 Web 模拟器。当前候选已接通 [074 Web 帮助文档链路](decisions/074-web-help-plan.md)：native 包装、VFS 实际文本、Worker 确认、非模态面板和 Stop 清理；协议 **23**、`nativeHelp:1`。还没有该候选的执行结果，完整目标没有完成。下一批完整 Tests 将同时运行原 KAG／旧 ABI 兼容矩阵并复用同次构建，结果下次取回，不实时监控。

已取回 [37163692990 @ ce6ea52](https://github.com/fenghengzhi/krkr2-web/actions/runs/37163692990) 的终态 **cancelled**，All tests **failure**。Node 仅送达 **936 通过、2 失败**，随后 20 分钟超时，剩余范围未报告；常规浏览器 **1852 通过、26 失败**，library 57、PWA 59、可信生命周期 7 均通过，直接运行时 6 个结果组无失败。15 份原 artifact ZIP 全部保留并与 GitHub digest 一致，详细摘要和原 trace 在 `out/verification/github-actions/37163692990/root-summary.md`。本批静态修正 Array 二进制读取器、已有双大小写文件夹具、全屏接管预期；Node 取消卡点、WebKit Vocoder 时间边界和 Clipboard 启动存储异常仍未闭合。增加被动 Node 进程/文件开始与退出记录，不增加超时或放宽断言。

后续仍需取回并修复整批失败、补齐当前未报告与原 KAG 覆盖、收回更早历史归档缺口，以及继续其余系统／图形 API、音视频行为差异与流式资源支持。下面保留此前记录；其中“待核验”或“下一实施项”是当时状态，以本段更新为准。

当前待核验批次：[37163692990](https://github.com/fenghengzhi/krkr2-web/actions/runs/37163692990)，精确提交 `ce6ea52ae6ad9300b7651e756126d4bcc72d4e2c`。073 及上一轮类型修正已整批推送，首次确认时为 in_progress／conclusion=null，不实时监控，不记为通过。下一实施项为 [074 Web 帮助链路](decisions/074-web-help-plan.md)；该文档只是计划，没有实现或验证声明。插件以外的整体目标仍未完成。

2026-10-04 下一批接续 [073](decisions/073-storage-write-targets.md)：显式 UPDATE 必须命中已有目标，预检返回实际名称并由 native writer 绑定；普通 WRITE 不搜索 autoPath，保留直接目标大小写；尾部合并不再重新搜索。`nativeTextStreams` 候选能力升至 **2**，ABI 5／协议 22 保持。新增源码／字节码、浏览器持久重载、旧能力拒绝定义均未执行，不能称为已验证。Web 帮助链路已确认 `getLocalName`／`shellExecute` 两个入口仍缺失；原 KAG 默认隐藏 Help 菜单，既有兼容测试不能证明它们已实现。

上一批 [37162952459](https://github.com/fenghengzhi/krkr2-web/actions/runs/37162952459) 已取回终态 **failure**：精确提交 `f976640b1b031ac8fb6fb1bd75f555178753faa7` 的类型／构建作业失败，汇总作业失败，Node、浏览器、可信生命周期、直接运行时作业均 skipped，实际产品测试未执行。官方注释为 `tests/probes/storage-selector-kag.ts` 两处 provenance 隐式 any[] 诊断，本批已补类型。run／jobs／artifacts 列表及注释已存本机 `out/verification/github-actions/37162952459/`；build-logs ZIP 仍可见但未登录 API 下载返回 401，原始日志未取回。未生成成功 test-build，不启动或宣称同构建兼容通过。下面的 in_progress 是当时首次查询记录，已由本段终态更新，历史字节保留。

当前待核验批次：[Full test suite 37162952459](https://github.com/fenghengzhi/krkr2-web/actions/runs/37162952459)，精确提交 `f976640b1b031ac8fb6fb1bd75f555178753faa7`，由候选分支 push 触发。2026-10-04 仅查询一次以确认运行创建及提交绑定，当时为 in_progress、conclusion=null；未取回终态，不是通过记录。下一批验证前取回该轮全部结果和两份独立 WebKit 分片产物；确认其 build 成功后，兼容工作流必须使用这个 build-run，并在该提交或已证明同应用源码的 ref 上启动。历史 `36455312915` 归档缺口继续保留。

2026-10-04 迁移后在 `codex/migrated-window-attention` 接续原候选，保留迁移的所有未提交修订；没有从旧 main 重新开发。已静态复查客户端 Stop/cancel watchdog 的先结算、后清理顺序，并新增 [072](decisions/072-runtime-write-settlement.md) 的脚本异常／尾部写入双错保留及八项真实 VM 定义。它们尚未验证，静态预计 Node 库存在下列 2,512 项基础上增加八项。按用户要求整批触发 GitHub-hosted Actions，不实时监控；下一次准备验证时取回上一批结果，未取回结果的运行始终记为待核验。兼容检查仍须绑定成功的精确 build-run，不能在构建结果未知时宣称完成。

本机仅恢复了 `36455312915` 的两份 Markdown 摘要；完整 ZIP、JSON 首错索引及 storage12 原始 trace 尚未迁入，历史归档收尾保持未完成。交接提到的 `next-after071-audit.md` 未包含在小迁移包中，不能声称已阅读。UPDATE 实际路径绑定、Web 帮助链路和其他媒体／图形兼容仍是后续工作。

2026-09-29 集成候选已合并 058–071 的非插件改动：System 对话框、视频混合图层、Clipboard、province、窗口输入与焦点、图像颜色键、系统颜色、Pad、公开 Storages 路径、内置 PhaseVocoder、显示几何、虚拟文件选择器及文本流写入模式。当前会话协议 **22**、TJS ABI **5**、字体 ABI **2**，保留 `nativeReleaseState:1`、`nativeClipboard:1`，并要求 `nativeSystem:2`、`nativePad:1`、`nativeStorages:2`、`nativePhaseVocoder:1`、`nativeTextStreams:1`。Pad 的 24 个属性由真实 native class 实现，保存使用共享宿主模态作用域；公开路径统一为 `game://./`，保存层继续使用原相对键。具体范围见 [063](decisions/063-window-attention.md)、[065](decisions/065-system-colors.md)、[066](decisions/066-pad-editor.md)、[067](decisions/067-storage-public-paths.md)、[068](decisions/068-phase-vocoder.md)、[069](decisions/069-system-display.md)、[070](decisions/070-storage-selector.md)、[071](decisions/071-text-writer-modes.md)。本段是候选实现状态，尚未作为已验证版本合入 main。

本批包含 CSS 半透明系统颜色的合成修复及输入路由夹具校正，并已合入 main 的历史验证文档。前次构建 [36442487130](https://github.com/fenghengzhi/krkr2-web/actions/runs/36442487130) 因负向测试的 TypeScript 类型断言失败，普通用例未运行；修订后的 [36443186745](https://github.com/fenghengzhi/krkr2-web/actions/runs/36443186745) 被取消，Node 实际 2,172 通过、2 失败，浏览器已报告 97 通过、260 失败、1,260 无终态报告，直接运行时 6 组通过。同次构建的 [36443590538](https://github.com/fenghengzhi/krkr2-web/actions/runs/36443590538) 兼容检查失败，24 失败、54 未运行。浏览器共享初始化错误为 Highlight 颜色包含透明度；修订及新功能需要新的完整托管结果，不能追认上述失败为通过。

下一次完整回归的静态库存预计为 2,512 项 Node、1,983 项浏览器和 6 组直接运行时，最终数量和结论以实际 Actions 报告为准。所有测试、构建、类型检查及浏览器探针只在 GitHub-hosted runners 执行；按功能批次运行，原 KAG／旧 ABI 兼容检查复用相同构建。插件仍不在本阶段范围内，PhaseVocoder 的原版数值与边界兼容、流式媒体、旧编码及其他系统／图形接口继续进行，完整非插件目标尚未完成。

此前已结束的 [36448613310](https://github.com/fenghengzhi/krkr2-web/actions/runs/36448613310) 对应 `eca4086`，实际 **Node 2,304 通过／2,308，浏览器 1,796 通过／1,833，直接运行时 6／6**；Node 4 项失败，浏览器 33 项失败、4 项超时，无遗漏、跳过或重试。36 个 Pad 浏览器失败已按原始 trace 分开诊断；另一个 WebKit image-writing 失败同时保留纯背景原截图与浏览器二次读取全零两份证据，原因仍未证明。同次构建 [36448778629](https://github.com/fenghengzhi/krkr2-web/actions/runs/36448778629) 实际 30 项旧 ABI 通过、9 项 KAG 失败、39 项未运行，9 项首错均为缺失 System.desktopLeft。后续 Node 观测边界、Pad 焦点／停止及 System 显示属性修订不改变这两次失败的身份。

068 的 DSP 使用共享 TypeScript FFT／流式处理链并接入生产 AudioWorklet，实际波形、标签和寿命验收仍待新批次。对固定源码的标签重复偏移行为采用已明示的 Web 归一化策略，不宣称全部原版数值或事件时序等价。069 的六个整数只读显示属性来自本 Player 的真实 stage／全屏 viewport；它没有请求 OS 窗口管理权限。上述新增功能与本轮修复将统一验证。

合并 068／069 后的 [36454241579](https://github.com/fenghengzhi/krkr2-web/actions/runs/36454241579) 对应 `20c0dec`，原生编译及缓存成功，但新增 PhaseVocoder 测试有 17 条 TypeScript 诊断：16 条事件联合类型访问未缩窄、1 条空数组断言将随后要修改的数组缩窄成 never[]。实际普通测试 **0 项**，未生成 test-build，未启动同构建兼容工作流；该失败及原始日志独立保留。后续测试类型修订不改变原断言，也不把构建成功阶段视为测试通过。

070 将 `Storages.selectFile` 接入真实 native 方法、当前游戏虚拟目录、已有共享模态栈和 DOM 文件选择器，覆盖原版 getter／回写顺序、只读归档成员、存档覆盖确认、暂停和 Stop。针对模态 continuation 进入前失败，增加精确请求清理与严格限定的 runtime 撤销入口，保留其他 scope 和原错误。新增 78 项 Node、48 项浏览器定义及 6 项原始 KAG 自选持久存读档，下一次兼容库存为 84；这些新增定义尚未执行。通用 runtime 的未捕获 ScriptError 与尾部写失败双错误覆盖仍属已记录的后续工作，不能算作本切片已修。

[同构建兼容 36455447465](https://github.com/fenghengzhi/krkr2-web/actions/runs/36455447465) 复用完整测试 `36455312915` 的 `56769cf` 产物，实际 **78/78 通过**（48 项原始 KAG、30 项旧 ABI，三个浏览器各 26），构建与所有来源哈希一致，无未运行或遗漏。它不验证后续音频、显示夹具、指针清理修订及 070／071，也不替代已结束但失败的完整回归。此次完整回归的 Node 实际 2,322/2,396、直接运行时 0/6，主要阻塞已定位为 Wave 实例构造方法遮蔽全局滤镜 helper；修订明确使用全局类。其余独立失败、实际结果和修复范围分别保留在 052、068、069 文档中。

071 在创建真实文本写入器时校验模式，支持原版 `c2` 压缩和 `z` 覆盖、保留显式 `o0` 的原文件尾部，统一首次 `o`、八进制及 NUL 终止规则；binary 与 text 由 native 入口区分。保留 Web UTF-8／append 扩展，尚未实现原版 UPDATE 必须命中已有实际路径的完整绑定。新增 38 项 Node、42 项浏览器定义；其实现和新增能力检查尚待整批 Actions 验证。

完整回归 [36455312915](https://github.com/fenghengzhi/krkr2-web/actions/runs/36455312915) 的 WebKit 常规作业触及 **45 分钟 job 上限**，官方 annotation 已保留。日志声明 586 项，实际连续报告 453 通过、25 未通过，另 108 项没有终态报告；没有生成该作业的 results.json，不能推断这些用例未运行或通过。合并其他完整 JSON 报告，该轮浏览器范围为 **1,691 通过、82 未通过、108 无终态报告／1,881**；WebKit 的 25 个日志失败没有最终 JSON 类型分类，不能补记成断言失败或 case 超时。其 Pad Clipboard 四项和图像写入两项已报告通过，但通过用例的相应正文附件没有落盘，不能声称 WebKit 的细节证据完整。Pad／input 的两个启动失败均定位到 CSS 系统色 1×1 Canvas 读回异常，发生在 Session Worker 建立之前；Canvas 底层失败原因尚未证明。后续恢复处理、停止清理及套件分片将作为下一批候选验证。启动恢复和客户端 watchdog 边界另新增 12 项浏览器定义，已计入上述预计库存；两分片本身不增加或删减用例。

以下保留 main 及此前阶段当时的已验证状态与历史证据。

当前已验证组合包含协作式 `MenuItem.popup`、Window 隐藏关闭查询校准、Layer.drawText／Font 参数与空操作语义，以及 crossfade／universal 的 opaque 定点像素核。菜单保留 TJS 调用栈并允许 Timer 和子模态工作，选中通知在返回后投递；原版 SDK 已确认单独 N 标志仍通知，仅 R 抑制。会话协议 **11**、TJS ABI **5**、字体 ABI **2**，内核提供 `nativeReleaseState: 1`。 实现与边界见 [052](decisions/052-modal-scopes.md)、[056](decisions/056-layer-text-semantics.md)、[057](decisions/057-opaque-transition-kernels.md)。

[完整回归 35001345784](https://github.com/fenghengzhi/krkr2-web/actions/runs/35001345784)在精确提交 `34367abda6a4519d54fa1ff8daae3b7776b20cb8` 通过 **1,756 项 Node、1,146 项浏览器和 6 组直接运行时**，14 个作业全部成功，零失败、取消、跳过或重试。浏览器包含 1,023 项常规、57 项游戏库、59 项 PWA 和 7 项可信生命周期。

[兼容检查 34997605307](https://github.com/fenghengzhi/krkr2-web/actions/runs/34997605307)在 `6678d6e` 使用构建 `34997020864` 通过 **78 项原 KAG／旧 ABI 检查**。从该提交到 `34367ab` 只修改测试与文档，应用及内核源码相同；这是同源码的另一构建证据，不冒充最终回归的同次构建。

已测应用以 `85414d3` 合入 main；合入与文档提交使用 `[skip ci]`，不新增一次验证。System 消息／输入对话框、视频混合图层和 Clipboard 在后续分支实现，尚未合入这里的已验证版本。其他系统／图形 API、流式媒体、旧视频编码及完整非插件目标仍未完成。历次失败、取消、未报告及原生诊断全部保留；当前绿色结果不证明历史 V8、glibc 或 WebKit 故障根因已修复。所有可执行验证只在 GitHub-hosted Actions 进行。

以下保留此前阶段当时的状态与证据，当前结论以上文为准。

052 的输入接收 ACK、协作式原生检查点、视频完成票据及 Window.showModal 已通过完整回归并合入 main。模态调用保留 TJS 栈，子窗口输入、Timer／AsyncTrigger、延迟关闭查询与父子退出继续经同一事件泵推进；宿主阻塞、焦点恢复及 Stop 清理已接通。会话协议 **11**、TJS ABI **5**、字体 ABI **2**，内核新增 `nativeReleaseState: 1`。范围见[决策 052](decisions/052-modal-scopes.md)。

[完整回归 34989855109](https://github.com/fenghengzhi/krkr2-web/actions/runs/34989855109)在精确提交 `2683b304fa32e409941c84b723d80d53b5d6ac8d` 通过 **1,646 项 Node、1,095 项浏览器和 6 组直接运行时**，14 个作业全部成功；浏览器为 972 常规、57 游戏库、59 PWA、7 可信生命周期，零失败、取消、跳过或 flaky。[兼容检查 34991339560](https://github.com/fenghengzhi/krkr2-web/actions/runs/34991339560)使用同一提交、同次构建通过 **78 项原 KAG／旧 ABI 检查**，每种浏览器 26 项。

已测应用在 `5e54ceb` 合入 main；合入提交带 `[skip ci]`，只另外包含原版 SDK 参考工作流及其夹具，不新增一次验证。Menu.popup 的新嵌套业务仍在 052 工作目录实现，未验证、未合入 main。旧 VCL 关闭时序与菜单标志的未知项仍需原版证据；其他图形／系统 API、流式媒体、旧视频编码和整体非插件目标继续进行。历史失败、取消与未报告案例全部保留，不以本次绿色回归追认其根因已修复。全部可执行验证只在 GitHub-hosted Actions 进行。

以下保留 055 阶段当时的状态与证据，当前结论以上文为准。

当前已验证组合包含053裁剪、054 copyRect／空写入与055 assignImages：赋值保留目标Font身份及映射，深复制图像，正确处理自赋值；Binder显示透传与直接复制使用各自的完成规则。阶段边界及保留的失败见[053](decisions/053-layer-clip.md)、[054](decisions/054-layer-copy-rect.md)和[055](decisions/055-layer-assign-images.md)。

[完整回归 34955337265](https://github.com/fenghengzhi/krkr2-web/actions/runs/34955337265)在 `cf564282` 通过 **1,431 项 Node、1,041 项浏览器和 6 组直接运行时**，14个作业全部成功；浏览器包含918常规、57游戏库、59 PWA、7可信生命周期，零失败、取消、跳过或flaky。[兼容检查 34954688171](https://github.com/fenghengzhi/krkr2-web/actions/runs/34954688171)在 `c35ac758` 复用构建34952630856通过 **78 项原 KAG／旧 ABI 检查**；到当前提交，应用及内核源码不变，仅文档与runner诊断改变，两个构建的来源分别保留。

052的输入ACK、原生检查点与Window.showModal仍在独立分支验收，尚未纳入这里的已验证版本。菜单嵌套、其他图形／系统API、流式媒体与旧视频编码仍未完成。此前V8、WebKit及Xvfb故障证据保留；本次全绿不证明其根因已修复。全部可执行验证只在GitHub-hosted Actions进行。

以下保留051及以前阶段当时的状态与证据。

051 已接通同一会话中的多个页面内窗口：独立画布、输入、菜单与视频，共享 Worker、TJS VM 和系统事件队列。初始画布就绪、失效恢复、主窗退出及浮动／嵌入布局已验证，详见[决策 051](decisions/051-multiwindow.md)。

[完整回归 34945014092](https://github.com/fenghengzhi/krkr2-web/actions/runs/34945014092)在 `3ef7f09` 通过 **1,317 项 Node、1,041 项浏览器和 6 组直接运行时**；浏览器包含 918 项常规、57 项游戏库、59 项 PWA、7 项可信生命周期。[兼容检查 34945755032](https://github.com/fenghengzhi/krkr2-web/actions/runs/34945755032)使用同一提交、同次构建通过 **78 项原 KAG／旧 ABI 检查**，三浏览器各 26 项。

各轮失败与未报告案例继续保留；本轮通过不证明历史 V8 断言或 WebGL context loss 的根因已修复。Window.showModal、菜单嵌套事件循环、其余图形／系统 API、流式媒体及旧视频编码仍在实现，完整非插件目标尚未完成。 052 模态接线与 053 裁剪修复在独立分支验证，尚未纳入这里的已验证版本。

以下保留 050 及以前阶段当时的状态和证据。

050 组合版本已验证 [Window.mainWindow 的实际实例查询](decisions/047-window-main-instance.md)、[piledCopy 空目标区域与回调顺序](decisions/049-piled-copy-empty-region.md)，并补齐[图像保存取消的两类证据](decisions/050-image-save-cancellation.md)：32 项编码器内部暂停／取消案例和 18 个页面及时停止场景。当前仍只允许一个活动 Window；051 多窗口在独立工作目录实现，尚未验证，不属于本版本。

[完整回归 34931803098](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931803098)在 `f1f6a3d` 通过 **1,118 项 Node、846 项浏览器和 6 组直接运行时**，全部 14 个 job 成功。浏览器为 723 常规、57 游戏库、59 PWA、7 可信生命周期，所选测试零失败、取消、跳过、flaky 或重试；上述 32／18 项已分别包含在总数内。[兼容检查 34931188627](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931188627)在 `54ecd16` 使用[构建 34931093453](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931093453)的精确产物通过 **78 项**，三浏览器各 26 项；到 `f1f6a3d` 应用源码与构建配置没有变化，兼容结果对应该原构建。

047 首次完整回归的 Page crashed、049 首次完整回归的 V8 SIGTRAP（19 项未报告）和四项浏览器失败，以及 050 首轮的复制正对照失败均保留。[20 次原 player 场景诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931403366)通过且未收集到新原生报告；它和最终绿色回归均不证明历史崩溃根因已修复。完整非插件目标继续进行，完整多窗口、其余图形／系统 API、流式媒体、旧视频编码和菜单嵌套事件等仍未完成。

以下按阶段保留此前实现、失败和验证历史。

Layer.neutralColor 已实现每个实例独立的可写 32 位颜色，接入图像扩容／重建、仿射清除以及无主图 opaque 图层的自身填色；保留旧像素、province 零填充、透明组背景和真正 type 变更的默认值规则。piledCopy 另在 onPaint 前检查来源与目标主图。实现与剩余组合边界见[决策 046](decisions/046-layer-neutral-color.md)。

阶段 046 的[完整回归 34930172005](https://github.com/fenghengzhi/krkr2-web/actions/runs/34930172005)在 `551b97d` 通过 **1,043 项 Node、786 项浏览器和 6 组直接运行时**，全部 14 个 job 成功；浏览器为 663 常规、57 游戏库、59 PWA、7 可信生命周期，所选测试零失败、取消、跳过、flaky 或重试。[原 KAG／离线升级 34929350970](https://github.com/fenghengzhi/krkr2-web/actions/runs/34929350970)在 `259c892` 使用[构建 34929264074](https://github.com/fenghengzhi/krkr2-web/actions/runs/34929264074)的精确产物通过 **78 项**；后续 `551b97d` 仅改浏览器夹具，应用源码相同。

046 首轮 Node 的 2 个预期失败和首次完整回归的 19 个浏览器失败继续保留。18 个浏览器图形夹具已明确初始类型／颜色；PNG 停止用例的点击晚于编码完成，046 的绿色重跑不能证明这一时序已修复。阶段 050 的新观察器与编码器内部取消矩阵分别增加证据，不改写这次历史失败，也不作为真实用户延迟的测量。

上述为阶段 046 当时的结果。047 的[首次完整回归 34930203580](https://github.com/fenghengzhi/krkr2-web/actions/runs/34930203580)仍保留浏览器 821/822 通过、1 项 WebKit JSPI 启动用例 Page crashed 的失败状态；047、049 与 050 当前通过范围以本文开头的组合版本为准。

以下为此前阶段记录，保留当时的范围、后续计划及通过／失败历史。

Layer.update 与 onPaint 重绘链路已接通：支持整层／矩形请求、默认 action owner、请求合并、回调后续重绘、异步处理和各图层独立截止时间；快速更新一个图层不会让另一个图层长期得不到绘制。实现和区域性能边界见[决策 045](decisions/045-layer-redraw.md)。

最新[完整回归 34927280464](https://github.com/fenghengzhi/krkr2-web/actions/runs/34927280464)通过 **1,019 项 Node、750 项浏览器和 6 组直接运行时**；同次构建的[原 KAG／离线升级检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/34927347461)通过 **78 项**。本阶段新增 32 项 Node、24 项浏览器检查，所有用例零失败、取消、跳过或重试。

下一步继续可写 neutralColor、无主图像的不透明图层填色以及其他图形／系统接口；完整多窗口、流式媒体、旧视频编码、菜单嵌套事件等仍未完成。整体非插件目标继续进行。以下按阶段保留此前范围与验证历史。

Layer 与 Font 已接入原生生命周期：基本父子关系使用弱观察，children 缓存、输入角色和转场分别持有实际需要的强引用；失效会按顺序停止转场、断开图层、清理字体和图像，并支持失败重试。实现与明确限制见[决策 044](decisions/044-layer-object-lifetime.md)。

[完整回归 34926303139](https://github.com/fenghengzhi/krkr2-web/actions/runs/34926303139)通过 **987 项 Node、726 项浏览器检查和 6 组直接运行时**；相同应用源码的[原 KAG／旧版本离线升级](https://github.com/fenghengzhi/krkr2-web/actions/runs/34925944413)通过 **78 项**。本阶段新增 69 项 Node 和三浏览器双后端的 48 项浏览器检查；三轮历史失败均保留。

下一步继续 Layer.update／onPaint 重绘链路、neutralColor 及其他图形和系统 API。重绘分支的 Node 诊断已通过，但完整回归仍在执行，尚未合入此版本；完整多窗口、流式媒体、旧视频编码、菜单嵌套事件等也仍未完成。整体非插件目标保持进行中。

以下为此前阶段记录，保留各阶段当时的范围与验证结果。

MenuItem 已接入原生生命周期：私有状态持有 action owner、子项和缓存，parent／Window 使用弱观察；点击在实际派发期间持有目标，用户修改 children 数组不再影响事件路由。脚本终结器与资源失效分开，支持清理失败后的重试和会话终止时的原生引用释放。实现、当前验证及保留的失败记录见[决策 043](decisions/043-menu-object-lifetime.md)。

当前版本的[完整 GitHub Actions 回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34921937558)通过 **918 项 Node、678 项浏览器检查和 6 组直接运行时**；[原 KAG／离线升级](https://github.com/fenghengzhi/krkr2-web/actions/runs/34922607852)另通过 **78 项**。其中包括 12 组源码／字节码菜单报告、24 组原生状态检查，以及菜单缓存、重试、排队失效和挂起回调的实际集成测试。

下一步继续 Layer 的生命周期、字体对象和输入持有关系；完整多窗口、其余图形／系统 API、流式媒体等仍未完成。菜单 popup 的嵌套事件和部分平台行为也仍有明确限制，整体非插件目标继续进行。

以下保留此前阶段的实现与验证记录。

Window 生命周期的[完整回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34914435535)已通过 **900 项 Node、678 项浏览器检查和 6 组直接运行时**；[原 KAG／离线升级](https://github.com/fenghengzhi/krkr2-web/actions/runs/34913200791)另通过 **78 项**。[最终证据报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34916018555)绑定 543 份证据，矩阵 SHA-256 为 `e5a2da13b7838024e29c01b51c03c8629377d4a7d8aa6cb21e6eb59c7a435f5e`。

Window 现使用实际对象的弱登记和原生失效入口；清理前保留成员可见性，等待视频关闭，再处理托管对象。输入、resize 和菜单事件只在投递时临时持有窗口；窗口属性按实例路由，旧窗口清理与替代窗口隔离。primaryLayer 为只读查询，惰性菜单、登记去重／移除、析构异常和重试已有验证。三浏览器双后端包括 156 个真实 Window 场景、264 个原生失效入口场景和 216 个撤销登记场景；独立句柄、对象和分配诊断也通过。详见[决策 042](decisions/042-window-object-lifetime.md)。完整多窗口、Layer、MenuItem、其他图形／系统 API 和流式媒体等仍未完成，全部非插件目标继续进行。

以下保留此前阶段的实现与验证记录。

视频生命周期的[当前版本完整回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34905170428)已通过 **776 项 Node、678 项浏览器检查和 6 组直接运行时**；[KAG/离线升级](https://github.com/fenghengzhi/krkr2-web/actions/runs/34905448820)另通过 **78 项**。[最终证据报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34906206305)已通过，绑定 543 份证据；矩阵 SHA-256 为 `7996d5d822fbdbbc1acde1c019e247a3cb60b994f474cbe766d6fe78e2921a5d`。

VideoOverlay 自身、窗口和图层引用现采用独立弱观察；后台事件按实际投递持有对象，完成或取消后回收。临时返回对象在显示后释放；视频打开竞态、创建回滚、异步关闭等待及取消/关闭过程中单项失败后的继续清理已接通。三浏览器双后端覆盖 120 个真实视频 Session 场景、144 个弱引用返回/collect 场景，另有 18 个浏览器视频宿主场景、96 个受控音频故障点和 9 个对照。独立对象、句柄、分配诊断也通过，详见[决策 041](decisions/041-video-object-lifetime.md)。Window、Layer、MenuItem、完整图形/系统 API、流式媒体等仍未完成；窗口断开事件的精确原生时序及历史 SIGSEGV/WebKit 中断仍需继续定位。全部非插件功能尚未完成。

此前声音生命周期的[完整回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34895849611)通过 **710 项 Node、651 项浏览器和 6 组直接运行时**；[KAG/离线升级](https://github.com/fenghengzhi/krkr2-web/actions/runs/34894024462)另通过 **78 项**。[声音阶段证据报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34897329847)通过，绑定 542 份证据，矩阵 SHA-256 为 `bd7c8848e1e0183457644d67a8f6dbfbf41a8a951576db2f608046e7e60307da`，可信冻结为 21,053.1 ms；原始证据继续保留。

声音实例现由服务弱观察，后台事件独立持有并支持动态成员替换，失效时取消事件并等待异步关闭。外部 flags、labels 的失效和 filters Array 的独立所有权已接通；后端阻止迟到解码重新加载关闭资源，Headless 空闲时钟会停止。三浏览器双后端覆盖 60 个真实声音场景、168 个从属对象场景；独立句柄 64 项、对象 120 项和分配诊断均通过，详见 [决策 040](decisions/040-sound-object-lifetime.md)。TJS ABI 5 新增 `soundObjectLifetime: 1`，字体 ABI 2、协议 9 不变。

原引擎不收集任意引用环。历史会话中断等未定位问题保留，原始失败不会被后续通过覆盖。当前状态以最上方的窗口回归与决策 042 为准。

[宿主生命周期最终报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34883625695)已通过，绑定 542 份证据。矩阵 `out/verification/host-object-lifetime-matrix.json` 的 SHA-256 为 `e2c75876777e77b4b834551a7558d3527e4431ef5f7daf6180fd85d148368d9c`，可信冻结为 21,059.1 ms。

[完整回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34882175516)通过 **594 项 Node、639 项浏览器和 6 项直接运行时**；[KAG/离线升级](https://github.com/fenghengzhi/krkr2-web/actions/runs/34877215012)另通过 **78 项**。本轮还有 64 项隔离宿主句柄、120 项隔离对象终结和 20 次 WebKit 字体取消/重启检查。双后端分配诊断通过 600 次观察/升级/销毁、20 次集合清理、1,064 次执行和 188 次字节码分配失败。

宿主句柄释放已处理异常、重入和主错误保留；Timer/AsyncTrigger 使用弱注册和实际事件的独立持有，支持隐式回收、失效重试及暂停/取消。VM 退出会继续清理关键字表和字符串池，Asyncify 在异步调用前检查挂起空间。TJS ABI 5 新增 `hostObjectLifetime: 1`，字体 ABI 2、协议 9 不变，范围见 [决策 039](decisions/039-host-object-lifetime.md)。

声音生命周期正在独立工作目录实现，尚未验证；Layer、Window、VideoOverlay、MenuItem、完整图形/系统 API、流式媒体等仍未完成。原引擎引用计数不收集任意引用环。两次 WebKit 会话提前中断和一次缺少原始分配栈的历史故障仍无确定根因，重复通过不代表它们已被证明修复。以下保留历史阶段记录，当前状态以本段和决策 039 为准。

[对象终结最终报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34868705139)已通过，绑定 530 份证据。矩阵 `out/verification/object-finalization-matrix.json` 的 SHA-256 为 `0387418a08e9a011d261937358510575a31f10061efaaff1e67c7ae910217d51`；本轮可信冻结为 21,055.1 ms。历史矩阵与失败记录继续保留。

最新 [对象终结完整回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34866740979) 通过 **466 项 Node、639 项浏览器及 6 项直接运行时**；[KAG/离线升级](https://github.com/fenghengzhi/krkr2-web/actions/runs/34867143808) 另通过 **78 项**。对象终结专项包含三浏览器双后端 360 个场景组合、48 条暂停/取消路径，以及 [120 个隔离进程用例](https://github.com/fenghengzhi/krkr2-web/actions/runs/34867147315)。[分配诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/34866791836) 通过 20 次清理、1,063 次执行和 188 次字节码分配失败。TJS ABI 5 新增 `objectFinalization: 1`，字体 ABI 2、协议 9 不变。实现和原始失败见 [对象终结](decisions/038-object-finalization.md)。

TJS2 原有引用计数不自动收集任意引用环，本轮验证显式断环、终结器异常、构造主异常、保留自身和 8,192 层对象链清理。宿主句柄队列及 Timer/AsyncTrigger、声音、图层等隐式资源回收仍待实现，完整非插件目标保持进行中。以下保留历史阶段记录，其中对象环的范围以本段和决策 038 为准。

最新 [执行资源完整回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34858757086) 通过 **398 项 Node、639 项浏览器及 6 项直接运行时**；[KAG/离线升级](https://github.com/fenghengzhi/krkr2-web/actions/runs/34859159783) 另通过 **78 项**。已限制执行深度和临时寄存器/参数载荷，修复退出帧残留值、部分原生类/Array 构造回滚；暂停/取消覆盖实际参数复制及深层宿主挂起。双后端 [1,063 次执行分配失败与 188 次字节码分配失败](https://github.com/fenghengzhi/krkr2-web/actions/runs/34858195933) 全部通过。TJS ABI 5 增加 `executionBudgets: 1`，字体 ABI 2、协议 9 不变。范围见 [决策 037](decisions/037-execution-budgets.md)，完整非插件目标仍在进行。

[执行资源最终报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34860651997)绑定 519 份证据，矩阵 `out/verification/execution-budgets-matrix.json` 的 SHA-256 为 `2079d47f87fd1f035b7eb7626249a183fbef66a2b0723f93ebe458e80a78c109`。本轮可信冻结 21,052.5 ms；本地仅恢复经过验证的云端构建，未运行测试。任意对象环、隐式终结器异常、其他宿主生命周期及下表未完成能力继续保留在目标范围内。

此前 [字节码生命周期完整回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34849454871) 通过 **392 项 Node、639 项浏览器及 6 项直接运行时**；[KAG/离线升级](https://github.com/fenghengzhi/krkr2-web/actions/runs/34848253401) 另通过 **78 项**。常量池、上下文构造和链接支持暂停/取消、失败回滚和构造预算；六组生命周期检查及 36 条控制路径验证了显式实例清理后的资源释放。两种后端共 **188 次分配失败**和 **20 次 WebKit 冷离线重启**通过。TJS ABI 5 新增能力标记 `bytecodeLifecycle: 1`，详见 [决策 036](decisions/036-bytecode-lifetime.md)。

[最终报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34850540242)已绑定 554 份证据；矩阵 `out/verification/bytecode-lifetime-matrix.json` 的 SHA-256 为 `c3c5c665b1de52cc989edc0a3abad39001c0db1fc560baa49b1dfe63f798089b`。本轮可信冻结为 21,059.7 ms，没有计入历史额外冻结；此前各阶段矩阵和失败记录继续保留。

深层调用/try 栈预算及临时实例退出寄存器后的释放已由 [决策 037](decisions/037-execution-budgets.md) 接续。任意对象环回收、隐式终结器异常、其他原生分配/宿主对象路径和下表非插件条目仍未完成。历史 WebKit JSPI 页面崩溃在此前 20 次独立重启中未复现，原 KAG 异常成员名称也仍无确定根因；原始失败持续保留，目标保持进行中。

此前二进制脚本阶段的 [GitHub Actions 完整回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34841387392)通过 **384 项 Node、639 项浏览器测试及 6 项直接运行时专项**；[兼容性专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/34840621607)另通过 **78 项**原 KAG 和跨 ABI 离线升级。新增 KBAD 资源、二进制文件偏移、字节码结构检查和反序列化暂停/取消；菜单更新保留节点，视频等待首帧并通过媒体时钟补充区间事件。TJS ABI **5**，能力标记为 `cooperativeCompilation: 1`、`binaryScripts: 1`；字体 ABI **2**、会话协议 **9**。范围与失败历史见 [二进制脚本](decisions/034-binary-scripts.md)及 [视频首帧](decisions/035-video-readiness.md)。

该阶段的 [最终报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34842156097)已通过，矩阵为 `out/verification/binary-scripts-matrix.json`，SHA-256 为 `b941be09c8d5803d19a8c1014fad9b8dfa1a78351a17734808133117cd1c3041`。报告绑定 496 份证据、12 条二进制控制路径、36 条编译控制路径、24 条页面控制检查和 6 份视频呈现/像素附件；可信冻结为 21,052.3 ms。此前矩阵和本轮所有失败继续保留。

一次 WebKit JSPI 原 KAG 启动出现异常成员名称，随后关闭/开启脚本调用栈各 20 次独立诊断均未复现；原失败仍保留，未宣称根因已解决。该二进制脚本阶段尚未覆盖构造失败所有权和原生分配统计；后续字节码生命周期阶段接续这些工作。深层调用/try 栈预算和其他非插件条目仍未完成。所有执行都在 GitHub 托管 runner 上进行。

此前长脚本编译阶段的 [完整回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34829312486)通过 **371 项 Node、621 项浏览器测试及 6 项直接运行时专项**；[兼容性专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/34829383281)另通过 **78 项**。源码准备、解析/代码生成和导出共有三浏览器双后端 36 条暂停/取消控制路径，详情见 [长脚本编译](decisions/033-cooperative-compilation.md)。

此前的 [原生 Scripts 报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34825096969)继续保留在 `out/verification/native-scripts-matrix.json`，绑定 495 份证据，SHA-256 为 `1fab816e278b9746589c729509606aa1c0ad29156309136ce719f80dc22d0b7d`。编译控制和二进制脚本各用独立矩阵，不覆盖历史记录。

编译阶段的 [最终报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34830361115)保留为 `out/verification/compiler-matrix.json`，SHA-256 为 `bd314e7bf7383553468685c6cea0db2d53998f265dd09b882d09733cdc7c55b9`。其中包含 495 份证据、36 条编译控制路径和 6 份视频呈现/像素附件；可信冻结为 21,053.2 ms。二进制资源与结构检查由新阶段接续，完整 VM 审计仍未完成，原生分配统计由后续字节码生命周期阶段接续。

上一轮完成的 [GitHub Actions 回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34815634377)通过 **351 项 Node、609 项浏览器测试及 6 项直接运行时专项**，所选用例无失败、跳过或 flaky，未使用测试重试。[兼容性专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/34814325349)另通过 72 项原 KAG 与跨 ABI 离线升级，输入时序另有 30 次三浏览器双后端复测通过。完整非插件目标仍未完成。

原生 `Scripts.getTraceString(limit=0)` 与“脚本调试”启动开关已接入，该已验证阶段 TJS ABI **4**、字体 ABI **2**、会话协议 **9**。调用栈在异步挂起、嵌套回调、字节码和取消时保留已验证的位置与顺序；其他 TVP 桥帧、原生错误界面和隐式回收路径仍需继续对齐。设计和失败分析见 [脚本调用栈](decisions/031-script-stack-traces.md)。[最终云端报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34816691294)保存为 `out/verification/stack-traces-matrix.json`，绑定 503 份证据，SHA-256 为 `9babc637693f500efb1a04399f246f037ee5f32ba16090d78d2ab6113ec0a9df`。

目标：完成架构规划中的非插件引擎与 Web 平台能力，不能以最小示例或部分测试通过替代完成。插件注册机制保留；原生 DLL、Emote/MotionPlayer 等插件实现不在当前目标内。

本文件记录完整范围和证据缺口。此前的首个实现属于实际进展，但远未证明当前目标完成。

VM 控制台阶段的 [最终云端报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34812958010)已通过，标准矩阵为 `out/verification/vm-console-matrix.json`，绑定完整回归、66 项兼容性、3 次可信长冻结与 487 份证据。报告 SHA-256 为 `81beb0d8763cfc667c01b6e799d561ab80db8fb9944cba4c1e40408a9f18059d`；详细归档与执行方式见 [测试说明](testing.md)。

VM 控制台阶段已补原生 Console/Controller 类、编译警告与诊断回调、可挂起的 compile 和独立 Scripts.dump 文件。38 项 Node 专项、36 项浏览器面板/VM 检查、6 项直接运行时探测和 6 项冷离线检查通过；本地完整回归已按用户要求中止，后续验证改由 GitHub Actions 执行；新的完整回归已在 GitHub Actions 通过；另有 [GitHub Actions 兼容性运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/34812505215)通过全部 66 项原 KAG、菜单、异常恢复与 TJS/字体跨 ABI 离线升级检查。TJS ABI 升到 3，字体 ABI 2、会话协议 9 不变。范围见 [VM 控制台](decisions/029-vm-console.md)。

调试面板阶段已接通 Console/Controller 的只读对象、独立显示状态、暂停/失败中的页面操作和焦点恢复。新增 3 项 Node 和 18 项浏览器测试；完整 `npm run check` 通过 **331 项行为/集成与 579 项浏览器测试**（462 常规、57 游戏库、53 PWA、7 原生生命周期），无失败或跳过，原生 trusted 冻结为 **21,055.2 ms**。原 KAG 菜单/快捷键 6 项、综合场景 36 项，以及 TJS ABI、字体 ABI、协议 8→9 各 6 项离线升级检查通过。权威日志为 `out/verification/debug-panels/check.log`，最终证据见 `out/verification/debug-panels-matrix.json`。会话协议为 9，TJS/字体 ABI 均保持 2。范围见 [调试面板](decisions/028-debug-panels.md)。

Debug 日志阶段已接通历史/重要消息、文件输出开关、绑定闭包观察回调、主要异常保留和日志/游戏提交隔离。完整 `npm run check` 通过 **328 项行为/集成与 561 项浏览器测试**（444 常规、57 游戏库、53 PWA、7 原生生命周期），无失败、跳过或 flaky。另有 **96 组原 KRKR2 日志参考、36 项原 KAG 场景、6 项 KAG 异常日志与恢复、6 项 TJS 跨 ABI 和 6 项字体跨 ABI 离线升级检查**通过。范围见 [Debug 日志](decisions/027-debug-logging.md)。

Debug 阶段完整日志为 `out/verification/debug/check.log`，最终证据由 `out/verification/debug-matrix.json` 绑定并再次校验。原生 trusted 冻结实测 **21,054.8 ms**，110 份持久 context 记录保留独立的 30 秒准备/清理与 30 秒正文预算。TJS/字体 WASM ABI 均为 2、会话协议为 8，本阶段保持不变。主机重启前一次 WebKit 视频暂停位置异常未复现，原因仍未确认；失败、严格复测与媒体时钟记录全部保留，不能将它标记为已修复。

纵排阶段已补 Unicode 17 BMP 朝向、vert/vrt2 字形选择、呈现形式回退、文件字形变换、竖向装饰线及没有竖排度量表时的游戏家族路径。原 KAG 负责 ruby、纵中横和禁则，无需替换其排版脚本。完整 `npm run check` 通过 **308 项行为/集成与 537 项浏览器测试**（426 常规、57 游戏库、47 PWA、7 原生生命周期），所选案例无失败或跳过。最终构建另通过 **36 项原 KAG 场景、18 项文字排版场景、6 项 TJS 跨 ABI 与 6 项字体跨 ABI 离线升级检查**。实现边界见 [纵排文字](decisions/026-vertical-text.md)。

纵排阶段修复了升级后旧字体发布资源的离线查找，保留了修复前的失败日志和浏览器 trace。该阶段原生 trusted 冻结间隔为 **21,054.1 ms**。历史完整日志为 `out/verification/text-layout/check.log`；源码、测试、发布文件、原生参考与外部场景由 `out/verification/text-layout-matrix.json` 绑定。字体 ABI 为 2，TJS ABI 2、会话协议 8 保持不变。

字体选择阶段已加入 getList 筛选、游戏家族/样式绑定、HTML 选择与真实字形预览、点击触发的本机字体读取、取消/停止和过期结果隔离。完整 `npm run check` 通过 **301 项行为/集成与 522 项浏览器测试**（417 常规、57 游戏库、41 PWA、7 原生生命周期），所选案例无失败或跳过。新增 11 项 Node、27 项浏览器测试和 256 组原生筛选参考，6 个既有字体离线冷启动案例也验证了选择器。真实 Chromium API 另在隔离测试 context 中完成枚举、预览与选择。会话协议为 8，TJS/字体 WASM ABI 保持 2/1。设计与剩余范围见 [字体选择](decisions/025-font-selection.md)。

字体选择阶段构建另通过 **36 个外部 KAG 场景和 6 个跨 ABI 离线更新场景**。该阶段原生冻结间隔为 21,053.9 ms，事件均为 trusted。历史完整日志为 `out/verification/font-selection/check.log`；源码、配置、发布文件、原生参考与独立探测由 `out/verification/font-selection-matrix.json` 绑定。前一字体几何阶段的统计与矩阵在下文作为历史记录保留。

字体几何阶段已加入 Rect、getGlyphDrawRect 和独立 FreeType 文件字体后端。337 对矩形、25,200 组坐标和 512 组原生字形对照通过；缺字回退、损坏字体恢复、内存增长后的数据所有权、取消与释放均有检查。设计与边界见 [字体几何与后端](decisions/024-font-geometry.md)。

字体几何阶段完整 `npm run check` 通过 **290 项行为/集成和 495 项浏览器测试**（390 常规、57 游戏库、41 PWA、7 原生生命周期），包含 6 个字体离线冷启动案例。长冻结测试的准备阶段有独立的 30 秒 fixture 预算，正文仍为 30 秒，实际冻结仍须超过 21 秒。此前的 WebKit 停滞、主机重启中断和冻结测试失败分别保留证据；完整检查日志为 `out/verification/font-geometry/check.log`，外部场景与最终矩阵另行记录。完整非插件目标仍在进行。

字体几何阶段最终构建另通过 **36 个 KAG 场景、6 个跨 ABI 离线更新场景和 6 个实际字体画布组合**。该阶段原生冻结记录为 21,053.1 ms，事件均为 trusted。源码、测试、构建、字体/TJS WASM 与全部证据由 `out/verification/font-geometry-matrix.json` 绑定；历史失败与中断日志一并保留。

| 要求                                                                | 当前证据/下一步                                                                                                                                                                                                                                                                                                  | 状态   |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| TJS2 源码/字节码、值桥、回调、异步、调度、生命周期                  | 已有源码/字节码校验、构造回滚、执行预算和分配账本；已验证终结器异常、显式断环和有界深链释放，继续宿主句柄异常/重入及实际宿主资源回收，并追踪历史 WebKit 页面崩溃和原 KAG 成员名称错误                                                                                                                            | 进行中 |
| 文件集合、XP3/ZIP、文本编码、资源查找、补丁/auto-path               | 已修正 adlr/保护位解释，补限定归档路径、auto-path、文本编码与文件流；ZIP stored/deflate、ZIP64、Unicode、CRC 与 HTTP Range 已接入；嵌套包、其他归档变体及完整路径规则仍未完成                                                                                                                                    | 进行中 |
| KAGParser：标签、宏、条件、调用栈、保存恢复、宿主回调               | 已实现 TS parser + TJS 回调桥，通过原有 Conductor 的宏/等待/异步/call/return；继续扩大边界差分与完整 KAG 流程验证                                                                                                                                                                                                | 进行中 |
| Timer/AsyncTrigger/事件、Window、完整输入与系统 API                 | 已补窗口生命周期与 mainWindow 查询、焦点/模态、鼠标/触摸捕获、脚本命中、键盘/提交文字和异步输入；System 事件/连续回调、异常处理与菜单门控已接入；051 页面内多窗口及 052 Window.showModal、输入 ACK、原生检查点与轮次尾部已验证；Menu.popup 新嵌套业务未验证未合入，手势/完整 IME、原生全屏和全部事件重入仍需补齐 | 未完成 |
| Debug 历史、文件输出、回调与调试界面                                | 日志历史、UTF-16LE 文件、异常观察与写入故障隔离已接通；Console/Controller 原生类、VM 控制台、脚本转储和可选原生栈追踪已接通；错误 UI 策略和其他异常/回收路径仍待实现                                                                                                                                             | 进行中 |
| Layer/Bitmap：图像坐标、排序、裁剪、像素/命中、混合、转场           | 已补 26 种像素混合、矩形/缩放/仿射、类型转换/灰度/模糊、整图翻转、Gamma、组透明度、转场、onPaint、截图和 BMP；046/049 已验证可写 neutralColor、无主图 opaque 填色、piledCopy 主图校验及空区域/回调裁剪顺序；其他像素方法和完整几何/转场差分仍未完成                                                              | 进行中 |
| 字体与文字：度量、布局、ruby、纵排、显示一致性                      | 已补 FreeType、Rect/边界、预渲染、选择/样式、Unicode/GSUB 纵排、装饰线及 KAG ruby/纵中横场景；Windows 字体替换/字符集、复杂 OpenType、集合多 face、缓存生命周期与全部最终混合仍待验证                                                                                                                            | 未完成 |
| BGM/SE/语音、循环点、seek、fade、完成事件、流式 PCM                 | 已接通 Wave/MIDI、AudioWorklet 混音、SLI 标志/标签/循环、定位/淡出/完成事件，验证 WAV/Vorbis/MP3/MIDI；边解码边播放、完整 MIDI、CD 映射和精确滤波仍待完成                                                                                                                                                        | 进行中 |
| 视频、时间戳、逐帧合成、资源释放                                    | 已实现 VideoOverlay、MP4 显示时间索引、浏览器遮盖/双图层输出、定位/循环/事件及媒体声音；旧编码、其他容器帧索引、完整 mixer、流式读取与精确事件时序待完成                                                                                                                                                         | 进行中 |
| 游戏写入、文本/二进制流、存档事务、导出/导入、刷新恢复              | 原生文件流、IndexedDB、导出/导入已接通；KAG 普通存档、两种缩略图和刷新读档已有实测，复杂场景与媒体恢复待扩大验证                                                                                                                                                                                                 | 进行中 |
| IndexedDB/OPFS、HTTP Range、缓存预算、版本/中断处理                 | 已有 IndexedDB 存档/游戏目录事务、图像 LRU、HTTP Range 与 OPFS 完整资源副本、块校验/缓存和中断恢复；按块持久 HTTP 缓存、续传与统一预留仍待实现                                                                                                                                                                   | 进行中 |
| TLG 等非插件图像格式与专用算法                                      | TLG5/TLG6、SDS、PNG/GIF、索引 BMP、伴随平面、颜色键、PNG/TLG 写出和加载缓存/预加载已接入；有读取/运算对照和 192 个独立解码写出验证；其他变体与统一内存预留仍待实现                                                                                                                                               | 进行中 |
| 产品：游戏库、导入/恢复、设置、错误诊断、浏览器能力适配             | 已补本地/远程资源持久保存、库中启动与入口/后端设置、容量提示、取消/失败恢复和跨标签页删除保护；身份迁移、包导出与其他设置仍待实现                                                                                                                                                                                | 进行中 |
| GPU 丢失恢复、Worker/媒体清理、后台/前台策略、PWA/静态发布          | 已补 GPU 恢复、用户/图形/页面暂停协调、后台设置与输入/媒体门控；PWA 外壳及更新已验证；移动系统/BFCache、后台长请求、实体 GPU/驱动压力和性能等仍待验证                                                                                                                                                            | 进行中 |
| 验证：参考 KAG 对话/选择/转场/声音/脚本存读档、三浏览器、差分与性能 | 052 与 055 组合版本通过 1,646 项 Node、1,095 项浏览器、6 组直接运行时及同次构建的 78 项原 KAG／离线升级；已合入 main。全部历史失败与未报告案例保留；Menu.popup 新业务、旧 VCL 未知项、历史 V8/WebKit 故障归因、真实用户控制延迟、完整差分与性能仍待验证                                                          | 未完成 |

WebGPU 是架构中的可选后端；应在正确性与性能证据支持时实施，不以它替代 WebGL2 的完整实现。PSB 若仅服务被排除的插件，跟随插件阶段；非插件资源格式需求仍属于当前目标。

纵排调试发现的 `Debug.logAsError()` 缺口已在日志阶段处理。Console/Controller 的原生类语义与 VM 控制台也已接入；Scripts.getTraceString 已接入；原生错误 UI 策略与其他异常/隐式析构路径仍待完成。

参考 `kag3_template.xp3` 已完成 KAGMainWindow 构造，并在浏览器显示 `first.ks` 的 “Hello, world!!”。本项目的场景由参考模板原有脚本处理：输入流程覆盖换行、历史层、翻页与文字选择；新增流程覆盖三种 trans/wt、变量/场景保存恢复、8 位/24 位缩略图和刷新读档。完整图形混合、复杂存档、媒体恢复及更复杂的输入/系统事件仍未证明完成。

原有 Conductor 的独立输出 `ABCD` 验证宏、定时等待、异步继续和调用返回顺序。浏览器报告与截图在 `out/verification/kag3_template-*-flow.*`、`*-save.*` 与 `*-transition.*`，通过 `tests/probes/kag-browser.ts` 重跑；无浏览器的 startup 探测因缺少字体后端不能替代画面验证。目标保持 active，所有尚未证明的条目仍未完成。输入设计与边界见 [输入决策](decisions/006-input-routing.md)。

2026-09-13 的 `out/verification/zip-matrix.json` 汇总了最近通过的完整检查、既有独立图形样本、16 个 ZIP 包的 90 次成员读取，以及 36 个 KAG 场景：XP3/ZIP × 三种浏览器 × 两种 WASM 后端 × 输入/存读档/转场。重打包保留原模板 30 个成员的全部字节，并由 Python 回读核对。所有 KAG 保存案例检查实际 BMP 字节与追加数据，再由原有 KAG 刷新恢复；PNG/TLG 另有浏览器备份/刷新回读案例。这些是选定案例的证据，不是完整商业游戏集合的证明。本轮完整日志、KAG 报告与截图保存在 `out/verification/zip/`；矩阵绑定实现、测试、构建、WASM 和资源哈希，此前阶段记录仍保留。

音频按源采样位置推进，由 TypeScript 混音器在 AudioWorklet 中执行；WAV/MIDI 在会话 Worker 解析，Vorbis 使用按需加载的独立 WASM 解码器消除已测得的浏览器长度差异。头尾标签、循环、淡出、暂停、错误和停止释放有自动验证。仍需流式背压与 seek、完整 MIDI 音色/控制器、CD/CUE 映射、平滑循环精确差分及声音对象隐式回收。详见 [音频决策](decisions/004-audio-clock.md)。

视频使用浏览器媒体元素解码；MP4Box 在 Worker 解析 CTS/edit list，图层帧以 RGBA 转移并通过确认限制在途数量。已验证带 B-frame 的 H.264、AAC 声音、双图层取样、seek/prepare、遮盖缩放、透明度、区间/周期事件与停止释放。WebCodecs/旧 MPEG-I/WMV 解码、长视频 Range、完整混合层/色彩控制、多流选择、严格原生事件顺序和无缝区间循环仍未完成。详见 [视频决策](decisions/005-video-presentation.md)。

图层显示对需要整体透明度的子树先做隔离合成，普通图层仍独立上传 WebGL；含基础或 Photoshop 混合的可见树在 CPU 使用共享整数运算，并与 piledCopy 共用结果。已开放全部 26 种图像类型，binder/effect/filter 仍是无图像节点。独立参考标量对照已扩展到 94,464 组像素，浏览器检查 23 种依赖背景的模式；这不等于完整原生 SIMD/像素或复杂组语义一致。矩阵/三顶点仿射、20 种采样枚举、clear、自复制和可暂停/取消采样已接入，仍需严格几何/采样差分、其他像素方法与性能工作。详见 [仿射决策](decisions/009-affine-rasterization.md)、[像素混合决策](decisions/008-pixel-blending.md) 和 [场景与图像存档决策](decisions/007-scene-transitions-snapshots.md)。浏览器 fullScreen 仍是页面内全屏。

Timer/AsyncTrigger 的隐式回收与所有权已由决策 039 验证，包含实际事件的持有、暂停/取消和失败失效重试。System.eventDisabled、连续事件已有独立实现与参考轨迹验证；052 又接入逐事件原生检查点及合法窗口更新尾部，并在实际 Window.showModal 的输入、计时器和停止路径通过验证。完整立即异常策略、其他宿主对象原生类型语义及全部原生差分仍未完成，不能以本轮通过认定全部生命周期已对齐。

图像处理新增 convertType/doGrayScale/doBoxBlur，并修正翻转应覆盖整图与 province 的行为。333 个数值对照案例使用 TVP 标量及修复了未初始化读取的旧 CPU 模糊参考；具体来源、范围和限制见 [图像处理决策](decisions/010-image-processing.md)。

TLG5/TLG6 解码与 TLG0 SDS 标签已使用纯 TypeScript 接入 loadImages 和规则图读取。310 个原生编码器样本逐字节通过，三浏览器双后端的颜色/透明度、Unicode 标签、转场与取消均通过；详见 [TLG 图像决策](decisions/011-tlg-images.md)。

伴随 mask/province、loadProvinceImage、四种颜色键及 PNG 位置/分辨率标签已接通。新增 TS PNG/GIF 和索引 BMP 解码，以保留隐藏 RGB 和调色板索引；110 个编码器样本与 12,288 个原生加载运算对照已通过。设计、格式/内存范围和有意不复现的原生异常见 [图像加载决策](decisions/012-image-loading.md)。

PNG、TLG5/TLG6 的 RGB/RGBA 写出已接入 saveLayerImage、IndexedDB 与备份恢复，192 个输出通过原生 TLG/Pillow 的独立解码；元数据、取消、原图与旧文件保留、模式和预算见 [图像写出决策](decisions/013-image-writing.md)。

解码图像缓存及 System.graphicCacheLimit/clearGraphicCache/touchImages 已实现，含 LRU 容量、独立副本、资源版本、并发去重、预加载优先级/预算/超时和取消。设计及原生策略差异见 [图像缓存决策](decisions/014-image-cache.md)。继续其他格式变体与像素方法、字体、系统事件及 Web 存储能力。

ZIP 中央目录、stored/deflate、ZIP64、文件名扩展、CRC 与浏览器导入已接通，16 个 Python 独立归档覆盖 90 次成员读取。另补 TJS 文件流写入路径预检，避免无效归档写入进入关闭后的待写队列。格式、预算、嵌套包/旧编码等限制见 [ZIP 资源决策](decisions/015-zip-storage.md)。

HTTP Range 来源、Worker 内身份准备与远程链接入口已接通。23 项来源边界和 4 项真实 HTTP/TJS 集成测试，以及三浏览器双后端的 36 项远程读取测试已通过；8 MiB 以上 XP3/ZIP 的启动流量低于文件的八分之一。版本变化、停机中断、完整下载降级及刷新存档均有验证。设计与限制见 [HTTP 来源决策](decisions/016-http-sources.md)，该阶段日志在 `out/verification/http/`。OPFS 和持久资源库随后已接入；流式媒体仍未完成。

HTTP 阶段完整 `npm run check` 已通过 193 项行为/集成和 243 项浏览器测试，无跳过；最新检查记录为 `out/verification/http/check.log`，来源/测试/构建哈希汇总为 `out/verification/http-matrix.json`。`zip-matrix.json` 保留 ZIP 阶段的 36 个原有 KAG 场景证据，本轮没有重跑该独立探测矩阵。

OPFS 游戏库已接通完整资源保存、按需分块校验、独立目录摘要、启动设置及跨标签页锁。原本 HTTP 阶段列为未完成的“OPFS/持久资源库”，已有上述实现进展；按块 HTTP 缓存、续传、身份迁移与其他未覆盖能力仍未完成。PWA 外壳随后独立接入。设计与验证范围见 [OPFS 游戏库决策](decisions/017-game-library.md)，本轮记录放在 `out/verification/library/`。

游戏库阶段的完整检查已通过 201 项行为/集成测试和 303 项浏览器测试，无跳过；常规 246 项与磁盘游戏库 57 项顺序执行，两组各用 2 个 worker，保留原来的用例和断言超时。新增确定性验证覆盖刷新恰好打断启动点击的竞态，并修复窄屏长名称溢出。权威日志是 `out/verification/library/check.log`，实现/测试/构建及配置哈希见 `out/verification/library-matrix.json`。HTTP 和 ZIP 阶段的矩阵作为历史证据保留，原 KAG 的 36 场景未在本轮重跑。

PWA 阶段已实现生产应用离线准备、完整发布文件校验、显式更新、旧标签页依赖保留和缓存驱逐修复。三浏览器均通过真实应用服务器关闭后的刷新、完整浏览器重启、OPFS 游戏/存档和离线声音/视频；存档提交失败阻止重新载入，库导入期间禁用更新重载。技术边界见 [离线应用决策](decisions/018-offline-app.md)。

本阶段完整 `npm run check` 通过 **209 项行为/集成和 338 项浏览器测试**：常规 246、磁盘游戏库 57、PWA 35。选中的案例无失败或跳过；额外的 WebKit 网络模拟案例因最小 Service Worker 对照也失败而显式排除，实际服务器关闭案例在三浏览器中保留。WebKit 磁盘测试的 trace 连续截图开销另经对照定位，只关闭连续截图，保留 DOM/网络 trace、失败截图、2 个 worker 和原有超时/断言。完整日志为 `out/verification/pwa/check.log`，最终源码/测试/配置/发布文件/WASM 哈希及中间失败诊断见 `out/verification/pwa-matrix.json`。原 KAG 的 36 个独立探测场景未在本阶段重跑；插件以外的整体目标仍未完成。

图形恢复阶段已实现 WebGL 上下文丢失时保留 VM/CPU 图像、用户与图形暂停协调、GPU 程序/纹理重建、首帧提交后继续、失败重试、停止取消和迟到通知隔离。另修复暂停期间 AudioWorklet 电平统计停更的问题；播放时钟保持冻结，统计按实际输出块继续报告。设计与限制见 [图形恢复决策](decisions/019-graphics-recovery.md)。

本阶段完整 `npm run check` 通过 **216 项行为/集成和 386 项浏览器测试**，其中常规浏览器 294、磁盘游戏库 57、PWA 35。新增 7 项 Node 测试和 48 项三浏览器双后端 GPU/媒体案例，选中案例无失败或跳过；既有 WebKit PWA 网络模拟排除项和 trace 配置保持不变。权威日志为 `out/verification/graphics/check.log`，源码/测试/配置/发布文件/WASM 哈希、逐项 GPU 案例和窄屏截图在 `out/verification/graphics-matrix.json`。本阶段未重跑外部 KAG 36 场景矩阵，也未进行物理显卡重置或长期显存压力测试。后台策略、流式媒体、字体与其余非插件接口仍未完成，整体目标继续保持进行中。

页面策略后的系统/输入工作已接入独立菜单与快捷键后台门控、排队 epoch、System.eventDisabled 与 add/removeContinuousHandler。当前鼠标/触摸/键盘包的 epoch 处理不能替代这些独立入口的检查；完整 IME、移动生命周期和 BFCache 仍需各自验证。事件禁用也不能简单复用页面暂停，否则可能阻塞脚本重新启用事件。

页面生命周期阶段已实现默认后台暂停/可选继续、freeze/pagehide 暂停、用户/GPU/页面状态组合、初始隐藏与停止重启、异步 TJS 成功/错误返回等待、旧 Timer/输入失效、主线程媒体控制及后台存档提交。另修复 WebKit 按钮被相同 textContent 更新打断点击的问题，用实际按住跨状态更新的案例验证。设计和边界见 [页面生命周期决策](decisions/020-page-lifecycle.md)。

完整 `npm run check` 通过 **230 项行为/集成与 438 项浏览器测试**：常规 339、磁盘游戏库 57、PWA 35、Chromium 原生生命周期 7，选中案例无失败或跳过。新增 14 项 Node 与 52 项浏览器案例；原生测试检查 isTrusted 的隐藏/冻结/恢复、双后端 VM 和媒体位置，并包含 21 秒冻结。三浏览器信号测试与原生测试分开记录，原有超时、并发、PWA 排除项及磁盘 trace 设置保留。权威日志为 `out/verification/activity/check.log`，源码/测试/配置/构建/WASM、原生事件、两次完整回归失败及其定位结果在 `out/verification/activity-matrix.json`。本阶段没有重跑外部 KAG 36 场景，也未证明移动强杀、BFCache、所有正在加载/seek 的请求排列或全部非插件接口，整体目标仍在进行。

System 阶段已补统一派发、连续注册和频率、异常闭包上下文、Timer 取队时容量、缓存替换、菜单与 popup 门控。30 项新增引擎/集成验证包括 10 组抽取原生函数的参考轨迹；设计与完整边界见 [System 事件决策](decisions/021-system-events.md)。完整 `npm run check` 已通过 260 项行为/集成与 462 项浏览器测试（363 常规、57 游戏库、35 PWA、7 原生生命周期），所选案例无失败或跳过。另有三浏览器双后端共 6 个 ABI 1 → 2 独立探测通过：真实关闭服务器后，旧标签页重建旧 Worker，新标签页启动新 Worker，两代发布资源各自保留。外部 KAG 的 36 个场景已全部重跑通过，覆盖 XP3/ZIP × 三浏览器 × 双后端 × 输入/存读档/转场。权威日志为 `out/verification/system-events/check.log`；源码、构建、WASM ABI 2、协议 6、原生参考、跨 ABI 和 KAG 结果的哈希见 `out/verification/system-events-matrix.json`，全部本轮材料保存在 `out/verification/system-events/`。整体目标保持进行中。

字体阶段已把物理光标观察从脚本事件队列分开，Layer.cursorX/cursorY 在事件禁用和输入等待期间也能读取新位置，后台观察按原策略忽略。此前文档将该接口误称为 Window 属性，已在字体决策中更正。字体文件加载与预渲染映射已接通；完整字体选择/枚举、复杂集合、缓存原生生命周期和所有字形一致性尚未完成。

字体与光标阶段的完整回归已通过 **276 项行为/集成和 474 项浏览器测试**，设计见 [字体决策](decisions/022-fonts.md)。原生提取对照覆盖 12 个字形和 30 组独立阴影参数；合成 TTF 的浏览器加载、字宽、位图存读及 1:1 画布像素已通过检查。既有媒体测试改为精确等待真实首帧回调，避免等待旧计数或误匹配脚本源码回显。回归中复现的 WebKit 图像加载停滞，经进程栈定位为私有流 releaseLock 与读取器 GC visitor 的内部锁等待，已调整清理方式；50 次原场景重复和 133 个真实流读取器的回收检查通过。原始失败、修复依据和完整日志保存在 `out/verification/fonts/`，详见 [私有流清理](decisions/023-private-stream-cleanup.md)。最终构建额外通过 36 个独立 KAG 场景、6 个跨 ABI 离线更新场景、6 个实际字体截图组合和 3,000 次隔离压缩/解压往返。`out/verification/fonts-matrix.json` 绑定本阶段源码、测试、截图、构建、WASM 和诊断证据；会话协议为 7，WASM ABI 2 与两种解释器产物未改变。完整非插件目标仍未完成。
