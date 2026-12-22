# 当前实现范围

第 422 批在 JSPI 启动中断后支持自动模式下的一次 Asyncify 重开，保留玩家手动指定的后端。待托管验证。[422 选择条件和限制](../decisions/422-interrupted-script-startup-and-kag-recovery.md)

第 421 批让触摸与兼容鼠标按采样时的绘图原点定位，松手回调抛错时仍释放触点。待托管验证。[421 触摸坐标与捕获](../decisions/421-continuous-touch-and-moving-chapters.md)

第 420 批允许准备阶段出错的空混音器更换一次，保留暂停、音量和后台设置。待托管验证。[420 恢复范围](../decisions/420-audio-mixer-startup-and-ensemble-saves.md)

第 419 批让窗口菜单栏与弹窗共用子菜单定位和翻页逻辑，优先响应游戏快捷键。待托管验证。[419 菜单范围与限制](../decisions/419-window-menu-layout-and-chapter-paging.md)

第 418 批分别处理共享 WebGL 与各窗口的画布丢失。过期或整幅透明的读回结果不能确认画面已经显示。待托管验证。[418 窗口显示](../decisions/418-window-output-recovery-and-picture-deadlines.md)

第 417 批把规范等价匹配扩展到启动程序、配置、入口脚本、XP3、发行包和外置补丁。分卷仍按实际拼写分组。待托管验证。[417 选择规则](../decisions/417-japanese-launchers-and-library-editions.md)

第 416 批保留剧本刚设置的循环、提示和混合参数，过滤自然结束后同一轮播放的迟到画面。待托管验证。[416 播放器通知](../decisions/416-video-cues-and-chapter-redraw.md)

第 415 批增加从画布开始的单指弹窗拖选。仅接手同一窗口的主触点，在菜单上开始的新触摸仍可正常滚动。待托管验证。[415 适用范围](../decisions/415-touch-chapter-menus-and-game-input.md)

第 414 批允许首次打开影片时对一次被拒绝的目标画面重新定位，要求原有区间连续且新提交计数更大。待托管验证。[414 适用条件](../decisions/414-private-preroll-after-repeated-submission.md)

第 413 批处理短片静音试播后迟到的片尾事件。仅在首次打开影片时允许额外定位一次，仍需新画面和正确时钟。待托管验证。[413 适用条件](../decisions/413-private-preroll-after-late-video-end.md)

第 412 批接入 ZIP 方法 98，支持阶数 2 到 16、模型不超过 32 MiB 的 PPMd I。冻结模式与加密成员不支持。待托管验证。[412 适用范围](../decisions/412-ppmd-games-and-split-bookmarks.md)

第 411 批补充游戏窗口和菜单的系统色换算。保留正常画布取色、权限错误和显式调色板。待托管验证。[411 适用范围](../decisions/411-game-palette-recovery-and-image-fixtures.md)

第 410 批按微软参考合成器的规则处理 MIDI 力度和声道优先级，保留 Web 音源的 128 音上限。待托管验证。[410 适用范围](../decisions/410-midi-velocity-and-voice-priority.md)

第 409 批在暂停于零秒更换延迟配音时，若每段索引都能确认同一段空白，则允许只对播放副本补上静音。待托管验证。[409 适用范围](../decisions/409-delayed-voice-opening-and-cutscene-bookmarks.md)

第 408 批区分拖到菜单边缘触发滚动与松手选定命令。限制子菜单滚轮向外传递，核对松手时被遮挡的按钮。待托管验证。[408 适用范围](../decisions/408-chapter-popup-edges-and-bookmark-selection.md)

第 407 批把配音补齐和片长恢复分开处理，覆盖无空闲位置、已有零值时长字段和恢复原片头的分片影片。待托管验证。[407 适用范围](../decisions/407-short-voice-and-fragment-index-clocks.md)

第 406 批区分图片单轴、整图和显示区域调整，保留原版图片信息字典的调用上下文及保存失败消息。待托管验证。[406 适用范围](../decisions/406-layer-image-recovery-and-chapter-previews.md)

第 405 批增加回退到音频起点后误显示后续画面的恢复路径。旧影片共用两个 512 KiB 的输入块，保留文件大小与转换输出上限。待托管验证。[405 适用范围](../decisions/405-displaced-wmv-opening-and-legacy-movie-reads.md)

第 404 批补充 `VideoOverlay` 跨窗口绑定、实际图层和同名脚本函数的处理。旧内核保留脚本类。原版部分无效构造仍报告访问异常。待托管验证。[404 适用范围](../decisions/404-native-video-overlay-and-chapter-actions.md)

第 403 批补充静音过场的字幕与画面寻址，以及无法缩短解码时间时配音轨的位置修正。对符合条件的 AAC-LC 过场，在浏览器截短可定位范围时为解码副本补齐片尾静音。待托管验证。[403 适用范围](../decisions/403-caption-first-movies-and-fragment-addresses.md)

第 402 批对照原版区分窗口默认值和焦点图层的输入模式。浏览器按接管键盘的图层提供语言提示，关闭控制后保留未提交文字。待托管验证。[402 适用范围](../decisions/402-ime-composition-and-soft-return.md)

第 401 批识别编辑画面后仍延续到编码画面原终点的配音。转码图层影片从零秒开始时也能在准备后的播放前重载声音。待托管验证。[401 适用范围](../decisions/401-cutscene-audio-tail-and-prepared-playback.md)

第 400 批按原版次序释放 KAG 缓存的宏参数，保留清理期间另开的章节与条件分支。逐个释放需要本批内核。待托管验证。[400 适用范围](../decisions/400-kag-chapter-cleanup.md)

第 399 批处理后台线程故障后的窗口与音视频清理、游戏库重连。只能读回游戏已保存的进度。待托管验证。[399 适用范围](../decisions/399-session-loss-and-library-reconnection.md)

第 398 批让同一父层的嵌套点击、绘制与启用通知共用访问顺序。脚本读取的子层列表仍立即更新。待托管验证。[398 图层顺序](../decisions/398-layer-callback-order-and-thumbnails.md)

第 397 批处理先有声音后有画面的影片在首帧定位时卡住，以及静音试播后暂停位置回退。重试仍需真实的画面回调。待托管验证。[397 过场定位边界](../decisions/397-opening-seeks-and-audio-reference.md)

第 396 批接入单数据轨 BIN、IMG 与独立 UDF 文件。裸轨只读取连续数据，不推断额外音轨和后续录制位置。待托管验证。[396 识别范围](../decisions/396-single-track-game-discs.md)

第 395 批调整打开失败时的弹窗清理顺序，按住回车或 Escape 不会连续回答系统对话框。覆盖提示可单独撤销。待托管验证。[395 输入和退出顺序](../decisions/395-modal-cleanup-and-save-confirmation.md)

第 394 批调整有音频前导的影片在暂停时取得首帧和回到零秒的方式，防止旧画面触发最后一帧的剧情事件。待托管验证。[394 行为与边界](../decisions/394-movie-openings-and-final-cues.md)

第 393 批调整 KAG 条件标签的清理时机，区分可跳转的重复页名和只用于记录返回位置的无名标记。待托管验证。[393 行为与边界](../decisions/393-kag-branch-fields-and-chapter-returns.md)

第 392 批对旧 AVI 的部分无标记画面补充颜色说明。首次打开图层影片时，若音频先于画面开始，允许在原期限内重新取得首帧。待托管验证。[392 适用范围](../decisions/392-classic-avi-and-opening-recovery.md)

第 391 批区分过场的编码音频长度和游戏时长。当选择的配音和画面都延后开始时，按首个可播放时刻检查影片是否缺少片尾。另调整章节拖选。待托管验证。[391 适用范围](../decisions/391-cutscene-audio-edits-and-chapter-scrolling.md)

第 390 批修正默认绘图设备的第二次主图层注册、空窗口查询、换页光标和 MIDI 参数选择。原有多主图层功能改为 Web 扩展 `-webmultiroot=yes`。待托管验证。[390 行为与差异](../decisions/390-passthrough-layers-midi-controls-and-movie-clocks.md)

第 389 批让脱离旧页面的菜单沿用所属图层管理器，在分片电影有可用空间时为解码器补充时长。待托管验证。[389 行为与限制](../decisions/389-retained-chapter-panels-and-fragment-headers.md)

第 388 批在同步启动流式配乐时保留可用的前几块声音，识别分片过场重复计入的画面重排时间。待托管验证。[388 适用范围](../decisions/388-streamed-wave-bookmarks-and-cutscene-duration.md)

第 387 批分别保留同一窗口各棵图层树的焦点和模态状态，调整带片头音频的转码图层影片在准备完成后的首次播放。待托管验证。[387 原版依据和适用范围](../decisions/387-staged-chapter-focus-and-converted-audio.md)

第 386 批在图层影片按帧定位时核对目标画面，处理片头时钟晚于检查时间才回退的情况。待托管验证。[386 定位范围](../decisions/386-paused-layer-frame-boundaries.md)

第 385 批处理暂停后跨过相邻画面起点的时钟偏移和页面暂停期间的意外归零，保留脚本主动回卷。待托管验证。[385 影片播放位置](../decisions/385-stopped-movie-and-page-clocks.md)

第 384 批按实际弹窗和画布识别菜单，处理跨窗口的快捷键、按住重复与焦点恢复。待托管验证。[384 输入与菜单范围](../decisions/384-menu-ownership-and-confirmation-keys.md)

第 383 批按播放器分配全屏退出操作，支持菜单的横向、纵向和组合展开，允许关闭动画。待托管验证。[383 适用范围](../decisions/383-fullscreen-players-and-menu-motion.md)

第 382 批按存档目录和实际文件名匹配等价写法，保留独立槽位和全量备份的原始键。第 392 批的 Chromium 和 Firefox 各通过两项跨版本选择检查，含日文槽位复制和重开。其余范围仍需核对。[托管记录](../decisions/418-window-output-recovery-and-picture-deadlines.md) · [382 存档兼容范围](../decisions/382-japanese-save-transfer-and-kag-resume.md)

第 381 批在片头定位退回已知的暂停画面时允许有限重试，仍要求新的画面提交和目标时钟。待托管验证。[381 兼容范围](../decisions/381-paused-movie-start-and-clock-recovery.md)

第 380 批支持弹出菜单的左键拖选和游戏允许时的右键拖选，重排后会重新确认目标。边缘滚动采用 Web 端时序。待托管验证。[380 兼容范围](../decisions/380-popup-chapter-drag-and-menu-coverage.md)

第 379 批在已导入的游戏文件、归档成员和存档中查找规范等价名，优先保留精确名称，多个同级候选会报错。待托管验证。[379 兼容范围](../decisions/379-storage-spelling-and-webkit-startup.md)

第 378 批处理 WebKit 打开影片时定位退回首幅的情况，加入换轨前后的时钟核对。暂停配乐按采样率和游戏配置确定预读长度，仍受帧数上限约束。待托管验证。[378 兼容范围](../decisions/378-preroll-recovery-and-long-wave-queues.md)

第 377 批在丢失触摸捕获时释放对应触点，保留其他输入。音频先于画面开始时，暂停定位可在原限时内重新请求首幅画面。待托管验证。[377 兼容范围](../decisions/377-touch-capture-and-opening-replay.md)

第 376 批支持分片 MP4 先等待再播放余下媒体的编辑表。音轨索引恢复要求整张表采用一致的时间基准。待托管验证。[376 兼容范围](../decisions/376-fragment-delays-and-chapter-resume.md)

第 375 批实现 Window.findFullScreenCandidates，在日志中列出浏览器视口和 32 位输出的评分。会话协议升至 91，待托管验证。[375 兼容范围](../decisions/375-fullscreen-queries-and-modal-resize.md)

第 374 批让 KAG 的属性顺序与游戏字段分开，播放器需要第 3 版原生 KAG 分发支持。影片可保留非正显示尺寸。待托管验证。[374 兼容范围](../decisions/374-kag-tag-data-and-movie-rectangles.md)

第 373 批区分脚本关闭、用户答复和直接失效时的可见性、属性与已登记对象清理顺序。待托管验证。[373 兼容范围](../decisions/373-window-close-confirmation-and-chapter-shelves.md)

第 372 批接入 `vomMFEVR` 窗口播放、异步状态通知、音量和帧时钟，使用会话协议 90。待托管验证。[372 兼容范围](../decisions/372-mf-cutscenes-and-stalled-preroll.md)

第 371 批处理音频先行的过场回零、Overlay 和 Mixer 暂停取帧，以及定位期间光标取色。待托管验证。[371 兼容范围](../decisions/371-movie-rewinds-and-cursor-backdrops.md)

第 370 批为本地文件集合和含多个程序的自动识别项目提供启动配置选择，保留原存档标识。会话协议升至 89，待托管验证。[370 兼容范围](../decisions/370-launcher-config-selection-and-library-reopen.md)

第 369 批按已缓存的音频块报告条件配乐的首个样本和跨块位置。未解码的下一块保留原有时序。待托管验证。[369 兼容范围](../decisions/369-queued-wave-cursors-and-concert-bookmarks.md)

第 368 批让 KAG 连续行回调共用标签字典，保留脚本指定的调用目的地，属性写入时切换场景后继续读取新文件。待托管验证。[368 兼容范围](../decisions/368-kag-line-callbacks-and-route-bookmarks.md)

第 367 批通过原生入口处理窗口动作、几何参数、刷新和按键投递。读取按键时关闭目标会丢弃该次投递。待托管验证。[367 兼容范围](../decisions/367-window-actions-and-posted-choices.md)

第 366 批让原生图层转场按原版顺序读取参数并保留时钟绑定。旧内核也改用原始参数。待托管验证。[366 兼容范围](../decisions/366-layer-transition-arguments-and-postcards.md)

第 365 批将 30 个原版图层入口和 4 个触摸入口接入原生 TJS 方法，事件保留原始属性参数。旧内核继续使用脚本包装。待托管验证。[365 兼容范围](../decisions/365-layer-input-and-route-actions.md)

第 364 批识别 FLAC 光盘音轨的扬声器掩码，区分缺省和显式零值。WAV 与 FLAC 可识别顶部声道，立体声输出仍限最多八路输入。待托管验证。[364 兼容范围](../decisions/364-flac-speakers-and-concert-bookmarks.md)

第 363 批允许首次打开的覆盖和混合视频在同一隐藏解码器上重试一次。`piledCopy` 按来源区域合成，保留裁剪和子层叠加。待托管验证。[363 兼容范围](../decisions/363-private-video-replay-and-bookmark-regions.md)

第 362 批将图层间绘制等 16 个方法接入原生调用，处理参数转换与警告的先后顺序。补齐整图复制和局部滚动的差异。待托管验证。[362 兼容范围](../decisions/362-native-transfers-and-scrolling-chapters.md)

第 361 批处理图层绘制方法重新绑定、属性参数和省略值。旧内核仍使用脚本包装，显式属性参数受限。待托管验证。[361 兼容范围](../decisions/361-native-layer-drawing-and-chapter-cards.md)

第 360 批核对第一幅画面晚于音频起点时的暂停倒回。保留已提交的首帧，检测后续帧误替换。待托管验证。[360 适用范围](../decisions/360-paused-opening-and-offline-media.md)

第 359 批读回 KAG 宏书签时只复制有效的参数名称数组，游戏私有字段不参与排序。保留深度检查，待托管验证。[359 读档与限制](../decisions/359-kag-bookmark-argument-order.md)

第 358 批在浏览器按下和松开时分别判断绘图区边界，保留捕获图层的松开回调。待托管验证。[358 边界与限制](../decisions/358-paintbox-release-and-choice-bookmarks.md)

第 357 批由原生窗口管理 `Window.add` 和 `Window.remove` 登记的对象与绑定接收者，旧内核仍走脚本路径。待托管验证。[357 适用范围](../decisions/357-window-registrations-and-chapter-handoff.md)

第 356 批将宿主返回的普通数组和字典推迟到 TJS 恢复执行后创建，保留旧内核路径。待托管验证。[356 适用范围](../decisions/356-resumed-tjs-containers-and-kag-bookmarks.md)

第 355 批新增 ZIP 方法 95，支持按范围读取 XZ 成员和导入分卷书签，字典上限为 32 MiB。待托管验证。[355 适用范围](../decisions/355-xz-game-releases-and-bookmarks.md)

第 354 批按字体绘制步长定位系统字形的装饰线，保留测宽、字形查询和文件字体各自的步进规则。待托管验证。[354 绘制范围](../decisions/354-dialogue-pen-and-decoration-width.md)

第 353 批让常见整数采样率下的 Wave 与虚拟 CD 按设备帧精确推进，保留偏离设备计数的小数定位。待托管验证。[353 时钟和适用范围](../decisions/353-wave-device-frames-and-menu-input.md)

第 352 批让 MIDI 播放和定位按同一乐谱时钟处理非整数采样时刻。两组带非整数分音的 Web 音色改为每 25 个基音周期回绕。待托管验证。[352 合成范围](../decisions/352-midi-between-output-samples.md)

第 351 批区分 KAG 参数缺失、属性只写和读取函数抛出异常。宏参数按解析器保留上一次的值，跳转目标只复用同一标签的读取结果。需要新版 WASM。待托管验证。[351 字段读取范围](../decisions/351-kag-field-reads-and-train-bookmarks.md)

第 350 批在影片静音试播前等一次页面刷新，超时仍复查播放条件。已开始试播后保留零时钟和实际画面检查。待托管验证。[350 首帧处理范围](../decisions/350-paused-video-before-warmup.md)

第 349 批处理新主图读入后遮罩加载失败的情况。脚本仍能读到旧裁剪区和旧点击区域图，后续绘制和翻转按新主图的范围处理。待托管验证。[349 图层处理范围](../decisions/349-layer-recovery-after-mask-errors.md)

第 348 批按原版规则处理 KAG 的八个可选回调与匿名表达式。缺少方法时继续转场，方法返回空值时取消转场。播放器依赖同批内核的 `nativeKagDispatch=1`。待托管验证。[348 支持范围](../decisions/348-kag-callbacks-and-embedded-expressions.md)

第 347 批在有实际分片样本的 MP4 中处理单条正常速率、起点非负、时长为零的编辑记录。按轨道刻度计算播放范围，保留编码媒体长度。待托管验证。[347 处理范围](../decisions/347-fragment-edits-and-paused-first-picture.md)

第 346 批为未封盘 CD-R 增加最后区段第 512 扇区的入口。带虚拟分区的镜像可再向前查找至多 8 MiB 的连续零尾部，文件分配不得超出已识别的记录末端。待托管验证。[346 支持范围](../decisions/346-open-cdr-anchors-and-padded-recordings.md)

第 345 批让预加载与图层共用解码过程，预加载只返回位图字节数。暂停时暂缓最后一张图读取失败的通知。清单按下标读到第一个空项为止，最多接受 4096 个名称。待托管验证。[345 图像缓存和原版对照](../decisions/345-indexed-chapter-preload-and-paused-audio.md)

第 344 批按页读取原样 XP3 索引，流式解压压缩索引。单个归档最多 4096 个索引，存储和展开长度累计各限 256 MiB，块头和已知字段累计限 64 MiB。待托管验证。[344 兼容范围](../decisions/344-streaming-xp3-indexes.md)

第 343 批支持从隐藏的标题或根菜单显式弹出命令，区分共用菜单栏的脚本对象和无参菜单项。窗口创建默认绘图设备和菜单时使用内置类。待托管验证。[343 兼容范围](../decisions/343-hidden-menu-commands-and-window-classes.md)

第 342 批区分省略事件参数与显式传入 `void`，隐藏的图层解码器在暂停倒回持续无响应时可静音重播一次。待托管验证。[342 兼容范围](../decisions/342-opening-replay-and-input-actions.md)

第 341 批调整 TJS2 源码编译时的常量表，影片控制不再依赖脚本全局数组类，保留窗口动作返回值。斜向文字按两种装饰的合并范围绘制后裁出结果。WebKit 启动故障的根因仍待确认。[341 兼容范围](../decisions/341-compiler-pools-and-movie-events.md)

第 340 批保留子图层透明度的有符号读数，输出时限制混合系数。新增主图和点击区域的只读行距，加载失败后可分别修正两轴偏移。窗口与图层使用虚拟机内置容器，动作取值一次并转交返回值。待托管验证。[340 兼容范围](../decisions/340-layer-fades-and-window-actions.md)

第 339 批在暂停倒回声音起点时重新检查首帧与时钟的可定位范围。无声图层影片首次准备明显迟到时允许一次回到零，仍需要新的画面提交。待托管验证。[339 兼容范围](../decisions/339-paused-video-and-opening-clocks.md)

第 338 批在失焦时保留悬停位置并释放捕获。无滤镜的条件 Wave 在平滑跳转时保留已排队的声音，补读渐变两侧。原版计数与实际回调顺序待核对。[338 兼容范围](../decisions/338-stationary-cursors-and-smooth-choices.md)

第 337 批由 TJS 虚拟机创建 KAG 内部字典和数组，保留游戏自定义的全局类。内置接口出错时定位到游戏调用处。计时器动作释放顺序待 Windows 原版确认。[337 兼容范围](../decisions/337-kag-containers-and-game-diagnostics.md)

第 336 批由引擎计算字体旋转分量。支持原生矩形的内核保留独立的字形边界对象，旧内核仍走脚本实现。插件指针接口未开放。待托管验证。[336 兼容范围](../decisions/336-font-measurement-and-native-rectangles.md)

第 335 批支持 64 位脚本转场时钟，按图层顺序读取手动时钟。极端溢出产生的负相位在 Web 端按零处理。待托管验证。[335 兼容边界](../decisions/335-transition-clocks-and-rule-planes.md)

第 334 批由原生 System 处理参数、退出属性和输入对话框。应用锁按同源同游戏隔离。System.system 在浏览器中返回 -1 并整理缓存，不执行系统命令。待托管验证。[334 兼容范围](../decisions/334-launch-options-and-application-locks.md)

第 333 批增加 System.stayOnTop，作用范围限于同一页面。补充全屏下模态窗口的隐藏与恢复、不可聚焦窗口的显示切换和键盘归属。待托管验证。[333 窗口行为](../decisions/333-application-stacking-and-fullscreen-bookmarks.md)

第 332 批让 System.touchImages 按下标读取名称，支持预加载完成时的日志回调。增加 System.processorNum 和 System.drawThreadNum，当前并行路径覆盖大面积 Layer.colorRect，缺少嵌套 Worker 时回退到单线程。待托管验证。[332 兼容范围](../decisions/332-indexed-preload-and-parallel-color.md)

第 331 批区分共享点击区域的单点写入和独立副本，按实际绘图设备处理重建与缩放。自动模式需由 Windows 驱动测速的场合，Web 固定报告 4。待托管验证。[331 图层与窗口行为](../decisions/331-shared-province-drawers-and-flac-tags.md)

第 330 批把 MenuItem 的动作和子项放到 TJS 原生实例中。无参构造与显式空动作分开处理，常用快捷键按键码读回。尚未覆盖全部 Windows 本地化键名。待托管验证。[330 菜单接口](../decisions/330-native-menu-actions-and-resume.md)

第 329 批补充声音原生类、动作回调和标志整数转换。Wave 的 `getVisBuffer` 可写入 TJS 数组，数字地址返回 0，不支持原生插件的内存写入。待托管验证。[329 语义与范围](../decisions/329-native-sound-buffers-and-visualization.md)

第 328 批按实际事件源解析 Timer 和 AsyncTrigger，保留动作闭包与脚本对事件方法的覆写。无参 Timer 与显式空动作的计时器有不同的事件行为。非负间隔支持超过 32 位的毫秒数。待托管验证。[328 构造与调度](../decisions/328-native-timers-and-trigger-actions.md)

第 327 批让 KAG 的标签、宏参数和返回栈跟随实际解析器。普通 Wave 条件跳转在暂停期间按设备时钟有限预读，播放位置和听觉标签等到恢复后才推进。原版线程调度仍可能产生差异。待托管验证。[327 行为与容量限制](../decisions/327-kag-state-and-paused-music.md)

第 326 批按原版移除 `VideoOverlay.status` 只读扩展，游戏可通过 `onStatusChanged` 更新同名成员。影片控制与图层绑定使用实际实例。低内存大字典查找保留原单桶枚举顺序。待托管验证。[326 行为和限制](../decisions/326-video-receivers-and-low-memory-lookup.md)

第 325 批让窗口操作使用实际接收对象，保留关闭回调所需的状态。静音预播需要跨过三个新画面起点才会按播放进展更换解码器。待托管验证。[325 行为和限制](../decisions/325-window-state-and-sparse-openings.md)

第 324 批对照原版窗口定时器处理鼠标静止时的命中、悬停和捕获。图层位置与尺寸变化不会在布局途中调用命中回调。待托管验证。[324 行为和限制](../decisions/324-stationary-menu-input.md)

第 323 批让图层操作按实际接收对象执行，补充焦点清除、参数错误与局部刷新边界的原版对照。待托管验证。[323 行为和限制](../decisions/323-layer-controls-and-audio-capture.md)

第 322 批补齐字体列表、选择和预渲染映射四个方法的接收对象与参数检查。Wave 播至明确跳转点时先更新位置，实际取样时再触发标签。待托管验证。[322 行为和限制](../decisions/322-dialogue-fonts-and-chorus-cursor.md)

第 321 批按显式刷新的最终提交结果确认各可见窗口，递归调用沿用原队列，大窗口只比较采样点。待托管验证。[321 窗口行为和限制](../decisions/321-explicit-window-pictures.md)

第 320 批按原生类处理 `Debug` 构造器、静态日志方法和只读面板，保留既有日志历史与观察者接口。应用与 WASM 内核需要一起更新。待托管验证。[320 行为和限制](../decisions/320-native-debug-and-input-coverage.md)

第 319 批保留游戏标识和资源查找优先级，减少文件头读取。换轨时处理暂停事件已退回原定位点的情况。待托管验证。[319 适用范围](../decisions/319-game-startup-and-audio-switch.md)

第 318 批按实际图层处理点击回调和排序，更新命中规则时保留当前悬停对象。部分图层属性可以同步写入。待托管验证。[318 范围和限制](../decisions/318-layer-choice-and-opening-retry.md)

第 317 批让带条件跳转的配乐在播放中按 L2 设置预读。影片静音预播持续前进但画面计数为零时，可在原解码器重新请求首帧。待托管验证。[317 适用范围](../decisions/317-conditional-music-and-silent-video.md)

第 316 批在按帧定位的取整边界核对相邻两幅真实画面，保留原来的脚本帧号和毫秒数。切换配音仍要求与旧画面完全一致。待托管验证。[316 适用范围](../decisions/316-paused-frame-boundary-and-resume.md)

第 315 批在暂停影片写入图层后检查页面画布，最大取样 256 × 160。后台或失去响应时结束等待，连续播放沿用原有帧回调。待托管验证。[315 画面确认范围](../decisions/315-stationary-video-window-pictures.md)

第 314 批把等待旧暂停、MP4 选轨、首帧、定位和最后的画面提交纳入同一切轨时限。底层文件读取结束后再通知释放。待托管验证。[314 适用范围](../decisions/314-video-selection-deadline-and-native-firefox.md)

第 313 批把同一次音频输出中的相邻标签一起传给 Worker，脚本回调仍逐个触发。焦点延迟恢复时最多再观察两帧，不主动移动键盘焦点。待托管验证。[313 适用范围](../decisions/313-wave-label-delivery-and-tab-focus.md)

第 312 批支持单个 FLAC 文件中的 CD-DA 二进制曲目表和 `CUESHEET` 文本标签，须手动指定盘符或换入。仅支持音频盘，自动识别和启动盘范围不变。待托管验证。[312 格式与边界](../decisions/312-flac-album-cuesheets.md)

第 311 批为主图、遮罩和区域图增加原生像素方法。读取时丢弃结果可跳过图像访问。旧内核仍走脚本路径，无法区分结果是否被丢弃。待托管验证。[311 实现与限制](../decisions/311-layer-pixel-access.md)

第 310 批处理视频回到音频起点时已切到下一帧的情况。TJS 原生异常后停止调用该实例，保留已交给宿主的存档。首次越界原因仍未知，改动待托管验证。[310 支持范围](../decisions/310-opening-rewind-and-native-traps.md)

第 309 批可在部分空间不足的 MP4 分片中补全配音地址。无法安全改写时仍需浏览器支持原布局。改动待托管验证。[309 支持范围](../decisions/309-compact-mp4-soundtracks.md)

第 308 批按原版读取自定义 KAG 宏参数与返回栈，区分类缺少下标和字典缺键。复制进度时核对实际解析器。新脚本需配套支持对象比较的内核，待托管验证。[308 兼容范围](../decisions/308-kag-bookmark-lists-and-parser-copies.md)

第 307 批按旧版 Windows GS 行为处理音阶调律。新调律从下一次起音生效，打击乐接受精调和音阶调整。曲中恢复会处理弯音与调制历史。音色仍由播放器合成。待托管验证。[307 支持范围及限制](../decisions/307-midi-scale-tuning-and-seek.md)

第 306 批为同一 Worker 里的画布共享字体注销记录。静止影片画面经过脚本回调后再核对绑定和提交窗口，浏览器刷新等待可取消。改动待托管验证。[306 兼容范围及限制](../decisions/306-dialogue-font-removal-and-paused-pictures.md)

第 305 批支持从前一条轨道结尾或绝对地址开始读取分片 MP4 的首组样本。能在分片头内补齐地址时，切换对白无需移动媒体数据。无法等值改写且原地址链仍有效时，仍依赖浏览器原生解码。待托管验证。[305 寻址规则与限制](../decisions/305-implicit-mp4-sample-addresses.md)

第 304 批让控制台自身的输出错误直接返回脚本，调整三个全局原生类的初始绑定。异常转储可显示有限的已回收局部变量，脚本仍读取空值。[304 兼容边界与验证状态](../decisions/304-console-errors-and-registers.md)

第 303 批保留脚本查询的字体宽度，让抗锯齿绘制沿用原字号替补字形的步长。大字阴影按相同覆盖值的连续区间计算，仍限制单字工作量。[303 实现范围与验证状态](../decisions/303-title-shadows-and-fallback-spacing.md)

第 302 批为连续两次等不到首帧的私有定位增加一次有界往返，保留原截止时间、真实提交和像素检查。待托管验证。[302 WMV 和多音轨片头](../decisions/302-private-opening-recovery.md)

第 301 批按歌曲有效采样时长定位拆分 CUE 中的后续影片轨，并为 2336 字节扇区补全时间头。若缺少必要的配乐时长，不推测后续位置。待托管验证。[301 地址和间隙规则](../decisions/301-cue-music-and-xa-movies.md)

第 300 批为远程游戏增加可选的 IndexedDB 分块缓存。仅对强 ETag 和允许存储的分块启用，每次重新启动都要联网核对。当前实现待托管验证。[300 缓存范围和回归](../decisions/300-remote-game-cache.md)

第 299 批通过原生窗口身份绑定 VideoOverlay，区分参数不足、对象转换失败和错误的窗口或图层。普通影片回到片头期间暂停或停止可以取消续播。可见影片暂停定位到一帧内部后，缺少画面通知时可以提前重试。新行为待托管验证。[299 视频接口和播放器](../decisions/299-video-arguments-and-loop-control.md)

第 298 批给一条字体候选列表中的可选系统查询共用 1 秒，超过后仍可使用已知字体、游戏字体和通用字体。控制台等待期间可查看引擎状态。单音轨 MP4 的后续轨道使用继承地址时，在能原位改写的情况下修正分片位置。以上待托管验证。[298 对白与分片地址](../decisions/298-dialogue-fonts-and-fragment-addresses.md)

第 297 批在预播前后时钟倒退到片头时重新确认首帧。图层影片设有末帧剧情事件时，给迟到的画面通知和窗口回执保留有限等待时间。没有真实画面时不补发帧回调。新行为待托管验证。[297 片头与片尾](../decisions/297-cutscene-opening-and-final-cue.md)

第 296 批把播放器的 ZIP 选择扩展到含外包的四层，第三、四层合计最多自动尝试 128 个候选。可显式指定版本内的程序、XP3、光盘、注册表和独立补丁。脚本的归档寻址仍限制在一层。新行为待托管验证。[296 选择规则和证据](../decisions/296-multilevel-zip-releases.md)

第 295 批按优先级和事件来源管理积压的脚本回调。游戏从后台返回后，焦点读数较晚更新时会再确认一次。系统 WKWebView 的自动后端、音量恢复和换曲待托管验证。缺少 JSPI 的旧系统会单列跳过，另在支持该能力的宿主上要求实际执行。[295 适用范围](../decisions/295-wave-events-and-tab-activation.md)

第 294 批在 KAG 内置方法触发原生错误时，把控制台位置指回正在调用它的游戏脚本。源码保留行文本，无源码的字节码仅显示出错指令。同名文件字体换入和卸载后的字宽与绘制待托管验证。[294 适用范围](../decisions/294-kag-console-and-font-replacement.md)

第 293 批可在单个本地 ZIP 或 ZIPX 缺少默认入口时手动重试自动识别。过场静音预播后若时钟仍为零，必要时重新取得首帧。播放中换轨可在同一可定位区间内恢复倒退的暂停时间。待托管验证。[293 适用范围](../decisions/293-opening-clocks-and-zip-launch.md)

第 292 批让系统字体的装饰线沿纵排方向延伸。游戏字体新增带标志的单字替换与反向链式规则，逐字请求时跳过需要邻字的规则。普通图层可以同步读取主图、遮罩与区域图的像素，文件写入和对象释放仍走原有流程。待托管验证。[292 适用范围](../decisions/292-vertical-dialogue-and-pixel-reads.md)

第 291 批按条件配乐下一次解码的位置预读两个单元。暂停期间定位保留可听位置和已排队的标签，实际解码再选择分支。旧分支单独预读失败时，当前分支可以继续。Web 队列长度尚无原版逐帧对照，改动待托管验证。[291 预读与读档范围](../decisions/291-conditional-music-bookmarks.md)

第 290 批让 KAG 解析器在光驱内容变化后重新查找显式请求的同名章节，保留已载入的文字和章内返回位置。游戏打开文件时可换盘，旧盘上的文件确认失效，保留文件筛选项。此行为尚缺实机换盘对照，待托管验证。[290 适用范围](../decisions/290-reloading-disc-chapters.md)

第 289 批让没有清理工作的事件可以在原生回调内直接完成。暂停时检查同一画面内的时钟漂移，切换配音后显式选择第 0 帧要验证画面保持一致。图层影片在两次零秒定位都缺少画面时可尝试静音重播。待托管验证。[289 适用范围](../decisions/289-wave-labels-and-paused-movies.md)

第 288 批保留换轨时的暂停时钟，处理整微秒转回秒数后发生的截断。图层按帧重试可识别位于两个画面之间的标称时钟。Worker 字体集变化时更新画布、字形和位图测量缓存。独立标签页和嵌入页分别验证后台音乐。待托管验证。[288 适用范围](../decisions/288-cutscene-clocks-and-font-changes.md)

第 287 批对 `Font.height` 和 `Font.angle` 写入按有符号 32 位整数处理。影片时间向下取整时按实际帧起点判断是否推迟图层读取。控制台结果跟随同一次求值的日志送达，不进入游戏日志文件。游戏写入和诊断写入分别计数。Worker 协议为 84。待托管验证。[287 适用条件](../decisions/287-dialogue-video-and-save-recovery.md)

第 286 批在恢复 KAG 调用栈时按 TJS 布尔规则读取 `lineBufferUsing`。64 位整数移位根据原版对 255、256、2147483647 的观察调整计数规则。新增边界、原版书签导入和读档后的返回位置待托管验证。[286 原版观察与待核对范围](../decisions/286-kag-bookmark-returns.md)

第 285 批在视口与主图完全重合且无需合成可见子图像时省去临时副本。软件窗口绘制原尺寸图像时可直接处理整行，保留加法图层零遮罩时的颜色。低内存自动配置和 `dbstyle=gdi` 的 KAG 选路与读档待托管验证。[285 合成条件](../decisions/285-low-memory-scenes.md)

第 284 批允许在影片时钟早于首幅画面时恢复暂停换配音。仅在视频轨不变、旧画面已确认且两个播放器时钟一致时，尝试一次候选解码器重建。仍需浏览器交付真实画面并比对全部像素。待托管验证。[284 适用条件](../decisions/284-frozen-opening-audio.md)

第 283 批调整 `Window.beginMove`、标题栏和 Pad 拖动。跟踪发起操作的指针，按左键松开时的位置提交。页面失焦、隐藏或捕获丢失时撤销预览。脚本按键状态继续跟踪其他已按下鼠标键的释放。待托管验证。[283 适用条件和观察范围](../decisions/283-window-drag-release.md)

第 282 批允许单字 `Layer.drawText` 在系统字体、基线和字形缓存均有效时同步完成。只复用无色字形和描边，仍按当次颜色、透明度、偏移及裁剪范围合成。字体映射、共享图像首次写入和较大的字形沿用完整调用。待托管验证。[282 复用条件](../decisions/282-cached-dialogue-drawing.md)

第 281 批允许在过场启动或返回声音起点时，尝试从同一帧中的另一时刻取得画面。暂停换配音时可用原画面区分脚本时钟边界上的两个样本。仍需浏览器实际提交画面并通过完整像素比较。待托管验证。[281 适用条件与限制](../decisions/281-cutscene-opening-and-audio-boundary.md)

第 280 批在临时取色画布不可用时，可从页面已计算的 sRGB 颜色合成系统色。半透明颜色的舍入可能略有差异。游戏库存储和存档数据库遇到临时错误时可重开一次，已开始的写事务不会重放。待托管验证。[280 恢复条件与限制](../decisions/280-startup-colors-and-save-recovery.md)

第 279 批在覆盖与混合模式下支持重试位于同一帧内部的暂停定位。适用于有唯一时间戳、能从前一幅接近的画面。静音播放仍需真实画面和原时钟下的像素比对。待托管验证。[279 定位恢复与限制](../decisions/279-paused-cutscene-intervals.md)

第 278 批让 Worker 在初次无法使用 WebGL2 输出时，尝试直接向各窗口的 Canvas 2D 提交像素。软件绘制需要能移交 Worker 的画布和 2D 上下文，连续重画大场景可能更慢。已运行的 WebGL2 仍走原有恢复流程。待托管验证。[278 输出条件与限制](../decisions/278-software-window-presentation.md)

第 277 批优化 KAG 快进时的单字宽度查询和零间隔定时器。浏览器只复用当前字体下已有的宽度。字体切换、首次测量和有待发事件的定时器仍执行完整操作。待托管验证。[277 适用条件与限制](../decisions/277-kag-fast-forward-widths-and-timers.md)

第 276 批让 KAG 日志处理器在当前解析操作中运行。详细模式补充剧本行、宏体与调用栈深度。返回期间替换调用栈会中止原返回操作。超长剧本只截短日志。待托管验证。[276 回调顺序与限制](../decisions/276-kag-logging-callbacks.md)

第 275 批在前台页面和影片同时停止刷新时，尝试通过一个临时空白子文档申请刷新。页面隐藏、游戏暂停或操作结束会清理请求。若浏览器仍未交付画面，打开或定位依旧可能超时。待托管验证。[275 适用条件与限制](../decisions/275-cutscene-page-refresh.md)

第 274 批调整 16 个图层间操作的对象识别、参数和错误顺序。复制、缩放和仿射绘制按原版处理分组图层借用的图像，旧透明度参数触发可定制的警告。`nativeMessages` 版本升至 4，需同步更新 WASM 内核。待托管验证。[274 实现范围](../decisions/274-layer-transfers.md)

第 273 批可以导出当前会话里的部分存档，包含尚未成功写入数据库的文件。确认时核对所选文件的版本。普通存档写入也检查 10000 个文件和 64 MiB 总量，跨标签页按最新提交重新计数。Worker 协议为 83，数据库仍是第 1 版。待托管验证。[273 范围和限制](../decisions/273-selected-save-export.md)

第 272 批在声明有独立元数据副本的 UDF 2.50 光盘上按需恢复文件集、文件入口、分配续表和目录项。目录枚举与直接打开路径都会核对文件类型。两份记录都无效时无法由此恢复，游戏正文损坏或读取取消也不会触发内容替换。待托管验证。[272 恢复范围](../decisions/272-udf-metadata-recovery.md)

第 271 批核对所选 MP4 轨道的完整样本时间。若浏览器重复计入整段影片或片头偏移，且原始时长均为零，可保留选轨并用原始时长字段重新打开一次。已有时长、编辑列表和不连续的轨道不参与恢复。待托管验证。[271 适用范围](../decisions/271-fragmented-cutscene-duration.md)

第 270 批让存活的图层和字体直接读取当前 TJS 状态，合并读取小型字典的字符串和有符号 32 位整数。重复赋值 `visible` 和 `enabled` 时不再重新检查指针。字形测量和绘制仍由宿主处理。待托管验证。[270 范围和限制](../decisions/270-kag-message-layer.md)

第 269 批可从其他版本按文件复制存档。按来源完整路径读取所选文件，保留目录内的相对路径。默认跳过同名文件，改选时清除覆盖选项。`Layer.dump()` 输出调用图层及其子树，使用会话内编号表示对象。Worker 协议为 82。待托管验证。[269 适用范围和限制](../decisions/269-cross-version-bookmarks-and-layer-dumps.md)

第 268 批支持从多区段 CCD/IMG、NRG 和单区段多轨 NRG 的 ISO 目录读取 XA Form 2 影片。目录可以引用旧区段里的影片，或将同一文件分段存放。每个连续区段须位于一条数据轨内。待托管验证。[268 读取范围和限制](../decisions/268-xa-movie-tracks.md)

第 267 批让 `MenuItem` 复用移除子项后留下的空位。`children` 和清理使用登记顺序，`index` 控制显示顺序。`group` 取低八位，脱离窗口的菜单调用 `popup()` 返回整数零。弹出菜单重排时保留键盘选择。待托管验证。[267 范围与原版依据](../decisions/267-rebuilding-chapter-menus.md)

第 266 批让 `VideoOverlay.pause()` 和 `stop()` 等待浏览器确认播放位置，保留停下来的位置。页面与游戏都继续后，仍由脚本决定影片能否恢复。关闭、取消和另开影片可中止等待。待托管验证。[266 播放位置与限制](../decisions/266-video-pause-clock.md)

第 265 批增加同一游戏 JSON 备份的按文件恢复。保留相对游戏根目录的路径和大小写，未选中的槽位与设置保持原样。“从浏览器备份选择存档目录”仍用于把其他版本的存档放到当前游戏的数据目录。继续游戏会撤销尚未提交的选择。改动待托管验证。[265 兼容范围与限制](../decisions/265-backup-restore-and-cutscene-stop.md)

第 264 批让带完整轨道信息的 CCD/IMG 和 NRG 从末区段首条数据轨识别 UDF 卷标与目录。新目录可以引用旧区段里的文件记录和数据，同一个文件也可分段存放。末区段必须以数据轨开头。只给出最后一次刻录的片段时无法找回旧文件。待托管验证。[264 范围与限制](../decisions/264-multisession-udf-games.md)

第 263 批对未标色的标清 WMV1、WMV2、VC-1 和 QuickTime MPEG-4 Part 2 过场补充颜色描述。只需转换音频的部分标清 AVC 影片在输出 MP4 中补充描述，保留视频包和解码配置。暂停定位时可等相邻画面提交后再返回目标位置。待托管验证。[263 范围与限制](../decisions/263-windows-quicktime-color-and-paused-seeks.md)

第 262 批按原版顺序读取脚本对象提供的 KAG 返回位置，区分普通对象缺少属性与字典缺少键。控制数字按 32 位处理，剧情整数保留 64 位。每会话限 256 个存活解析器，每个调用栈和宏参数栈各限 4096 项。待托管验证。[262 范围与限制](../decisions/262-kag-return-frames-and-reader-lifetime.md)

第 261 批处理暂停中回到首幅画面之前的音频时刻。需要请求时刻和首幅内部处于同一可定位区间，恢复时钟后核对整幅图像。换配音的候选播放器可在定位缺少画面通知时尝试静音播放。仍需浏览器实际提交目标画面。待托管验证。[261 范围与限制](../decisions/261-cutscene-rewind-and-language.md)

第 260 批调整大影片的 IndexedDB 备用存储。Blob 分块合并时可能需要约两倍影片大小的临时空间。拒绝 Blob 时可使用二进制分块，重建的文件每会话合计最多 256 MiB。多轨 MP4 的原始索引由页面复用，计入编码数据额度。待托管验证。[260 范围与限制](../decisions/260-large-cutscene-storage-and-selection.md)

第 259 批允许图层影片在两次暂停定位都没有画面通知时，静音播放到目标样本再恢复时钟。准备播放后核对零秒首帧，保留回调选择的游戏图像。分片影片可保留打开时的零秒时钟，脚本主动回到片头时采用可定位的起点。未标色的标清 MPEG-4 Part 2 与 Microsoft MPEG-4 v3 AVI 可采用有限范围 BT.601，限普通 40 字节头。待托管验证。[259 范围与限制](../decisions/259-paused-cutscenes-and-avi-color.md)

第 258 批允许在音频设备尚未启动时静音。设备授权保留静音选择。影片换轨等本轮画面回调结束后重新确认暂停位置，暂停换配音还要逐字节比较整幅画面。Firefox 后续首帧和暂停定位仍待验证。[258 范围与限制](../decisions/258-sound-and-video-controls.md)

第 257 批将 Wave 起播和播放中定位的缓冲扩展到可确定的 SLI 硬跳转，支持连续前跳和回跳。预读不执行标签。整曲循环定位可跨越曲尾。每声部仍最多 16 页、四个在途请求，条件选择、平滑过渡和滤镜另行处理。待托管验证。[257 范围与限制](../decisions/257-linked-music-playback.md)

第 256 批让 KAG 行内文字、解析位置和图层整数属性在条件允许时同步返回。清理旧标签后仍可中断或改读其他剧情。浏览器复用单字和空串的度量。原版教程的快进超时是否改善待托管验证。[256 范围与限制](../decisions/256-dialogue-and-fast-forward.md)

第 255 批让 Wave 背景音量和 System 激活回调采用一致的页面焦点判断，补充从冻结、浏览器缓存及嵌入页面返回时的恢复。浏览器仍可能限制后台播放。改动待托管验证。[255 范围与限制](../decisions/255-background-music-and-activation.md)

第 254 批的 CloneCD 和 Nero 读取器支持多区段 ISO 9660 与 Joliet。使用最近的数据目录，按盘面地址读取旧文件。音乐到当前区段结束为止。多区段 UDF、跨区段 XA Form 2 影片和无法确定录制位置的镜像仍不支持。改动待托管验证。[254 范围与限制](../decisions/254-multisession-game-discs.md)

第 253 批调整 CD、Wave 整曲循环及单个无条件硬回跳的滚动预读。每个声部仍最多 16 页、四个在途请求。TJS 对十进制指数 307、308 的输入按原版样本修订舍入。复杂 SLI 控制逻辑和已有十六进制存档格式不变。改动待托管验证。[253 范围与证据](../decisions/253-loop-prefetch-and-decimal-boundaries.md)

第 252 批增加只读 ZIP 方法 1 至 6。可在同一个包内混用 Shrink、Reduce、Implode 和此前支持的压缩方法。仍需完整校验首次读取的每个条目，不支持加密和方法 10。暂停换视频轨时，若旧时钟仍在新视频的首帧内，可对照新视频的完整图像后保留首帧。改动待托管验证。[252 范围与限制](../decisions/252-legacy-zip-games.md)

第 251 批的 MP4 选轨可保留 `tx3g` 字幕、FFmpeg 生成的 QuickTime 文本章节和 Nero 章节表。字幕和章节不占音视频编号。字幕显示取决于浏览器，本批没有增加字幕绘制或脚本字幕接口。改动待托管验证。[251 选轨范围](../decisions/251-mp4-timed-text.md)

第 250 批按 2.32r2 对照修订右移赋值。`>>=` 补零，`>>>=` 保留符号。普通 `>>` 和 `>>>` 含义不变。旧 Web 字节码保留已编译的操作，源码重新编译后才会采用新映射。负移位计数及超出 32 位的计数等待扩大对照。[250 移位规则与观测边界](../decisions/250-route-shifts-and-saves.md)

第 249 批可按顺序读取多段 Vorbis。游戏按非空段中的最高采样率定位，SLI 标记也使用这个时钟。声道布局一致时保留原声道，变化时输出立体声。交错流和混合编码仍不支持。改动待托管验证。[249 时间线与限制](../decisions/249-vorbis-chains.md)

第 248 批在首帧时间为零且画面经完整核对时直接恢复片头。可见影片的暂停定位若两次缺少画面通知，可从同一可定位区间的较早样本静音播放，仍要求目标帧真实提交并在恢复时钟后逐字节匹配。受浏览器播放策略与资源限制，改动待验证。[248 行为与限制](../decisions/248-library-cutscene-presentation.md)

第 247 批为 ZIP、ZIPX 和自解压 ZIP 增加一层游戏 ZIP 的识别。内包可含分卷、独立 XP3 或光盘，玩家可以按完整路径选择版本。重开按实际包名定位，TJS 仍使用原有归档路径语法。改动待托管验证。[247 支持范围和限制](../decisions/247-zip-game-editions.md)

第 246 批按整数节拍计算 MIDI 变速、重置等待和曲尾时间，按设备输出帧推进普通乐谱。保留实时合成与 PCM 音量处理的区别。字形放大限于单字黑白采样。跨采样率读档、画面和菜单行为待托管验证。[246 范围与待核对项](../decisions/246-midi-clocks-and-object-release.md)

第 245 批增加没有同步头的 2336 字节 XA Form 2 影片。要求用户区起点有 MPEG 包头，前面允许最多 150 个用户区全零的扇区。保留原来的普通 MPEG、2352 字节扇区和 Windows RIFF/CDXA 支持。未做 EDC 纠错，实际播放待验证。[245 识别范围与限制](../decisions/245-standalone-video-cd.md)

第 244 批针对换轨和图层影片的私有解码器，允许在静音预热持续播放却没有首帧回调时重建一次。保留原有 15 秒首帧期限。暂停切换配音仍检查原时钟与整幅图像。未取得真实回调时仍会超时，托管浏览器结果待取回。[244 行为和限制](../decisions/244-cutscene-decoder-recovery.md)

第 243 批为超过 128 MiB、只能分段读取的影片保留 OPFS 优先路径。准备临时文件失败时尝试用 IndexedDB 分块存储。仍需 Web Locks、可用的站点配额和浏览器存储能力，会话内临时影片合计最多 2 GiB。私密窗口的实际支持待托管验证。[243 适用范围与清理](../decisions/243-temporary-movie-storage.md)

第 242 批的虚拟光盘保留曲目中一致的声道布局。若跨文件时布局改变，各段按自己的扬声器位置合成立体声。TJS 在规范化十进制指数为 308 时采用基于原版上界样本的转换规则，整个区间的结果仍需验证。[242 支持范围和限制](../decisions/242-disc-speakers-and-decimal-limits.md)

第 241 批让 TJS 常量和运行时整数运算保留低 64 位，条件编译保留 32 位。二进制存档写入 −32 至 −1 时使用单字节标记，保留旧格式读取。越界移位和最小整数整除 −1 仍需原版对照，最大有限实数附近的转换差异仍在。[241 行为和待验证项](../decisions/241-integer-flags-and-conditional-scripts.md)

第 240 批接入 `-aamethod=res4` 和 `res8`。按原字号排字，缩小黑白字形后再加阴影。系统字体与 Windows GDI 的轮廓仍可能不同。过场预热若停在已确认的首帧内，可在完整图像一致时直接恢复更早的片头时钟。改动待托管验证。[240 适用范围与限制](../decisions/240-opening-clocks-and-glyph-sampling.md)

第 239 批支持 `-wsl1len` 与 `-wsl2len`。普通条件配乐按第一级容量决定开播时预先选定的乐句。连续流式音乐按第二级容量预读，仍受每个声音 16 页缓存限制。游戏窗口切换时采用焦点事件指示的状态。改动待托管验证。[239 适用范围与限制](../decisions/239-wave-buffers-and-focus.md)

第 238 批按游戏原尺寸合成图层，再整体缩放。支持 `-dbstyle`、`-usedb=yes` 和 `-smoothzoom=no`。绘图后端仍为 WebGL 或 CPU 合成。换配音时，若首幅画面晚于零且无法跳回零时刻，会等待新播放器在原位置提交画面。改动待托管验证。[238 使用范围与限制](../decisions/238-scaled-chapters-and-opening-frames.md)

第 237 批支持 `-laxtimer`、`-wheel`、`-controlime` 和 `-cdvol`。定时器在脚本启动前读取选项，滚轮和输入法在创建第一个窗口时读取。浏览器使用画布滚轮事件和文本输入提示。虚拟光驱采用混音音量，不改系统音量。改动待托管验证。[237 生效时间与限制](../decisions/237-window-input-timers-and-disc-volume.md)

第 236 批可以从 ZIP、分卷存档和浏览器备份恢复选中的文件，保留其他槽位和设置。每个槽所需的配套文件由玩家选择。窗口返回前台时，可请求恢复曾运行的音频设备，保留玩家的暂停和静音设置。真实设备中断与浏览器授权仍需实测。[236 实现范围和待验证项](../decisions/236-selective-bookmarks-and-audio-return.md)

第 235 批读取 UDF 策略 4096 的目录和文件，最多跟随 256 代记录。光盘只读。ASF 中的 VC-1 在转换为 H.264 时保留有效的源画面速率，每帧显示时间仍从 MP4 读取。两项均待托管验证。[235 支持范围和读档验收](../decisions/235-recorded-chapters-and-vc1-timing.md)

第 234 批为直接显示的位图增加局部纹理更新。合成图层和显卡资源重建仍上传整图。虚拟光盘整曲循环时，重采样会从最后一个样本插值到本曲首样本。影片开头先有声音时，预热后的内部定位仍需确认首张画面再恢复原时钟。改动待托管验证。[234 实现与边界](../decisions/234-dialogue-textures-and-disc-loops.md)

第 233 批调整播放中的普通流式 Wave 和虚拟光盘音轨跳转，在原有缓存预算内保留下一段所需的样本。图层影片在画面通知领先媒体时钟一帧时推迟复制。慢速解码、连续换轨和高帧率过场仍待浏览器验证。[233 支持范围与限制](../decisions/233-playing-seeks-and-movie-layers.md)

第 232 批支持所选程序的启动消息映射和脚本使用的归档分隔符。程序内的 `disablemsgmap` 非零时跳过相邻的 `msgmap.tjs`。脚本可以按配置使用 `routes.xp3#route.ks`，播放器项目路径仍写作 `routes.xp3>route.ks`。暂不支持嵌套归档和文件名与分隔符冲突的情况。改动待托管验证。[232 支持范围和限制](../decisions/232-launcher-messages-and-archive-paths.md)

第 231 批支持分卷 ZIP 和 ZIPX 中的原版存档。分卷须一次选齐并确认目录，所选内容仍限 10000 个文件、64 MiB。CUE 一首曲目跨不同采样率的录音时按 44.1 kHz 输出。单声道和双声道相接时输出双声道，暂不混用声道数不同的多声道布局。改动待托管验证。[231 处理方式与证据](../decisions/231-split-saves-and-mixed-disc-audio.md)

第 230 批接入原版启动选项 `-memusage=low`。自动图像缓存上限为零，显式 `-gclim` 仍生效。启动后修改参数只改变脚本读到的值。字形及其阴影合计最多保留 100 项，常规模式为 1300 项，Web 端另限制字形遮罩和键的合计大小。游戏库仍需浏览器允许站点文件读写，空间估算可缺省。改动待托管验证。[230 范围与限制](../decisions/230-low-memory-and-dialogue.md)

第 229 批处理暂停过场换轨与定位等待。转码后带配音的图层影片在整段循环时会重新加载同一片源，可能短暂停顿。压缩 ZIP 或原始光盘扇区中的大影片仍需要浏览器允许写入临时文件。另减少连续声音标签之间的空操作，保留各标签和关闭音源的回调。改动待托管验证。[229 限制和历史记录](../decisions/229-movie-loops-and-label-delivery.md)

第 228 批允许直接启动的光盘游戏在程序目录使用所选 XP3 补丁。补丁只对启动时的光驱和介质生效，手动重新插入同名光盘也会读原盘内容。可用“恢复启动时的光盘”重新启用补丁。光盘仍只读。另修订暂停影片定位和准备播放。改动待托管验证。[228 支持范围与验收](../decisions/228-boot-disc-patches-and-paused-video.md)

第 227 批中，游戏脚本的嵌套函数返回后，未复用的寄存器可继续持有对象。内置类使用独立的寄存器池。Web 会在最外层调用结束时清理这些引用，对象的终结时机与原版仍可能有差异。本批还修订过场换配音、首帧恢复和旋转字幕。以上均待托管验证。[227 范围与原版对照](../decisions/227-returned-registers-and-cutscene-audio.md)

第 226 批处理压缩发行包里的分卷 XP3、隐藏窗口后的滚动位置、旋转文字装饰、流式配乐和 MIDI 总音量。定位到分片影片的解码起点时，部分浏览器会呈现该分片的首幅同步画面，画面时间可能晚于请求时钟。只对未使用编辑列表且有明确同步样本的轨道处理这种情况。修订等待托管验证。[226 限制与验收](../decisions/226-packaged-chapters-and-media-seeks.md)

第 225 批修订从游戏库重开光驱根目录的游戏、读取压缩镜像内的章节、从只含部分字段的书签恢复 KAG 剧情、按钮文字间隙的命中判断、配乐跳转及 VC-1 末帧时间。第 223 批原版和 Web 的两项对象释放差异仍在。第 224、225 批待验证。[225 限制与验收](../decisions/225-disc-reopen-and-cutscene-timing.md)

第 224 批可从 ZIP、ZIPX 或自解压 ZIP 中选取 XP3 补丁，保留分卷路径与游戏库的补丁选择。另修订 KAG 宏字典属性、按钮被隐藏或禁用后的鼠标捕获，接入 CUE 中的 Microsoft ADPCM 音轨。新增行为等待托管验证。[224 使用方法、限制与对照](../decisions/224-packaged-updates-and-choice-controls.md)

第 223 批处理 KAG 宏转发标签属性、暂停时定位条件配乐、影片跳帧与切换配音。旧 AVI、MPEG 和 WMV 的颜色推断仅用于部分没有颜色声明的格式。托管转档主报告通过 25/26 项，VC-1 末帧晚了 20 毫秒。原版图层与转场 178/178 项匹配，KAG 152/154 项匹配。[223 实现、限制与原版对照](../decisions/223-kag-macro-routes-and-cutscene-recovery.md)

游戏文件夹通过拖入或目录句柄载入时会保留空子目录。游戏库记录目录路径，因此关闭原始目录后仍能在游戏里浏览先前未使用过的书签目录。浏览器只提供文件列表时，可还原随文件出现的目录。第 221 批等待托管验证。[文件夹导入与存档验收](../decisions/221-loose-game-folders-and-first-bookmarks.md)

ZIP 读取器已接入 Zstandard 方法 93 和旧编号 20，覆盖发行包和桌面存档。普通整文件读取上限为 64 MiB，大成员可分段访问，解码帧窗口上限为 64 MiB。第 219 批等待托管验证。[实现与验收](../decisions/219-zstandard-releases-window-focus-and-music-seeks.md)

ZIP 读取器已接入 LZMA（方法 14），供游戏发行包和桌面存档使用。整文件读取上限为 64 MiB，更大的成员可以分段读取，首次读取需完成成员 CRC 校验。当前实现的有效字典上限为 32 MiB。第 209 批另修订了多标签页导入同名存档和 MIDI 音量，托管结果待回收。[第 209 批范围与证据](../decisions/209-lzma-games-save-imports-and-midi.md)

原版 KRKR2 中，如果转场在脚本设置 `System.eventDisabled=true` 期间结束，画面仍会切换，完成通知会被丢弃。恢复事件后，等待这条通知的 KAG 剧本仍停在 `[wt]`。第 207 批据此修订 Web 转场，并用允许点击跳过的场景验收玩家能否接着读下去。原版行为已有托管记录，Web 结果待回收。[第 207 批原版对照与游玩验收](../decisions/207-hosted-build-and-stock-gameplay.md)

自动模式可按入口脚本识别自行命名的 XP3，也可显式选择 ZIP 中某个 XP3。第 206 批同时处理分片 MP4 中轨道间继承样本地址的情形。新增行为等待 GitHub-hosted Actions 验收。[实现范围与历史报告](../decisions/206-named-xp3-and-fragmented-movies.md)

ZIP 或目录中的游戏可以与单独导入的 XP3 补丁一起启动。玩家选择的补丁按原名放入程序目录，原版 KAG 按自己的编号规则读取。游戏库沿用保存时选定的补丁。第 205 批同时接入 Windows-1250 和 Windows-1254，并修订自定义转场时钟和条件配乐的起播，等待托管验收。[外置补丁与游戏验收](../decisions/205-external-kag-patches-and-playback.md)

ZIP 读取器已接入 BZIP2 成员（方法 12），覆盖游戏资源、游戏库重开和桌面存档导入。单次整文件读取沿用 64 MiB 上限，更大的资源可通过分段接口读取。第 204 批同时修订 KAG 转场等待和 MIDI、CDDA 配乐循环，等待托管验收。[实现范围与托管验证](../decisions/204-bzip2-games-transition-events-and-music.md)

单区段 Nero NRG 游戏盘现可直接导入，也可放在 ZIP 发行包内。数据轨沿用 ISO 9660、Joliet 或 UDF 读取器，游戏可按原轨号播放立体声 CD 音轨。启动、换盘、配乐和刷新后读档已加入第 203 批托管验收。[NRG 实现范围与验证记录](../decisions/203-nero-discs-name-entry-and-cutscenes.md)

游戏盘可通过 ISO 9660、Joliet 或 UDF 文件系统启动。UDF 使用 2048 字节逻辑块，可读取物理、可替换及元数据分区。本批新增顺序刻录盘的虚拟分区，按最新 VAT 读取目录、文件和卷名。UDF 1.50、2.01 的独立制盘与游戏读档验证待托管结果。[刻录盘范围及验收](../decisions/193-recordable-discs-movie-choices-and-save-migration.md)

第 186 批增加单区段 CloneCD 扰码数据轨、CUE 的 MP3 音轨读取，以及菜单快捷键与普通游戏按键的分派。新行为等待同批托管结果。[186 实现与托管证据](../decisions/186-disc-sectors-and-game-controls.md)

第 185 批加入大型远程游戏的日期版本校验和 Wave 的双扬声器空间音效。第 173 批 Firefox 的字幕报告确认页面和 Worker 的字体度量不同，新验收使用独立 Worker 生成参考画面。[185 实现与托管证据](../decisions/185-dated-game-downloads-and-playback.md)

第 184 批支持独立选择 ISO 主目录文件名和卷标编码，游戏库会保存这项选择。普通图层淡出和同通道 MIDI 叠音的修订也待托管验收。[184 实现与托管证据](../decisions/184-oem-disc-names-fades-and-midi-notes.md)

第 183 批接入单区段、未扰码的 CloneCD 2／3 光盘。游戏库和运行中换盘可读取 CCD 与同名 IMG，游戏脚本可读取数据轨、播放立体声 CD 音轨。影片换轨与图层双击也有修订，等待托管验收。[183 实现与托管证据](../decisions/183-clonecd-disc-playback-and-input.md)

第 182 批支持在游戏的打开对话框选取设备文件，之后可在游戏存档目录另存。进入模态时的阅读区焦点，以及 5.0、6.1 等 Vorbis 音轨的声道位置已修订，等待托管验收。[182 实现与托管证据](../decisions/182-device-bookmarks-modal-focus-and-vorbis.md)

第 181 批支持 Windows-949 和 Windows-1251 游戏文本及 ZIP 文件名，CUE 编码可单独保存。图层焦点返回值和普通流式 Wave 起播也已修订，等待托管验收。[181 实现与托管证据](../decisions/181-localized-discs-focus-and-wave-startup.md)

第 180 批接入大于 128 MiB、只能分段读取的影片，修订原版 KAG 的滚轮输入和流式音频定位。影片需要浏览器提供足够的临时存储空间。新增行为等待托管验收。[180 实现与托管证据](../decisions/180-large-cutscenes-and-story-input.md)

第 179 批为 Windows Media 9、VC-1 和 WMA Professional 增加解码，并根据 MOV、MP4 的音视频样本描述选择播放路径。命名书签双击和 GS 打击乐声部也已接入，等待托管验收。[179 实现与托管证据](../decisions/179-windows-cutscenes-and-named-bookmarks.md)

第 178 批接入 UDF 2.50 元数据分区及其镜像，并优先通过可挂载的 UDF 目录查找桥接盘上的文件。播放器增加旧版备份目录迁移，媒体修订涉及条件循环配乐和首帧恢复后的暂停时钟。结果待托管验收。[178 实现与托管证据](../decisions/178-metadata-discs-and-game-restoration.md)

第 177 批支持双语 MPEG 的 AC-3 与 DVD LPCM、Windows DIB 过场、已存储 XP3 成员的非连续片段，以及游戏可选的 Wave 四声道扩展。新增功能等待托管验收。[177 实现与托管证据](../decisions/177-bilingual-cutscenes-and-native-saves.md)

第 176 批加入 UDF 可替换分区读取，浏览器可拼接分散在镜像中的已记录文件段来播放大过场，并支持拖入游戏和脚本释放 Wave 播放缓冲。新增行为等待验证。[176 实现与托管证据](../decisions/176-rewritable-discs-and-game-imports.md)

第 175 批为 AVI 增加 Microsoft Video 1、DivX 3、IMA ADPCM 和 Microsoft ADPCM 解码。触屏跨控件拖动时，原版游戏的单击使用按下位置，抬起使用释放位置。这些行为等待托管验证。[175 实现与托管证据](../decisions/175-avi-touch-and-library.md)

第 174 批支持 CUE 音轨的 FLAGS PRE 标记，旧过场转换会将音轨起点前的延迟写为静音采样。新增行为等待托管验证。[174 实现与托管证据](../decisions/174-story-history-and-disc-audio.md)

第 173 批在触屏按下前把实际接触位置交给鼠标驱动的游戏，并让影片在浏览器能定位的最早位置接收首帧。新增行为等待验证。[173 实现与托管证据](../decisions/173-touch-choices-and-movie-start.md)

第 172 批按 `-fszoom` 配置选择全屏缩放与居中裁切，游戏可从外置设置文件读取选项，普通 WAVE 在非整数采样位置按循环或跳转后的素材插值。新增行为等待托管验证。[172 实现与托管证据](../decisions/172-fullscreen-options-story-input-and-wave-loops.md)

第 171 批让脚本通过 `System.readRegValue` 读取玩家指定的游戏设置，并补齐 KAG 菜单访问键与 MIDI 乐谱内的主音量变化。新增兼容行为等待托管验证。[171 实现与托管证据](../decisions/171-game-registry-menu-keys-and-midi-volume.md)

第 170 批为只有 UDF 文件系统的游戏 DVD 增加卷标、目录和资源读取，接入直接启动、按盘符取文件和换盘。实现范围为单卷、2048 字节逻辑块和 Type 1 物理分区。UDF 1.02、2.01 独立制盘及实际游玩结果待托管验收。[170 实现与托管证据](../decisions/170-udf-game-dvds-and-offline-release.md)

第 169 批允许在同一盘符更换剧情盘，或弹出后恢复启动时的光盘。已经启动的游戏与存档保持在当前会话。字体阴影和描边支持原版 KAG 使用的强度 512。新增行为等待托管验证。[169 实现与托管证据](../decisions/169-live-disc-changes-and-kag-outlines.md)

第 168 批让 ZIP 发行的游戏读取同次导入的外置 ISO、CUE 或另一份 ZIP 中指定的盘片。KAG 宏属性现在可在内置控制标签执行前更新剧情状态。普通 WAVE 自然播放结束后，停止回调可读取归零的位置。这些行为待托管验证。[168 实现与托管证据](../decisions/168-companion-game-discs-and-story-callbacks.md)

第 167 批把 ZIP 内的 ISO 或 CUE 数据轨接入游戏启动与游戏库。明朝字体可用日文或英文名匹配同一字族。多声道 WAVE 混音开始按文件声明的扬声器位置分配对白和环绕声。新增行为等待托管验收。[167 实现与托管证据](../decisions/167-packaged-game-discs-fonts-and-speakers.md)

第 166 批支持从含 KRKR2 项目的 ISO 或 CUE 数据轨直接启动，包括盘中子目录的 XP3 与补丁。光盘路径只读，默认存档目录位于浏览器内。图层影片在交付目标帧后触发剧情提示，新增行为等待托管验收。[166 实现与托管证据](../decisions/166-bootable-game-discs-and-movie-cues.md)

第 165 批接入 ISO 9660 和 Joliet 文件目录。游戏能从已绑定盘符或注册的自动搜索目录读取光盘内的文件，包括打包素材。游戏库保留单个 ISO 或 CUE 的绑定。分段 MP4 更换音轨时的时长修订同批待验。[165 范围与证据](../decisions/165-disc-files-and-fragmented-movies.md)

第 164 批的 `Storages.searchCD` 按卷标返回导入光盘的盘符，支持 CUE 数据轨的 ISO 9660、Joliet 卷标，也可为导入的盘手动指定卷标。按盘符直接读取镜像内的游戏文件仍待实现。换轨淡出、按有符号字号选择预渲染字体和过场第一帧定位同批等待托管验收。[164 兼容范围与证据](../decisions/164-disc-volumes-fades-and-game-rendering.md)

第 163 批接入 MPEG-2/MP2 节目流和 XVID 标记的 MPEG-4 Part 2/MP3 AVI，修订长 Ogg 配乐跳转时的预读与图层影片的帧回调。本批结果待托管验证。[163 实现与托管证据](../decisions/163-movie-playback-music-and-save-verification.md)

第 162 批修正了 KAG 转发属性后的选章顺序，并按裸 MPEG-1 视频的实际帧率生成过场时钟。[162 实现与托管证据](../decisions/162-game-routes-and-movie-timing.md)

第 161 批增加可保存到游戏库的 CD 盘符映射与 AIFF 整数、浮点音轨播放，修订普通 WAVE 音频块选择和 KAG 宏字段的写入行为。新增实现等待托管验证。[161 兼容范围与证据](../decisions/161-disc-music-wave-and-kag-setters.md)

第 160 批可从带说明文件的 ZIP 发行包启动，也可将桌面备份 ZIP 中指定目录的内容导入当前游戏的存档位置，并修订 KAG 宏参数与交互配乐的行为。新增行为等待托管验收。[160 兼容范围与证据](../decisions/160-save-folders-kag-parameters-and-wave-flags.md)

第 159 批加入 ZIP 方法 9，支持从此类发行包读取游戏，以及导入用该方法压缩的原版存档。Ogg 配乐可借助页索引跳转，预渲染 TFT 字体采用 65 级覆盖度混合。新增行为等待托管验收。[159 范围与验证](../decisions/159-deflate64-games-vorbis-seek-and-text.md)

第 158 批在自动模式下可从 ZIP 格式的自解压 EXE 读取游戏，并支持含 WMV1／WMV2 视频的 ASF 过场。字体度量按脚本是否取用结果决定是否更新文字尺寸缓存。新增行为等待托管验收。[158 范围与验证](../decisions/158-executable-zip-windows-media-and-font-calls.md)

第 157 批支持暂停后从此浏览器内另一版本的存档目录复制文件，默认保留当前版本的同名文件。图层影片按每帧回调执行后的标记触发时间点，图层空文本高度跟随位图最近一次度量。新增行为等待托管验收。[157 范围与验证](../decisions/157-game-version-saves-and-playback.md)

第 156 批支持按字节分卷的 XP3／ZIP 和 PKZIP 编号磁盘，库中保留原分卷。相对入口可以指向发行目录内的子目录。新图层使用日文原版默认字体及字号，MIDI 旋律声道可以切换单音与复音。新增行为等待托管验证。[156 兼容范围与证据](../decisions/156-split-game-archives-default-font-and-midi.md)

第 155 批接入游戏 TTC／OTC 合集中的字体家族、字重和纵排成员，修正 KAG 嵌套条件书签读回后的路线，并按旧 Windows GS 行为处理 MIDI 复位与重播时的左右声像。新增实现等待托管验证。[兼容范围与历史结果](../decisions/155-font-collections-conditional-saves-and-midi.md)

第 154 批为远程游戏入库提供经过校验的分块续传，支持刷新或换标签页继续。KAG 属性表达式可以在读取当前标签时读取下一条记录。后台 WAVE 播放支持发行配置中的失焦条件及音量百分比。以上新增行为仍待托管验收。[实现与限制](../decisions/154-remote-downloads-script-cursor-and-background-audio.md)

第 153 批接入混合模式影片的四项调色、范围和步长，普通模式与未打开的影片按原版返回 −1。剧情脚本可在同一标签的后续表达式中读写前面已解析的字段。图层的图像持有与修改标记接受原版布尔值，WAVE 声音可按游戏选项转为 16 位，并保留原声道或合成单声道。以上行为等待托管验收。[实现范围与原版依据](../decisions/153-live-tag-attributes-and-media-controls.md)

第 152 批为 MPEG-1 节目流／基本流和部分 AVI 接入独立 WebAssembly 转换，输出 H.264/AAC MP4 后进入现有影片控制与图层呈现。仅支持列出的编解码器，输入和输出各限 128 MiB，单次转换最多五分钟。转换采用有损编码，原版 DirectShow 的像素与音频等价尚未验证。同批修正 ZIP 自定义入口识别，游戏库仍以已保存的目录和入口为准。新增行为等待托管验证。[152 范围与验收](../decisions/152-legacy-movies-and-zip-entry.md)

第 151 批调整 KAG 书签属性的读取与应用顺序、Windows 立绘的变换采样、对白字体的候选顺序和 MIDI 配乐的通道音高。TJS 脚本现在按原版数值 `0x10` 解释 `stRefNoClip`。曾写死 Web 扩展滤镜数值的脚本可以改用具名常量。本批行为等待托管验证。[151 范围与数字兼容说明](../decisions/151-bookmark-restore-and-game-rendering.md)

第 150 批支持在已载入的 KAG 剧情中恢复只指定章节标签的书签，并校正游戏选择项的鼠标点击和 WAVE 的循环范围。这些行为等待托管验证。[150 范围与验收](../decisions/150-kag-bookmarks-mouse-and-wave.md)

第 149 批增加本地与远程发行目录的子目录识别，修正脚本控制的画面重绘和 MIDI 重播时的乐器选择。这些行为等待托管验证。[149 范围与验收](../decisions/149-wrapped-directories-paint-and-midi.md)

第 148 批加入远程多文件游戏目录，支持保存至浏览器游戏库。图层可见性、可点击性和键盘焦点按原版解释脚本值，MIDI 播放加入了模块复位后的等待。新增行为等待托管验证。[148 范围与验收](../decisions/148-remote-games-layer-options-and-midi-reset.md)

第 147 批按游戏注册顺序匹配补丁中的大小写文件名，保留 KAG 到达剧情末尾时已有的标签数据，并调整了 MIDI 换曲和音量渐变的时序。新增行为等待托管验证。[147 范围与验收](../decisions/147-game-patches-scenario-end-and-midi.md)

第 146 批为无 BOM 的 TJS 与 KAG 加入游戏级编码选择。普通鼠标单击采用按下位置，无扬声器标记的六声道 WAVE 按原版次序播放。新增行为等待托管验证。[146 范围与验收](../decisions/146-game-text-mouse-clicks-and-wave-speakers.md)

第 145 批为旧 ZIP 发行包和存档接入日文、简体中文和繁体中文文件名编码，游戏库重开时恢复选择。图层影片等待真实准备帧，高上升部字体能保留完整的字幕装饰线。新增实现等待托管验证。[145 范围与验收](../decisions/145-zip-file-names-video-prepare-and-text.md)

第 144 批支持多个程序并存时识别内嵌 XP3 游戏，保留嵌套 KAG 宏中的实数类型，并交付 WAVE 曲尾的 SLI 标签。新增行为待托管验证。[144 范围与验收](../decisions/144-combined-games-macro-values-and-audio-cues.md)

第 143 批修正立绘缩放与旋转的取样、KAG 非 ASCII 宏名与参数名的识别，以及 Wave 暂停和循环的 TJS 布尔转换。新增行为待托管验证。[143 范围与验收](../decisions/143-game-sprites-script-names-and-sound.md)

第 142 批为大过场影片接入文件切片、游戏库文件的分块校验和 MP4 元数据选轨。本地文件视图总计最多 2 GiB。从 HTTP 范围源拼出的影片需要在播放前完整读入，缓冲源总计最多 128 MiB。新增实现等待托管验证。[142 范围及限制](../decisions/142-large-game-movies.md)

第 141 批支持影片打开前设置分段循环，负起点可回到开头，非正结束帧会停用该回环。浏览器按毫秒定位时可以识别覆盖该时刻的视频样本，隐藏影片等待首帧时使用独立呈现区域。实现等待托管验证。[141 影片范围](../decisions/141-video-playback.md)

第 140 批的游戏会话从已关闭的图像缓存启动。游戏启用 `gcsAuto` 时才采用启动配置的上限，后续可通过脚本改限、清除或关闭缓存。Web 自动档固定为 64 MiB。新增行为等待托管验证。[140 范围与验收](../decisions/140-game-graphics-cache.md)

第 139 批接入游戏 EXE 的内嵌启动设置，支持按配置保留新图层的遮罩，并让旧脚本按指定规则求值和读写属性。新增行为待托管验证。[139 范围与验收](../decisions/139-embedded-game-options-and-script-modes.md)

第 138 批支持游戏程序旁的 `.cf` 和存档目录的 `.cfu`。游戏可以从设置中读取剧情路线、图像解码选项和实际存档位置，游戏库重启时会再次读取。新增行为待托管验证。[138 配置与验收](../decisions/138-game-startup-configuration.md)

第 137 批修正淡化图层组中独占区域的亮度，支持游戏用非零小数开启 KAG 剧情标签和忽略换行，并保留因文件名参数错误而未能切换的旧影片。新增行为待托管验证。[137 实现与验收](../decisions/137-layer-groups-parser-flags-and-movie-open.md)

第 136 批可以在相同游戏的桌面版与浏览器之间转移原版存档，并按原版语义处理动态生成的章节和影片提示点。第 132 批的原版介绍游戏已完成六条浏览器路线。新增存档迁移与原版 Windows 读回仍待托管验证。[136 实现与验收](../decisions/136-native-saves-scenario-loading-and-video-cues.md)

第 135 批让画廊和菜单可以重复使用大型图片，改动其中一页时才复制对应的颜色与遮罩或点击区域。KAG 宏开始保留对象和绑定方法的身份，普通 Wave 平滑跳转在前后两段分别混音。本批实现待托管验证。[135 实现与验收](../decisions/135-shared-game-layers-macro-values-and-wave-loops.md)

第 134 批可在自动识别模式下把单个 ZIP 当作游戏发行目录，保留包内 XP3、补丁、散装音乐与存档位置。压缩成员支持经过完整首读 CRC 校验的范围读取。游戏库保存原 ZIP 和所选目录，刷新后沿用同一游戏身份。MIDI 音量与淡出改用原版的整数级数，独立原始 MIDI 输出不受某个音乐对象的音量影响。仅支持已有的 ZIP 存储／deflate 与未加密 XP3 范围，不表示任意多层归档、加密包或原版 MIDI 音色已兼容。新增行为尚待托管验证。[134 兼容范围](../decisions/134-zip-distributions-midi-and-game-playback.md)

最新取回的 131 版介绍游戏路线为 **5/6 通过**。Firefox Asyncify 已完成存读档和刷新恢复，但等待第四页返回主菜单时超时。Chromium、WebKit 的两个后端及 Firefox JSPI 通过。132 和 133 两版仍在等待运行，134 尚无结果。原有通过、失败、跳过及未报告记录均按各自提交保留。

第 133 批让使用 `saveMacros=false` 的游戏读回书签时保留当前宏定义。截取画面和软件绘图设备现在按原版的整行运算合成透明层，BMP 编码期间可以暂停或停止。Wave 毫秒定位和超出声音长度的位置赋值也纳入原版对照。[133 兼容范围](../decisions/133-game-bookmarks-captured-alpha-and-sound-seeks.md)

第 132 批按原版滤镜生成 KAG 存档缩略图，修正 `[emb]` 显示方括号和表达式切换剧情后的续读位置。Wave 音量与左右声像接入原版的分贝换算。两种已测头版本的有损 ERI 现在均按原版拒绝 Gamma 编码。缩略图 BMP、实际剧情点击和浏览器混音输出等待同一提交的托管验收。[132 兼容范围](../decisions/132-game-thumbnails-embedded-text-and-wave-volume.md)

第 131 批修正重叠菜单的显示与输入次序、KAG 在同一宏调用深度复用参数字典、Wave 换轨时继续执行淡变，以及多级基类名的字节码导出。130 的原版 ERI 差分已取得三种作者工具有损图片的像素，另有五个输入在原版初始化阶段被拒绝。[131 兼容范围](../decisions/131-layer-order-macro-arguments-and-wave-reopen.md)

第 130 批调整 TJS 长小数和实数常量的字节码读写、投递到窗口的键盘事件、带有符号黑白点的图层调色，以及暂停影片定位时的画面确认。新增原版保存数值与有损 ERI 画布对照，结果等待托管运行。[130 兼容范围](../decisions/130-decimal-values-dct-and-game-input.md)

第 129 批支持在原样与 zlib 混合分段的 XP3 成员上前后定位，覆盖超出整文件读取预算的游戏声音。透明图层快照沿用源层的像素格式，声音打开失败保留当前播放，MS PMincho 缺失时使用命名的衬线字体回退。新实现等待托管验证。[129 兼容范围](../decisions/129-compressed-xp3-and-playback.md)

第 128 批增加第 9 版 DCT ERI 的 RGB、透明图像及灰度遮罩，并接入 Wave 的原始采样率恢复和确认窗口的绘图设备。125、126 的原版介绍游戏在 Chromium 与 WebKit 的已测路线符合预期，Firefox 的结果仍有差异。新增行为等待同一提交的托管验证。[128 兼容范围](../decisions/128-draw-device-eri-and-wave.md)

126 已取回原版书签跨引擎读档证据，源码及字节码会话都继续完成了对应剧情。第 127 批修正系统粗体的测量和绘制，为透明、加算透明图层接入原版转场运算。原版介绍游戏的完整菜单、分页与刷新读档仍在验收中。[127 兼容范围](../decisions/127-game-bookmarks-text-and-transitions.md)

第 126 批恢复 KAG 跳转与调用回调后的剧本位置，新增转场选项读取顺序、100 像素滚动边界和 Wave 声音坐标的对照。声音实现覆盖原版默认立体声模式，可选 DirectSound3D 声场仍待实现。本批等待 GitHub 托管结果。[126 兼容范围](../decisions/126-kag-routing-transitions-and-wave.md)

第 125 批让 KAG 条件和属性表达式按原版读取全局变量，并将扩展 WAVE 的有效位数、脚本报告时长和可播放的实际采样区间分别处理。暂停影片的定位先登记新帧回调，仍须核实新的提交记录和所选时钟。以上行为等待同一提交的托管复验。[125 兼容范围](../decisions/125-kag-expressions-wave-and-video.md)

第 124 批增加导入 CUE 的 CD 音轨，改善原版介绍样例缺少指定字体时的排版，修复可选图像查找误读其他资源和中断启动后遗留画布。第 122 批已有两款浏览器的 KAG 模板验收通过，本批的介绍样例剧情、音轨播放和图像回归待托管验证。[124 兼容范围](../decisions/124-kag-layout-storage-and-cdda.md)

第 123 批增加原版 `KAGParser` 宏参数字典的书签读写、跨解析器的剧本缓存和原版标签错误消息。游戏音频增加 SLI 条件选择和直接 MIDI 输出的字节与等待规则。托管验收将原 SDK 实际写出的书签交给同批 Web 播放器。实现提交为 `63602e7d7f1444668d528fa48c55a2e680ca3576`，首次登记为等待运行。122 的 ERI 手工及作者工具场景分别 49/49、10/10 匹配，MIDI 文件打开场景 8/8 匹配。[123 兼容范围](../decisions/123-kag-bookmarks-and-game-audio.md) · [123 全套验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45486961680)

第 122 批的播放器接入无损算术 ERI，支持帧 1、4 的真彩色和帧 2 的 8 位灰度／索引图。MIDI 增加打开文件时的原版错误消息、零值节拍的恢复和分段音源重置。当前原版逐像素证据来自 121 的 46 个 ERI 场景。122 的完整实现提交为 `03ebffb4dde2acc451a1ac5c1d76cced5ffe01ba`，首次登记为运行中。[兼容范围与验收](../decisions/122-eri-arithmetic-and-midi.md) · [122 全套验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/45482636479)

第 121 批完整提交为 `894f62165b9cc848b30aba1453be4c754329fe56`，全套验证首次登记为排队中。[Actions 45478711947](https://github.com/fenghengzhi/krkr2-web/actions/runs/45478711947)

第 121 批接入无损 Huffman ERI 的真彩色帧 8 和索引帧 2。Windows 原版对照和浏览器验收覆盖这两种编码，并新增使用发行样例原包的 KAG 路线。120 的 27 个 SDK 场景全部匹配，涵盖调色板、灰度、真彩色、透明度和省份图拒绝。整套应用因 PNG 参数类型错误跳过下游验证，这处错误的修复随本批验证。[121 实现与证据](../decisions/121-eri-huffman-and-kag-intro.md)

120 实现提交为 `a1967b78e9280c7a9591d1ca1f15c61e1c552a73`，全套验证首次登记为排队中。[Actions 45475659242](https://github.com/fenghengzhi/krkr2-web/actions/runs/45475659242)

第 120 批已为播放器增加无损 Run-length Gamma ERI 帧 1／4 的 RGB 和 RGBA 加载。按原版规则还原透明像素、伴随遮罩及图像方向，新增 Windows SDK、浏览器和 KAG 验收，结果待回收。算术、Huffman 及有损 ERI 仍待实现。上一批的 8 位 ERI、PNG 和 JPEG 独立对照作业已报告成功，整套应用在取回时仍未给出结果。[120 实现与验证范围](../decisions/120-eri-truecolor.md)

119 实现提交为 `7670f09f7c637a41cb8a86b21d7ab0cdb4d7ae2a`。全套验证首次登记为运行中，尚无本批通过结论。[Actions 45473097908](https://github.com/fenghengzhi/krkr2-web/actions/runs/45473097908)

第 119 批增加 8 位 ERI `ImageFrm` v2 的 RL-MTF-G 解码，覆盖无 alpha 调色板图、灰度图、正负高度及伴随遮罩。真彩色 ERI 和其他压缩架构仍待实现。选定格式的 PNG 加载已按原库区分实际解码用透明数据和成功登记的 tRNS 信息。新实现尚待托管核验。[实现与限制](../decisions/119-eri-png-and-hosted-codecs.md)

第 118 批已提交至 `0ff9f1080ac82bb37258ddb96aa6045b40e284e0`。首次登记时托管运行已开始，尚无结论。下次批量回收结果。[Actions 45469186113](https://github.com/fenghengzhi/krkr2-web/actions/runs/45469186113)

第 118 批将播放器通过 `.jpg`、`.jpeg` 和 `.jif` 加载的游戏图像接到独立 IJG 6b 内核。灰度遮罩请求 JPEG 的亮度输出，损坏文件遵循原数值错误和结束标记恢复规则。当前比较基准是原配置的标量 C 实现，Borland 优化二进制的像素一致性仍待核实。新实现、离线资产和 113 的构建修复均待托管验证。[118 实现与边界](../decisions/118-native-jpeg-and-hosted-build-recovery.md)

117提交 `32a1945fc88b0acccf3aab90ab7f1d7e9548d0fd` 已推送，[Actions 40805119639](https://github.com/fenghengzhi/krkr2-web/actions/runs/40805119639)首次唯一查询为pending／conclusion=null，仅记录身份。新增应用、差分与崩溃对照均尚无执行结论，下批回收，完整非插件目标保持active。

117候选补[PNG调色板行为与托管运行时对照](../decisions/117-png-palette-and-hosted-runtime-controls.md)：索引键保留文件tRNS，palette灰度按原BGR(A)字节三步长转换，无tRNS索引键保定义前缀／Web安全零尾；通用PNG保持。新增15常规Node、每浏览器4定义及30项C对照，均待执行。固定111 runtime双臂诊断独立于主环境，Stop和音轨时钟候选修复保留原断言。

117固定结果：111终态主浏览器109 fail／2 skip，Node旧SIGTRAP证据保留；112另有malloc SIGABRT和14未报告定义，不能与前者合并或按已报pass宣布通过。113–116仍pending，原PNG参考尚无执行。整体非插件目标继续active。

116 提交 `2f22e878502353c9c8e93e72e78c34c7d306ae1e` 已推送，[Actions 40801785412](https://github.com/fenghengzhi/krkr2-web/actions/runs/40801785412) 首次唯一查询为pending／conclusion=null，仅记录身份；新增定义尚无执行结论。下批回收，完整非插件目标保持active。

116 候选补 [原版图像短读错误](../decisions/116-native-image-read-errors.md)：selected BMP／PNG／TLG 的真实源短读进入当前原生 TJSReadError holder，保留结构化原因和已有部分写入；宿主、预算、格式和回调错误保持独立。`nativeMessages:2`，协议42／TJS ABI5保持，新增36常规Node、每浏览器4定义均待托管验证。

116 固定证据中，111的27个旧Node夹具失败已通过，但新的Node WASM JIT SIGTRAP留下8个未报告定义，不能把3673 pass当整批通过。完整core与旧malloc崩溃分开保存；111可信生命周期19/19、KAG96/96，七个主浏览器作业未报告。110已终态failure；112–115仍pending。原失败和未比较范围保留，完整非插件目标未完成。

115 提交 `5784993da5a6e5d48fc0e7cd92ad133ddab57930` 已推送，[Actions 40798634885](https://github.com/fenghengzhi/krkr2-web/actions/runs/40798634885) 首次唯一查询为pending／conclusion=null，仅记录身份；新内核、应用回归和原生差分尚无执行结论。下批回收，完整非插件目标保持active。

115 候选接入 [PNG pull 解压与原始写入阶段](../decisions/115-png-pull-inflation-and-write-phases.md)：实际 App/headless使用独立zlib WASM，IDAT按实际消费检查CRC，主图raw写入和完成后的key／mask绑定分开；暂停、Stop、缓存归属与离线资产接通。新增17常规Node、每浏览器4定义、30项同源C差分，均尚待托管执行。协议42及原ABI保持，图像模块独立ABI1；原二进制身份、palette特殊路径及完整非插件目标仍未闭合。

115固定结果证实110新增52成品缓存定义通过，但110仍有27旧夹具失败和1条启动几何错误；109终态主浏览器136 fail、428未报告。111–114仍pending，原PNG参考未执行。所有历史失败和未比较范围保留，完整目标继续active。

114 提交 `cfd4ed7cc893aba8d17932d6bc84f8c85ddef96f` 已推送，[Actions 40794100263](https://github.com/fenghengzhi/krkr2-web/actions/runs/40794100263) 首次唯一查询为 pending／conclusion=null，仅记录运行身份，候选和新增原生参考尚无执行结论。下批回收，完整非插件目标保持 active。

114 候选修正 [原版 PNG 透明规则与元数据](../decisions/114-native-png-transparency-and-metadata.md)：selected RGB tRNS 不自动透明，元数据按原读取阶段、警告和 signed 转换处理；通用 PNG 路径保持标准行为。新增 **16 常规 Node、每浏览器 4 定义**与固定上游 libpng C 参考，协议 **42** 保持，全部尚待托管验证。流式错误前缀、palette 旧库边界、JPEG 和 ERI 仍有缺口。

114 固定结果中，109 三份主浏览器报告有61 fail、两个第二分片未报告，三浏览器原 KAG 兼容已96/96；110–113仍pending。TLG三条原失败已由trace定位为结果读取问题，菜单Stop RPC和attention启动失败未定位。历史失败和未比较范围保留，完整非插件目标继续active。

113 提交 `2f38ee94b686cbfa487f6137ea44d026af53cd16` 已推送，[Actions 40791060043](https://github.com/fenghengzhi/krkr2-web/actions/runs/40791060043) 首次唯一查询为 pending／conclusion=null，仅确认运行身份，新增定义和候选修复尚无执行结论。下批回收，完整非插件目标保持 active。

113 候选补 [图像加载的部分写入与失败边界](../decisions/113-image-load-partial-writes.md)：主图／mask 失败保留已完成行及原 Layer 中间态，正常处理先于省份调整尺寸／clip；缓存区分活动 partial 与完成结果，保留暂停、Stop 和目的地归属保护。新增 **56 常规 Node、每浏览器 4 定义**，协议 **42** 保持，全部尚待托管执行。PNG 流式错误前缀、JPEG 原生失败进度和 ERI 仍有明确缺口。

113 固定回收确认 108 终态 failure，主浏览器有 138 fail、440 未报告；109 Node 为 **3585 pass／27 fail**，原 62 个失败中 35 个已在同名用例通过。109 可信生命周期 19/19、Chromium／Firefox 兼容各 32/32，主浏览器和 WebKit 兼容未报告；110–112 仍 pending。下轮继续回收和修复，历史失败、取消及未比较范围保留，完整非插件目标保持 active。

112 提交 `22d09757467f30273546eed72255fa8f0d644f01` 已推送，[Actions 40787500591](https://github.com/fenghengzhi/krkr2-web/actions/runs/40787500591) 首次唯一查询为 pending／conclusion=null，仅记录身份，尚无执行结论。下轮回收，完整非插件目标保持 active。

112 候选修正 [托管验证入口与失败证据](../decisions/112-hosted-verification-entrypoints.md)：补字体模块路由，保严格像素比较并增加独立捕获，修复重复 Stop 清理及按后端保留 KAG 结果；没有修改生产代码或新增测试定义，协议 **42** 保持。108 新取两份主报告仍有 48 fail，另三份无报告，109–111 pending。Library 回滚通过、重载后第二次启动失败的勘误已记录；整体目标未完成。

111 实现提交 `de046be70c7a9517e9b9d35a0a8baaf8afcac1d1` 已推送，[Actions 40785212878](https://github.com/fenghengzhi/krkr2-web/actions/runs/40785212878) 首次唯一查询为 pending／conclusion=null，仅确认身份，新增 17 常规 Node、每浏览器四个定义均待执行。下轮回收，完整非插件目标保持 active。

111 候选接入 [浏览器生命周期与几何修复](../decisions/111-browser-lifecycle-and-geometry.md)：失败启动后的面板由页面管理，后台几何有限重试且保留真实宿主错误，退休请求不污染新会话；坐标、拖放、终止存档和异步图像测试按真实调用边界迁移。协议 **42** 和已有 ABI／能力版本保持。候选尚未验证；107 完整及部分主浏览器证据仍有 117 fail、472 未报告，108 Node 有 62 fail，109／110 pending。整体非插件目标保持 active，以下保留历史状态。

110 实现提交 `260cb0aae2ef649b62962618911bbb3fd6698383` 已推送，[Actions 40781763654](https://github.com/fenghengzhi/krkr2-web/actions/runs/40781763654) 首次唯一查询为 pending／conclusion=null，只确认身份，尚无执行通过结论；下轮回收，完整非插件目标保持 active。

110 候选接入 [成品图像缓存](../decisions/110-processed-graphic-cache.md)：原五元 key 在 lookup 前命中，normal 存完成处理的 RGBA 和省份名，其他模式存真实 8 位平面；接完整预加载、LRU、规则尺寸、写图全清与安全失效。协议 **42**，新增 52 个常规 Node、每浏览器四个定义，均待执行。107 已回收的两份主浏览器报告仍有 40 fail，其余三份未报告，108／109 尚未执行；部分目的地写入、JPEG、历史 heap 和完整非插件目标继续未完成。以下保留历史状态。

109 实现提交 `35c1f3f569fa2170196be04b97f5b785f3661eba` 已推送，[Actions 40779041112](https://github.com/fenghengzhi/krkr2-web/actions/runs/40779041112) 首次唯一查询为 pending／conclusion=null，仅记录身份，尚无本批执行结论；下轮回收，完整非插件目标保持 active。

109 候选补 [事件回归与 portable BMP](../decisions/109-hosted-event-regressions-and-bmp.md)：修复私有事件泵污染未绑定 exceptionHandler 的调用上下文、图像替换后的显示矩形／偏移、同回合失活整理顺序，补 CORE／RGB555 原解码。`nativeSystem:6`，协议 **41**；新增 18 个常规 Node、每浏览器八个定义，尚待执行。107 构建通过但 Node 仍 29 fail、主浏览器未报告，108 尚未执行；完整缓存、JPEG、历史 heap 和整体非插件目标继续未完成。以下保留历史状态。

108 实现提交 `3e246bf771af3c2f84a1a4a94679449997a9016c` 已推送，[Actions 40776092450](https://github.com/fenghengzhi/krkr2-web/actions/runs/40776092450) 首次唯一查询为 pending／conclusion=null，尚无执行通过结论。下轮回收，不实时监控；完整非插件目标仍 active。

108 候选接通 [原版图像选择与模式](../decisions/108-native-image-selection-and-modes.md)：后缀决定 handler，normal／grayscale／palettized 分别解码和缓存，伴随图按请求名查找，已核对错误分支进入原生消息。新增 45 个常规 Node、每浏览器四个定义，全部尚待执行。107 run 的固定快照仍 in_progress，应用结果未报告，Win2022 beginMove 一项输入确认前置失败保持。完整 processed cache、部分写入、JPEG 原版精确性、历史 heap 与整体非插件目标继续未完成；以下保留历史状态。

107 实现提交 `ff9a73ed0213b50f03b342d5cb4f3cbb44955629` 已推送，[Actions 40773899535](https://github.com/fenghengzhi/krkr2-web/actions/runs/40773899535) 首次唯一查询为 queued／conclusion=null，只确认运行身份，尚无本批执行结论；下轮回收结果，完整非插件目标保持 active。

107 候选修复 [消息表构建与验证证据问题](../decisions/107-message-build-and-verification-evidence.md)：原消息末尾行注释不再吞掉宏右括号，主构建新增四项早期预检，独立 CMake 构建也检查真实 catalog 语法；菜单崩溃增加双模式、固定三次的原二十四定义诊断及完整 core 保存。当前尚待托管验证，协议 **41** 与已有能力版本保持。

107 回收确认 104／105／106 均 failure。105／106 主 build 取消且无步骤报告，应用 skipped；独立 JSPI 编译日志明确报告宏错误，未执行 sweep。104 五个主浏览器作业合计 **2154 pass、202 fail、2 skip、363 未报告**，Node 独立事件流仍 **3308 pass、157 fail、21 未报告**。菜单 heap 根因、图像 handler／模式／伴随资源与错误合同、其他回归及真实游戏验收继续未完成。完整非插件目标仍 active，以下保留历史状态。

106 实现提交 `e35f394d87b3aa48fd85c0281f9b9a8becd6dc1c` 已推送，[Actions 37368014184](https://github.com/fenghengzhi/krkr2-web/actions/runs/37368014184) 首次唯一查询为 pending／conclusion=null，只确认身份，尚无本批执行结论；结果下轮回收，完整非插件目标保持 active。

106 候选补 [托管回归与原生错误边界](../decisions/106-hosted-regressions-and-text-errors.md)：应用事件泵持有真实私有上下文，原生容器工厂随引擎退休，文本流和全屏方法接入已确认的消息 holder；AVC 名义帧率与展示时间戳分开、参考视频按原容器核对。104 构建通过但 Node／浏览器有失败和缺失，menu-modal 的 native heap 崩溃根因未定；105 尚未报告执行。本批尚待验证，协议 **41**，完整非插件目标仍未完成。以下保留历史状态。

105 实现提交 `34aca0ddc9594618a284d8c1f29eef96eed75898` 已推送，[Actions 37364141321](https://github.com/fenghengzhi/krkr2-web/actions/runs/37364141321) 首次唯一查询为 pending／conclusion=null。仅确认身份，尚无本批执行结论；下轮取回结果，完整非插件目标保持 active。

105 候选补 [原生 TVP 消息与真实异常消费者](../decisions/105-native-tvp-message-consumers.md)，固定原版 138 个 holder 与六个 CONST，迁移已核对的实际错误分支并保留纯格式化和失败原因；新增 `nativeMessages:1`，协议仍 **41**。按原版证据，pending terminate 不会自动关闭 popup，真实关闭后才结束外层执行，Stop 仍立即取消。103 光标 strict 固定范围各 1076/1076、5578 未比较，应用因构建失败跳过；104 应用与光标仍未报告，Win2022 beginMove 有一项调用前标签失败。新增候选没有通过结论，所有消息消费者、历史回归和整体非插件目标仍待完成。以下保留历史状态。

104 候选补 [RandomGenerator 宿主熵与恢复边界](../decisions/104-native-random-and-cursor-evidence.md)，新增 `nativeRandom:1`，协议仍 **41**。102 双 Windows 固定 32px 光标严格比较各 1076/1076，通过范围以对应 profile 为限，5578 未比较保留；103 beginMove 双系统各 7/7。两批应用仍因构建失败未执行，本批修两处 TS 推断和 C# 编译错误，新增候选尚待验证。完整 TVP 消息映射、历史回归与完整非插件目标仍未完成。以下保留历史状态。

103 候选接通 [视频流选择](../decisions/103-video-stream-selection.md)：`enabledVideoStream` 实际选择 MP4 视频组，保留已选音轨、冻结时钟、双 Layer 归属和 Mixer 初始元数据；Stop 防止迟到结果修改画面。协议 **41**、`nativeSystem:5`。101 构建七条诊断本批修订，应用未执行；102 已取回原生栈池双 sanitizer 成功报告，应用／343 光标结果未报告，菜单退出及窗口输入仍有失败。候选未验证，完整非插件目标未完成。以下保留历史状态。

102 候选补 [原生栈池与系统生命周期](../decisions/102-native-pool-and-system-lifecycle.md)：实际回收空闲寄存器块，按原条件自动整理及处理无窗口启动；固定 32×32 光标根据双平台完整平面切换 66 像素分支。协议 **40**、`nativeSystem:5`。100 应用验证因构建失败跳过，原光标仍有 477 严格差异；101 构建未报告，原退出与窗口参考有夹具／前置失败。本批未执行，不计通过，完整非插件目标未完成。以下保留历史状态。

101 候选接入 [System 消息、内存整理与退出语义](../decisions/101-system-messages-compaction-and-termination.md)：原生消息 holder、分级缓存清理及 terminate／exit 的独立行为；协议 **40**、`nativeSystem:4`。仅覆盖实际已注册的原生消息，自动生命周期清理和完整 TVP 消息库存仍待补齐。098 终态主浏览器有 191 失败、86 未报告，Node 仍有 6 失败；099 构建失败后应用验证跳过，100 的构建和 323 光标原件未报告。本批未执行，不计通过，完整非插件目标未完成。以下保留历史批次当时的状态。

100 候选接入 [应用激活与 Layer 整组边界](../decisions/100-application-events-and-layer-bounds.md)：System 回调随真实应用状态动态派发，Layer.setPos 按原版精确四参数提交；补播放中换音轨与无 alpha 光标半尺寸缩放。协议 **40**、`nativeSystem:3`。098 Node 仍有 6 失败，已报告的两份主浏览器报告有 81 失败，另三份主分片未报告；直接 runtime 6/6、原 KAG 96/96 已通过。099 仍无报告，本批尚待托管执行，完整非插件目标未完成。以下保留历史批次当时的状态。

099 候选接入 [Window 文件拖放与窗口回归](../decisions/099-window-file-drop.md)：真实 File／目录能力进入同一输入队列，注册为只读会话资源，保留同名文件、空目录和惰性归档；Window 收到逆序 TJS Array。补取消、事件容量预留与 popup 期间旧 mouseleave 的顺序修复。协议 **39**。097 完整 Node 仍有 32 失败，主浏览器 379 失败、155 未报告；098 build 成功，主要应用结果尚缺。本批尚待托管执行，物理 OS 拖放仍未验证，整体非插件目标未完成。以下保留历史批次当时的状态。

098 候选补[按访问打开归档与回归修复](../decisions/098-lazy-archives-and-regressions.md)：原始容器延迟索引、64 容器 LRU、完整 AutoPath 重建及文件选择器目录 RPC；修复 Window 清理属性读取和重复提交画面。协议 **38**。096 完整 Node 仍有 32 失败，主浏览器 383 失败和 76 未报告；097 构建成功但主应用结果未报告。新增候选尚待托管执行，整体非插件目标未完成。以下保留历史批次当时的状态。

097 候选接入[项目目录、菜单光标与视频音频控制](../decisions/097-project-menu-and-video-audio.md)：启动时固定项目根和可执行目录，以项目身份隔离存档并恢复游戏库；菜单用独立默认光标覆盖，保留逻辑状态与虚拟光标；视频音量／平衡采用原版整千步长衰减，公开读回与实际增益分开。协议 **37**。096 构建成功，可信生命周期 11/11、有界运行时诊断 120 次正常，但主应用验收尚未报告；本批仍待托管执行。惰性归档索引、历史崩溃、严格光标差异与完整非插件目标尚未闭合。以下保留历史批次当时的状态。

096 候选补[归档补丁、临时隐藏光标与视频状态生命周期](../decisions/096-archive-cursor-and-video-state.md)：区分归档裸别名与真实文件，让原 KAG 注册的补丁路径决定查找顺序；临时隐藏光标以真实屏幕坐标及客户区移动恢复；视频重开只保留对象属性，播放速率、音量与混合控制随媒体图重置。会话协议 **36**。095 的两处 Layer 窗口字段类型错误已修；094／095 应用验收均因各自构建失败而未执行，本批也尚待托管执行。整体非插件目标继续未完成，以下保留历史批次当时的状态。

095 候选补[同步窗口更新与视频图层路由](../decisions/095-window-update-and-video-layers.md)：Window.update 与普通绘图采用原版有序队列及重入上限；layer 模式直接改变绑定图层，允许真实 Layer 跨窗绑定并处理可见性回调重入；播放中 seek 完成允许时钟自然前进。094 六条测试类型错误已修，应用验证因旧构建失败仍未执行。093 已报告共享 GPU 多窗口 36/36、CSS 光标 12/12、popup 24/24、兼容 96/96，但整批仍有失败、3 个 Node worker 崩溃和 74 未报告子项。整体非插件范围尚未完成；以下保留历史阶段边界。

094 候选新增[五矩形窗口模型与媒体公开时钟](../decisions/094-window-geometry-and-media-clock.md)：outer／inner setter 分开，真实页面度量客户区与滚动条，绘图和输入采用 viewport／PaintBox，fullScreen 实际与公开 zoom 分离；视频公开 frame／fps／position 与呈现回调独立，overlay／mixer 使用独立客户区锚点。协议 **35**，尚待执行。093 仍 pending，无结果；092 部分验收还有 4 个 Node、47 个浏览器失败，双 183 光标仍有 60 strict 差异。历史堆崩溃、原生视频 seek／旧编码、fullscreen popup OS 定位及整体非插件兼容尚未完成。

093 开发候选加入[共享窗口 GPU、视频画面保留与独立几何证据](../decisions/093-shared-window-gpu-and-video-handoff.md)：多窗口改用一个 Session GPU，换轨以完整 RGBA 和暂停时钟确认旧图，CSS 光标修订边缘采样，均尚待执行。091 固定快照有 2 个 Node 子项失败、11 项未报告及一处堆崩溃，浏览器已报告部分有 48 unexpected，兼容 95/96；092 尚无结果。原生失活新增 Chromium 严格场景，Firefox／WebKit OS 失活仍未验证。完整窗口模型、公开媒体时钟、原生光标差异与非插件目标继续未完成。

092 开发候选加入 [全屏 Window 写入限制与拖动期间的宿主控制](../decisions/092-window-fullscreen-and-move-controls.md)：公开几何／可见性及根菜单 setter 在全屏时拒绝写入，内部退出与用户关闭保持可用；beginMove 保留游戏输入拦截并允许 App Stop。协议 **34**、TJS ABI **5**、字体 ABI **2** 不变。090 内嵌 XP3 的六个 Session、三浏览器共十二个新增场景通过，但完整运行仍有 6 个 Node、39 个浏览器和 1 个兼容性失败。091 固定清单没有应用结果。光标旧 125 样本已严格匹配，新样本仍有 27 差异；本批新增 28 个边界样本待测。完整外框／客户区、媒体时钟及非插件目标继续未完成。

091 开发候选新增 [窗口弹出通知与视频呈现校准](../decisions/091-window-popup-and-video-calibration.md)：`Window.onPopupHide` 的脚本事件、逆序排队、系统键／菜单／应用失活接线，以及媒体和 CSS 光标独立取证。协议 **34**，本批尚待托管执行。089 完整报告仍失败（Node 8、浏览器 61），兼容专项 96/96；090 固定快照仅部分作业完成，应用结果未报告。完整非插件目标尚未完成；后续需继续校准媒体公开时钟、窗口外框／客户区及更多 API。以下保留历史阶段，最新证据以[实现进度](../non-plugin-progress.md)为准。

090 开发候选增加 [EXE 内嵌 XP3、原生光标与窗口捕获](../decisions/090-embedded-xp3-native-cursor.md)：按原版段落边界读取 MZ 内的 XP3，沿用限定路径／存档覆盖；平滑光标改用完整原生平面支持的 Q16 步长，窗口拖动区分子画布与自身捕获丢失。协议 **33**，本批尚待执行。088 已完整回收但失败；089 固定快照构建成功，应用结果仍未报告。旧段落的“未实现”属于历史阶段，不能据此忽略已新增的流式音频、Menu.popup 等实现，也不能把开发候选当成验证通过。最新结果与实际剩余缺口见[实现进度](../non-plugin-progress.md)。

088 开发候选新增 [同步窗口拖动与光标横向精度](../decisions/088-window-begin-move.md)：`Window.beginMove` 的模态泵、实际页面拖动和生命周期，以及有完整原生 plane 支持的 X 步长修订。协议 **33**、TJS ABI **5**、字体 ABI **2**。087 固定快照构建已成功，主应用测试仍在运行且未报告；Windows mask 各 3,770/3,770 匹配，主 strict 仍各 39 差异、1,858 未比较。新增 User32 参考和本批应用候选尚待托管执行；完整非插件目标继续未完成，详见 [实现进度](../non-plugin-progress.md)。

085 开发候选加入 [视频音轨选择](../decisions/085-video-audio-tracks.md)：自包含 MP4 的实际音轨选择、原版方法／可写属性参数语义、保留媒体时钟的候选替换及取消／资源预算。协议 **30**、TJS ABI **5**、字体 ABI **2**；尚未取得执行结果，不宣称无缝切换、所有容器／编码兼容或完整模拟器完成。083／084 已回收的终态均失败；084 的 9 条测试类型错误在本批修订，后续应用测试仍无执行报告。新增 Windows 光标采样只用于判断剩余严格像素差异，不改变原失败。最新状态见 [实现进度](../non-plugin-progress.md)，以下保留历史阶段记录。

084 开发候选加入 [有界音频源与流式播放](../decisions/084-streaming-audio.md)：真实资源范围进入 Worker 的 WAV／Vorbis decoder，再由 AudioWorklet 按需取 PCM 页；源位置、循环标签与滤镜部分输入可等待缺页。协议 **29**、TJS ABI **5**、字体 ABI **2**。Vorbis seek 暂为 O(prefix) 精确重放；ZIP stored 仍先扫描完整 CRC，压缩资源／其他编码保留受限完整回退。当前新增实现尚未取得执行结果。082 完整回归仍失败，083 因测试类型错误跳过应用验证，本批修复后需重验；完整非插件目标尚未完成。最新证据与剩余范围见 [实现进度](../non-plugin-progress.md)。

083 开发候选接入 [真实 Gamepad 与按键查询](../decisions/083-gamepad-key-state.md)：生产 navigator 采样、逐键 neutral／重复、会话输入路由、`getKeyState` 第二参数和按下记录；协议 **28**、TJS ABI **5**、字体 ABI **2**。本批尚未执行。081 的光标 Node 定义已有通过报告，但整批仍失败；082 固定快照的文件接受与 ANI 时间元数据已匹配，像素缩放仍有严格失败，常规应用结果当时尚未报告。最新状态以 [实现进度](../non-plugin-progress.md) 为准；完整非插件目标、实际硬件映射／时序、长音频和多音轨等范围尚未完成。

082 开发候选接入 [光标选择顺序、原生热点与解码并发边界](../decisions/082-cursor-selection-decode-budget.md)：先选再解码、矩形排序、DWORD 热点及单个活动解码流程，协议 **27**、TJS ABI **5**、字体 ABI **2** 不变。081 快照已证明 build success、可信生命周期 7/7；两 Windows 严格加载比较各有 48 个 draw mismatch 和 2 个接受差异，其他应用用例当时尚未报告。082 修订尚待托管验证，平滑缩放／mask、零 rate 时间策略与整体非插件范围仍未完成。完整证据、原始失败和后续状态以 [实现进度](../non-plugin-progress.md) 为准；以下保留历史阶段记录。

081 开发候选正在 `codex/migrated-window-attention` 接入 [光标原生文件加载](../decisions/081-cursor-native-loading.md)：固定桌面配置的逐帧选图、32×32 缩放、热点及完整 ANI 保留，协议 **27**、TJS ABI **5**、字体 ABI **2**。32 位平滑量化、完整目录接受语义和零 rate 计时仍未闭合，未合入 main。080 的 Windows 限定比较各 170/170，但应用 build 类型检查失败使 Node／浏览器测试 skipped；不能将其写成应用验证通过。最新候选、历史证据与完整非插件缺口以 [实现进度](../non-plugin-progress.md) 为准；下文保留各历史阶段当时的边界。

075 开发候选新增 [Layer 脚本光标写入](../decisions/075-layer-script-cursor.md)，用于原 KAG 键盘链接导航。页面内可见虚拟光标、正常 hover 事件和真实鼠标接管正在整合，协议候选 24；尚未验证，整体非插件范围未完成。074 的运行在下一批首次取回时仍有作业未结束，已完成部分有失败；完整状态见 [实现进度](../non-plugin-progress.md)。以下历史已验证版本保持原边界。

开发候选状态（2026-10-05）：058–074 非插件功能继续在 `codex/migrated-window-attention` 集成，最新包含 [Web 文本帮助](../decisions/074-web-help-plan.md)，协议 23、`nativeHelp:1`。上一批 [37163692990](https://github.com/fenghengzhi/krkr2-web/actions/runs/37163692990) cancelled 且有失败、Node 未报告范围，当前候选不能称为完整验证或合入 main。下一批完整 Tests 纳入同次构建的原 KAG 兼容验收；进度与未解决项见 [非插件实现进度](../non-plugin-progress.md)。下面的已验证组合属于原先版本。

当前已验证组合包含协作式 `MenuItem.popup`、Window 隐藏关闭查询校准、Layer.drawText／Font 参数与空操作语义，以及 crossfade／universal 的 opaque 定点像素核。菜单保留 TJS 调用栈并允许 Timer 和子模态工作，选中通知在返回后投递；原版 SDK 已确认单独 N 标志仍通知，仅 R 抑制。会话协议 **11**、TJS ABI **5**、字体 ABI **2**，内核提供 `nativeReleaseState: 1`。 实现与边界见 [052](../decisions/052-modal-scopes.md)、[056](../decisions/056-layer-text-semantics.md)、[057](../decisions/057-opaque-transition-kernels.md)。

[完整回归 35001345784](https://github.com/fenghengzhi/krkr2-web/actions/runs/35001345784)在精确提交 `34367abda6a4519d54fa1ff8daae3b7776b20cb8` 通过 **1,756 项 Node、1,146 项浏览器和 6 组直接运行时**，14 个作业全部成功，零失败、取消、跳过或重试。浏览器包含 1,023 项常规、57 项游戏库、59 项 PWA 和 7 项可信生命周期。

[兼容检查 34997605307](https://github.com/fenghengzhi/krkr2-web/actions/runs/34997605307)在 `6678d6e` 使用构建 `34997020864` 通过 **78 项原 KAG／旧 ABI 检查**。从该提交到 `34367ab` 只修改测试与文档，应用及内核源码相同；这是同源码的另一构建证据，不冒充最终回归的同次构建。

已测应用以 `85414d3` 合入 main；合入与文档提交使用 `[skip ci]`，不新增一次验证。System 消息／输入对话框、视频混合图层和 Clipboard 在后续分支实现，尚未合入这里的已验证版本。其他系统／图形 API、流式媒体、旧视频编码及完整非插件目标仍未完成。历次失败、取消、未报告及原生诊断全部保留；当前绿色结果不证明历史 V8、glibc 或 WebKit 故障根因已修复。所有可执行验证只在 GitHub-hosted Actions 进行。

以下保留此前阶段当时的状态与证据，当前结论以上文为准。

当前已验证版本包含 [052 Window.showModal 与协作式事件检查点](../decisions/052-modal-scopes.md)，以及此前 053／054／055 图层组合。showModal 保留调用者栈，继续处理子窗口输入、计时器和关闭查询；接收 ACK、事件完成、原生释放与窗口更新分别结算。会话协议为 **11**，TJS ABI **5**、字体 ABI **2**；新内核明确提供 `nativeReleaseState: 1`。

[完整回归 34989855109](https://github.com/fenghengzhi/krkr2-web/actions/runs/34989855109)在精确提交 `2683b304fa32e409941c84b723d80d53b5d6ac8d` 通过 **1,646 项 Node、1,095 项浏览器和 6 组直接运行时**，14 个作业全部成功。浏览器为 972 项常规、57 项游戏库、59 项 PWA、7 项可信生命周期；零失败、取消、跳过或 flaky。[兼容检查 34991339560](https://github.com/fenghengzhi/krkr2-web/actions/runs/34991339560)使用同一提交、同次构建通过 **78 项**，三浏览器各 26 项。

已测应用在 `5e54ceb` 合入 main。该合入提交使用 `[skip ci]`，只另含原版 SDK 参考工作流及其夹具，不构成新增通过结果。Menu.popup 新嵌套业务仍在 052 工作目录实现，未验证、未合入；其余图形／系统 API、流式媒体、旧视频编码与完整非插件目标仍未完成。旧 VCL 的具体二进制行为仍有未知项；历次失败与未报告案例均保留，绿色回归不证明历史 V8、WebKit 或 Xvfb 故障根因已修复。全部可执行验证只在 GitHub-hosted Actions 进行。

以下保留 055 阶段当时的状态与证据，当前结论以上文为准。

当前已验证组合包含053裁剪、054 copyRect／空写入与055 assignImages：赋值保留目标Font身份及映射，深复制图像，正确处理自赋值；Binder显示透传与直接复制使用各自的完成规则。阶段边界及保留的失败见[053](../decisions/053-layer-clip.md)、[054](../decisions/054-layer-copy-rect.md)和[055](../decisions/055-layer-assign-images.md)。 会话协议10、TJS ABI5、字体ABI2保持。

[完整回归 34955337265](https://github.com/fenghengzhi/krkr2-web/actions/runs/34955337265)在 `cf564282` 通过 **1,431 项 Node、1,041 项浏览器和 6 组直接运行时**，14个作业全部成功；浏览器包含918常规、57游戏库、59 PWA、7可信生命周期，零失败、取消、跳过或flaky。[兼容检查 34954688171](https://github.com/fenghengzhi/krkr2-web/actions/runs/34954688171)在 `c35ac758` 复用构建34952630856通过 **78 项原 KAG／旧 ABI 检查**；到当前提交，应用及内核源码不变，仅文档与runner诊断改变，两个构建的来源分别保留。

052的输入ACK、原生检查点与Window.showModal仍在独立分支验收，尚未纳入这里的已验证版本。菜单嵌套、其他图形／系统API、流式媒体与旧视频编码仍未完成。此前V8、WebKit及Xvfb故障证据保留；本次全绿不证明其根因已修复。全部可执行验证只在GitHub-hosted Actions进行。

以下保留051及更早阶段的验证历史，最新结论以上文为准。

当前已验证阶段为 [051 多窗口](../decisions/051-multiwindow.md)：同一 Worker／TJS VM 内有独立 Window 身份、画布、输入、菜单和视频平面；支持页面内浮动布局、单窗嵌入布局、关闭及恢复。会话协议为 10，TJS ABI 5 与字体 ABI 2 保持。

[完整回归 34945014092](https://github.com/fenghengzhi/krkr2-web/actions/runs/34945014092)在 `3ef7f09` 通过 **1,317 项 Node、1,041 项浏览器和 6 组直接运行时**；浏览器包含 918 项常规、57 项游戏库、59 项 PWA、7 项可信生命周期。[兼容检查 34945755032](https://github.com/fenghengzhi/krkr2-web/actions/runs/34945755032)使用同一提交、同次构建通过 **78 项原 KAG／旧 ABI 检查**，三浏览器各 26 项。

各轮失败与未报告案例继续保留；本轮通过不证明历史 V8 断言或 WebGL context loss 的根因已修复。Window.showModal、菜单嵌套事件循环、其余图形／系统 API、流式媒体及旧视频编码仍在实现，完整非插件目标尚未完成。 完整范围见[实现进度](../non-plugin-progress.md)。

以下保留 050 及更早阶段的验证历史；当时的单窗限制已由 051 更新。

[完整回归 34931803098](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931803098)在 `f1f6a3d` 通过全部 14 个作业：**1,118 项 Node、846 项浏览器（723 项常规、57 项游戏库、59 项 PWA、7 项原生生命周期）及 6 项直接运行时**；失败、取消、跳过、flaky 和重试均为 0，最大重试次数为 0。总数包含 18 项观察器内调用 Stop 的浏览器场景和 32 项编码器内部取消检查点的 Node 场景，二者分别验证按钮调用顺序和编码已进入后取消的行为，不互相代替。

[兼容检查 34931188627](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931188627)通过全部 **78 项原 KAG／旧 ABI 检查**，每种浏览器 26 项，使用 `54ecd16` 的[构建 34931093453](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931093453)。`54ecd16` 到 `f1f6a3d` 没有应用路径差异，因此该结果适用于相同应用源码；它不是最终完整回归的同次构建证据。所有本轮构建、类型检查、测试和执行探针均由 GitHub-hosted Actions 运行。

历史失败继续保留。046 [首轮 34929264074](https://github.com/fenghengzhi/krkr2-web/actions/runs/34929264074)的 **19 项浏览器失败**包含 18 项 primary 默认颜色夹具问题，以及 1 项 PNG 停止点击晚于编码完成；050 的新增顺序与检查点证据不改变该事实。047 [完整回归 34930203580](https://github.com/fenghengzhi/krkr2-web/actions/runs/34930203580)为 **821／822 项浏览器通过**，另 1 项 WebKit JSPI 启动报 `Page crashed`。[诊断 34931403366](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931403366)在 `9f4bdc4` 复用该轮精确构建，原 player 用例重复 20 次均通过，原生报告清单为 `reports: []`、`errors: []`；没有确定或修复该崩溃的根因，详见 [047](../decisions/047-window-main-instance.md)。

049 [完整回归 34931093453](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931093453)最终失败：Node **1,068 项已报告通过、1 个文件 SIGTRAP 失败、19 项未报告**；浏览器 **842／846**，失败为 Chromium 复制正对照，以及 WebKit 暂停视频 1.228 ms 漂移、player 重启和 Scripts JSPI 初始化 SyntaxError；6 项直接运行时通过。050 [首轮 34931476851](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931476851)在 `65c7e16` 为 **845／846 项浏览器通过**，旧复制正对照的 Asyncify 字节码场景期望 `1,0`、实际 `0,1`；包含修正后正对照的 `f1f6a3d` 完整通过。未报告案例不能计为通过，绿色重跑也不抹除失败；完整证据和各自的修订边界见 [049](../decisions/049-piled-copy-empty-region.md)与 [050](../decisions/050-image-save-cancellation.md)。

以下保留此前阶段记录及当时的验证范围。046 [完整回归 34930172005](https://github.com/fenghengzhi/krkr2-web/actions/runs/34930172005)在 `551b97d` 通过 **1,043 项 Node、786 项浏览器和 6 项直接运行时**；[78 项兼容检查 34929350970](https://github.com/fenghengzhi/krkr2-web/actions/runs/34929350970)使用 `259c892` 的构建 34929264074，到 `551b97d` 仅浏览器夹具变化，应用源码相同。

Layer.update／onPaint 的参数、action 派发、异步后续重绘及多图层调度已接入，见[决策 045](../decisions/045-layer-redraw.md)。045 完整验证为 **1,019 项 Node、750 项浏览器、6 组直接运行时及 78 项原 KAG／旧 ABI 兼容检查**。

Layer／Font 生命周期、children 快照、输入角色持有及转场清理已通过本阶段回归，见[决策 044](../decisions/044-layer-object-lifetime.md)。当前验证为 **987 项 Node、726 项浏览器、6 组直接运行时及 78 项原 KAG／旧 ABI 兼容检查**；最新结论以[非插件实现进度](../non-plugin-progress.md)为准。Layer 的其余图形 API、完整多窗口和媒体能力仍在实现。

以下保留此前阶段记录与当时的未完成范围。

当前进度以[非插件实现进度](../non-plugin-progress.md)为准。MenuItem 的强 action owner／子项登记、弱 parent／Window、稳定可变 children 缓存、原生失效和事件临时持有已接通，详见[决策 043](../decisions/043-menu-object-lifetime.md)。声音、视频和 Window 生命周期的后续实现分别见[040](../decisions/040-sound-object-lifetime.md)、[041](../decisions/041-video-object-lifetime.md)和[042](../decisions/042-window-object-lifetime.md)。

Layer、完整多窗口、其他图形／系统接口、流式媒体与菜单 popup 的嵌套事件仍未完成。以下保留各阶段生成时的验证记录及当时的限制，不表示整体非插件兼容已经完成。

[宿主生命周期最终报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34883625695)已通过，绑定 542 份证据。矩阵 `out/verification/host-object-lifetime-matrix.json` 的 SHA-256 为 `e2c75876777e77b4b834551a7558d3527e4431ef5f7daf6180fd85d148368d9c`，可信冻结为 21,059.1 ms。

[完整回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34882175516)通过 **594 项 Node、639 项浏览器和 6 项直接运行时**；[KAG/离线升级](https://github.com/fenghengzhi/krkr2-web/actions/runs/34877215012)另通过 **78 项**。本轮还有 64 项隔离宿主句柄、120 项隔离对象终结和 20 次 WebKit 字体取消/重启检查。双后端分配诊断通过 600 次观察/升级/销毁、20 次集合清理、1,064 次执行和 188 次字节码分配失败。

宿主句柄释放已处理异常、重入和主错误保留；Timer/AsyncTrigger 使用弱注册和实际事件的独立持有，支持隐式回收、失效重试及暂停/取消。VM 退出会继续清理关键字表和字符串池，Asyncify 在异步调用前检查挂起空间。TJS ABI 5 新增 `hostObjectLifetime: 1`，字体 ABI 2、协议 9 不变，范围见 [决策 039](../decisions/039-host-object-lifetime.md)。

在 039 阶段结束时，声音生命周期仍在独立工作目录实现，Layer、Window、VideoOverlay、MenuItem、完整图形/系统 API、流式媒体等尚未完成。原引擎引用计数不收集任意引用环。两次 WebKit 会话提前中断和一次缺少原始分配栈的历史故障仍无确定根因，重复通过不代表它们已被证明修复。后续实现状态以文首的最新记录为准。

[对象终结最终报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34868705139)已通过，绑定 530 份证据。矩阵 `out/verification/object-finalization-matrix.json` 的 SHA-256 为 `0387418a08e9a011d261937358510575a31f10061efaaff1e67c7ae910217d51`；本轮可信冻结为 21,055.1 ms。历史矩阵与失败记录继续保留。

最新 [对象终结完整回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34866740979) 通过 **466 项 Node、639 项浏览器及 6 项直接运行时**；[KAG/离线升级](https://github.com/fenghengzhi/krkr2-web/actions/runs/34867143808) 另通过 **78 项**。对象终结专项包含三浏览器双后端 360 个场景组合、48 条暂停/取消路径，以及 [120 个隔离进程用例](https://github.com/fenghengzhi/krkr2-web/actions/runs/34867147315)。[分配诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/34866791836) 通过 20 次清理、1,063 次执行和 188 次字节码分配失败。TJS ABI 5 新增 `objectFinalization: 1`，字体 ABI 2、协议 9 不变。实现和原始失败见 [对象终结](../decisions/038-object-finalization.md)。

宿主对象隐式资源回收、完整图形/系统 API、流式媒体与其他未完成能力继续保留在目标内。原引擎引用计数不自动收集任意引用环，本轮验证按原语义显式断环。以下为此前阶段记录；当前范围以上述对象终结阶段及其决策为准。

最新 [GitHub Actions 完整回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34858757086)通过 **398 项 Node、639 项浏览器测试及 6 项直接运行时专项**，另有 [78 项兼容性检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/34859159783)通过。执行专项覆盖 **132 个预算边界、24 个自动终结场景、24 条暂停/取消路径**；[双后端分配诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/34858195933)通过 **1,063 次执行分配失败和 188 次字节码分配失败**。历史 WebKit JSPI 页面崩溃与 KAG 成员名称异常仍无确定根因。TJS ABI **5**、字体 ABI **2**、会话协议 **9**。

[执行资源最终报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34860651997)已绑定当前应用、构建和 519 份证据。矩阵 `out/verification/execution-budgets-matrix.json` 的 SHA-256 为 `2079d47f87fd1f035b7eb7626249a183fbef66a2b0723f93ebe458e80a78c109`；当前本地生成目录来自这份已验证云端构建。

[此前字节码生命周期报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34850540242)按其历史源码和正式发布保留；执行资源阶段使用独立矩阵，不覆盖旧报告。

字节码阶段加入 [构造与链接回滚](../decisions/036-bytecode-lifetime.md)、128 MiB 结构展开预算和原生分配/上下文计数，修正超类查询代码尾部的哨兵处理。后续 [执行资源预算](../decisions/037-execution-budgets.md) 已覆盖深层函数/try/超类/宿主调用、16 MiB 临时载荷和参数复制暂停/取消，退出帧清空寄存器并验证临时实例自动终结。任意对象环、隐式终结器异常和其他原生资源路径仍未完成。

新增 [KBAD 与字节码结构校验](../decisions/034-binary-scripts.md)、文件偏移和二进制读取暂停/取消；菜单快照保留现有节点，视频打开等待首帧，媒体时钟补充周期/区间事件，详见 [视频就绪](../decisions/035-video-readiness.md)。一次 WebKit JSPI 原 KAG 异常成员名称未在 40 次诊断中复现，原因仍待查；完整字节码资源审计和整体非插件兼容仍未完成。所有本轮测试在 GitHub 托管 runner 上执行。

此前原生 Scripts 阶段的 [完整回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34823979389)通过 **362 项 Node、615 项浏览器测试及 6 项直接运行时专项**；[兼容性专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/34824129905)另通过 **78 项**。该阶段接入原生 Scripts 类、compileStorage、反射/missing 和 textEncoding，设计及限制见 [原生 Scripts](../decisions/032-native-scripts.md)。

原生 Scripts 阶段的 [云端报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34825096969)保留为 `out/verification/native-scripts-matrix.json`，绑定 495 份证据，SHA-256 为 `1fab816e278b9746589c729509606aa1c0ad29156309136ce719f80dc22d0b7d`。该阶段原生可信冻结为 21,055.2 ms，未把其他阶段的额外冻结/输入复测计入结果。

上一轮完成的 [GitHub Actions 回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34815634377)通过 **351 项 Node、609 项浏览器测试及 6 项直接运行时专项**，所选用例无失败、跳过或 flaky，未使用测试重试。[兼容性专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/34814325349)另通过 72 项原 KAG 与跨 ABI 离线升级，输入时序另有 30 次三浏览器双后端复测通过。完整非插件目标仍未完成。

原生 `Scripts.getTraceString(limit=0)` 与“脚本调试”启动开关已接入，该已验证阶段 TJS ABI **4**、字体 ABI **2**、会话协议 **9**。调用栈在异步挂起、嵌套回调、字节码和取消时保留已验证的位置与顺序；其他 TVP 桥帧、原生错误界面和隐式回收路径仍需继续对齐。设计和失败分析见 [脚本调用栈](../decisions/031-script-stack-traces.md)。[最终云端报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34816691294)保存为 `out/verification/stack-traces-matrix.json`，绑定 503 份证据，SHA-256 为 `9babc637693f500efb1a04399f246f037ee5f32ba16090d78d2ab6113ec0a9df`。

当前实现包含独立 TJS2 VM、文件流、持久存档、部分 TVP 宿主、游戏库与离线应用。它可以运行内置示例、已验证的 KAG 流程和使用已实现 API 的脚本；尚未达到完整 KAG 或商业游戏兼容。

[此前 VM 控制台阶段报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34812958010)绑定该阶段结果、应用/发布哈希和 487 份证据，保存在 `out/verification/vm-console-matrix.json`。历史失败和未覆盖范围继续保留，见 [测试说明](../testing.md)。

播放需要 Worker OffscreenCanvas。Playwright 1.63 的 Linux GTK WebKit 在此前云端检查中无法创建 Worker WebGL2，第 278 批为它增加了单独的软件绘制检查，能否完整游玩仍待确认。WebKit 的完整图形和持久化场景继续使用 GitHub 托管 macOS 验证。保留 Linux Chromium、Firefox 与直接运行时探测，见[测试说明](../testing.md)。

此前 VM 控制台阶段已将 Console/Controller 对齐为原生类对象，接入编译警告、异步 compile、异常代码输出及独立 `Scripts.dump()` 文件。38 项 Node 专项、36 项浏览器面板/VM 检查、6 项独立运行时探测和 6 项冷离线检查通过；后续完整回归改由 GitHub Actions 执行并通过，另有 [66 项原 KAG 与离线升级检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/34812505215)通过。该阶段使用 TJS ABI 3、字体 ABI 2、会话协议 9，范围见 [VM 控制台](../decisions/029-vm-console.md)。

调试面板已接入 `Debug.console/controller` 的只读对象与 `visible` 属性，脚本和页面按钮共用状态，暂停与失败时也可重新打开。原 KAG 菜单/快捷键 6 项已通过；完整回归通过 **331 项行为/集成与 579 项浏览器测试**，最终构建另通过 36 项 KAG 综合场景，以及 TJS ABI、字体 ABI、协议 8→9 各 6 项离线升级检查；完整证据见 `out/verification/debug-panels-matrix.json`。原生类身份/构造/静态成员语义已在后续 VM 控制台阶段对齐，范围见 [调试面板](../decisions/028-debug-panels.md)。TJS/字体 ABI 均保持 2。

Debug 已支持历史与重要消息、文件开关和目录、日志观察回调、错误自动写出及备份恢复。仅日志写入失败不会终止游戏，游戏存档事务仍保持严格失败语义；范围见 [Debug 日志](../decisions/027-debug-logging.md)。本阶段完整回归通过 **328 项行为/集成与 561 项浏览器测试**，无失败或跳过；另有 96 组原生日志参考、36 项原 KAG 场景、6 项 KAG 异常日志与恢复，以及 TJS/字体各 6 项跨 ABI 离线升级检查。最终证据见 `out/verification/debug-matrix.json`。该日志阶段之后已补 Console/Controller 页面对象、原生类语义和 VM 控制台入口。

纵排阶段完整回归通过 **308 项行为/集成与 537 项浏览器测试**，包含 6 个新离线纵排冷启动案例。游戏字体支持 vert/vrt2、Unicode 呈现形式回退、按索引旋转与装饰线；系统字体修正了汉字朝向。原 KAG 的 ruby、纵中横、禁则和复制恢复已通过三浏览器双后端共 18 项检查，既有 36 项 KAG 场景也已复核通过。修正旧字体资源的离线查找后，TJS 与字体 ABI 升级各 6 项检查通过；完整证据见 `out/verification/text-layout-matrix.json`。字体 ABI 为 2，TJS ABI 2、会话协议 8 保持不变。具体覆盖与限制见 [纵排文字](../decisions/026-vertical-text.md)。

字体枚举/筛选和选择已接入：游戏家族按样式绑定文件，HTML 窗口提供预览、确认/取消和停止；本机字体只能在支持的浏览器中由用户点击读取。256 组原生筛选参考、字体选择与离线冷启动案例继续保留。设计与该阶段历史证据见 [字体选择](../decisions/025-font-selection.md)。

前一字体几何阶段完整回归为 **290 项行为/集成与 495 项浏览器测试**，矩阵按其历史源码保留。文件字体使用独立 FreeType 2.14.3 WASM，系统字体和普通缺字回退使用 Canvas；337 对矩形、25,200 组坐标和 512 组字形度量/覆盖值已有对照。Windows 字体替换/字符集、集合多 face、旧编码字体、ruby/纵排的完整兼容及全部最终文字混合仍未完成。详见 [字体几何与后端](../decisions/024-font-geometry.md)。

| 模块         | 当前实现                                                                                                                                                                                                                                           |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TJS2         | 源码、表达式、编译/执行字节码、KBAD 资源、文件偏移、结构校验、类/属性/闭包、数组/字典、正则；长编译与二进制读取支持暂停/取消，资源与生命周期审计仍未完成                                                                                           |
| 值桥         | void、null、int64、real、UTF-16 字符串、octet、带上下文的对象句柄；显式 Array/Dictionary 构造与有预算的纯数据复制                                                                                                                                  |
| 异步桥       | 读取资源后恢复脚本；在 WASM 内继续嵌套脚本与回调；错误带脚本位置；长循环预算让出与取消                                                                                                                                                             |
| 会话         | 显式 Worker；来源准备、初始化、挂载、启动、暂停、恢复、停止、重新创建；过期消息与旧快照隔离                                                                                                                                                        |
| 页面生命周期 | 默认后台暂停、可选择隐藏时继续；freeze/pagehide 暂停，与用户/GPU 状态独立；清理临时输入、控制媒体并尽力提交已写存档                                                                                                                                |
| 文件         | File/Blob 与 HTTP Range；版本固定、块缓存、有预算的完整下载与取消；64 MiB 单次读取/解码预算                                                                                                                                                        |
| XP3          | 独立 XP3 的 raw/zlib 索引、分段、连续索引链、adlr 元数据、可选 Adler-32 校验、按文件懒加载及 archive>entry 限定路径                                                                                                                                |
| 资源查找     | 相对路径、明确的挂载顺序、精确匹配后大小写回退、目录/归档 auto-path（后注册优先）、basename 回退；冲突时报错                                                                                                                                       |
| 图像         | TS PNG/GIF/TLG5/TLG6 解码、PNG/TLG 标签和调色板索引；未压缩 BMP 1/4/8/24/32 位读取、8/24/32 位写入及 PNG/TLG 的 RGB/RGBA 写出；PNG zlib 使用 Web 压缩/解压；尺寸上限 4096 × 4096                                                                   |
| 图层         | 显示/图像尺寸与偏移、默认 32×32 图像、父子/相对与绝对顺序、重挂/销毁、ARGB 填色、clip、复制、26 种混合、mask/province 像素和命中；每实例可写 neutralColor、无主图 opaque 填色                                                                      |
| 渲染         | Worker 中优先使用 WebGL2，首次无法使用时尝试 Canvas 2D。CPU 位图保留脚本像素，场景合成器处理子树和转场。WebGL2 按版本上传纹理，软件绘制提交整帧 |
| 图形恢复     | 上下文丢失时保留 VM 和 CPU 像素并暂停。WebGL2 重建程序、uniform 和纹理，Canvas 2D 恢复后重画。成功提交才恢复就绪，保留用户暂停意图，失败可重试显示、备份或停止 |
| 转场/截图    | 三种内置转场、脚本时钟/暂停、图层树交换与完成回调；onPaint、piledCopy、stretchCopy、BMP 图像存档                                                                                                                                                   |
| 计时与触发   | Timer 的间隔/容量/启停、AsyncTrigger 的缓存/取消与优先级队列；暂停时冻结计时                                                                                                                                                                       |
| KAGParser    | TypeScript 词法与状态机；标签、宏/参数转发、条件、emb、内嵌脚本、跳转/调用栈、store/restore/assign、回调与中断                                                                                                                                     |
| 菜单         | MenuItem 树、Window.menu、顺序、可见/禁用、单选组、onClick、页面菜单/快捷键、弹出选择/取消；按 ID 更新保留未移除项的展开、焦点与点击                                                                                                               |
| 系统         | createAppLock 使用按游戏分区的 Web Locks，停止释放；exit/terminate 取消执行并提交待写存档                                                                                                                                                          |
| 窗口         | 同一会话多个页面内窗口，独立画布、输入、菜单与视频；尺寸／位置、缩放、可见性、resize、管理对象与关闭查询；mainWindow 独立于活动窗口，支持页面内全屏与 showModal 协作式嵌套循环                                                                     |
| 输入         | 鼠标/触摸、捕获、键盘/提交文字、物理按键状态、focus chain、模态栈、onHitTest、异步 postInputEvent、光标与 hint                                                                                                                                     |
| 字体         | 独立 FreeType 文件字体、Canvas 系统字体/缺字回退、预渲染版本 0/1 与共享映射、getGlyphDrawRect/Rect、样式与阴影；getList/doUserSelect；逻辑纵排家族、vert/vrt2、Unicode 朝向/呈现形式、按索引变换与竖向装饰线；普通文件路径保留原 FreeType 角度语义 |
| 声音         | Wave/MIDI 宿主、AudioWorklet 混音、WAV/Vorbis/MP3、SLI 循环/标志/标签、定位、音量/声像、淡入淡出、完成事件及静音                                                                                                                                   |
| 视频         | VideoOverlay 的 MP4 播放、首帧就绪、显示时间帧索引、遮盖/双图层输出、seek/prepare、区间/周期事件、透明度、媒体声音及释放；152 增加部分 MPEG-1／AVI 转换，新增路径待托管验证                                                                            |
| 文本与文件流 | TJS Array.load/save、Array/Dictionary 的结构化读写流；UTF-8、UTF-16、UTF-32 读取、c0/c1 简单编码、zlib 压缩文本                                                                                                                                    |
| 存档文件     | 写覆盖层、IndexedDB 事务、失败保留脏数据、备份导出/导入；已验证 KAG 变量/场景恢复、BMP 缩略图和刷新读档                                                                                                                                            |
| 页面         | 示例、本地文件/目录导入、后端选择、TJS 表达式、日志、暂停/停止/重新开始                                                                                                                                                                            |
| 游戏库       | OPFS 完整资源副本、校验块、IndexedDB 目录、启动设置、导入取消/恢复与跨标签页删除保护                                                                                                                                                               |
| 离线应用     | 完整发布文件校验与缓存、显式更新、旧标签页依赖保留、缓存修复和子路径部署；生产环境启用                                                                                                                                                             |

**已经提供的脚本 API**

- `Debug.console/controller`：只读对象，独立 `visible` 属性与页面控制同步；无全局 Console/Controller 构造器。
- `Debug.message/notice(...)`、`getLastLog`、`startLogToFile/logAsError`、`logLocation/logToFileOnError/clearLogFileOnError`、`addLoggingHandler/removeLoggingHandler`；另有 `System.inform(message)` 与 `System.getTickCount()`。
- `System.createAppLock(key)`、`System.exit(code)`、`System.terminate(code)`；浏览器不能终止宿主页，退出表现为停止游戏会话。
- `Scripts.dump()`：将原生上下文转储写入 `savedata/krkr2-web.dump.txt`，支持暂停/取消、导出和刷新恢复。`Scripts.getTraceString(limit=0)` 已接入原生调用栈，启动前启用“脚本调试”后返回文件、行号和上下文；默认返回空串。详见 [脚本调用栈](../decisions/031-script-stack-traces.md)。
- `Scripts.compileStorage(input, output, result=false, debug=false, expression=false)`、`getClassNames(object)`、`setCallMissing(object)`、`textEncoding`；原生类、编译输出和编码边界见 [原生 Scripts](../decisions/032-native-scripts.md)。
- `Scripts.execStorage/evalStorage(name, mode, context)` 和 `Scripts.exec/eval(source, name, lineOffset, context)`，支持嵌套执行、上下文和来源行偏移。
- `Storages.isExistentStorage(name)`、`Storages.addAutoPath/removeAutoPath(directory)`、`getPlacedPath`、路径提取函数。
- ZIP 支持 stored、Deflate、ZIP64、UTF-8/CP437/Unicode Path、按需读取与 CRC 校验。第 159 批新增的 Deflate64 读取等待托管验证。成员提供普通名称和 `archive>entry` 地址。无效写入目标在 TJS 创建文本/二进制流时预检；原始归档保持只读。详见 [ZIP 资源决策](../decisions/015-zip-storage.md)。
- `Window`：尺寸/位置/显示偏移/缩放、外观属性、`add/remove` 管理对象、`onResize`、`onCloseQuery/close`、`showModal`、`menu`、`primaryLayer`。只读 `mainWindow` 返回实际主窗口实例或 null，类／派生类／实例均可查询；登记不额外持有窗口，失效开始即撤销查询身份，详见 [047](../decisions/047-window-main-instance.md)。新窗口初始不可见，普通显示需设置 `visible=true`；`showModal()` 要求进入前保持隐藏且非全屏，调用期间继续处理输入和计时事件，接受关闭后隐藏并解除阻塞，详见 [052](../decisions/052-modal-scopes.md)。多个存活窗口分别登记，主窗口和当前活动窗口分开；默认关闭主窗口退出会话，exitOnWindowClose=false 可保留其他窗口。画布就绪与生命周期见 [051](../decisions/051-multiwindow.md)。
- `Layer`：尺寸/图像尺寸与偏移、`setSizeToImageSize/setClip`、`fillRect/colorRect/copyRect/assignImages`、`loadImages`、`drawText`、像素访问、parent/children、order/absolute、moveBefore/moveBehind、翻转、命中及显式销毁。
- `Layer.neutralColor`：每实例保存低 32 位 ARGB，设置本身不改现有像素或请求重绘；扩容、主图重新分配及仿射 clear 使用该值，真正改变 type 时恢复类型默认值。无主图 opaque 图层仍填色并参与祖先快照；`piledCopy` 在 onPaint 前拒绝无主图的来源或目标。详见[决策 046](../decisions/046-layer-neutral-color.md)。
- `Layer.focus/focusNext/focusPrev`、`setMode/removeMode`、`releaseCapture/releaseTouchCapture`、焦点/按键/鼠标/触摸事件、`onHitTest` 和四参数 `getLayerAt`；`Window.focusedLayer/currentModalLayer/postInputEvent`、`System.getKeyState`。输入法模式、手势和系统事件仍有未完成项。
- `Layer.adjustGamma`：独立 RGB 曲线与输出区间、裁剪、透明度保持及加算 Alpha 处理；图像加载支持常见浏览器格式的扩展名补全。
- `Layer.beginTransition/stopTransition`：crossfade/universal/scroll、withchildren、selfupdate、callback 与完成事件；`piledCopy/stretchCopy/saveLayerImage` 接通子树截图、缩放和 BMP 写入。
- `Layer.piledCopy`：目标与源的主图校验先于空区域返回；空尺寸或目标绘图 clip 外的请求不调用 onPaint、不消费待绘制标志、不设置 imageModified。有效请求保留调用开始时的目标裁剪结果，回调后按当前图像物理边界复制；源绘图 clip 不限制读取，详见 [049](../decisions/049-piled-copy-empty-region.md)。
- `Layer.operateRect/operateStretch`：26 种图像运算、omAuto、目标 face/holdAlpha、裁剪及重叠自复制；旧式 `pileRect/blendRect/stretchPile/stretchBlend` 也已接入。基础与 Photoshop 类型参与场景合成和截图。
- `Layer.affineCopy/operateAffine/affinePile/affineBlend`：矩阵/三顶点变换、局部源坐标、旋转/镜像/剪切、滤波、clip、clear 和重叠自复制；耗时采样支持暂停/取消。基础与 Photoshop 运算在 mask/province face 下仍操作主图像。
- `Layer.convertType/doGrayScale/doBoxBlur`：整图 Alpha 表示转换、clip 内灰度和 Alpha 感知矩形模糊；模糊可暂停/取消。`flipLR/flipUD` 翻转整图及 province，不受 clip 影响。
- `Layer.loadImages` 支持 TLG5 RGB/RGBA、TLG6 灰度/RGB/RGBA，返回 TLG0 SDS 标签字典，无标签返回 null；解码可暂停/取消，灰度 TLG6 也可用作 universal 转场规则。
- `Layer.loadImages` 自动读取 `_m` mask 与 `_p` province，支持 RGB/adaptive/palette/AlphaMat 颜色键和 PNG 位置/分辨率标签；`loadProvinceImage` 仅替换索引平面，保留颜色、Alpha 与 clip。全部资源准备成功后提交图层。
- `Layer.saveLayerImage` 支持 BMP、PNG、TLG5/TLG6 的已列明模式，保存整幅主图，24 位模式丢弃 Alpha；TLG 自动写入图层 mode 标签。PNG/TLG 编码可暂停/取消，完整编码后才更新存档文件。050 已验证浏览器及时调用 Stop 的顺序，以及源码／字节码、8 种 PNG/TLG 模式、覆盖／新建目标的 32 项编码器内部取消场景；取消保留旧字节、不发布未完成文件，详见 [050](../decisions/050-image-save-cancellation.md)。
- `WaveSoundBuffer` / `MIDISoundBuffer`：`open/play/stop/fade/stopFade`、status/position/samplePosition/paused/looping/volume/volume2/pan/frequency、标签与完成回调。Wave 提供即时 indexed flags、labels、globalVolume/globalFocusMode，MIDI 提供基础 `midiOut` 合成。
- `VideoOverlay`：`open/play/stop/pause/close/rewind/prepare`，位置/尺寸/显示、MP4 的 position/frame/fps、layer1/layer2、setSegmentLoop/setPeriodEvent、默认音轨的音量/声像与关闭声音、帧/周期/状态回调。mode 支持 overlay/layer 和基础 mixer；完整 mixer 未完成。
- `System.getArgument(name)` / `setArgument(name,value)`：未提供的选项返回 void；宿主和脚本可提供字符串选项，Web 默认没有命令行参数。
- `System.graphicCacheLimit/clearGraphicCache/touchImages`：源图像 LRU、预加载容量/优先顺序/超时、资源版本失效和可暂停/取消。默认 32 MiB，上限 64 MiB；图层、颜色键和标签使用独立副本。详见 [图像缓存决策](../decisions/014-image-cache.md)。

上述 TVP API 仍是子集。`setSize` 缩小显示区域时保留图像，扩大显示区域会按需扩大图像；`setImageSize` 缩小到显示区域以下时会收缩显示区域；图像偏移必须使显示区域保持在图像之内。`fillRect` 颜色按 `0xAARRGGBB` 解释，原来示例中的第六个“透明度”参数已改正。子层默认不可见，主层可见且不允许移动/隐藏。`face` 区分 main、mask、province 与两种 alpha 表示；`colorRect` 使用 TVP 的定点规则。

仍未完成其他 Bitmap/像素方法、全部几何/混合/采样分支的精确差分、转场的全部原生重入/系统事件边界、字体兼容、完整 ruby/纵排验证和原生窗口事件全集。游戏文件字体使用独立 FreeType WASM；系统字体名称映射和普通缺字回退依赖浏览器，不能保证与原生系统字体一致。预渲染映射、Rect/边界查询、角度的后端差异及已测范围见 [字体几何与后端](../decisions/024-font-geometry.md)。当前全屏占满页面视口，支持按钮/Escape 退出，未调用原生 Fullscreen API。窗口位置用于页面内浮动宿主，不会移动浏览器窗口；Window.showModal 已在页面内实现，独立浏览器弹窗仍未实现。旧 VCL 的具体关闭时序仍有未证实的兼容边界。

**尚未实现**

KAG 完整画面和复杂游戏流程、流式音频/完整 MIDI/CD 映射、旧视频编码/完整混合层与色彩控制、完整系统/立即事件异常策略、复杂场景/媒体状态的完整存读档验证、其他 ZIP 压缩/加密及多卷变体、统一内存预留及其他图像编码变体、PSB、Emote/MotionPlayer 和其他插件、XP3 提取过滤器/加密、完整虚拟路径/patch 自动发现规则、原生菜单句柄、Windows 系统菜单动画偏好及部分 Win32 布局标志、移动系统强杀/BFCache 与后台长请求的完整验证。`Plugins.link` 返回带插件名的明确错误。

已经实现[从带有 MZ 文件头的程序中定位内嵌 XP3](../../tests/conformance/xp3-embedded.test.ts)和[在限定层数的 ZIP 发行包中查找游戏根目录](../../tests/conformance/nested-distribution.test.ts)。导入只读取包内数据，不执行所选程序。多个候选游戏可以通过明确指定发行包和程序来选择。

游戏脚本负责注册补丁搜索路径，引擎没有内置游戏专用补丁命名排序。096 候选先查当前路径的存档和真实散装文件，再逆注册顺序查自动路径，最后才使用归档裸名兼容入口；成功返回归档的真实路径与缓存身份。同名真实资源仍按挂载顺序覆盖，归档别名不能覆盖散装文件。目录选择保留目录内的相对路径。不同大小写文件可各自存在，但歧义回退会报错。单包裸名启动是 Web 适配，不代表完整原生当前目录语义。XP3 的保护位是提取保护标志，不等于内容加密；adlr 也不保证是内容校验和。两者作为元数据保留，不再阻止普通读取。游戏专用提取过滤器仍未接入。

**对象与停止语义**

传给宿主的临时对象句柄在宿主返回后释放；需要持有时必须 `retain`。释放标记立即生效，底层引用在下一次 VM 执行入口或宿主返回的原生边界回收，使可能发生的 TJS finalizer 保持在可挂起的 WASM 栈内。VM 或其他对象仍持有引用时，释放一个宿主句柄不保证立即析构该对象。

运行期间显式 `invalidate` 可以执行异步 finalizer。整场会话停止先取消执行，再清理 VM；最终整体销毁阶段跳过用户脚本 finalizer，防止已经停止的会话再发起宿主操作。这是有意定义的平台边界，不能用于代替游戏自己的保存/退出流程。当前通过原生文件流持久化游戏写出的文件，不提供任意 VM 内存快照。

预算检查每 2048 条 VM 指令检查一次时间，时间片目标 8 ms，然后让回浏览器事件循环。解析、编译、复杂正则、解码等非指令循环并没有统一的抢占保证；停止在 2 秒内未完成时客户端终止 Worker。恢复会创建新的 Worker、VM 和 canvas，不尝试复用已销毁的 RPC client。

**验证**

- `npm test`：真实 Asyncify WASM 的语言/异步/句柄测试，XP3/字节视图/路径案例，以及 TJS → TVP → 像素/输入的集成测试。
- `npm run test:browser`：Chromium、Firefox、WebKit 上的 Asyncify/JSPI 示例运行、画面变化、暂停/重启、缺失入口与长循环停止。
- 三套页面/Worker/纯引擎 TypeScript 配置分别检查环境边界；`npm run build` 验证生产 Worker 与哈希 WASM 发布产物。

自动测试使用本项目编写的场景。另以本地参考 `kag3_template.xp3` 的原有 Conductor 验证了宏、计时等待、异步继续和 call/return；模板已在真实浏览器显示 `first.ks` 的 “Hello, world!!”。原有 KAG 系统配合本项目输入场景，已在 Chromium、Firefox、WebKit 的 Asyncify/JSPI 六种组合中验证点击换行、历史层模态显示/Escape 关闭、回车翻页和文字链接跳转。没有运行参考项目的商业游戏集合，也没有完成原引擎全 API 差分验证。报告与截图在 `out/verification/`，可通过 `tests/probes/kag-browser.ts` 重跑。

**存档与事件的已验证边界**

本地游戏 ID 由所选文件的路径（反斜杠转正斜杠）、大小及首尾采样内容确定，同一文件集合的选择顺序不改变身份。它不是全包内容哈希；文件集合或版本变化可能形成新的存档命名空间。远程身份另使用固定 URL 和版本，见文末远程来源边界。备份记录 game ID 与各原始文件的字节内容，跨身份导入会拒绝。游戏库中的身份合并/迁移仍需后续实现。

原生流关闭时将数据复制到宿主队列；下一次宿主读之前应用写覆盖层，脚本调用结束后等待 IndexedDB 提交，之后才报告保存完成。失败时保留可导出的覆盖层并允许重试停止。事务完成语义依据 [IndexedDB transaction](https://developer.mozilla.org/en-US/docs/Web/API/IDBTransaction)。

Timer 间隔按 1/65536 ms 取整，默认容量为 6；容量 0 在当前调度器中限制为 65535 个积压事件。初始间隔沿用本地参考实现的固定点初值 1000 / 65536 ms，使用方应显式设置间隔。AsyncTrigger.cached 合并未派发事件，变更 cached/mode 会取消待派发事件。实现参考 [Timer.interval](https://krkrz.github.io/krkr2doc/kr2doc/contents/f_Timer_interval.html)、[Timer.capacity](https://krkrz.github.io/krkr2doc/kr2doc/contents/f_Timer_capacity.html) 与 [AsyncTrigger.cached](https://krkrz.github.io/krkr2doc/kr2doc/contents/f_AsyncTrigger_cached.html)。System.eventDisabled、连续回调、优先级、嵌套 generation 和异常处理已接通，详细范围见 [System 事件](../decisions/021-system-events.md)。052 已接入逐事件原生释放检查点、合法轮次窗口更新尾部及明确跳过的完成边界，覆盖 Window.showModal 内的实际输入、计时器与停止；完整立即异常策略、全部原生差分及其余所有权组合仍需扩大验证。

浏览器测试针对生产构建运行，避免开发服务器热重载影响执行上下文，覆盖三种浏览器上的两种 WASM 后端。2026-09-13 的 ZIP 阶段 `npm run check` 通过 **230 项行为/集成测试和 438 项浏览器测试**（339 项常规上下文、57 项磁盘游戏库、35 项 PWA、7 项 Chromium 原生生命周期），包含 94,464 组标量混合对照、333 个图像处理对照、310 个 TLG 原生编码器样本、110 个 PNG/GIF/BMP 样本、12,288 个加载运算对照、192 个独立解码写出验证、16 个独立 ZIP 包的 90 次成员读取，以及图形/场景、声音、视频、输入、KAG、菜单、锁、存档、HTTP、OPFS、离线应用更新和停止回归。该结果不证明全部非插件引擎功能完成。

场景与图像存档的实现边界见 [场景合成、转场与图像存档](../decisions/007-scene-transitions-snapshots.md)。当前合成缓存保留上限为 64 MiB，普通图层保持独立 WebGL 纹理，需要隔离的子树及包含特殊混合模式的主图层树在 CPU 合成。GPU 组渲染优化、极端采样参数及严格原生像素差分仍未完成。

26 种像素混合通过 94,464 组本地参考标量对照。基准按单像素函数调用生成，不覆盖参考项目中按地址对齐/8 像素块切换的差异；AddAlpha→Alpha 采用明确记录的数学路径，未声称原生差分通过。普通 GPU/浮点合成与整数绘图的全部舍入也未统一。来源、可重跑探测和例外见 [像素混合决策](../decisions/008-pixel-blending.md)。仿射采用浮点几何和采样，尚未完成旧原生 16.16 与现代三角形路径的全部差分；细节见 [仿射决策](../decisions/009-affine-rasterization.md)。

类型转换、灰度和矩形模糊通过 333 个独立图像对照案例。模糊参考取自保留的旧 CPU 分支，并明确修复其较矮 clip 的未初始化缓存读取；这不是对现代 OpenCV/OGL 或所有原生实现的等同声明。算法、整数舍入、整图/clip/province 范围及修复详情见 [图像处理决策](../decisions/010-image-processing.md)。

TLG 解码通过 310 个独立原生编码器样本的 222,986 个 RGBA 像素对照，覆盖全部 32 种 TLG6 滤波/预测组合。浏览器检查 Unicode 标签、Alpha、BMP 回读、灰度规则图转场和 4096×4096 图像解码中途停止。原生编码器适配的三项修复、解码内存预算与严格格式检查见 [TLG 图像决策](../decisions/011-tlg-images.md)。

图像加载新增 110 个 PNG/GIF/BMP 编码器样本和 12,288 个原生 key/mask/matte 像素对照，覆盖调色板索引、Adam7、16 位透明色、PNG 五种滤波、GIF LZW/隔行与 BMP 位顺序。mask 替换 Alpha，province 保留索引并可平铺，失败保持原图。与旧参考异常选择/错误 tRNS 参数的差异、静态 PNG/GIF 范围及展开内存上限见 [图像加载决策](../decisions/012-image-loading.md)。

图像写出新增 192 个独立解码验证：128 个本项目生成的 TLG 由原生加载器逐像素验证，64 个 PNG 由 Pillow 检查；并在三浏览器双后端验证显示、导出、刷新恢复及大图取消。保存模式、元数据差异、原生分配器的填充处理及内存边界见 [图像写出决策](../decisions/013-image-writing.md)。

本地参考 KAG 的输入、存读档、转场三组场景在原 XP3 和保留全部成员字节的 ZIP 中均已通过，覆盖三种浏览器、两套后端，共 36 个案例。保存验证包含 8 位/24 位 BMP 的头、像素与追加脚本数据，以及刷新后变量和场景恢复。该阶段汇总见 `out/verification/zip-matrix.json`，历史日志和截图在 `out/verification/zip/`。求值结果按请求标记匹配，截图等待会话/尺寸就绪，KAG 历史检查等待排队的输入完成；另验证延迟自动播放拒绝及恢复。实现、测试、构建和 WASM 哈希均在矩阵中。

**输入的已验证边界**

脚本在 onBeforeFocus 中可重定向目标；onBlur/onFocus 内再次切换会报错。隐藏、禁用或分离当前焦点层会寻找有效目标，模态层限制输入范围。禁用层的像素命中会挡住下层，opacity 为零不意味着事件穿透；onHitTest 可进一步否决像素命中。独立触摸捕获和兼容单指点击均有测试。

浏览器的透明 textarea 接收已提交的文字，菜单快捷键仍可使用。composition 测试构造浏览器事件，尚未覆盖实际操作系统输入法组合。手势、精确 IME 模式、光标资源、全部场景变动的悬停重算、任意回调重入及隐式对象回收仍待验证。详见 [输入与焦点决策](../decisions/006-input-routing.md)。

**声音的已验证边界**

WAV PCM 与 MIDI 由 TypeScript 解析，Vorbis 在会话 Worker 中使用独立 WASM 解码；其他支持的编码委托浏览器。Vorbis 测试覆盖完整源长度与尾部标签；MP3/Opus 的精确编码延迟、尾部裁剪和全部编码参数尚未差分验证。SLI 条件链接不受 EOF looping 开关限制，flags 为 16 个 0..9999 的值；labels 保持字典身份，并提供 name、samplePosition、position。

独立声音 paused 保持 play 状态与采样位置，fade 沿 60 ms 时钟继续；会话暂停冻结两者。页面静音不改变脚本音量。Wave 全局音量只影响 Wave，焦点模式映射到页面可见性/焦点。早期音频验收使用基础 MIDI 合成音色，CDDA 通过直接打开导入文件播放，并在播放前准备完整 PCM。第 124 批的 CUE 选轨复用现有流式 PCM 解码与缓存，待托管复验。平滑循环近似交叉淡化、滤波、多声道细节和隐式回收仍需扩大验证。见 [音频时钟与解码边界](../decisions/004-audio-clock.md)。

**视频的已验证边界**

视频声音连接现有 Web Audio 输出，页面静音会同时作用于视频和声音缓冲。自动播放被拒绝时显示“播放视频”，脚本加载可继续；会话暂停保持逻辑 play 状态并暂停媒体元素。图层模式传入真实 RGBA，并随视频调整目标图层尺寸；每个视频最多一帧在途。停止/失败取消待加载媒体、撤销 Blob URL 并断开声音连接。

早期已验证影片使用自行生成并明确标注 BT.709 的 H.264/AAC MP4。当前兼容转换涉及部分 MPEG-1/2、AVI、Windows Media 和 QuickTime 输入。独立 Worker 在打开时生成 MP4，随后沿用帧索引、选轨和播放控制。能够借用 File 或 Blob 的输入通过 WORKERFS 分片读取，限 2 GiB。完整缓冲的输入和转换输出各限 128 MiB，WASM 线性内存限 512 MiB，浏览器其他内存另计。转换最多五分钟，停止时终止对应 Worker。[来源预算](../decisions/142-large-game-movies.md) · [早期转换范围](../decisions/152-legacy-movies-and-zip-entry.md) · [大影片转换](../decisions/180-large-cutscenes-and-story-input.md) · [当前转换限制](../../src/backends/video/legacy/module.ts)

第 392 批新增的 MP42、RLE4 和 RLE8 在 [Firefox 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17576665207)通过 12 项 XP3 双图层颜色检查。连续播放与声音等场景仍待核对。现有结果只覆盖特定的编码、容器和播放路径。兼容转换有损，多轨转换保留共同时间原点，仍需检查循环接缝和原设备的音画差异。系统安装的 DirectShow 滤镜、完整原生颜色控制、MFEVR、WebCodecs 后端、HDR、其他未标记色彩和更多 MP4 编辑表及分片组合仍未覆盖。历史首帧、准备和定位失败与后续修订分别保留。[视频呈现与生命周期](../decisions/005-video-presentation.md) · [旧 AVI 与开场](../decisions/392-classic-avi-and-opening-recovery.md)

**KAG 与菜单的边界**

KAG 表达式在原 TJS2 中以 parser 实例为上下文执行；标签字典复用，宏参数保留可变字典及单独的属性顺序。`assign` 复制精确位置，`restore` 遵循所检查原实现的标签恢复行为，call/return 保留调用行并检查返回位置是否因脚本变化而失效。接口依据 [KAGParser](https://krkrz.github.io/krkr2doc/kr2doc/contents/f_KAGParser.html)，本地参考实现的特殊边界仍需扩大差分验证。

数据复制只接受原生 Array/Dictionary，不执行脚本属性，拒绝循环/任意脚本对象，限制深度 64、成员 100,000；常规 TJS 对象继续使用句柄，不自动序列化。KAG 宏定义/展开限制 8 MiB，宏/调用栈深度限制 4096。

`MenuItem.popup` 挂起调用脚本，期间由模态循环处理计时器、异步事件和子窗口。同一菜单循环内支持 `tpmRecurse` 打开子弹窗，结束后恢复上级请求。普通选择先返回再通知，`tpmReturnCmd` 返回命令号并抑制通知。[第 331 批已有的菜单测试及第 343 批新增范围](../decisions/343-hidden-menu-commands-and-window-classes.md)分别记录。[第 383 批](../decisions/383-fullscreen-players-and-menu-motion.md)增加定向展开和禁用动画标志，遵守浏览器减少动态效果设置，待托管验证。原生句柄、Windows 系统动画偏好和部分 Win32 布局标志仍未实现。参见 [popup](https://krkrz.github.io/krkr2doc/kr2doc/contents/f_MenuItem_popup.html)。

Web Locks 的范围是同一站点存储分区，并按 game ID 加前缀，不能检测另一站点或原生程序的同名锁。参见 [Web Locks](https://w3c.github.io/web-locks/)。

**远程来源的已验证边界**

页面可载入单个远程文件链接，XP3/ZIP 按签名识别。HTTP Range 使用强 ETag 与 If-Match 固定版本、256 KiB 块/32 MiB 会话缓存、最多 4 个并发请求；完整下载快照合计不超过 64 MiB。请求错误、版本变化、CORS 和停止有明确处理。已测来源偏移超过 4 GiB，但单个展开资源仍受 64 MiB 限制；这不代表音视频已经实现流式解码。

远程游戏 ID 使用逻辑路径、大小、URL/最终 URL 和固定版本，刷新同版本保留存档。URL、文件名或版本变化可能创建新命名空间。本地文件沿用此前的采样哈希，以保留旧存档。单文件及远程游戏目录都可以完整保存到 OPFS 游戏库。身份迁移和登录资源配置仍未实现。[HTTP 来源决策](../decisions/016-http-sources.md) · [远程游戏目录](../decisions/148-remote-games-layer-options-and-midi-reset.md)

HTTP 阶段的完整检查通过 193 项行为/集成和 243 项浏览器测试，无跳过。最新构建与测试哈希见 `out/verification/http-matrix.json`，完整日志见 `out/verification/http/check.log`；原有 KAG 的 36 个独立场景仍引用此前 ZIP 阶段矩阵。

**OPFS 游戏库的已验证边界**

游戏库支持完整保存本地文件和固定版本的远程来源，并在刷新或重开浏览器后从 OPFS 启动；资源服务器断开后仍能访问之前未使用的成员。名称、启动入口及执行后端保存在独立目录中，原有存档身份保持兼容。

导入逐块写入、校验、flush/close 后才提交游戏记录，取消或失败清理未发布目录。运行/暂停的库游戏持有共享锁，其他标签页移除时会报占用。库资源可删除，游戏存档保留。清单升级、配额/写入/flush/提交失败、停止无响应 Worker 后恢复、未使用块损坏及跨标签页操作均有真实浏览器测试。

列表只读取小型目录摘要；启动才读取目标清单和按需校验块。游戏库最多 256 个条目，单条目最多 10,000 个来源、64 GiB、65,536 个 1 MiB 校验块；单资源解码预算仍然有效。三浏览器的持久能力使用隔离磁盘 profile 验证，另测试存储被拒绝时的临时载入。规则、内存预算、WebKit 临时上下文限制与未完成项见 [OPFS 游戏库决策](../decisions/017-game-library.md)。应用外壳已接入 PWA 离线加载。第 300 批的[可选分块缓存](../decisions/300-remote-game-cache.md)独立于游戏库，需联网核对版本，待托管验证。

游戏库阶段最新的完整验证为 201 项行为/集成和 303 项浏览器测试，无跳过。源码、测试配置、WASM 与产物哈希在 `out/verification/library-matrix.json`；日志在 `out/verification/library/check.log`。HTTP/ZIP 矩阵保留各自阶段的构建记录，不表示已在本轮重新执行独立 KAG 探测。

**PWA 离线应用的已验证边界**

生产构建可主动保存全部应用组件和许可证，完成后重新载入进入离线版本。新版本完整下载并校验后才可激活，损坏部署保留旧版本。更新先停止当前会话并提交存档，提交失败保留待写数据供导出；游戏库导入期间禁止应用重新载入。

其他标签页不会自动刷新。新 Worker 保留旧文档需要的哈希脚本与 WASM 清单；仅在当前版本独占作用域且没有安装/等待版本时清理旧缓存。应用缓存不收纳游戏文件、存档、Range、非 GET 或未知响应，缓存丢失可联网修复。单版本最多 32 MiB，最多保留 8 代/64 MiB。

三浏览器均验证真实服务器关闭后的刷新和完整浏览器重启，以及 OPFS/存档、两套 TJS 后端、Vorbis/AudioWorklet/MP4 和 A/B 更新。额外的网络模拟用例只在 Chromium/Firefox 运行；WebKit 的模拟限制有最小 Service Worker 对照，显式记录在测试配置中。原生操作系统安装未验证。详细协议、部署和证据范围见 [离线应用决策](../decisions/018-offline-app.md)。

PWA 阶段完整回归通过 209 项行为/集成和 338 项浏览器测试，选中案例无失败或跳过；上述 WebKit 网络模拟排除项单独列出。最终汇总为 `out/verification/pwa-matrix.json`，完整日志为 `out/verification/pwa/check.log`。中间曾发生的 WebKit 双标签页测试超时、trace 连续截图对照和最终配置均保留在报告中，原有测试断言与超时未放宽。

**图形恢复的已验证边界**

WebGL 上下文失效时保留 VM、CPU 图像和存档，并暂停脚本、计时器、转场与媒体。程序和纹理重新创建后提交首帧，再根据用户暂停意图继续；未变化的静态画面也会重新上传。构造阶段或纹理上传中途失效、重复恢复、资源分配失败/重试及停止重建均有三浏览器双后端验证。

GPU 丢失/恢复使用浏览器的 WEBGL_lose_context 扩展触发真实资源失效；没有执行物理显卡重置或穷举驱动行为。自动暂停保留 Timer 剩余期限和转场时间，System.getTickCount 继续保留宿主单调时钟语义。Wave/VideoOverlay 的播放位置与音频静音输出有独立验证；AudioWorklet 统计已修复为暂停期间继续报告零电平。实现、暂停协调、该阶段协议版本 4（后续升到 5）和平台限制见 [图形恢复决策](../decisions/019-graphics-recovery.md)。

图形恢复阶段完整验证为 216 项行为/集成与 386 项浏览器测试；新增的 48 项 GPU/媒体案例覆盖三浏览器和两种 WASM 后端。当前日志见 `out/verification/graphics/check.log`，源码、测试、配置、发布文件、WASM 和截图的哈希见 `out/verification/graphics-matrix.json`。PWA 的既有模拟排除项保持单独记录，原有外部 KAG 36 场景没有在本阶段重跑。

**页面生命周期的已验证边界**

默认隐藏页面会暂停；可关闭后台暂停，但 freeze/pagehide 仍暂停。返回前台保留原 VM，用户主动暂停和 GPU 未恢复仍能阻止继续。主线程立即清理输入和控制媒体；Worker 在挂起点阻止脚本，异步资源成功/错误返回也遵守暂停。Timer 不补发暂停期间的旧 tick，System.getTickCount 继续使用宿主单调时钟。

后台尝试提交已经进入覆盖层的存档字节，不重入暂停 VM 关闭原生流；失败保留可导出的数据。该行为不能保证操作系统终止前提交完成，也不保存整个 VM 堆。三浏览器的应用信号测试与 Chromium 的真实隐藏/冻结测试分开记录；移动强杀、BFCache、全部加载/seek 中断排列和 Firefox/WebKit 原生冻结未验证。协议 5、输入法处理及测试方式见 [页面生命周期](../decisions/020-page-lifecycle.md)。

页面策略阶段完整 `npm run check` 已通过 **230 项行为/集成与 438 项浏览器测试**；选中案例无失败或跳过，既有 WebKit PWA 网络模拟排除项保持单独记录。新增 14 项 Node 与 52 项浏览器案例，覆盖暂停的异步结果/错误、Timer 与输入、媒体、存档、设置，以及原生隐藏/冻结和按钮按住期间的更新。日志为 `out/verification/activity/check.log`，最终源码/测试/配置/构建/WASM、原生可信事件与中间失败证据见 `out/verification/activity-matrix.json`。外部 KAG 36 场景矩阵未在本阶段重跑。

System 事件使用独立 TypeScript 队列，`eventDisabled` 不暂停 VM 或媒体时钟。支持 add/removeContinuousHandler、精确绑定闭包去重、活列表增删、`-contfreq`、事件异常处理和重新启用时的同步派发。菜单/快捷键检查页面可见性及 epoch，禁用时 popup 仍可返回但不通知 onClick。System 阶段使用 TJS WASM ABI 3、会话协议 9；当前版本与待验证状态见文首。
