# GitHub Actions 验证

本项目的测试和可执行验证探测统一在 GitHub 托管 runner 上运行。本地只进行开发与代码检查，不运行 Node 测试、Playwright、专项探测或 `npm run check`，也不使用本机 self-hosted runner。

第 422 批增加启动中断、脚本错误、模块编译失败和原版 KAG 游戏库重开检查。待托管验证。[422 用例与历史结果](decisions/422-interrupted-script-startup-and-kag-recovery.md)

第 421 批增加长拖动、多指并用、松手异常和移动画面选章检查。待托管验证。[421 用例与历史结果](decisions/421-continuous-touch-and-moving-chapters.md)

第 420 批增加音频处理器启动故障、时限和合奏存读档检查，修订托管过场读回工具的安装步骤。待托管验证。[420 用例与历史结果](decisions/420-audio-mixer-startup-and-ensemble-saves.md)

第 419 批新增缩放窗口选章、菜单翻页、重排和 KAG 菜单存读档用例。待托管验证。[419 用例与托管结果](decisions/419-window-menu-layout-and-chapter-paging.md)

第 418 批新增两个窗口分别丢失和恢复画面的检查，KAG 按钮截图检查扩展至 384 个内部点。待托管验证。[418 检查与托管结果](decisions/418-window-output-recovery-and-picture-deadlines.md)

第 417 批增加日文正式版与体验版从导入到保存、重开和读档的检查。待托管验证。[417 用例与托管结果](decisions/417-japanese-launchers-and-library-editions.md)

第 416 批检查脚本修改与画面通知的先后顺序，分别记录片头回零前后的提交和 Video CD 返回剧情时的整幅画面。待托管验证。[416 用例与托管结果](decisions/416-video-cues-and-chapter-redraw.md)

第 415 批增加触屏多级选章、取消和存档检查，区分连续触摸与独立点按。待托管验证。[415 用例与托管结果](decisions/415-touch-chapter-menus-and-game-input.md)

第 414 批增加重复画面计数、后台暂停和定位区间变化的检查，记录片头实际到期时间。待托管验证。[414 用例与托管结果](decisions/414-private-preroll-after-repeated-submission.md)

第 413 批增加片尾事件晚于定位完成的恢复检查，并在真实首帧到达时记录停止前的回调状态。待托管验证。[413 用例与托管结果](decisions/413-private-preroll-after-late-video-end.md)

第 412 批增加 7-Zip 独立制包与回读、PPMd 模型轮换、分卷书签、游戏库重开和离线首开。待托管验证。[412 用例与托管结果](decisions/412-ppmd-games-and-split-bookmarks.md)

第 411 批直接启动嵌入页面，增加菜单截图和颜色转换对照、Debug 回收诊断与 JPEG 样本恢复。待托管验证。[411 用例与托管结果](decisions/411-game-palette-recovery-and-image-fixtures.md)

第 410 批核对 MIDI 的 127 个非零力度、声道优先级和松键顺序，加入 XP3 演奏、读档与更换输出采样率的场景。待托管验证。[410 用例与托管结果](decisions/410-midi-velocity-and-voice-priority.md)

第 409 批核对延迟配音的逐包地址和解码结果，记录游戏刷新后换轨、定位至 6.35 秒及再播放的实际时钟、画面和声音。待托管验证。[409 用例与托管结果](decisions/409-delayed-voice-opening-and-cutscene-bookmarks.md)

第 408 批保留 Firefox 失败时的指针位置和视口，加入子菜单遮挡、指针捕获、滚轮与原版 KAG 模板的第 32 项分支读档。待托管验证。[408 用例与托管结果](decisions/408-chapter-popup-edges-and-bookmark-selection.md)

第 407 批新增单配音影片、片尾书签和两种时长修复顺序的检查。修正配音剪切样片，继续拒绝错误的随机访问表。待托管验证。[407 用例与托管结果](decisions/407-short-voice-and-fragment-index-clocks.md)

第 406 批将 Windows 原版与 Web 共用的图层恢复观察扩到 17 组，增加章节预览文件与画面检查。待托管验证。[406 用例与托管结果](decisions/406-layer-image-recovery-and-chapter-previews.md)

第 405 批重现 WMV 回到零时显示第二帧的时序，比较完整像素。增加 AVI 索引和 Video CD 扇区跨块检查，补收第 379、390 批报告。待托管验证。[405 用例与托管结果](decisions/405-displaced-wmv-opening-and-legacy-movie-reads.md)

第 404 批加入影片回调上下文、双图层、章节菜单异常恢复和旧内核用例。保留原版构造异常差异，更新第 378、379、390 批的托管记录。待托管验证。[404 用例与托管结果](decisions/404-native-video-overlay-and-chapter-actions.md)

第 403 批增加静音片段的编号画面、读档和完整解码对照，检查紧凑音轨能否借用画面轨中的重复字段。另查第一条配音结束后的 6.35 秒存档。为 Linux 浏览器依赖设置下载时限与备用源。待托管验证。[403 用例与托管结果](decisions/403-caption-first-movies-and-fragment-addresses.md)

第 402 批增加原版输入模式对照、跨窗口选字、菜单快捷键及 KAG 中文姓名存档重开检查。待托管验证。[402 用例与托管结果](decisions/402-ime-composition-and-soft-return.md)

第 401 批增加两条配音各多出 8000 个采样的过场，对照片尾读档、双倍时长和旧影片首次播放。待托管验证。[401 用例与托管结果](decisions/401-cutscene-audio-tail-and-prepared-playback.md)

第 400 批增加九个原版 KAG 对照场景、清理中断检查和旅店退房后的跨章节读档，覆盖刷新重开及 Windows 书签导入。待托管验证。[400 用例与托管结果](decisions/400-kag-chapter-cleanup.md)

第 399 批增加游戏库模块启动失败、写入后丢失回执、会话中断后读档和快速连续导航检查。待托管验证。[399 用例与托管结果](decisions/399-session-loss-and-library-reconnection.md)

第 398 批增加九项原版图层对照和六项图层测试，KAG 恢复存档后检查回调中的命中顺序、画面和真实点击。待托管验证。[398 用例与托管结果](decisions/398-layer-callback-order-and-thumbnails.md)

第 397 批增加首帧定位重试、取消和暂停时钟回退用例，分开记录双语过场的启动阶段。托管 WAVE 参考作业在下载失败后重试一次。待托管验证。[397 用例与托管结果](decisions/397-opening-seeks-and-audio-reference.md)

第 396 批新增单数据轨识别、同名换盘、原版 KAG 重开和 UDF 追加章节用例，逐字节比较有无轨道表时读出的 XA 影片。待托管验证。[396 用例与托管结果](decisions/396-single-track-game-discs.md)

第 395 批补齐模态回调的弹窗种类，增加嵌套中断、覆盖确认和双播放器按键用例。区分影片重播时取消旧请求与撤销已扣住的画面。待托管验证。[395 用例与托管结果](decisions/395-modal-cleanup-and-save-confirmation.md)

第 394 批增加影片回零时落点错误、关闭播放器和延迟读图的检查，保存紧凑样本表影片的画面与片尾回调记录。待托管验证。[394 用例与已收结果](decisions/394-movie-openings-and-final-cues.md)

第 393 批增加原版与 Web 的条件选章、书签交换、长章节返回和游戏重启检查。Node 集成第 2 组分为两个独立作业，五份报告共同核对完整清单。待托管验证。[393 用例与已收结果](decisions/393-kag-branch-fields-and-chapter-returns.md)

第 392 批增加调色板换色、过场逐帧回读、开片中途取消和 KAG 按钮视口截图检查。待托管验证。[392 检查与已收结果](decisions/392-classic-avi-and-opening-recovery.md)

第 391 批增加片尾书签、延迟配音、长菜单往返滚动和连续触摸检查，将声音采集器的统一上限调至 4 秒。待托管验证。[391 用例与已收证据](decisions/391-cutscene-audio-edits-and-chapter-scrolling.md)

第 390 批分别检查原版的单主图层限制和 Web 的多树切换，核对延音松键、暂停配乐和 WebKit 片长。待托管验证。[390 对照与已收结果](decisions/390-passthrough-layers-midi-controls-and-movie-clocks.md)

第 389 批核对保留的按钮、两次回车、分支读档、过场定位和选轨字节，修正菜单清单的两处引号。待托管验证。[389 用例与已收证据](decisions/389-retained-chapter-panels-and-fragment-headers.md)

第 388 批核对分支选择、缺页、配音切换、曲尾录音和重开存档，补充 Node 中断的进度记录。待托管验证。[388 用例与已收证据](decisions/388-streamed-wave-bookmarks-and-cutscene-duration.md)

第 387 批增加切换选章页面的原版对照、实际按键选章后重新读档、转码影片首次播放和循环分别检查声音的用例。待托管验证。[387 新用例与第 375 批完整浏览器统计](decisions/387-staged-chapter-focus-and-converted-audio.md)

第 386 批补充完整选项图像、脚本回调次数、迟到的片头定位和静音重播测试。待托管验证。[386 检查与历史结果](decisions/386-paused-layer-frame-boundaries.md)

第 385 批增加影片暂停、归零、回卷和关闭检查，记录 KAG 按钮点击前后的画布读数。待托管验证。第 375 批普通浏览器已收 19/20 组。[385 验证与历史结果](decisions/385-stopped-movie-and-page-clocks.md)

第 384 批增加 KAG 确认框按键、双播放器选章及画面传输检查，保留字幕逐像素比较。待托管验证。第 375 批已取回普通浏览器 12/20 组。[384 检查与历史记录](decisions/384-menu-ownership-and-confirmation-keys.md)

第 383 批检查全屏交接、暂停时视口独立变化、菜单中途选章和读档。待托管验证。第 375 批离线应用 71/71，普通浏览器已收 4/20 组摘要。[383 结果与检查](decisions/383-fullscreen-players-and-menu-motion.md)

第 382 批增加 KAG 跨版本书签、日文存档、并发写入和明朝字体中断复查。待托管验证。第 375 批构建成功，Node 集成两组不完整。[382 检查与结果](decisions/382-japanese-save-transfer-and-kag-resume.md)

第 381 批补充暂停打开影片、定位回退及菜单调用顺序的检查。待托管验证。第 374 批普通浏览器已收齐 20 组，6164 项通过、107 项失败、4 项超时、10 项跳过。[381 结果与检查](decisions/381-paused-movie-start-and-clock-recovery.md)

第 380 批增加多级菜单拖选和长列表的浏览器检查，按名称核对 26 个菜单诊断用例。待托管验证。第 374 批游戏库已收齐，794/795。[380 结果与检查](decisions/380-popup-chapter-drag-and-menu-coverage.md)

第 379 批新增日文章节、压缩 XP3、重开读档和确认覆盖检查，记录 WebKit 的启动和图层检查进度。待托管验证。第 374 批普通浏览器已收 18/20 组，游戏库已收 4/5 组。[379 结果与检查](decisions/379-storage-spelling-and-webkit-startup.md)

第 378 批增加开场定位回退、换轨前后的脚本时钟以及两种配乐缓冲长度的检查。待托管验证。第 374 批普通浏览器已收 15/20 组，游戏库已收 530/530。[378 结果与检查](decisions/378-preroll-recovery-and-long-wave-queues.md)

第 377 批补充触点转交、按住 KAG 链接、重复启动及恢复片头时的迟到回调检查，待托管验证。第 374 批普通浏览器已收 9/20 组。[377 结果与检查](decisions/377-touch-capture-and-opening-replay.md)

第 376 批增加延迟片头、换配音、片尾书签与调用点诊断检查，待托管验证。第 374 批构建和独立兼容清单通过，集成与播放组有失败，普通浏览器待收。[376 结果与检查](decisions/376-fragment-delays-and-chapter-resume.md)

第 375 批加入全屏查询日志、弹窗期间调整尺寸和新页面恢复书签的检查，待托管验证。第 373 批最终失败，第 374 批四项独立类型检查通过。[375 测试与历史结果](decisions/375-fullscreen-queries-and-modal-resize.md)

第 374 批加入独立应用类型检查、原版标签数据与书签导入、收起和恢复影片的观察。待托管验证。第 334、335、372 批已失败，第 373 批工具类型检查通过。[374 测试与历史结果](decisions/374-kag-tag-data-and-movie-rectangles.md)

第 373 批增加窗口关闭对照与跨页面重开书签检查，修正第 372 批报告的三处类型错误，待托管验证。第 334 批游戏库通过 759/759，普通浏览器已收 18/20 组。[373 测试与历史结果](decisions/373-window-close-confirmation-and-chapter-shelves.md)

第 372 批增加 `vomMFEVR` 播放、暂停、自动播放拦截和首次定位重试检查，待托管验证。第 334 批普通浏览器已收 15/20 组，第 7 组 WebKit 未执行。[372 测试与历史结果](decisions/372-mf-cutscenes-and-stalled-preroll.md)

第 371 批增加片头回零重试、暂停取帧、反色光标和单音轨资源释放检查，待托管验证。第 334 批普通浏览器已收 14/20 组，游戏库已收 4/5 组。[371 测试与历史结果](decisions/371-movie-rewinds-and-cursor-backdrops.md)

第 370 批补充配置选择、错误恢复、双标签页锁及游戏库重开检查。第 334 批已收普通浏览器 10/20 组，3177 项通过、36 项失败、8 项跳过。本批待托管验证。[370 测试与历史结果](decisions/370-launcher-config-selection-and-library-reopen.md)

第 369 批增加配乐切换点的定位、读档录音与双标签页应用锁检查，待托管验证。第 333 批游戏库通过 759/759，普通浏览器仍有 49 项失败。[369 验证范围与历史结果](decisions/369-queued-wave-cursors-and-concert-bookmarks.md)

第 368 批增加九组 KAG 原版与 Web 对照、跨场景存档导入和浏览器重启读档，待托管验证。第 283 批新增 WebKit 普通第 1 组，235 项通过、1 项跳过。[368 测试与历史结果](decisions/368-kag-line-callbacks-and-route-bookmarks.md)

第 367 批增加六组窗口对照、双窗口剧情读档与换轨启动计时，待托管验证。第 333 批普通浏览器已收齐，5854 项通过、49 项失败、10 项跳过。[367 测试与历史结果](decisions/367-window-actions-and-posted-choices.md)

第 366 批增加八项原版转场对照和翻页读档场景，待托管验证。补收第 283 批两份 WebKit 日志，游戏库累计 684 项通过、24 项失败。[366 测试与历史结果](decisions/366-layer-transition-arguments-and-postcards.md)

第 365 批核对图层事件的参数、重入和销毁，检查 KAG 分支读档返回。待托管验证。补收第 283 批三份 WebKit 日志及第 333 批系统 WKWebView 切页结果。[365 测试与历史结果](decisions/365-layer-input-and-route-actions.md)

第 364 批用相同压缩音频的三种布局核对声道、跨文件选曲、存档恢复和真实浏览器录音。待托管验证。补收第 283 批 WebKit 普通第 8 组。[364 测试与历史结果](decisions/364-flac-speakers-and-concert-bookmarks.md)

第 363 批核对过场首帧迟到、片尾重试、停止后的旧回调和选章缩略图存读。待托管验证。补收第 283、333 批共 8 份浏览器日志。[363 测试与历史结果](decisions/363-private-video-replay-and-bookmark-regions.md)

第 362 批对照整图复制、重叠移动、26 种混合模式及选章点击。待托管验证。新增 32 份历史浏览器事件日志，第 282 批已收齐。[362 测试与历史结果](decisions/362-native-transfers-and-scrolling-chapters.md)

第 361 批检查图层绘制原版对照、字形缓存命中时暂停和恢复、重开后选章卡片的整幅画面。待托管验证。补收第 283、333 批摘要。[361 测试与历史结果](decisions/361-native-layer-drawing-and-chapter-cards.md)

第 360 批检查暂停加载、图层准备后的错帧与清理，离线媒体在关服后重新导航。本批待托管验证。第 283、333 批新增作业摘要，逐项日志待补取。[360 测试与记录](decisions/360-paused-opening-and-offline-media.md)

第 359 批增加嵌套宏书签、带缩略图的原版回读和浏览器重开场景。第 282、283、333 批新增作业摘要，逐项日志待补取。本批待托管验证。[359 测试与历史记录](decisions/359-kag-bookmark-argument-order.md)

第 358 批增加七次跨边界拖动、重开书签和 KAG 取消选项检查。保留第 333 批 Firefox 和第 282 批 WebKit 的历史结果，本批待托管验证。[358 测试与记录](decisions/358-paintbox-release-and-choice-bookmarks.md)

第 357 批增加原版窗口释放顺序、登记锁定、双窗口关闭写档及重新载入检查。第 333 批窗口计数偏差与第 282 批存档失败保留，本批待托管验证。[357 测试与历史记录](decisions/357-window-registrations-and-chapter-handoff.md)

第 356 批增加深层容器、回调、失败清理和游戏重开前后的多次读档检查。第 332 批游戏库通过 758/759，本批待托管验证。[356 测试与历史结果](decisions/356-resumed-tjs-containers-and-kag-bookmarks.md)

第 355 批用独立 XZ 发行包检查原版 KAG 启动、分卷书签、游戏库重开、离线读档与大文件回读。待托管验证。[355 检查与历史记录](decisions/355-xz-game-releases-and-bookmarks.md)

第 354 批增加单字装饰、缺字回退、斜排字形和四个方向的粗体字幕检查。待托管验证。[354 像素对照与历史报告](decisions/354-dialogue-pen-and-decoration-width.md)

第 353 批检查跨页短句在变速和暂停前后的逐帧波形、标签与配乐按钮。记录环绕声用例中录音和页面操作的先后顺序。待托管验证。[353 检查与历史结果](decisions/353-wave-device-frames-and-menu-input.md)

第 352 批增加 MIDI 波形对照、变速和循环、跨设备读档、压缩 XP3 重开与四段真实混音输出录音。待托管验证。[352 验证与历史结果](decisions/352-midi-between-output-samples.md)

第 351 批加入 14 个 Windows 与 Web 剧情对照场景，包括日班和夜班两份原版书签。检查只写属性、跨章返回和 XP3 重开，待托管验证。[351 验证与历史结果](decisions/351-kag-field-reads-and-train-bookmarks.md)

第 350 批新增三种影片模式的迟到首帧检查，复查暂停、关闭、播放和定位次数、完整图像及双声道控制，保留原有启动时限。待托管验证。[350 验证与历史结果](decisions/350-paused-video-before-warmup.md)

第 349 批新增七组原版与 Web 图层对照、位图边界和快照检查，以及压缩 XP3 中点击翻转后的标记并读档的场景。待托管验证。[349 验证与历史结果](decisions/349-layer-recovery-after-mask-errors.md)

第 348 批增加六组原版与 Web 的 KAG 对照，覆盖动态回调、转场、虚拟章节、脚本求值和读档。两种内核另测嵌套读取、表达式缓存替换和压缩 XP3 中的票价变化。待托管验证。[348 测试与历史结果](decisions/348-kag-callbacks-and-embedded-expressions.md)

第 347 批增加带编辑记录的 FFmpeg 对照、音视频逐包比对和 XP3 分片影片的片尾读档，记录早于元数据事件的首帧回调。待托管验证。[347 影片与历史结果](decisions/347-fragment-edits-and-paused-first-picture.md)

第 346 批增加第 512 扇区锚点的制盘对照和补零 CD-R 启动、重开验证，记录浏览器安装尝试。待托管验证。[346 制盘与回归记录](decisions/346-open-cdr-anchors-and-padded-recordings.md)

第 345 批用原版控制台文件核对动态图片清单，增加 XP3 选章及重开、暂停期间读取失败和配乐重置后恢复的验证。待托管验证。[345 用例与历史结果](decisions/345-indexed-chapter-preload-and-paused-audio.md)

第 344 批让原版与浏览器共用四份 XP3 章节包，新增大索引、跨分卷指针、取消、损坏后重试和重开读档用例。待托管验证。[344 用例与历史结果](decisions/344-streaming-xp3-indexes.md)

第 343 批增加三组 Windows 与 Web 菜单对照，检查隐藏菜单栏后重排选项、保存并重开章节，以及临时命令的释放和复用。待托管验证。[343 测试与历史结果](decisions/343-hidden-menu-commands-and-window-classes.md)

第 342 批新增 Windows 与 Web 共用的四组事件对照，检查两次真实回车、WMV1 首帧回调顺序、静音恢复与中途关闭。待托管验证。[342 验证与历史结果](decisions/342-opening-replay-and-input-actions.md)

第 341 批检查跨 256 项边界的常量名和数值、恢复编译后的 2048 段文本、三项原版影片事件、斜向装饰的整图和两次按住静音按钮期间的实际音频帧数。待托管验证。[341 验证与历史结果](decisions/341-compiler-pools-and-movie-events.md)

第 340 批新增五项原版与 Web 共用的图层脚本，另测定时淡出、书签恢复、损坏 PNG 的两种偏移恢复顺序和嵌套动作抛错后的对象释放。待托管验证。[340 验证与历史结果](decisions/340-layer-fades-and-window-actions.md)

第 339 批新增无声影片首个回调迟到、片头时钟重试和恢复过程取消的覆盖，分别核对 Wave 播放回复及脚本读到的计数。待托管验证。[339 验证与历史结果](decisions/339-paused-video-and-opening-clocks.md)

第 338 批新增窗口失焦与光标替换、四页渐变、迟到的音乐选择和 13 句原版对照。原生切页用例记录鼠标点击次数。待托管验证。[338 验证与历史结果](decisions/338-stationary-cursors-and-smooth-choices.md)

第 337 批加入全局类被替换后的读档、原版事件释放日志与两种 Asyncify 随机数诊断。浏览器运行时按构建清单加载模块，Node 记录独立的准备和执行结果。待托管验证。[337 验证与历史结果](decisions/337-kag-containers-and-game-diagnostics.md)

第 336 批检查 337 组矩形、25,200 组字体坐标、共享位图和画布点击。新增原版旋转文字与属性接收者对照。待托管验证。[336 验证与历史结果](decisions/336-font-measurement-and-native-rectangles.md)

第 335 批将原版透明转场对照扩至 102 项，新增多窗口时钟和 KAG 逐列滚动、回退、等待与继续。待托管验证。[335 验证与历史结果](decisions/335-transition-clocks-and-rule-planes.md)

第 334 批检查重复配置、同名应用锁和双标签页支线存档，将 Debug 写入前后的实例分开与原版比较。待托管验证。[334 验证与历史结果](decisions/334-launch-options-and-application-locks.md)

第 333 批增加两层 KAG 存档确认与新会话读回，分别验证构造的焦点事件和 Chromium 真实切页，并与原版比较浮窗显示和应用置顶。待托管验证。[333 验证与历史结果](decisions/333-application-stacking-and-fullscreen-bookmarks.md)

第 332 批增加原版预加载与绘图设置对照，检查并行绘制、取消和保存后重开。JPEG、PNG 参考环境在 GitHub 托管机检查 32 位工具链并保留准备日志。待托管验证。[332 验证与历史结果](decisions/332-indexed-preload-and-parallel-color.md)

第 331 批新增原版点击区域与设备归属对照，两套内核检查双窗口绘图，浏览器点击共享相册，格式用例检查 FLAC 曲目表跨块解码与取消。待托管验证。[331 验证与历史结果](decisions/331-shared-province-drawers-and-flac-tags.md)

第 330 批新增五项原版菜单对照，两套内核从弹出菜单保存并重开 KAG 书签。浏览器核对键盘选章与计时器重排。待托管验证。[330 验证与历史结果](decisions/330-native-menu-actions-and-resume.md)

第 329 批新增五项原版声音对照，两套内核验证源码与字节码换曲，浏览器检查静音时的波形。Wine 保留环境安装日志。待托管验证。[329 声音用例与历史结果](decisions/329-native-sound-buffers-and-visualization.md)

第 328 批增加 Windows 原版消息循环对照，检查两条选择的确认与取消、计时器构造、超长间隔和回调内关闭。两套 Web 内核均检查源码与字节码，浏览器经实际点击、保存和重开复核路线。待托管验证。[328 控制与历史结果](decisions/328-native-timers-and-trigger-actions.md)

第 327 批新增 KAG 方法重绑、复制时重入、正文与预览共存的读档检查。Wave 对照分别记录立即选择和等待后选择的计数、双声道输出、标签与画面。待托管验证。[327 用例与历史结果](decisions/327-kag-state-and-paused-music.md)

第 326 批对照原版的影片状态、方法接收对象和 96 项字典顺序，检查两个播放器的独立回调、低内存查找和后续 MP4 分片的样本上限。待托管验证。[326 验证记录](decisions/326-video-receivers-and-low-memory-lookup.md)

第 325 批检查双窗口资源释放、原版参数错误及低帧率片头，在真实停止点击时记录画面和音频。待托管验证。[325 验证记录](decisions/325-window-state-and-sparse-openings.md)

第 324 批增加 Windows 原版与 Web 的静止指针对照，记录旋转装饰线 80 种组合各自的检查结果。待托管验证。[324 验证记录](decisions/324-stationary-menu-input.md)

第 323 批增加双窗口菜单与重绘检查，改用分声道打包方式传递 Playwright 录音，继续逐样本和逐标签核对。待托管验证。[323 验证记录](decisions/323-layer-controls-and-audio-capture.md)

第 322 批对照原版的字体方法，在重建字幕图层时检查两套字形，并逐块核对两轮副歌的源位置。待托管验证。[322 验证记录](decisions/322-dialogue-fonts-and-chorus-cursor.md)

第 321 批在一次点击内逐像素检查连续两帧，分开记录原版 KAG 图层、画布和截图。系统 WKWebView 的 Swift 程序在工作进程内共享。待托管验证。[321 验证记录](decisions/321-explicit-window-pictures.md)

第 320 批用相同脚本对照原版与 Web 的 `Debug` 类。Node 文件覆盖要求子进程摘要和套件计数相符，另在两种 Wasm 代码回收设置下检查输入。待托管验证。[320 验证记录](decisions/320-native-debug-and-input-coverage.md)

第 319 批核对旧存档标识、301 个文件倒序重开、1 万项名称查找，以及分片影片换配音前后的定位。待托管验证。[319 检查和历史结果](decisions/319-game-startup-and-audio-switch.md)

第 318 批加入原版图层点击与排序对照、六次实际菜单选择、两种脚本执行方式的属性写入顺序，以及返回片头时的双重暂停。待托管验证。[318 验证场景](decisions/318-layer-choice-and-opening-retry.md)

第 317 批加入延迟读取 Ogg 配乐、录音静音区间、混合和覆盖影片首帧的检查。另补多层 ZIP 读取结果类型。待托管验证。[317 场景与历史结果](decisions/317-conditional-music-and-silent-video.md)

第 316 批按 WebKit 记录重现第 10 帧恢复失败，另测真实 MP4 的预播、回调、完整图片和双重暂停。待托管验证。[316 场景与历史结果](decisions/316-paused-frame-boundary-and-resume.md)

第 315 批核对两个窗口分别接收和撤销影片画面，XVID 和 VC-1 回到较早位置后继续比较全部图层像素与窗口回执。待托管验证。[315 影片画面与历史结果](decisions/315-stationary-video-window-pictures.md)

第 314 批新增五个影片准备时限与取消场景。Firefox 独立切页改用托管系统浏览器，保留音量、焦点与真实输入检查。待托管验证。[314 场景与历史结果](decisions/314-video-selection-deadline-and-native-firefox.md)

第 313 批用 257 个同一采样位置的标签核对混音器、音频端口和 TJS 的回调次序，另检查第 129 次回调销毁播放器、切回游戏后的音量和录音期间的事件积压。待托管验证。[313 传输与焦点](decisions/313-wave-label-delivery-and-tab-focus.md)

第 312 批用 FFmpeg 和 metaflac 制作音频相同、第二轨起点相差 15 个 CD 帧的两张盘，检查曲目、去加重、同名换盘、游戏库重开与浏览器实录。待托管验证。[312 音乐盘与历史作业](decisions/312-flac-album-cuesheets.md)

第 311 批用同一组脚本对照 Windows 原版、Asyncify、JSPI 和浏览器，另用真实点击核对区域图。待托管验证。[311 像素读写和历史作业](decisions/311-layer-pixel-access.md)

第 310 批增加首帧回退、真实解码器画面对比和两种 TJS 内核的故障注入，检查存档导出、停止重试与重开读档。待托管验证。[310 验证范围与历史结果](decisions/310-opening-rewind-and-native-traps.md)

第 309 批过场专项完整运行 MP4 选轨与 Blob 测试，增加逐样本标志、跨 4 GiB 地址、单配音和 XP3 双语回放。待托管验证。[309 验证范围与历史证据](decisions/309-compact-mp4-soundtracks.md)

第 308 批新增五项原版和 Web 共用的存档场景，补充读档中断、双路线复制、XP3 菜单重放和旧内核检查。待托管验证。[308 检查项目和历史结果](decisions/308-kag-bookmark-lists-and-parser-copies.md)

第 307 批增加两个八度的 MIDI 调律对照、分段设备指令、两个采样率下的定位和密集鼓点测试，游戏按钮新增六次录音。待托管验证。[307 验证依据与旧报告](decisions/307-midi-scale-tuning-and-seek.md)

第 306 批增加跨画布的字体卸载与改名、暂停影片在多个窗口的提交顺序和 Worker 刷新取消回归。XVID 往返定位时保留三份画面。[306 验证依据与待核对项](decisions/306-dialogue-font-removal-and-paused-pictures.md)

第 305 批为省略首组偏移的单语及双语影片增加逐包核对、完整画面和声音解码比较、超过 4 GiB 的稀疏地址、浏览器切换配音及压缩 XP3 播放回归。待托管验证。[305 样片和上批报告](decisions/305-implicit-mp4-sample-addresses.md)

第 304 批增加控制台错误重入、局部变量复用、全局类严格相等和 KAG 连续点击后导出日志的检查。第 294 批两段 Windows 原始日志作为补充基准保留。[304 验证记录和待核对项](decisions/304-console-errors-and-registers.md)

第 303 批增加 Windows 原版和 Web 的标题阴影取样、换色与清理后的整图对照、混排字距和 WebKit 阴影读回检查。[303 验收条件和历史结果](decisions/303-title-shadows-and-fallback-spacing.md)

第 302 批增加暂停返回片头时的重复计数、迟到回调、画面漂移、替换和关闭场景。新取回第 293 批 WebKit 三份分组报告和第 274 批 Firefox 三份分组报告。[302 验证范围和历史结果](decisions/302-private-opening-recovery.md)

第 301 批增加多种配乐格式的光盘时长、数据轨前静音、拆分后的两种影片扇区、原版脚本接口和实际过场回归。已取回第 293 批最后一组游戏库及其他六份浏览器事件记录。[301 检查与分组结果](decisions/301-cue-music-and-xa-movies.md)

第 300 批为远程 XP3 和目录清单中的 ZIP 新增跨会话场景，检查请求范围、画面像素、清空后的存档、损坏恢复和跨标签页写入。取回第 274、293 批共九份新增报告，保留未完成分组。[300 测试范围和托管报告](decisions/300-remote-game-cache.md)

第 299 批核对 Windows 原版视频参数的两组错误文本、Web 端播放与暂停状态、完整循环期间的停止和跳转，以及 WebKit 混合模式的首帧和定位时间。第 273 批已结束，普通浏览器和游戏库分别有 148、25 项失败。[299 回归明细与尚缺的分组](decisions/299-video-arguments-and-loop-control.md)

第 298 批检查低内存模式下的对白翻页、慢速系统字体查询、控制台命令排队和停止。对照 `cutscene-inherited-tracks.tap`、`single-inherited` 及独立影片校准，分别记录解码结果、游戏图层和浏览器直接播放表现。[298 待验场景与新增分组](decisions/298-dialogue-fonts-and-fragment-addresses.md)

第 297 批复核 `game-lettering-and-openings.tap`、`video-delayed-opening`、`video-mixing`、`video-frame-cue` 和 `video-host-ownership` 中的七个片尾场景。查看 `node-integration-coverage` 及四份集成测试执行清单，分开记录未结束文件与失败文件。[297 过场验证和历史结果](decisions/297-cutscene-opening-and-final-cue.md)

第 296 批在 `game-launcher-map.tap` 和 `game-patches-and-conditional-music.tap` 复核四层发行包、分卷、清缓存后分段读取、注册表、换盘与补丁。浏览器检查 `zip-entry-retry` 和游戏库 `launcher-map`。分别取回 Node 套件的执行覆盖及失败位置、六份独立 UDF 对照。新用例待托管验证。[296 验收与之前的结果](decisions/296-multilevel-zip-releases.md)

第 295 批在 `game-event-cleanup.tap` 和 `game-wave-labels-jspi.tap` 核对混合队列、换曲与回调清理。查看 `game-window-timer-volume.tap`、`wave-mask-observations`、Firefox 真实标签页切换及 `native-webkit-wave-tabs` 六份报告。完整 Tests 同时复查历史宿主诊断。[295 托管记录](decisions/295-wave-events-and-tab-activation.md)

第 294 批在 `original-kag-bookmark-comparison` 对照 `trace-label-cache` 的两次调用和 `trace-arguments` 的九次调用。查看 `rawMatched`、`matched`、两端原文和寄存器。另查 `game-text-units*.tap`、控制台备份、`font-backend-result` 和影片时钟类型检查。[294 托管记录](decisions/294-kag-console-and-font-replacement.md)

第 293 批复核 `delayed-opening`、`restored-mixer-decoder`、`video-host-ownership`、旧影片发往两张图层的准备帧和 `zip-entry-retry`。对照 `game-lettering-and-openings.tap`、`game-disc-sessions.tap` 和三份卷描述符及文件摘要。第 292 批最终失败，普通浏览器已收 20/20 组。[293 托管记录](decisions/293-opening-clocks-and-zip-launch.md)

第 292 批核对 `game-vertical-font.tap`、`vertical-lookups/` 的五份字体及 HarfBuzz 结果、`font-backend-result` 和 `vertical-dialogue` 的完整画面。检查 `game-text-units.tap` 与 `game-text-units-jspi.tap` 的像素读取计数、取消和存档顺序。对照 `jpeg-startup-precision` 的驱动时间记录及浏览器进程报告。[292 新场景和历史证据](decisions/292-vertical-dialogue-and-pixel-reads.md)

第 291 批在 `game-patches-and-conditional-music.tap` 检查迟到的分支读取、两声道、标签和错误处理。在 `game-vorbis-speakers.tap` 和 `game-wave-labels-jspi.tap` 核对两种暂停顺序、存档和重开后的播放位置。游戏库查看 `music-bookmark`、两份 `music.ksd` 和实际录音。[291 托管证据](decisions/291-conditional-music-bookmarks.md)

第 290 批核对 `game-swap-discs.json` 的制盘摘要、`game-swap-discs.tap` 和 `game-swap-discs-jspi.tap` 的同名章节、双光驱和中途换盘，以及 `game-device-files.tap` 的文件确认。浏览器查看 `retained-disc-selector`、`chapter-disc-results`、两次启动的截图和书签。游戏专项作业时限改为 15 分钟，之前中断的影片步骤单独限 10 分钟。[290 证据与待核对场景](decisions/290-reloading-disc-chapters.md)

第 289 批核对 `game-event-cleanup.tap`、`game-wave-labels-jspi.tap` 的点击换曲与标签顺序，`game-text-units.tap` 和 `game-text-units-jspi.tap` 的原生返回，以及 `game-lettering-and-openings.tap` 的暂停和首帧。浏览器对照 `wave-mask-observations`、`switch-opening-retry`、`movie-open-playback`、`movie-choice-observations` 和混合画面的采样值。[289 报告与待核对场景](decisions/289-wave-labels-and-paused-movies.md)

第 288 批检查 `game-lettering-and-openings.tap` 的时钟截断和图层重试、`game-text-units.tap` 的位图测宽。浏览器查看 `switch-microsecond-clock`、`edit-return-mixer`、`video-control-handoff`、`playing-audio-switch-clocks`、`font-backend-result` 和 `wave-focus-observations`。两个 Node 主套件先上传含进程记录的精简报告。核对文件完整性、汇总和退出状态。[288 报告与待核对场景](decisions/288-cutscene-clocks-and-font-changes.md)

第 287 批复查 `node-files.json` 的文件结束记录。查看 `game-text-units*.tap` 的两段字号命中与图层日志、`game-lettering-and-openings.tap` 的帧计数与取整、`game-split-saves-and-disc-audio.tap` 的备份和控制台。浏览器核对 `platform-pages`、`vfr-seek-registrations`、`console-burst`、`pending-all.json` 与 `restore-rollback`。待托管验证。[287 验收与第 248、284 批结果](decisions/287-dialogue-video-and-save-recovery.md)

第 286 批在 `original-kag-bookmark-comparison` 查看 191 个共同场景、4 份原版书签、9 段文件日志、Web 日志回调和两种模式的整数存档。Chromium 另从原版存档选择器导入两条路线。跨后端、字幕章节和多段光盘分别查 `route-transfer.tap`、`cutscene-timed-text.tap` 与 `game-disc-sessions.tap`。待托管验证。[286 验收及第 248、284 批结果](decisions/286-kag-bookmark-returns.md)

第 285 批复查 `tools-typecheck-log` 的 14 条错误。图层和软件输出分别查看 `game-low-memory-and-dialogue.tap`、`game-drawing-options.tap`，原版 KAG 启动和读档查看 `combined-launcher-observations` 与 `software-low-memory-route`。待托管验证。[285 验收与第 248、284 批报告](decisions/285-low-memory-scenes.md)

第 284 批在 `game-lettering-and-openings.tap` 检查初始时钟和画面身份，浏览器查 `video-host-ownership` 与 `numbered-complete-frame-handoff`。测试覆盖重建、取消、错帧、像素变化和原启动期限。待托管验证。[284 验收与第 248 批普通浏览器记录](decisions/284-frozen-opening-audio.md)

推送的最后一条提交消息含 `[checkpoint]` 时，Tests 使用该分支上单独的共享队列。积压较多时可以用它验证一次累计改动。每次推送仍只启动一个 Tests 工作流，检查范围沿用该提交的原有选择。普通推送、手动诊断和拉取请求的队列不变。两条推送队列都保留早前的任务，回收时按提交和运行编号区分。

第 283 批在 `game-window-timer-volume.tap` 检查拖动、按键与脚本返回。浏览器查看 `begin-move-dom-observation`、`window-press-retirement` 和 Pad 几何用例。Windows 两个系统的原生报告分别核对 7 项记录、有效观察、失败与清理。待托管验证。[283 验收与第 248 批结果](decisions/283-window-drag-release.md)

第 282 批在 `game-text-units.tap` 和 `game-text-units-jspi.tap` 核对绘字与存档顺序、暂停和取消、共享图像及 BMP 字节。浏览器附件 `platform-pages` 逐页对照缓存命中与回退、裁剪区外像素、剧本位置和整页摘要。待托管验证。[282 验收与第 247 批最终结果](decisions/282-cached-dialogue-drawing.md)

第 281 批在 `game-lettering-and-openings.tap` 检查过场片头恢复与换配音的帧边界。浏览器报告 `video-host-ownership` 新增三项片头恢复和一项暂停换配音，核对编号画面、全部像素、时钟与资源释放。待托管验证。[281 验收与第 247 批普通浏览器结果](decisions/281-cutscene-opening-and-audio-boundary.md)

第 280 批在 `game-split-saves-and-disc-audio.tap` 检查连接关闭、重试与事务取消。浏览器检查原版 KAG 启动取色失败后继续阅读、三次启动的存档计数、导入中断回滚及游戏库重开。待托管验证。[280 验收与第 247 批报告](decisions/280-startup-colors-and-save-recovery.md)

第 279 批在 `game-lettering-and-openings.tap`、`vfr-private-playback` 和 `video-host-ownership` 核对变帧率画面与暂停位置。Node 行为、集成和专项诊断改在同一工作流独立运行。查 `build-logs` 中的文件清单和 `node-reports-conformance`、`node-reports-integration`、`node-reports-diagnostics`。前两组各自核对 `node-files.json` 与 `node.tap`，后者单独统计。待托管验证。[279 验收与第 247 批现场](decisions/279-paused-cutscene-intervals.md)

第 278 批在 `game-drawing-options.tap` 检查像素和窗口恢复，在 `software-renderer.spec.ts` 检查双窗口、缩放选项及原版 KAG 教程。Linux WebKit 补充组见 `software-window-results`，与 macOS WebKit 和 `runtime-results` 分开核对。待托管验证。[278 验收与第 247 批结果](decisions/278-software-window-presentation.md)

第 277 批在 `game-text-units.tap` 和 `game-text-units-jspi.tap` 对照逐字测量与定时器，浏览器在 `platform-pages` 对比整页像素摘要，在 `original-reading-modes` 对比按 F 前后各项调用计数和到达选项时的状态。待托管验证。[277 验收和第 246 批最终结果](decisions/277-kag-fast-forward-widths-and-timers.md)

第 276 批在原版与 Web 对照 9 组 KAG 日志和解析器行为。查 `kag/comparison.json`、`kag/web-comparison.json` 的 `trace-` 记录、两份 `game-text-units*.tap` 和浏览器渡船短篇的 `ferry-pages`。待托管验证。[276 验收及第 246 批 Firefox 游戏库结果](decisions/276-kag-logging-callbacks.md)

第 275 批在 `game-lettering-and-openings.tap` 与 `video-host-ownership` 检查页面刷新停顿、继续播放、定位和取消。用 `refreshAttempts` 对照实际影片回调和页面刷新。另查 `game-textures-and-cd-loops.tap` 的设备帧和两份 `fade-time-*.json` 的淡出时长。待托管验证。[275 过场刷新与第 246 批新增报告](decisions/275-cutscene-page-refresh.md)

第 274 批在 Windows 原版和 Web 对照 9 组图层操作，见 `comparison.json` 中的 `layerTransfers`。两种虚拟机另查日志回调和对象释放。浏览器点击切换三张图鉴卡片，逐像素检查整幅画布。待托管验证。[274 验收及第 246 批浏览器结果](decisions/274-layer-transfers.md)

第 273 批在 `game-split-saves-and-disc-audio.tap` 检查按文件导出、改写和容量边界。浏览器记录 `updated-selection.json`、`pending-save.json` 与 `competing-tab.json`。游戏库重开后用 `chapter-99.zip` 和 `chapter-7.json` 分别恢复原版 KAG 章节。待托管验证。[273 验收及第 246 批部分结果](decisions/273-selected-save-export.md)

第 272 批在 `game-recorded-chapters.tap` 检查分段目录、文件入口和续表。独立光盘作业逐个比较两张受损 IMAPI 盘的文件和原盘的 7-Zip 清单。游戏库的 `disc-boot-input`、`disc-boot-observations` 和 `original-disc-bookmark` 保存损坏位置、两次启动和书签。待托管验证。[272 验收及第 245 批最终结果](decisions/272-udf-metadata-recovery.md)

第 271 批在 `game-chapter-and-media.tap` 比较分片选轨文件，在 `video-host-ownership` 检查恢复、再次报错和关闭。`fragment-cutscene-observations` 记录换配音及 6.025 秒处的片尾。[271 验收及第 245 批普通套件结果](decisions/271-fragmented-cutscene-duration.md)

第 270 批在 `game-text-units.tap` 与 `game-text-units-jspi.tap` 检查状态读取、存档写入和清理顺序。`platform-pages` 比较两页画面，`original-reading-modes` 记录按 F 前后的调用计数。待托管验证。[270 验收与第 245 批浏览器归档](decisions/270-kag-message-layer.md)

第 269 批在 `cross-edition-files` 和 `save-transfer-observations.json` 检查版本间复制、保留未选文件和 KAG 读档。在 `game-register-lifetime.tap`、Windows 原版图层顺序对照及 `chapter-layer-log` 比较图层树和日志。待托管验证。[269 验收与第 245 批部分结果](decisions/269-cross-version-bookmarks-and-layer-dumps.md)

第 268 批在 `nero-reference/readback.json` 对照四段原始 NRG 影片，在 `cutscene-comparison.log` 核对跨区段影片字节。浏览器用 `video-cd-observations` 记录播放和继续剧情。Node 主套件外另存两组 `event-lifetime` 报告。[268 验收与第 245 批中断记录](decisions/268-xa-movie-tracks.md)

第 267 批在 `game-register-lifetime.tap` 验收菜单反复登记与清理中断，在 `native-eri/returned-objects` 比对原版登记、分组和弹出结果。浏览器用 `chapter-menu-rebuild` 记录原版 KAG 模板菜单的选章过程。[267 验收、第 244 批最终结果与第 245 批部分结果](decisions/267-rebuilding-chapter-menus.md)

第 266 批通过 `game-lettering-and-openings.tap` 核对暂停事件、取消与超时。`video-host-ownership` 和 `script-pause-clock` 比较实际暂停位置、恢复次数、脚本回调和重复调用后读到的帧号。[266 验收和第 244 批补收](decisions/266-video-pause-clock.md)

第 265 批用 `game-split-saves-and-disc-audio.tap` 检查同一游戏备份的精确路径、分块处理、取消和多标签页容量冲突。浏览器用真实文件选择器恢复进度，游戏库重开后检查 KAG 章节、图鉴和笔记。另在停止过场时记录尚未提交的换轨请求。[265 验收和第 244 批已发布的结果](decisions/265-backup-restore-and-cutscene-stop.md)

第 264 批在 `udf-vat-reference/session-201` 留存 Linux 制盘镜像、目录摘要和两种封装的逐文件比对。在 `game-recorded-chapters.tap` 检查旧包引用、跨区段取数、备用目录和分支读档。游戏库保留停机前的页面状态和日志。[264 验收和第 243 批游戏库失败](decisions/264-multisession-udf-games.md)

第 263 批用 23 个短片检查 Windows Media 和 QuickTime 颜色描述的适用边界。八个独立 XP3 场景核对实际影片、游戏读回和两张图层。另按 WMV1、VC-1 的画面时间重放暂停定位次序，保留 KAG 转场失败时的首屏。[263 验收和第 243 批逐项记录](decisions/263-windows-quicktime-color-and-paused-seeks.md)

第 262 批对照 Windows 原版、Web 源码和字节码的两层剧本返回，检查菜单关闭、退出重试、读取中停机和解析器名额。浏览器另核对 XP3 重开后的三幕画面、原版书签与 64 位票号。[262 验收和第 243 批浏览器汇总](decisions/262-kag-return-frames-and-reader-lifetime.md)

第 261 批在 `game-lettering-and-openings.tap` 检查回零和迟到的画面回调。在 `video-host-ownership` 复查三种显示模式、暂停换配音与取消，在 `video-cd-observations` 检查首幅通知、返回时钟、三段音调和后续章节。双语 MPEG 和交错 MP4 另记录实际读图。[261 验收和第 243 批现场](decisions/261-cutscene-rewind-and-language.md)

第 260 批验证跨线程传递的 MP4 索引、完整选轨结果与资源归还，复查原始光盘、ZIP、HTTP 和游戏库中的大影片。临时存储覆盖文件合并时取消、二进制分块损坏与额度恢复。另检查重建后的解码器在静音播放中再次注册画面回调。[260 验收和第 243 批分组记录](decisions/260-large-cutscene-storage-and-selection.md)

第 259 批在两张图层上核对准备回调选帧和暂停时钟，检查静音播放期间的图像与双声道输出。对比分片影片在打开、换轨和主动定位时的起始位置。独立转档与压缩 XP3 场景分别检查两种 AVI 的码流、时钟与实际颜色。[259 验收和第 243 批分组记录](decisions/259-paused-cutscenes-and-avi-color.md)

第 258 批检查按住授权按钮时设备恢复、静音后的实际输出和换配音时同一帧的回调顺序。另测提交前关闭和候选时钟偏移。[258 验收与第 243 批部分结果](decisions/258-sound-and-video-controls.md)

第 257 批用 game-linked-playback.tap 检查长 Ogg 定位、回跳前 37 帧的播放和延迟交付。浏览器同时比较设备帧、源游标、实际页请求和两声道的连续零值。[257 验收及第 242、243 批结果](decisions/257-linked-music-playback.md)

第 256 批在两种内核中逐字检查 1024 个码元。Windows 和 Web 另对照五组 KAG 脚本，浏览器比较点击翻页前后的剧情游标和整幅画面，并保留原版教程按 F 后未完成的查询。[256 验收方法与历史结果](decisions/256-dialogue-and-fast-forward.md)

第 255 批分别验证真实标签页切换、嵌入页面焦点和受控的页面恢复时序。检查两次往返的游戏回调、混音器确认、七段录音及停止清理。Firefox 使用独立显示中的临时配置，macOS 使用系统 WebKit 的双标签窗口。[255 验收方法与第 242 批结果](decisions/255-background-music-and-activation.md)

第 254 批用 `genisoimage` 制作追加目录与 CD Extra，用 `isoinfo` 独立读回 XP3 和剧情文件。`game-disc-sessions.tap` 检查跨区段读取、音轨边界与换盘，游戏库另查录音、重开和 KAG 读档。[254 验收与第 242 批浏览器摘要](decisions/254-multisession-game-discs.md)

第 253 批在 `game-cd-speaker-layout.tap` 检查延迟回复时的跨循环音频，在游戏库保留 `library-disc-d-loop` 录音。用 `game-decimal-native.log` 核对算术，用 `rounding-native.json` 和 `rounding-web.json` 比较 288 个新输入。后续批次可先下载 `inventory-compatibility-<浏览器>` 核对提交与逐项结果。[253 验收及第 241、242 批证据](decisions/253-loop-prefetch-and-decimal-boundaries.md)

第 252 批用 `pkzip-game-authoring` 保存独立压缩和解压的五份样本，`game-zip-pkzip.tap` 检查九种设置、损坏输入、大文件、Deflate64 及游戏分支。游戏库的 `pkzip` 用例从三卷中选取一份书签，刷新后核对原版宏返回和 KAG 存档。`switch-selected-opening` 检查片头换轨及失败回退。待托管验证。[252 验收步骤与第 241 批报告](decisions/252-legacy-zip-games.md)

第 251 批用 `timed-text.json` 记录包含内嵌字幕和章节的 MP4。`cutscene-timed-text.tap` 和 `timed-text/comparison.json` 检查六种选轨组合及损坏文件。浏览器另查压缩 XP3 和分片影片。[251 验收及第 241 批 Chromium 游戏库报告](decisions/251-mp4-timed-text.md)

第 250 批用 `integer/native.json` 对照原版的整数计算与重存，`integer/web.json` 记录源码、字节码和导入结果。`node-reports/route-transfer.tap` 检查 Asyncify 与 JSPI 双向读档。[250 验收及第 241 批已发布的报告](decisions/250-route-shifts-and-saves.md)

第 249 批用 `vorbis-speaker-reference` 的 `chain.json` 核对独立重采样，用 `game-vorbis-speakers.tap` 对照分块读取、剧情标记和重新读档。浏览器 `vorbis-chain.spec.ts` 记录三段实播声音和暂停结果。[249 验收及第 240 批最终结果](decisions/249-vorbis-chains.md)

第 248 批在 `game-lettering-and-openings.tap` 记录片头和暂停定位检查。浏览器用 `video-host-ownership` 核对第 36 帧、真实暂停和中途关闭。游戏库用 `library-cutscene-stages` 区分片头、选轨和第 3 秒定位。[248 验收及第 240 批 Firefox 和 WebKit 游戏库第 2 组报告](decisions/248-library-cutscene-presentation.md)

第 247 批在 `game-launcher-map.tap` 检查 ZIP 版本、注册表与分支读档，在 `game-patches-and-conditional-music.tap` 检查内层光盘、补丁和换盘。游戏库的 `launcher-map.spec.ts` 增加单版本自动选择和双版本分别保存、刷新、读档。[247 验收及第 240 批 Chromium 游戏库报告](decisions/247-zip-game-editions.md)

第 246 批增加原版独立进程 `returned-objects`，在 `original-kag-bookmark-comparison` 中分别保存原始日志和两种 Web 脚本的读回。用 `game-register-lifetime.tap` 查菜单和终结器，用 `game-chapter-and-media.tap` 查 MIDI 逐样本、循环和跨采样率读档。[246 验收及第 240 批失败分布](decisions/246-midi-clocks-and-object-release.md)

第 245 批在 `cutscene-reports` 记录解码器返回值和宿主退出状态，浏览器对照独立 DAT 与 XP3 中的影片。`udf-vat-reference` 保留原始 CD-R 的挂载结果，另列外置表对照。三组独立兼容性验收把严格类型检查放到浏览器流程之后。[245 验收与第 239、240 批归档](decisions/245-standalone-video-cd.md)

第 244 批用 `video-host-ownership` 检查替换前后的视频元素与释放顺序，结合 `first-frame-recovery-observations` 和画面归档核对双层画面、迟到回调和恢复后的 880 Hz 声音。原游戏换轨用例另存页面刷新和静音预热的观察记录。[244 验收及第 236 至 239 批补收](decisions/244-cutscene-decoder-recovery.md)

第 243 批在 `large-cutscene` 中分别检查 OPFS、拒绝文件写入后的 IndexedDB 和浏览器默认临时会话。用 `indexed-movie-storage-result` 核对跨块读取与异常退出回收，用 `game-chapter-and-media.tap` 核对影片释放通知和存储预算。[243 验收和第 233 至 236 批补收](decisions/243-temporary-movie-storage.md)

第 242 批在 `game-cd-speaker-layout.tap`、`disc-layout.json` 和浏览器录音中核对光盘声道。实数有 396 个历史对照及 340 个新样本，分别检查 `scale-*.json` 和 `frontier-*.json`。字典释放顺序另见 `game-register-lifetime.tap`。[242 验收和第 230 至 233 批补收](decisions/242-disc-speakers-and-decimal-limits.md)

第 241 批用 `tjs-integers-native.log` 核对整数运算，用 `integer/native.json` 与 `integer/web.json` 对照原版、脚本和存档。查看 `game-route-flags.tap`、两份原版 KAG 书签和浏览器重开后的画面，分别确认条件编译、跨章节返回和选中路线。[241 验收和第 227 至 230 批补收](decisions/241-integer-flags-and-conditional-scripts.md)

第 240 批的 `game-lettering-and-openings.tap` 检查字形采样、片头时钟和暂停定位。Windows 原版新增 `glyph-res4` 和 `glyph-res8`。浏览器的 `glyph-coverage` 记录实际字体边缘，`retain-warm-opening` 核对真实首帧、开头时钟和播放器释放。[240 验收与第 225 至 227 批结果](decisions/240-opening-clocks-and-glyph-sampling.md)

第 239 批的 `game-wave-buffers.tap` 检查预读范围、跳转和分支音乐。Wine 在独立原版进程中运行三种配置，检查 `original-sound-wine/wave-buffers/comparison.json` 的暂停标志与剧情标签。浏览器另存 `overture` 录音和 `overture-chapter` 画面。嵌入游戏与标签页切换的焦点结果分别记录。[239 验收与五组补收记录](decisions/239-wave-buffers-and-focus.md)

第 238 批的 `game-drawing-options.tap` 和 Windows 原版 `draw-options` 记录绘图设备偏好和重建。浏览器的 `chapter-zoom-pixels` 记录缩放前后逐通道误差和显卡资源。影片的 `switch-opening-clock` 使用真实解码器和受控定位范围，另查未修改定位范围的 `numbered-interleaved`。 [238 验收与第 225 批补收记录](decisions/238-scaled-chapters-and-opening-frames.md)

第 237 批在 `game-window-timer-volume.tap` 中检查计时器积压、窗口选项和 CD 音量。Windows 原版另存 `mouse-wheel/comparison.json`、`cd-volume` 配置读数和 `event-property-timer-wide` 属性记录。浏览器检查原版 KAG 对白、滚轮坐标、输入位置和提交文本。[237 验收和第 225 批游戏库报告](decisions/237-window-input-timers-and-disc-volume.md)

第 236 批在 `game-split-saves-and-disc-audio.tap` 中检查按文件恢复、分卷、路径冲突和取消。浏览器比较导入前后导出的整份存档，原版 KAG 再实际读档。真实 Chromium 窗口测试在 `audio-device-return` 中记录挂起前后设备与影片时钟。Video CD 的 `video-cd-observations` 保留 4.5 秒内采样数、媒体时间、音频时钟、画面计数和额外观察时间。[236 验收条件与历史报告](decisions/236-selective-bookmarks-and-audio-return.md)

第 235 批在 `game-recorded-chapters.tap` 中记录 UDF 追加目录、跨区段读取、XP3 启动与 KAG 读档。独立制盘结果见 `udf-vat-reference` 下的 `strategy-4096-worm` 和 `strategy-4096-dvd`，原 VAT 两组单列。过场报告 `vc1/comparison.json` 另收 H.264 时间字段和末三包。浏览器检查脚本时钟、实际画面及游戏库重开。[235 验收与上次结果](decisions/235-recorded-chapters-and-vc1-timing.md)

第 234 批起，浏览器的 `browser-log-*` 和 `browser-results-*` 归档均收集 `browser-events.jsonl`。在同一提交、运行、尝试和分组内，按 `plan` 中的用例 ID 和重试序号匹配 `begin`、`end`。用例结束状态与作业终态分别记录。取消后没有 `end` 的用例不计为通过。跨批次按文件和完整标题查找。图层更新和光盘重采样另看 `game-textures-and-cd-loops.tap`。[234 逐像素、逐样本及开场验收](decisions/234-dialogue-textures-and-disc-loops.md)

第 233 批在 `game-loading-and-playback.tap` 中检查音频跳转前后样本和读页顺序，在 `game-video-layers.tap` 中检查图层取帧、准备播放和回调顺序。另取浏览器的 MP3 录音、回调内图层颜色、完整解码图像、停止后的画面请求及窗口点击坐标。[233 验收与六份历史报告](decisions/233-playing-seeks-and-movie-layers.md)

第 232 批在 `game-launcher-map.tap` 与 Windows 原版 `original-player-config` 的 `launcher-map` 记录中对照启动消息和归档路径。游戏库另查 ZIP 内多份 XP3 的分支书签，以及光盘程序目录在重开时的实际盘符。三浏览器的兼容性清单与普通套件分别计数。[232 验收与第 224 批补收记录](decisions/232-launcher-messages-and-archive-paths.md)

第 231 批起，`game-loading-and-playback` 包含构建标识和 `game-split-saves-and-disc-audio.tap`。直接运行时保留系统依赖与浏览器安装日志，每次尝试后记录当前结果，核对两个后端和三种浏览器是否全部执行。原版 KAG 普通字典的四项记录要逐项对照。十进制实数另存 `scale-native.json` 与 `scale-web.json`，原来的 18 组比较独立保留。[231 验收与历史记录](decisions/231-split-saves-and-mixed-disc-audio.md)

第 230 批增加 `game-low-memory-and-dialogue.tap` 和两项 Windows 原版低内存配置对照。核对字典枚举、图像缓存、XP3、字形和内存整理。游戏库用原版 KAG 模板检查低内存启动、保存、重开与读档。原版教程的控制台读数另记录回复耗时。多声道对照保存工具准备日志，未执行对照时单独标记。[230 验收与第 223 批浏览器汇总](decisions/230-low-memory-and-dialogue.md)

第 229 批起，Firefox 和 WebKit 的普通、游戏库套件增加分组，精简的 `browser-log-*` 也包含 `browser-job.json`。游戏专项增加 `game-event-cleanup.tap`，检查 512 个声音标签、回调释放、媒体关闭与转码标识。普通浏览器套件另查实际换轨画面、第二轮配音和大文件的存储权限。[229 验收与历史缺项](decisions/229-movie-loops-and-label-delivery.md)

第 228 批的 `game-patches-and-conditional-music.tap` 增加启动盘补丁、换盘和重开检查，`game-mouse-and-movie.tap` 增加暂停解码器的同位置重试。游戏库作业另用原版 KAG 读取补丁并核对重开后的书签字节。大型 AVI 的 `large-dib` 附件包含实际视频定位和画面回调注册记录。[228 验收与历史失败](decisions/228-boot-disc-patches-and-paused-video.md)

第 227 批的游戏专项单独保留 `game-register-lifetime.tap`，包含寄存器、对象释放、KAG 中断和条件分支检查。需同时核对原生 AddressSanitizer、UndefinedBehaviorSanitizer 和 ThreadSanitizer 作业，Node 的 Asyncify 与 JSPI 记录、Windows 原版及 Web 的 KAG 字典报告，以及实际游戏按钮和音视频回放。单项结果不代表整批通过。[227 验收范围](decisions/227-returned-registers-and-cutscene-audio.md)

第 226 批起，`node-reports` 同时保留逐项执行事件与可能的记录错误。若 TAP 只有开头几项，可从 `node-execution-events.jsonl` 区分已完成、失败和仍缺结束记录的项目。游戏专项另保留 `game-chapter-and-media.tap`，覆盖分卷游戏重开、输入、视频和声音。作业取消或缺少最终汇总时仍按未完成记录。[第 226 批验收和历史报告](decisions/226-packaged-chapters-and-media-seeks.md)

第 225 批起，下一批回收结果时可先下载同一次运行的 `node-reports`、`browser-log-*` 和 `cutscene-reports`，再按失败项目查询原有的完整附件。精简报告含 TAP、浏览器文本日志或转换器对照，不能代替整次运行的结论。需核对提交、实际执行项和中断状态。每批仍一次推送，不实时轮询。[第 225 批验收和历史报告](decisions/225-disc-reopen-and-cutscene-timing.md)

第 186 批从保留物理扇区扰码的混合模式盘启动原版 KAG，核对独立解码的 MP3 音乐样本，并在剧情中通过键盘选章和存读档。浏览器与游戏库作业的执行及上传时间上限增加到 75 分钟。[186 实现与托管证据](decisions/186-disc-sectors-and-game-controls.md)

第 185 批覆盖远程包的修改时间校验、版本变化后的缓存失效及既有小文件的存档身份。空间音效用例录取左右声道，核对移动与拉远音源后的振幅。字幕用例以独立 Worker 中的画面逐字节核对游戏画布，保留页面字体参考。[185 实现与托管证据](decisions/185-dated-game-downloads-and-playback.md)

第 184 批核对独立制作的日文主目录 ISO 的原始路径和文件字节，并在原版 KAG 中保存与刷新读档。另以像素检查淡出终点，以实际渲染的声音检查叠音与延音踏板。[184 实现与托管证据](decisions/184-oem-disc-names-fades-and-midi-notes.md)

第 183 批用独立工具制作带原版 KAG 和立体声配乐的 CloneCD 光盘，核对原盘文件、游戏内音轨与存读档。浏览器验收另检查换轨冻结的播放时刻及双击坐标。Windows 对照保留原版游戏窗口收到的双击事件。[183 实现与托管证据](decisions/183-clonecd-disc-playback-and-input.md)

第 182 批通过原版 KAG 菜单选取外部 KDT 或缩略图 BMP 并另存进度，检查模态阅读区与确认按钮的焦点顺序，用独立 FFmpeg 混音对照游戏的 Vorbis 播放。设备文件和配乐各保留单独的 Node TAP。[182 实现与托管证据](decisions/182-device-bookmarks-modal-focus-and-vorbis.md)

第 181 批增加韩文编码的独立对照、混合编码光盘的原版 KAG 读档、姓名框焦点和普通配乐预读验收。部分 Node 回归在同一批托管运行中单独保存 TAP。[181 实现与托管证据](decisions/181-localized-discs-focus-and-wave-startup.md)

第 180 批用同一段双画面、双音轨影片检查压缩 ZIP 与原始 CUE/BIN 的播放、换轨和释放。原版 KAG 通过实际的横向与纵向滚轮输入验证对白推进。长音轨定位继续核对实际 PCM。[180 实现与托管证据](decisions/180-large-cutscenes-and-story-input.md)

第 179 批由 Windows Media Foundation 编制原片，Linux FFmpeg 独立核对，再用当批转换器和浏览器检查过场。原版 KAG 命名书签与 MIDI 鼓轨各有游戏内验收。[179 实现与托管证据](decisions/179-windows-cutscenes-and-named-bookmarks.md)

第 178 批用 Windows IMAPI 制作纯 UDF 和桥接游戏盘，用 7-Zip 核对两套目录及文件内容，并在网页中运行同一份原版 KAG。Chromium 常规用例开始按四个分片保存报告。[178 实现与托管证据](decisions/178-metadata-discs-and-game-restoration.md)

第 177 批从独立的 AC-3 和 DVD LPCM 输入分别核对两轨声音，使用真实 BGR 影片定位到 128 MiB 之后，并核对原版书签导入、游戏内读档与四声道 Wave 输出。[177 实现与托管证据](decisions/177-bilingual-cutscenes-and-native-saves.md)

第 176 批在独立制作的 DVD-RW 镜像上迁移包含文件集描述符的扇区，再由 Linux 和 Web 游戏分别读取。另一段双音轨影片跨两个不相邻的光盘区段，用实际画面与声音核对定位和换轨。[176 实现与托管证据](decisions/176-rewritable-discs-and-game-imports.md)

第 175 批使用独立制作的两段旧 AVI 核对游戏里的画面、定位和声音，并以原版 Introduction 验证键盘选章、长历史翻页和返回原句。WMV 额外逐帧对照转档后的画面编号与显示时间。[175 实现与托管证据](decisions/175-avi-touch-and-library.md)

第 174 批从播放器采录带预加重标记的 CD 音轨，并用独立解码器核对旧过场的静音区间。章节验收同时检查新对白和前一条历史，画面比较按绘图缓冲区的实际尺寸逐像素核对。[174 实现与托管证据](decisions/174-story-history-and-disc-audio.md)

第 173 批增加用一次触屏点击进入原版 Introduction 章节的验收，并对照浏览器实际能跳到的影片起点和首帧。第 170 批 Firefox 主浏览器第 3 分片有 302 项通过、22 项失败，Node 作业取消。[173 实现与托管证据](decisions/173-touch-choices-and-movie-start.md)

第 172 批恢复光盘启动用例对真实文件选择事件的观察，并修订原版 KAG 剧情的可点击区域与鼠标输入。另用发行配置驱动真实全屏画面与选项，用展开后的音频核对 WAVE 循环接缝。第 170 批 Chromium 游戏库的 36 项失败记录继续保留。[172 实现与托管证据](decisions/172-fullscreen-options-story-input-and-wave-loops.md)

第 171 批通过 Windows 原版播放器读取独立建立的游戏设置，再核对 Windows 导出文件在 Web 中的结果。浏览器还使用原版 KAG 验证菜单键盘操作、由游戏设置决定的章节和重开后的读档，并检查 MIDI 乐谱的静音与恢复。[171 实现与托管证据](decisions/171-game-registry-menu-keys-and-midi-volume.md)

第 170 批由托管 Linux 分别制作 UDF 1.02 和 2.01 游戏光盘。Linux 内核与 7-Zip 各自读回盘内目录和文件，随后在网页中运行原版 KAG、保存剧情进度并刷新读档。会话验收还在同一个盘符更换两张同卷标的光盘。[170 实现与托管证据](decisions/170-udf-game-dvds-and-offline-release.md)

第 169 批以两张在相同路径上保存不同素材的光盘检查运行中换盘，覆盖脚本、KAG 场景、图片、压缩包、CD 音轨和游戏库重开，并扩展原版 Introduction 的实际路线验收。新增行为等待托管结果。[169 实现与托管证据](decisions/169-live-disc-changes-and-kag-outlines.md)

第 168 批的游戏库验收将安装包与剧情盘分开导入，实际进入章节，存档后刷新并读回。新增对照还检查普通 WAVE 的停止回调能否衔接下一句，以及 KAG 控制标签读取宏属性的时序。第 167 批独立 FFmpeg 对照已匹配 10/10 种声道布局。[168 实现与托管证据](decisions/168-companion-game-discs-and-story-callbacks.md)

第 167 批为光盘版 KAG 增加单个 ZIP 和三片 ZIP 的验收。托管 Linux 独立解压核对盘片字节，浏览器从导入一路验证到刷新后读取原书签。WAVE 声道另设独立 FFmpeg 对照。[167 实现与托管证据](decisions/167-packaged-game-discs-fonts-and-speakers.md)

第 166 批的游戏库验收从新制 ISO 或 CUE 光盘组启动固定原版 KAG，重开书签后核对实际章节、像素和存档字节。第 160 批最后公布的 WebKit 分片为 304 项通过、20 项失败。[166 实现与托管证据](decisions/166-bootable-game-discs-and-movie-cues.md)

第 165 批用同一张独立制作的剧情 ISO 检查 Windows 原版查盘读脚本、网页原版 KAG 启动章节以及刷新读档。影片验收覆盖分段 MP4 切换音轨。第 160 批新增三份浏览器报告，两个取消作业保留逐项结果及未报告数量。[165 验收与历史结果](decisions/165-disc-files-and-fragmented-movies.md)

第 164 批用独立生成的 ISO 与 Joliet 镜像核对 Windows 原版查盘结果，从混音样本检查换轨后的淡出，并通过两套独立字形及首帧时间晚于零的影片检查实际显示。新增验收等待托管运行。[164 验收与历史结果](decisions/164-disc-volumes-fades-and-game-rendering.md)

第 163 批用独立生成的 MPEG-2 和 Xvid/MP3 影片检验时间轴、图层与声音，并在 Windows 上用同批发布的 Web 引擎写档后交给原版读回。本批结果待托管验证。[163 实现与托管证据](decisions/163-movie-playback-music-and-save-verification.md)

第 162 批增加两种帧率的裸 MPEG-1 逐帧时序对照，重跑 KAG 宏选章、自定义入口、汉化脚本和远程下载修复的真实游戏验收。[162 实现与托管证据](decisions/162-game-routes-and-movie-timing.md)

第 161 批增加四种 AIFF／AIFF-C 文件的 FFmpeg 独立回读、CUE 选轨的左右声道采样对照、双盘游戏库重开及剧情宏属性赋值的托管验收。[161 验收与取回结果](decisions/161-disc-music-wave-and-kag-setters.md)

第 160 批把测试工具类型检查设为独立必过作业。实际 KAG 读档验收从带外层目录和其他游戏素材的 ZIP 选择旧槽位，在刷新重开后恢复进度。[160 验收与取回结果](decisions/160-save-folders-kag-parameters-and-wave-flags.md)

第 159 批由托管 7-Zip 写入和独立解包 ZIP 方法 9 的游戏，浏览器从同一包启动、保存并重开读档。配乐跳转与字幕覆盖度分别通过音频样本和像素对照验收。[159 验收与取回结果](decisions/159-deflate64-games-vorbis-seek-and-text.md)

第 158 批增加自解压 ZIP 的原版 KAG 启动与重开读档验收、Windows Media 独立素材对照，以及原生字体方法丢弃与取用返回值的对照。第 157 批的影片测试类型错误已修正，等待托管构建。[158 验收与取回结果](decisions/158-executable-zip-windows-media-and-font-calls.md)

第 157 批新增两类验收用例。一类从两个游戏发行版本的读档菜单核对进度，另一类用图层画面和回调记录检查过场影片。旧影片参考素材生成有独立的必过检查，失败时保留逐条 ffmpeg 和 ffprobe 记录，其他应用验收仍可运行。[157 验收与取回结果](decisions/157-game-version-saves-and-playback.md)

第 156 批加入 Info-ZIP 实际分卷、双 XP3 包、远程分卷游戏断网重开读档、原版默认字体和 MIDI 单音声道的验收。Node 作业使用托管 Ubuntu 上的 `zip -s` 生成独立输入。Windows 字体对照记录进程使用的代码页，浏览器另外测量实际字宽、画面和输入提示。[156 验收与取回结果](decisions/156-split-game-archives-default-font-and-midi.md)

第 155 批用独立字体的字宽和像素验证合集各成员，用原版生成的条件书签验证剧情路线，并从真实双声道输出检查 MIDI 控制器复位。新增验收等待 GitHub-hosted Actions。最近取回的第 149、150 批没有运行依赖应用构建的网页验收。[155 验收与取回结果](decisions/155-font-collections-conditional-saves-and-midi.md)

第 154 批增加真实下载中断、刷新续传、跨标签页修复损坏块和存读档验收。KAG 在同一解析器中嵌套取标签，后台声音用真实浏览器焦点事件和 AudioWorklet 录音检查。上批的构建修复在本次快照中仍排队。[154 验收与历史结果](decisions/154-remote-downloads-script-cursor-and-background-audio.md)

第 153 批增加原版 SDK、TJS 源码与字节码、浏览器实际游戏操作的对照。影片使用同一暂停帧的原解码像素、屏幕截图、混合位图和光标下方的颜色分别验收。已公开的第 145、146 批构建日志均报告测试代码 TS2367，相关修复随本批验证。[153 验收与历史结果](decisions/153-live-tag-attributes-and-media-controls.md)

第 152 批用独立原生 FFmpeg 生成带逐帧标记、颜色区间和已知声音的 MPEG／AVI 输入，再交给发布所用的固定 WASM 转换器。浏览器从真实游戏按钮检查定位、prepare、双图层画面、音画偏移和停止；PWA 在断网后首次转换游戏库里的 AVI。ZIP 验收用未经修改的原 KAG 模板，从自定义入口启动、点击保存并从游戏库刷新读档。新增实现和全部新增定义均尚待托管执行。[152 验收、限制与库存](decisions/152-legacy-movies-and-zip-entry.md)

152 本次只取回 143–145 的固定历史快照：143、144 的应用构建失败并跳过下游，145 尚未完成类型检查，146–151 仍排队。原版 KAG 及 Wine 声音的通过、Windows 缺设备的失败、透明转场的未报告项分别记账；不把它们合并成应用通过结果。[152 历史证据](decisions/152-legacy-movies-and-zip-entry.md)

第 151 批用原版 Windows SDK、Web 源码和字节码会话核对读档时的剧情分支与立绘像素。浏览器还从游戏画面和实际混音输出验收字体选择与 MIDI 音高。第 143 批已公布的五项图形差异及当时的构建失败均保留在原始运行中。[151 验收与历史结果](decisions/151-bookmark-restore-and-game-rendering.md)

第 150 批的 KAG 对照检查只指定章节标签的书签、缺省调用栈、宏参数以及载入回调修改条件分支的顺序。游戏输入和声音另从浏览器玩家操作及实际输出验收。[150 验收与历史结果](decisions/150-kag-bookmarks-mouse-and-wave.md)

第 149 批检查多层发行目录的自动启动和原版书签恢复、游戏脚本触发的画面重绘，以及 MIDI 配乐在循环和停止后重播时所用的乐器。Windows 原版配置夹具可保留仅大小写不同的两个参数名。[149 验收和历史结果](decisions/149-wrapped-directories-paint-and-midi.md)

第 148 批使用真实 HTTP 服务打开远程游戏目录，核对资源版本、游戏身份与存档。托管验收也覆盖原版图层布尔转换、游戏按钮的点击与焦点，以及 MIDI 模块初始化后的实际声音输出。[148 验收与历史结果](decisions/148-remote-games-layer-options-and-midi-reset.md)

第 147 批用原版 Windows 与 Web 对照补丁选中的实际脚本、剧情末尾的标签和 MIDI 换曲状态。浏览器另从游戏窗口检查补丁章节、图像和声音。[147 验收与历史结果](decisions/147-game-patches-scenario-end-and-midi.md)

第 146 批检查旧编码的启动脚本、KAG 对白、文本读取和字节码，并核对鼠标拖过选项后游戏收到的坐标，以及六声道 WAVE 的解码和立体声播放。[146 验收与历史结果](decisions/146-game-text-mouse-clicks-and-wave-speakers.md)

第 145 批使用逐字节构造的日文、中文 ZIP 验收章节和存档查找。浏览器另核对带装饰线的字幕截图、图层影片的准备帧和回调里重新播放或关闭时的结果。原版介绍游戏路线改用 TJS 支持的分隔符采集状态。[145 验收与历史结果](decisions/145-zip-file-names-video-prepare-and-text.md)

第 144 批让浏览器实际打开安装器旁的游戏，测试选择章节、从游戏库重开和点击读档。原版与 Web 会话另对照 KAG 小数参数和曲尾提示。[144 验收与历史结果](decisions/144-combined-games-macro-values-and-audio-cues.md)

第 143 批在原版 SDK 与 Web 会话对照像素、KAG 宏与参数、Wave 暂停和循环。浏览器验收实际点击后的预览、原版 KAG 模板的对白，以及声音的双声道样本。第 134 批新增的 12 项 KAG 游戏库重开验收均已通过。[143 验收与历史结果](decisions/143-game-sprites-script-names-and-sound.md)

第 142 批在浏览器播放媒体数据及尾部索引均位于 144 MiB 之后的双视频轨影片，检查真实像素、声音、存入游戏库后重开，以及 HTTP 读取取消。格式层另比较普通与分段 MP4 的整文件选轨结果及稀疏元数据选轨结果。[142 验收](decisions/142-large-game-movies.md)

第 141 批把影片循环参数读回交给原版 Windows 和 Web 源码、字节码对照。浏览器用实际影片检查负起点回环、超过片长的边界和剧情提示回调。[141 验收](decisions/141-video-playback.md)

第 140 批把原版图像缓存启动值和脚本改限与源码、字节码和实际浏览器画廊对照。已有检验缓存命中、图片独立副本和清理的脚本显式启用 `gcsAuto`，继续检查原有断言。[140 验收](decisions/140-game-graphics-cache.md)

第 139 批在同一文件内测试 EXE 普通配置和追加的游戏 XP3，把字节码在相反配置的两个会话间转移，并用原版 Windows 与浏览器对照真实 TJS 求值、属性和像素行为。[139 范围与验收](decisions/139-embedded-game-options-and-script-modes.md)

第 138 批用原版 Windows、源码与字节码会话和实际浏览器检查启动配置。验收读取真实 JPEG 解码器收到的精度参数、存档里的槽位内容，以及游戏库重启后用户设置选中的路线。[138 配置与验收](decisions/138-game-startup-configuration.md)

第 137 批把透明子树的原始遮罩、无主图图层的独占与重叠区域、KAG 解析开关交给原版 Windows 对照。浏览器分别观察窗口画面与截图、真实剧情选项和播放中影片遇到参数错误后的后续帧与声音。[137 实现与验收](decisions/137-layer-groups-parser-flags-and-movie-open.md)

第 136 批把同一提交的两个 Web 存档 ZIP 送入 GitHub 托管的 Windows 作业，验证原版 KRKR2 读取缩略图、恢复 KAG 宏参数及剧情位置。另有浏览器真实导入、动态章节、影片提示帧及导入失败时保留旧存档的检查。[136 实现与验收](decisions/136-native-saves-scenario-loading-and-video-cues.md)

第 135 批增加八页高清画廊的颜色与点击区域验收、原 KAG 剧情中对象与绑定方法的传递，以及普通 Wave 的平滑循环接缝。图层与宏参数的同组脚本也交给原版 Windows SDK 比较。[135 实现与验收](decisions/135-shared-game-layers-macro-values-and-wave-loops.md)

第 134 批新增 **11 个 Node 用例、每个浏览器项目 8 个常规用例和 4 个游戏库用例**。ZIP 验收包含首读 CRC、取消、嵌套 XP3、72 MiB 音乐的独立 PCM／频谱和定位，以及原 KAG 从游戏库恢复书签。MIDI 验收比较独立字面 CC7 控制的完整 PCM，并实际点击游戏按钮检查静音级数、淡出、重开和释放。原版 SDK 的 MIDI 新观察只覆盖公有 `volume/volume2` 属性转换与范围，不声称取得原设备 PCM、音色或 CC7 传输记录。图层组另增加一项真实 BMP 保存往返。[134 验收记录](decisions/134-zip-distributions-midi-and-game-playback.md)

134 本身尚无结果。本次固定回收中，131 主构建成功，Node 为 4,014 通过、11 失败、2 超时取消。已取得的常规浏览器报告为 2,382 通过、28 失败、2 跳过，仍缺两个未报告分片和一个下载不可用的已发布分片。介绍游戏六个浏览器与后端组合中五个通过，Firefox Asyncify 在第四页返回菜单时超时。三浏览器兼容清单共 96 项通过。132 与 133 首版、最终版均仍 `pending`，无作业或产物。原始失败与缺失范围分别保留，下批再取回，不实时轮询。

第 133 批原版 KAG 解析器对照扩至 61 项，Windows 图层组增加 11 项截图及矩形混合的颜色和遮罩观察。浏览器另以模板默认的 133 × 99、8 位缩略图验证书签读写，实际点击测试覆盖关闭宏存档后的继续剧情。原版书签和有损 ERI 的 Chromium 比较将保留 Playwright JSON 报告，便于检查逐用例结果及附件。[133 验收记录](decisions/133-game-bookmarks-captured-alpha-and-sound-seeks.md)

第 132 批新增 9 个 Node 用例，每个浏览器项目新增 12 个用例。三条浏览器路线分别核对 KAG 存档缩略图的每个像素及刷新读档、实际点击推进带方括号的剧情、AudioWorklet 左右声道的采样。原版 SDK 共用 11 个新增图层缩放场景及 8 个新增 KAG 场景。声音对照现有 40 个场景，分别记录脚本和解码器观察及需要音频设备的结果。[132 验收记录](decisions/132-game-thumbnails-embedded-text-and-wave-volume.md)

第 131 批新增 12 个常规 Node 定义及每个浏览器项目 8 个定义。十个图层排序与命中场景共用同一套原版 SDK 和 Web 脚本。另有七个宏字典和五个换轨淡变场景，以及 12 种接近双精度上限的十进制写法。浏览器在原 KAG 模板中读回已保存的层顺序，并采样 AudioWorklet 输出的左右声道。[131 验收记录](decisions/131-layer-order-macro-arguments-and-wave-reopen.md)

本次推送选择 `[application tests]`。GitHub 将运行显示为 **Application and compatibility tests**，要求构建、Node、浏览器、直接运行时、发行兼容及原版对照等本批作业成功。三组专门重复历史宿主运行时问题的诊断在汇总中显示为 `skipped`。它们的既有报告按原提交保留。

第 130 批新增 18 个常规 Node 测试和每个浏览器项目 12 个测试，另有 4 个使用原版结果的 Chromium DCT 验收。原版 Windows 在独立项目中保存 21 个十进制数值并记录实数常量池对照，再用 Web 源码和字节码会话读取原版保存的值。有效的 DCT 图片逐一进入 SDK，缺少的输入单独报告并导致总体失败。窗口输入对照有 11 项跨平台公共行为，高字节字符另存原版观察。原转场项目保留 21 项原有断言，新增 3 项图层调色对照。专门的 Chromium 作业使用原版原始像素核对作者生成的三种采样图像。[130 验收记录](decisions/130-decimal-values-dct-and-game-input.md)

第 129 批新增 11 个 Node 测试、每个浏览器项目 9 个测试。大声音验收使用完整的 72 MiB 压缩前 PCM，以三个不同音调核对原位、远端和回跳。Windows 的 SLI／WAVE 作业扩至 33 项，也读取同一格式的 XP3 和跨分段 UTF-16 文字。127 已取回的十个 Node 断言失败和四项未报告分别保留。[129 验收记录](decisions/129-compressed-xp3-and-playback.md)

第 128 批增加独立的有损 ERI 原版 Windows 作业，逐像素比较 5 个有独立期望的场景和 3 个作者工具生成的图像。Node 另检验二维余弦基函数、行发布时机和错误，并通过源码与字节码调用游戏图层。浏览器验收实际画布上的颜色和遮罩。原版无损 ERI 两组仍分别出报告。整批增加 15 个 Node 测试、每个浏览器项目 8 个测试，另增强原有介绍游戏的菜单验收。[128 验收记录](decisions/128-draw-device-eri-and-wave.md)

第 127 批新增 11 个常规 Node 测试、每个浏览器项目 9 个测试。原版 Windows 的透明转场像素对照覆盖四种图层类型、64 个过渡帧与直接复制主图的行为。KAG 扩至 42 个场景，SLI／WAVE 扩至 28 个。声音项目还会在 Ubuntu 的独立 32 位 Wine 环境使用 PulseAudio 软件输出运行，以便观察托管 Windows 缺少 DirectSound 设备时未能执行的两个播放场景。两套运行保留各自进程日志和逐项结果。[127 验收记录](decisions/127-game-bookmarks-text-and-transitions.md)

第 126 批的 Windows 原版对照覆盖 41 个 KAG 场景、20 个 SLI／WAVE 场景和 21 个转场选项场景。书签作业保存每个场景的进度，转场作业保存原始 getter 顺序和错误消息。常规队列增加 8 个 Node 测试、每个浏览器项目 12 个测试，包含声音采样和四个方向滚动时的画面比较。[126 验收记录](decisions/126-kag-routing-transitions-and-wave.md)

第 125 批新增 8 个常规 Node 测试和每个浏览器 4 个音频测试。Windows 原版的 KAG 共享控制增加到 35 组，SLI 和 WAVE 打开文件对照合计 12 组。暂停影片切换的既有验收同时保留 CPU、默认画布和实际视口的结果。[125 验收记录](decisions/125-kag-expressions-wave-and-video.md)

第 124 批新增 17 个 Node 测试和每个浏览器 4 个测试，覆盖 CUE 选轨、循环、关闭与图像资源查找。Windows 作业另保存原版介绍程序的首次菜单或自动分页观察，浏览器继续验收其两条交互路线。影片切轨失败时，测试另存暂存解码器与各参考视频的逐通道差异，以区分画面解码和提交时机。[124 验收记录](decisions/124-kag-layout-storage-and-cdda.md)

第 123 批在 Windows 的 `original-eri-reference` 产物中另保存 `kag` 和 `sli` 两个原版 SDK 项目的输入、原始观察与比较结果。KAG 有 30 个场景，SLI 有 8 个打开文件和读取标签的场景。Linux 的 `kag-bookmarks` 作业读取同一提交的构建和原书签，在 Session 和 Chromium 核对读档后返回原来的剧情。结果集中在 `original-kag-bookmark-comparison` 产物。[123 验收记录](decisions/123-kag-bookmarks-and-game-audio.md)

第 122 批在 Windows 手工 ERI 对照组加入算术编码的独立输入，以及单独启动原版 SDK 的 MIDI 打开文件对照。该组的产物 `original-eri-reference` 保存 ERI 的逐像素差异、MIDI 的原始脚本观察和各自的 TAP 报告。上一批 46 个 ERI 对照均匹配，应用构建失败后跳过的 KAG 和浏览器作业仍待运行。[122 验收记录](decisions/122-eri-arithmetic-and-midi.md)

推送分支、创建/更新 PR 或手动运行 **Tests** 工作流都会启动验证。工作流定义见 [test.yml](../.github/workflows/test.yml)。

2026-10-05 起，完整 Tests 在成功 build 后同时调用 [KAG 兼容工作流](../.github/workflows/compatibility.yml)，直接复用当前 run 的 `test-build`。All tests 要求原 KAG、帮助菜单和旧 ABI 离线升级矩阵成功；手动兼容入口仍可指定 `build-run` 并检查来源一致。此接线为本批候选，尚待首次 Actions 执行。工作流复用方式依据 [GitHub 官方文档](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows)。

验证按较大批次提交，不实时轮询；下次批次前取回上次终态及原始产物。最近取回的 [37163692990](https://github.com/fenghengzhi/krkr2-web/actions/runs/37163692990) 为 cancelled／汇总 failure：Node 936 通过、2 失败、剩余未报告；常规浏览器 1852 通过、26 失败。全部 15 份 ZIP 已归档，详细独立失败和报告计数见 `out/verification/github-actions/37163692990/root-summary.md`。新 Node 命令被动记录各进程的 PID、文件及开始/退出时间，帮助后续识别卡住的文件，不改变测试顺序或超时。历史通过记录均有各自版本边界，不代表当前候选已验证。

手动设置 `node-only=true` 可独立执行构建、类型检查和 Node 套件，供完整浏览器回归仍在运行时定位问题。该入口使用独立队列，运行名称明确标为 Node diagnostic；浏览器、直接运行时和 All tests 汇总均跳过，因此它的成功只表示 Node 诊断成功，不能用于完整回归报告。正常推送和默认手动运行仍执行全部套件。

```sh
gh workflow run test.yml --ref BRANCH -f node-only=true
```

`runtime-only=true` 同理单独运行三浏览器、双 WASM 后端的直接运行时检查；它跳过 Node 和应用场景套件。两个诊断开关互斥，各自的成功都只覆盖选中的检查，完整回归仍使用两个开关均关闭的默认运行。

```sh
gh workflow run test.yml --ref BRANCH -f runtime-only=true
```

## 已完成的云端回归

[050 组合版本完整回归 34931803098](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931803098)在 `f1f6a3d` 通过 **1,118 Node、846 浏览器、6 组直接运行时**，全部 14 个 job 成功。846 包含常规 723、游戏库 57、PWA 59、可信生命周期 7；所选测试零失败、取消、跳过、flaky 或重试，最大重试次数为 0。完整产物和 run.json 已归档于 `out/verification/github-actions/34931803098/`。

该组合验证阶段 [047 Window.mainWindow](decisions/047-window-main-instance.md)、[049 空区域 piledCopy](decisions/049-piled-copy-empty-region.md)和 [050 图像保存取消](decisions/050-image-save-cancellation.md)。32 项编码器内部取消案例包含在 Node 总数内，18 个页面停止观察器场景包含在浏览器总数内；两者分别验证编码开始后的取消与页面及时触发停止，不重复计数，也不等同于真实用户控制延迟测量。051 多窗口仍为独立未验证实现，本版本仍限制一个活动 Window。

[兼容检查 34931188627](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931188627)在 `54ecd16` 使用[构建 34931093453](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931093453)的精确产物通过 **78 项**，三浏览器各 26 项。至 `f1f6a3d` 的 `src/`、原生源码、third_party、scripts、public、依赖和构建配置没有差异；这是相同应用源码的兼容证据，没有重跑最终完整回归的构建。

[049 首次完整回归 34931093453](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931093453)终态为失败：Node 已报告 1,068 项通过，`layer-redraw.test.ts` 因 V8 内部断言和 SIGTRAP 产生 1 个文件失败，余下 19 项没有结果；浏览器 842/846 通过，6 组直接运行时通过。四项浏览器失败分别是 Chromium 复制正对照，以及 WebKit 暂停视频约 1.228 ms 漂移、player 重启失败、Scripts JSPI 初始化 SyntaxError。原始日志、core／回溯和完整产物继续保留，没有将未报告测试计为通过。

[050 首次完整回归 34931476851](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931476851)在 `65c7e16` 的浏览器为 845/846 通过，旧复制正对照的 Asyncify／字节码场景预期 `1,0`、实际 `0,1`，该轮也保持失败。后续夹具显式设置有效目标 clip 并复制已知像素，保留计数与 pending；最终完整通过不证明历史 V8／WebKit 故障根因已修复。以下继续保留各阶段证据。

[Layer neutralColor 完整回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34930172005)在 `551b97d` 通过 **1,043 Node、786 浏览器、6 组直接运行时**，全部 14 个 job 成功。786 包含常规 663、游戏库 57、PWA 59、可信生命周期 7；所选测试零失败、取消、跳过、flaky 或重试，最大重试次数为 0。已归档完整产物和 run.json，路径为 `out/verification/github-actions/34930172005/`；实现范围与失败历史见[决策 046](decisions/046-layer-neutral-color.md)。

[原 KAG／旧 ABI 升级 34929350970](https://github.com/fenghengzhi/krkr2-web/actions/runs/34929350970)在 `259c892` 使用[构建 34929264074](https://github.com/fenghengzhi/krkr2-web/actions/runs/34929264074)的精确产物通过 **78 项**。后续 `551b97d` 只有浏览器夹具变更，应用源码相同；该兼容检查没有使用后来完整回归的构建。

046 首轮 Node 诊断的 2 个 raw-mask 预期失败，以及首次完整回归的 **19 个浏览器失败**均保留。后者的 18 个图形夹具已改为明确设置图层类型／颜色；另 1 个 WebKit Asyncify PNG 停止用例的实际点击发生在编码结束之后，046 的绿色重跑不能证明此时序已修复。阶段 050 随后增加页面观察器和编码器内受控取消，两类新证据见本文开头，不追记到 046 的原结果。

阶段 047 的[首次完整回归 34930203580](https://github.com/fenghengzhi/krkr2-web/actions/runs/34930203580)在 `60737a2` 通过 1,065 项 Node 和 6 组直接运行时，浏览器为 **821/822 通过、1 项 WebKit JSPI 启动用例 Page crashed**；新增 Window 用例均通过，仍不能把该轮完整回归记为成功。[兼容检查 34930256236](https://github.com/fenghengzhi/krkr2-web/actions/runs/34930256236)使用该轮精确构建另通过 78 项，也不代替失败的完整回归。

[原 player 场景诊断 34931403366](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931403366)在 `9f4bdc4` 使用构建 `34930203580` 的精确产物，两个后端各重复 10 次，全部 **20 次通过**。原生崩溃 manifest 的 `reports` 和 `errors` 均为空；没有收集到新报告不等于已有该次崩溃的根因证据。该诊断与最终组合回归均不把首次 Page crashed 改记为已修复。以下按阶段保留此前结果；未完成或失败的运行不计为通过。

[Layer 重绘完整回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34927280464)在 `ebae14e` 通过 **1,019 Node、750 浏览器、6 组直接运行时**，全部 14 个 job 成功。750 包含常规 627、游戏库 57、PWA 59、可信生命周期 7，零失败、取消、跳过、flaky 或重试。同次构建的[原 KAG／旧 ABI 升级](https://github.com/fenghengzhi/krkr2-web/actions/runs/34927347461)通过 **78 项**。初版与公平性修正的 Node 诊断分别保留，详见[决策 045](decisions/045-layer-redraw.md)。

[此前 Layer 生命周期回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34926303139)在 `117af18` 通过 **987 Node、726 浏览器、6 组直接运行时**；相同应用源码的[兼容检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/34925944413)通过 **78 项**。两次 Node 诊断失败及首次完整回归的 24 个浏览器夹具失败均按原 run ID 保留，见[决策 044](decisions/044-layer-object-lifetime.md)。

[MenuItem 生命周期完整回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34921937558)通过全部 **918 Node、678 浏览器、6 组直接运行时**，基于 `a9403d0`，全部 14 个 job 成功。浏览器统计为 555 常规、57 游戏库、59 PWA、7 原生生命周期，零失败、跳过、flaky 和重试。直接运行时包含 12 组菜单报告和 24 组原生状态报告，后者停止后的原生 slot 数全部为零。原始失败、一次未确认原因的 V8 断言及 KAG 刷新全屏测试的时序修正见[决策 043](decisions/043-menu-object-lifetime.md)。

同一应用产物的[原 KAG／离线升级检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/34922607852)通过 **78 项**。测试代码 `fc72347` 只修正刷新后等待启动完成再退出全屏的时序；没有改动已完成完整回归的应用源代码。本阶段以按 run ID 保存的 Actions 原始产物为证据，不复用此前 Window 阶段的 900 项报告。

[Window 生命周期完整回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34914435535)通过 **900 Node、678 浏览器、6 直接运行时**；[KAG／离线升级](https://github.com/fenghengzhi/krkr2-web/actions/runs/34913200791)通过 **78 项**。[最终报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34916018555)生成 `window-object-lifetime-matrix.json`，绑定 543 份证据，SHA-256 为 `e5a2da13b7838024e29c01b51c03c8629377d4a7d8aa6cb21e6eb59c7a435f5e`。所选案例零失败、跳过、flaky 和重试；可信冻结为 21,059.9 ms。Node-only/runtime-only 的独立结果未替代完整回归。

另有 [64 项句柄](https://github.com/fenghengzhi/krkr2-web/actions/runs/34913202815)、[120 项对象](https://github.com/fenghengzhi/krkr2-web/actions/runs/34913204662)和[分配诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/34913216710)通过：600 个 owner、24 个 dependent、20 个集合终结、1,062 个执行及 188 个字节码分配失败检查。原始失败与中间诊断继续归档，范围及未完成项见[决策 042](decisions/042-window-object-lifetime.md)。以下保留历史阶段证据。

[宿主生命周期最终报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34883625695)绑定 542 份证据，矩阵 `out/verification/host-object-lifetime-matrix.json` 的 SHA-256 为 `e2c75876777e77b4b834551a7558d3527e4431ef5f7daf6180fd85d148368d9c`。最新 [完整回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34882175516)通过 **594 Node、639 浏览器、6 直接运行时**；[兼容性](https://github.com/fenghengzhi/krkr2-web/actions/runs/34877215012)通过 **78 项**，所选测试无失败、跳过、flaky 或重试。

专项通过 [64 个隔离宿主句柄用例](https://github.com/fenghengzhi/krkr2-web/actions/runs/34877207118)、[120 个隔离对象用例](https://github.com/fenghengzhi/krkr2-web/actions/runs/34877210694)、[600 次 owner、20 次集合、1,064 次执行和 188 次字节码分配失败](https://github.com/fenghengzhi/krkr2-web/actions/runs/34876790697)，以及 [20 次 WebKit 字体取消/重启](https://github.com/fenghengzhi/krkr2-web/actions/runs/34882204693)。直接运行时另记录 144 条宿主句柄、48 条控制、240 条弱观察和 48 条事件所有权场景；可信冻结 21,059.1 ms。

本地产物仅从 `34882175516` 的精确构建恢复，旧 `.generated` 和 `dist` 保存在 `out/verification/host-object-lifetime/prior-local-artifacts/`，没有本地测试或探测。此前所有失败、中断和材料均保留；两次 WebKit 会话提前中断与一次缺少原始分配栈的故障仍无确定根因。实现、完整失败历史及验证边界见 [039](decisions/039-host-object-lifetime.md)。以下为历史阶段记录。

[对象终结最终报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34868705139)已通过，绑定 530 份证据。矩阵 `out/verification/object-finalization-matrix.json` 的 SHA-256 为 `0387418a08e9a011d261937358510575a31f10061efaaff1e67c7ae910217d51`；本轮可信冻结为 21,055.1 ms。历史矩阵与失败记录继续保留。

最新 [对象终结完整回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34866740979) 通过 **466 项 Node、639 项浏览器及 6 项直接运行时**；[KAG/离线升级](https://github.com/fenghengzhi/krkr2-web/actions/runs/34867143808) 另通过 **78 项**。对象终结专项包含三浏览器双后端 360 个场景组合、48 条暂停/取消路径，以及 [120 个隔离进程用例](https://github.com/fenghengzhi/krkr2-web/actions/runs/34867147315)。[分配诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/34866791836) 通过 20 次清理、1,063 次执行和 188 次字节码分配失败。TJS ABI 5 新增 `objectFinalization: 1`，字体 ABI 2、协议 9 不变。实现和原始失败见 [对象终结](decisions/038-object-finalization.md)。

本轮历史失败 `34861822171`、`34863624702`、`34864904432`、`34865379657` 按 run ID 保存，编译失败与夹具错误不计为通过。完整回归含 516 常规、57 游戏库、59 PWA、7 原生生命周期；没有把历史额外冻结/冷重启计入本阶段。完整非插件兼容性仍未完成。

执行资源阶段的 [完整运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/34858757086) 通过 **398 项 Node、639 项浏览器**（516 常规、57 游戏库、59 PWA、7 原生生命周期）和 **6 项直接运行时**；[兼容专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/34859159783) 通过 **78 项**。[分配诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/34858195933) 通过新增 **1,063 次执行分配失败**与原有 **188 次字节码分配失败**。直接运行时覆盖 132 个预算边界、24 个自动终结场景、12 条深层调用控制和 12 条参数复制控制；原字节码/编译/二进制与页面控制仍保留。范围、失败历史及构建下载修复见 [执行资源预算](decisions/037-execution-budgets.md)。所有所选案例无失败、跳过、flaky 或重试；历史额外冷重启诊断未计入本阶段。

[执行资源最终报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34860651997)已通过，绑定 519 份证据；矩阵 `out/verification/execution-budgets-matrix.json` 的 SHA-256 为 `2079d47f87fd1f035b7eb7626249a183fbef66a2b0723f93ebe458e80a78c109`。可信冻结 21,052.5 ms；报告还保存字体依赖下载及校验记录。`.generated` 和 `dist` 已从对应 Tests 的精确产物恢复，旧本地产物保存在 `out/verification/execution-budgets/prior-local-artifacts/`，没有本地执行验证。

字节码生命周期阶段的 [完整运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/34849454871) 通过 **392 项 Node、639 项浏览器**（516 常规、57 游戏库、59 PWA、7 原生生命周期）和 **6 项直接运行时**；[兼容专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/34848253401) 通过 **78 项**。另有 [188 次双后端分配失败](https://github.com/fenghengzhi/krkr2-web/actions/runs/34848868196) 和 [20 次 WebKit JSPI 原生 Debug 冷离线重启](https://github.com/fenghengzhi/krkr2-web/actions/runs/34849908821) 通过，所选测试没有失败、跳过、flaky 或重试。直接运行时包含 36 条字节码暂停/取消路径及六组重复加载/失败回滚检查；范围和原失败见 [字节码生命周期](decisions/036-bytecode-lifetime.md)。

[最终报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34850540242)已绑定 554 份证据；矩阵 `out/verification/bytecode-lifetime-matrix.json` 的 SHA-256 为 `c3c5c665b1de52cc989edc0a3abad39001c0db1fc560baa49b1dfe63f798089b`。本轮可信冻结为 21,059.7 ms，没有计入历史额外冻结；此前各阶段矩阵和失败记录继续保留。

二进制脚本阶段的 [完整运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/34841387392)通过 **384 项 Node、639 项浏览器**（516 常规、57 游戏库、59 PWA、7 原生生命周期）与 **6 项直接运行时**；[兼容性专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/34840621607)通过 **78 项**。所选测试无失败、跳过、flaky 或重试。[最终报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34842156097)已核对源码、发布树和逐项结果，矩阵 `out/verification/binary-scripts-matrix.json` 的 SHA-256 为 `b941be09c8d5803d19a8c1014fad9b8dfa1a78351a17734808133117cd1c3041`。

本轮绑定 496 份证据、116 份持久 context 预算、6 份媒体时钟与 6 份遮盖像素记录，包含 12 条二进制、36 条编译和 24 条页面控制检查；可信冻结为 21,052.3 ms，没有计入历史额外三次冻结。40 次视频遮盖、2 次隐藏图层和 40 次原 KAG 诊断单独归档，不替代完整回归。一次未复现的 WebKit JSPI 异常成员名称仍待查。失败历史见 [二进制脚本](decisions/034-binary-scripts.md)和 [视频首帧](decisions/035-video-readiness.md)。

原生 Scripts 阶段的 [完整运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/34823979389)通过 **362 项 Node、615 项浏览器**（492 常规、57 游戏库、59 PWA、7 原生生命周期）与 **6 项直接运行时**；[兼容性专项](https://github.com/fenghengzhi/krkr2-web/actions/runs/34824129905)通过 **78 项**。所选案例无失败、跳过、flaky 或重试。两者的应用源码和发布文件已由 [最终报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34825096969)绑定，历史失败与修复见 [原生 Scripts](decisions/032-native-scripts.md)。

原生 Scripts 阶段矩阵为 `out/verification/native-scripts-matrix.json`，SHA-256 为 `1fab816e278b9746589c729509606aa1c0ad29156309136ce719f80dc22d0b7d`，绑定 495 份证据、116 份持久 context 预算和 6 份媒体时钟记录。可信冻结为 21,055.2 ms。报告与产物在 `out/verification/github-actions/34825096969/`，所有失败和被取代的运行仍按各自 run ID 保留。

此前 ABI 4 阶段 [提交 `0eee21e` 的完整运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/34815634377)全部通过：**351 项 Node、609 项浏览器测试**（486 常规、57 游戏库、59 PWA、7 原生生命周期）及 6 项直接运行时专项。原生调用栈在三浏览器双后端中检查，该阶段 TJS ABI 为 4。另有 [72 项兼容性](https://github.com/fenghengzhi/krkr2-web/actions/runs/34814325349)及 [30 次输入时序复测](https://github.com/fenghengzhi/krkr2-web/actions/runs/34815498178)通过。所选测试无失败、跳过或 flaky，未使用测试重试；WebKit 原有网络模拟排除继续保留。

本阶段 [最终云端报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/34816691294)生成 `out/verification/stack-traces-matrix.json`，绑定 503 份证据，SHA-256 为 `9babc637693f500efb1a04399f246f037ee5f32ba16090d78d2ab6113ec0a9df`。完整报告已下载至 `out/verification/github-actions/34816691294/`，构建与测试另按各自 run ID 归档。失败原因、确定性复现和中断记录见 [脚本调用栈决策](decisions/031-script-stack-traces.md)。

以下保留上一阶段的记录：

[提交 `0003038` 的完整运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/34809918318)全部通过：**346 项 Node、603 项浏览器测试**（480 常规、57 游戏库、59 PWA、7 原生生命周期），另有 6 项直接运行时专项与 9 次作业图形预检。所选用例无失败、跳过或 flaky，未使用测试重试。WebKit 原有网络模拟排除仍由配置明确保留。

本次报告与构建产物已下载归档到 `out/verification/github-actions/34809918318/`，摘要为 `summary.json`，SHA-256 为 `1421ee1c8d5ed83895a893cedbc7db62b274b04f92958606b6d9dc1bdaf6633e`。外部 KAG 与旧 ABI 专项由下述独立工作流验证。

## 作业与产物

当前 `.generated` 和 `dist` 来自对象终结阶段 Tests `34866740979` 的精确产物。上一阶段本地产物保存在 `out/verification/object-finalization/prior-local-artifacts/`，没有在本地重新构建或执行测试。

构建作业固定 Node.js 24.19.0 和 Emscripten 6.0.9，使用锁文件安装依赖，编译 Asyncify、JSPI、FreeType 和独立的 PNG/zlib、JPEG 内核，执行类型检查、生产构建和离线发布文件校验，再生成两个 PWA 更新样本。原生源码、第三方源码、构建脚本与工具链版本匹配时复用云端内核缓存。应用和 PWA 样本每次重新构建。缓存 key 和命中情况写入构建信息。

独立作业从固定源码生成 `jpeg-fixtures`、`jpeg-kernel` 和 `zlib-kernel`。主构建将同一份内核、许可和测试输入纳入发布及 `test-build`。PNG、JPEG 差分可以在主 TJS 构建失败时给出自己的结果。JPEG 的 C 观察及比较分别保存在 `native-jpeg-reference` 和 `jpeg-comparison`，PNG 的流式、调色板及低位灰度结果分别归档。另有 Windows 作业以原版 2.32r2 SDK 比较 ERI 像素。上述作业均列入全套门禁。[JPEG 验收](decisions/118-native-jpeg-and-hosted-build-recovery.md) · [ERI 和 PNG 验收](decisions/119-eri-png-and-hosted-codecs.md)

Windows ERI 对照分两组。手工输入的结果存入 `original-eri-reference`。原作者工具 ericvt 压缩的 BMP、生成的 ERI、原生观察及 Web 像素存入 `original-eri-encoder-reference`。两组都要求每个像素吻合，并独立保留失败时已取得的证据。[真彩色 ERI 验收](decisions/120-eri-truecolor.md)

第 121 批起，手工输入作业同时保存 ERI 合同的 `conformance.tap`，作者工具组包含默认 Huffman 输出和树重建用图。常规浏览器套件还会在托管 runner 上读取固定的 `kag3_intro.xp3`，从原包启动并完成介绍路线、书签恢复及退出。[Huffman 和发行样例验收](decisions/121-eri-huffman-and-kag-intro.md)

| 作业                       | 范围                                                                 |
| -------------------------- | -------------------------------------------------------------------- |
| Node                       | 一组 conformance、四组 integration（第 2 组分两个作业）、一组 diagnostics，另核对五份集成报告与文件覆盖 |
| Browser × 28               | Chromium 6 组，Firefox 和 WebKit 各 11 组，共九个浏览器与套件组合    |
| Chromium trusted lifecycle | 独立浏览器进程的真实隐藏、恢复、冻结与取消                           |
| Direct runtime             | 三浏览器 × Asyncify/JSPI，直接验证 compile、转储、调用栈、异常和取消 |
| All tests                  | 要求所有上述作业成功；失败、取消或跳过均不能通过汇总门槛             |

Chromium/Firefox 套件使用 Ubuntu 24.04，WebKit 套件使用 GitHub 托管的 macOS 15。Linux runner 上的 Firefox 使用 Xvfb 虚拟显示和 Mesa 软件渲染；所有持久浏览器重开都沿用同一显示模式。套件开始前先在 Worker 中创建 WebGL2 上下文、清屏并读取像素，同时检查 JSPI；能力缺失会明确失败，避免每个场景重复超时。Chromium 和 macOS WebKit 保持 headless。Linux 作业提供 PulseAudio 虚拟输出设备，让真实 AudioContext/AudioWorklet 推进音频时钟；不替换页面的音频 API。WebKit 保留 DOM/网络 trace 和失败截图，关闭会明显拖慢协议操作的连续截图采集。

Playwright 1.63 的 Linux WebKit 在本次云端检查中不能创建 Worker WebGL2，即使使用 Xvfb 也失败。其上游版本的 [OffscreenCanvas 创建路径](https://github.com/WebKit/WebKit/blob/4d05d732e5a84f32675bef4cc135a2e7a9269a87/Source/WebCore/html/OffscreenCanvas.cpp) 受 `allowWebGLInWorkers` 控制，[Cocoa 配置](https://github.com/WebKit/WebKit/blob/4d05d732e5a84f32675bef4cc135a2e7a9269a87/Source/WTF/wtf/PlatformEnableCocoa.h) 启用了该能力。完整 WebKit 图形和持久化场景放在 macOS 上验证。直接 WASM 探测继续覆盖 Linux WebKit。第 278 批新增的 Linux WebKit 播放器检查单独记录软件绘制结果，原有 GPU 探测和历史缺测记录保留。

第 229 批起，[Playwright 分片](https://playwright.dev/docs/test-sharding)按下表分配给独立的 GitHub 托管 runner。一次推送仍只发起一批。普通和游戏库作业上限为 75 分钟，PWA 为 45 分钟。保持文件内顺序，未开启 `fullyParallel`。分组的用例数和耗时可能不同。任何一组失败都不会取消其他组，汇总作业要求全部成功。

| 浏览器 | 普通 | 游戏库 | PWA | 每组 worker 数 |
| --- | ---: | ---: | ---: | ---: |
| Chromium | 4 | 1 | 1 | 2 |
| Firefox | 8 | 2 | 1 | 1 |
| WebKit | 8 | 2 | 1 | 1 |

早期的分片记录仅适用于当时的工作流。浏览器和套件形成十个独立作业，一个组合失败不会取消其他组合。WebKit 常规套件使用 [Playwright 分片](https://playwright.dev/docs/test-sharding) `--shard=1/2` 和 `--shard=2/2`，分别在两个托管 macOS runner 执行，每片仍为 1 个 worker；不启用 `fullyParallel`，保留文件内原有顺序。分片按测试分组分配，不能据此假定两片用例数或耗时严格相等。游戏库、PWA、Chromium 和 Firefox 套件保持未分片，九个逻辑组合的用例集合不变。正常完整运行由 14 个 job 变为 15 个，浏览器能力预检由 9 次变为 10 次；这不增加工作流触发频率。All tests 必须等待两个分片及其余作业全部成功。

每个作业完成后立即上传报告，不必等待同一浏览器的其他套件；GitHub reporter 同时提供错误注释。保留现有用例断言、超时和零自动重试。早期 Chromium、Firefox 与原生生命周期使用 2 个 worker。在相同构建和 macOS 镜像上，媒体启动诊断双并发 6 次有 2 次失败，单并发 6 次全部通过；记录显示争用期间 Blob 读取和媒体加载明显延迟，见 [双并发记录](https://github.com/fenghengzhi/krkr2-web/actions/runs/34809235409) 和 [单并发对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/34809666778)。原有 WebKit 网络模拟排除仍由 PWA 配置明确控制。

每个作业上传日志、JSON 报告以及可用的失败截图/trace，配置保留 90 天（仍受仓库／组织上限约束）。`test-build` 含 commit、run ID 和运行次数，另含带哈希的 WASM manifest 与离线发布清单。Actions 详情页的 Artifacts 可下载这些文件；需要长期保存的阶段证据应另行归档。原件缺失、取消或未报告均不计为通过。

107 起，主 workflow 使用 `cancel-in-progress: false` 与 `queue: max` 保留等待中的批次；仍按大批推送、下轮取回结果，不实时轮询。消息表的四项生成／C++ 语法预检在内核缓存之前执行。独立菜单生命周期诊断用同次构建，在 default／liftoff-only 两模式下各固定三次执行原二十四个定义，并保留完整日志与可取得的原 core；它不增加普通测试定义，也不能用有限重复通过来证明历史堆崩溃已解决。

每个分组从 `prepare-tests` 获取同次运行的 `test-build`。完整报告和精简日志使用相同的浏览器、套件和分片后缀，例如 `browser-results-webkit-browser-shard-1-of-8` 和 `browser-log-firefox-library-shard-2-of-2`。按提交、运行次数和分组分别保存附件，核对 `browser-job.json` 内实际还原的构建信息。用例完成数和作业状态分别记录。增加分组是否足以完成长套件仍待验证。

早期两分片阶段的归档说明保留如下。两个 WebKit 常规产物分别命名为 `browser-results-webkit-browser-shard-1-of-2` 和 `browser-results-webkit-browser-shard-2-of-2`，其余产物名称保持原样。每份浏览器产物的 `out/ci/browser-job.json` 记录 project、suite、shard/index/total、worker 数、commit、run ID、attempt 和实际还原的 build-info；未分片的 shard 字段为 null。两片均通过 `prepare-tests` 获取同次运行的唯一 `test-build`。归档时保留独立目录、作业日志、JSON、trace 和原生崩溃清单，不能覆盖合并同名 `results.json`，也不能用一片成功替代完整 WebKit 结果。取消、超时、未报告或缺失结果仍分别记录；历史未分片产物与数字保持原样。首次分片运行尚未完成验证，不能提前声称解决了超时。

## 远程运行

配置 remote 并推送后，在 GitHub 的 Actions → Tests 查看当前运行。命令行也可以操作远程工作流；以下命令不会在本机执行测试：

```sh
gh workflow run test.yml --ref main
gh run list --workflow test.yml --limit 5
gh run view RUN_ID --log-failed
gh run download RUN_ID --dir out/verification/github-actions/RUN_ID
```

## KAG 与旧发布兼容性

默认工作流不依赖相邻的 `kirikiroid2-web` 仓库，也不读取本机的 `out/verification` 历史目录。现有固定参考数据随 `tests/fixtures` 保存并由 Node/浏览器测试使用。

原 KAG XP3、保留全部 30 个成员字节的 ZIP，以及五个完整旧发布包已固定在 [兼容样本](../tests/fixtures/compatibility/README.md) 中。**KAG and release compatibility** 工作流先核对压缩包、旧发布树、build token、实际 ABI 和 ZIP 成员摘要，再运行三浏览器、双 WASM 后端专项。当前 ABI 5 工作流包含 TJS ABI 1/2/3/4→5 和字体 ABI 1→2，共 78 项；ABI 4 的 72 项和以下 ABI 3 的 66 项结果作为历史记录保留。

[提交 `c0d6ba3` 的云端运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/34812505215)通过全部 **66 项**：原 KAG 流程/存读档/转场 36 项、原菜单 6 项、原异常处理及恢复 6 项、TJS ABI 1→3 和 2→3 各 6 项、字体 ABI 1→2 共 6 项。升级检查实际关闭服务器，让旧标签页重建旧 Worker，新标签页运行新 Worker；TJS 检查还验证新发布原生类和独立 dump，字体检查读取字宽和位图像素。旧应用及其 manifest 保持原字节。

[初次迁移运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/34811575232)中，WebKit 的旧字体发布在约 5.5 秒时出现启动标记，超过独立探测默认的 5 秒断言。失败 trace 的结束快照已包含该标记与绘制画面。启动断言现与常规浏览器套件的 12 秒标准一致，并记录旧版在线、旧版离线重启、新版离线启动各自耗时；没有修改旧发布字节或升级断言，也没有增加测试重试。初次失败记录继续保留。

手动复用成功 Tests 构建运行专项：

```sh
gh workflow run compatibility.yml --ref main -f build-run=BUILD_RUN_ID
```

复用前严格比较应用源码、依赖和构建脚本。**Verification report** 是历史阶段的报告工作流，其 `tests/probes/vm-console-matrix.mjs` 仍固定协议 9、历史用例数、14 个 Tests job 和旧的未分片产物路径，不支持当前应用及两分片布局；保留这些严格校验，不将更改 job 数当成完成迁移。以下命令仅适用于对应历史源码与证据，不应向当前分支提交新的构建 run ID。

历史报告逐项核对用例、构建、源码、样本及证据哈希。ABI 5 根据能力标记生成 `execution-budgets-matrix.json`、`bytecode-lifetime-matrix.json`、`binary-scripts-matrix.json` 或 `compiler-matrix.json`，更早的原生 Scripts 阶段保留 `native-scripts-matrix.json`；此前 ABI 4 阶段要求输入时序专项，生成 `stack-traces-matrix.json`；ABI 3 阶段使用独立长冻结专项，生成原 `vm-console-matrix.json`。这些文件位于 `out/verification/`。报告工具不会重新运行浏览器测试，报告与引用证据保存在 `runtime-verification` artifact，保留 90 天。

[VM 控制台阶段汇总](https://github.com/fenghengzhi/krkr2-web/actions/runs/34812958010)已通过，绑定 487 份证据文件、116 份持久 context 预算记录及 6 份媒体时钟记录。生成时提交为 `d97a3c9`，报告 SHA-256 为 `81beb0d8763cfc667c01b6e799d561ab80db8fb9944cba4c1e40408a9f18059d`。矩阵和引用的完整产物已下载到 `out/verification/github-actions/34812958010/`，矩阵另复制到上述标准路径；报告生成后的本次文档更新不改变应用或测试代码。

```sh
gh workflow run verification-report.yml --ref HISTORICAL_REPORT_REF \
  -f build-run=BUILD_RUN_ID \
  -f compatibility-run=COMPATIBILITY_RUN_ID
```

`input-run` 可附带同源码的输入时序专项，ABI 5 不把 ABI 4 的历史复测计为本轮结果。`freeze-run` 仍可指定同应用源码的独立三次长冻结运行；未提供时不会把历史三次冻结计入当前阶段。完整 Tests 自身的 7 项原生生命周期仍包含一次超过 21 秒的真实冻结。

协议 8→9 的同内核历史专项仍保留在调试面板阶段；跨 TJS ABI 升级检查不能替代该历史结果。其他未迁移的独立参考/性能专项同样不能由默认工作流通过推断为已完成。

VM 控制台阶段的本地完整回归已按用户要求中止（退出码 143）。此前的专项通过记录与失败日志按历史证据保留；该阶段的新完整回归结果以实际 Actions 运行记录为准。

## 独立诊断

`PWA native crash diagnostic` 固定复测 20 次原有 WebKit JSPI 原生 Debug 冷离线重启场景，保留进程日志和本次 macOS 崩溃报告。通过记录可以使用 `pwa-run` 绑定到最终报告；它不会删除或解释历史页面崩溃。

`Bytecode runtime diagnostic` 可以复用源码完全匹配的云端构建，收齐三浏览器双后端的直接运行时结果；每个组合只运行一次，存在任何失败时整体失败。它用于定位专项问题，不能代替完整 Tests。

`Bytecode allocation diagnostic` 在两个独立 GitHub-hosted Ubuntu 作业构建 Asyncify/JSPI 诊断内核，固定 Node 24.19.0 并显式启用 JSPI。每个内核逐点模拟池、上下文和链接的分配失败，另在新 VM 中模拟字符串堆块/索引扩容失败；记录原生字节、字符串单元、脚本块和上下文。诊断构建有独立身份和 `diagnosticAllocator: true` 标记，生产发布校验拒绝该标记。字节码生命周期报告必须提供同源码的 `allocations-run`，不会以正式构建的测试代替故障验证。

```sh
gh workflow run bytecode-allocations.yml --ref main
gh workflow run verification-report.yml --ref main \
  -f build-run=BUILD_RUN_ID -f compatibility-run=COMPATIBILITY_RUN_ID \
  -f allocations-run=ALLOCATIONS_RUN_ID
```

`Native lifecycle diagnostic` 和 `WebKit startup diagnostic` 可手动指定已有构建 run ID，在云端重复特定场景并附加状态、Worker 等待记录和原生栈。复用前检查该构建与当前提交的应用源码、依赖及构建脚本完全一致；诊断允许修改测试代码，但不能以旧产物验证新的应用实现。这些诊断结果单独保存，不能替代完整 Tests 工作流。

`Input activity diagnostic` 使用同样的来源检查，包含阻塞 VM 的确定性焦点验证，以及三浏览器双后端各 5 次后台输入清理。它保留原来的 12 秒断言、2 个并发 worker 和全部文字/按键/点击检查，不以自动重试替代失败。

`Video presentation diagnostic` 可选择 Chromium 或 macOS WebKit；`cases=overlay` 固定运行 40 次原遮盖案例，`cases=layer` 运行两个隐藏图层案例。`first-frame-barrier=true` 只用于比较首次 seek 的顺序，正式修复验证使用 `false`。`KAG native startup diagnostic` 则固定运行 WebKit JSPI 原 ZIP 转场场景，在关闭/开启脚本调用栈的配置下各 20 次，逐次保留结果，遇到失败也收齐剩余诊断，最终有任何失败便返回失败。

```sh
gh workflow run video-diagnostic.yml --ref main -f build-run=BUILD_RUN_ID \
  -f browser=webkit -f cases=overlay -f first-frame-barrier=false
gh workflow run kag-native-diagnostic.yml --ref main -f build-run=BUILD_RUN_ID
```

```sh
gh workflow run input-activity.yml --ref main -f build-run=BUILD_RUN_ID
```
