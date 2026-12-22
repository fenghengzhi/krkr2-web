# krkr2-web

使用 TypeScript、Web API 与独立 TJS2 WASM 实现的浏览器 KiriKiri2 兼容运行时。

目标是让原版 KRKR2 游戏在浏览器里完成启动、游玩、存读档和退出，当前优先实现插件以外的功能。各项改动按较大批次提交到 GitHub-hosted Actions，下一批取回结果。已通过的场景、待验证的实现和仍需处理的失败记录在[实现进度](docs/non-plugin-progress.md)。

当前已跑通真实 TJS 脚本、异步资源读取、XP3/ZIP、图层/像素、浏览器文字、KAGParser、输入/焦点/模态、计时调度、菜单、Wave/MIDI 声音和 MP4 视频。图形部分包含 26 种像素运算、子树透明度、三种内置转场、截图/缩放/仿射、BMP/PNG/TLG 存档与图像缓存；原有 KAG 已跑通对话/选择、历史记录、转场、缩略图保存和刷新读档。**完整图形与系统 API、流式媒体、旧视频编码及商业游戏兼容仍未完成。** 详细行为与限制见 [当前兼容范围](docs/compatibility/current.md)。

第 422 批让自动模式在 JSPI 启动中断后，下次打开同一游戏时尝试一次 Asyncify。待托管验证。[422 启动恢复与读档](docs/decisions/422-interrupted-script-startup-and-kag-recovery.md)

第 421 批合并等待发送的连续拖动，画面在按下时移动也能让触摸和点击选中同一章节。待托管验证。[421 拖动与触摸选章](docs/decisions/421-continuous-touch-and-moving-chapters.md)

第 420 批让游戏在声音尚未开始时可从一次混音器故障中恢复，避免重放已经提交的声音。待托管验证。[420 音频启动](docs/decisions/420-audio-mixer-startup-and-ensemble-saves.md)

第 419 批让长章节菜单在缩放窗口中按可用空间展开，可用 Page Up 和 Page Down 翻页。待托管验证。[419 窗口菜单与选章](docs/decisions/419-window-menu-layout-and-chapter-paging.md)

第 418 批处理共用 WebGL 时单个窗口丢失画面的问题，恢复后重新绘制该窗口。待托管验证。[418 窗口恢复](docs/decisions/418-window-output-recovery-and-picture-deadlines.md)

第 417 批让启动器识别日文文件名的等价写法。选中带分卷的游戏和补丁后，游戏库会记住实际版本。待托管验证。[417 日文程序名和分卷发行包](docs/decisions/417-japanese-launchers-and-library-editions.md)

第 416 批修复旧影片通知覆盖新章节提示、循环设置或片尾剧情画面的问题。待托管验证。[416 过场与章节](docs/decisions/416-video-cues-and-chapter-redraw.md)

第 415 批支持按住画布滑到多级章节菜单，松手选择路线。待托管验证。[415 触屏选章](docs/decisions/415-touch-chapter-menus-and-game-input.md)

第 414 批处理浏览器重复报告片头画面计数时的卡顿，恢复后仍需检查实际画面和播放位置。待托管验证。[414 片头恢复](docs/decisions/414-private-preroll-after-repeated-submission.md)

第 413 批处理短片预热后迟到的片尾事件，避免影片选项在开场时卡住。待托管验证。[413 片头定位与第一幅画面](docs/decisions/413-private-preroll-after-late-video-end.md)

第 412 批增加对 PPMd 压缩的 ZIP 和 ZIPX 游戏、分卷书签的读取。单个模型上限为 32 MiB。待托管验证。[412 游戏包与分卷书签](docs/decisions/412-ppmd-games-and-split-bookmarks.md)

第 411 批处理临时画布读取失败时，Display P3 和线性 sRGB 系统色阻断游戏启动的问题。待托管验证。[411 启动取色与嵌入页面](docs/decisions/411-game-palette-recovery-and-image-fixtures.md)

第 410 批调整 MIDI 配乐的轻重音，在同时发声的音符达到上限时保护优先级较高的旋律。待托管验证。[410 MIDI 力度与声部选择](docs/decisions/410-midi-velocity-and-voice-priority.md)

第 409 批处理载入过场书签时，第二条配音无法回到零秒而卡住读档的问题。待托管验证。[409 换配音与过场书签](docs/decisions/409-delayed-voice-opening-and-cutscene-bookmarks.md)

第 408 批处理章节菜单贴近窗口边缘时拖动无法滚动列表、列表滚动后误选和松手时按钮已被遮挡的问题。待托管验证。[408 长菜单拖选与读档](docs/decisions/408-chapter-popup-edges-and-bookmark-selection.md)

第 407 批处理单配音过场的片尾定位，检查游戏能否在配音结束后保存并恢复最后半秒的画面。待托管验证。[407 片尾读档与定位索引](docs/decisions/407-short-voice-and-fragment-index-clocks.md)

第 406 批处理遮罩加载失败后调整图片尺寸和点击区域的行为，补充章节预览保存与重新打开检查。待托管验证。[406 图层与章节预览](docs/decisions/406-layer-image-recovery-and-chapter-previews.md)

第 405 批处理音频时钟已归零、画面仍在第二帧的 WMV 开场。旧影片转换改用有界分块缓存。待托管验证。[405 旧影片开场与读取](docs/decisions/405-displaced-wmv-opening-and-legacy-movie-reads.md)

第 404 批为 `VideoOverlay` 接入 TJS 原生绑定，分别处理影片所属窗口、事件回调上下文和画面图层。待托管验证。[404 影片与章节回调](docs/decisions/404-native-video-overlay-and-chapter-actions.md)

第 403 批处理带字幕的静音影片、紧凑配音轨，以及画面比配音多半秒时的片尾读档。待托管验证。[403 静音影片与配音地址](docs/decisions/403-caption-first-movies-and-fragment-addresses.md)

第 402 批处理 KAG 姓名输入，避免选字用的回车误触发确认，支持软键盘用换行确认。待托管验证。[402 姓名输入](docs/decisions/402-ime-composition-and-soft-return.md)

第 401 批处理分片过场在画面结束后仍有配音的情况，修正部分旧影片准备后首次播放时声音提前的问题。待托管验证。[401 过场配音与首播](docs/decisions/401-cutscene-audio-tail-and-prepared-playback.md)

第 400 批修正 KAG 退出章节时脚本读取调用层数和切换剧情的顺序，增加跨两层调用的书签读回检查。待托管验证。[400 章节清理与读档](docs/decisions/400-kag-chapter-cleanup.md)

第 399 批处理游戏库连接中断和游戏会话意外退出，允许重新连接游戏库、重新打开游戏并读档。待托管验证。[399 游戏中断后重开](docs/decisions/399-session-loss-and-library-reconnection.md)

第 398 批处理菜单在点击过程中重排、移除再挂回选项时的命中与存档缩略图。待托管验证。[398 菜单与缩略图](docs/decisions/398-layer-callback-order-and-thumbnails.md)

第 397 批处理过场在首帧定位时卡住、暂停后跳回错误播放位置的问题。待托管验证。[397 过场开头的恢复](docs/decisions/397-opening-seeks-and-audio-reference.md)

第 396 批增加从单数据轨 BIN、IMG 和独立 UDF 镜像启动、换盘及从游戏库读档的支持。待托管验证。[396 光盘启动](docs/decisions/396-single-track-game-discs.md)

第 395 批处理弹窗打开失败后操作被阻塞、长按回车误确认覆盖存档和跨游戏误选章节的问题。待托管验证。[395 弹窗与存档确认](docs/decisions/395-modal-cleanup-and-save-confirmation.md)

第 394 批处理过场影片打开时停在首帧、回不到音频起点和剧情在片尾提前切换的问题。待托管验证。[394 过场与剧情事件](docs/decisions/394-movie-openings-and-final-cues.md)

第 393 批修正 KAG 条件选章时沿用上个标签字段的问题，以及跨文件返回时的书签位置。待托管验证。[393 选章和读档](docs/decisions/393-kag-branch-fields-and-chapter-returns.md)

第 392 批增加 MP42、RLE4 和 RLE8 格式的 AVI 过场转换，处理 WebKit 打开影片时停在片头的问题。待托管验证。[392 旧 AVI 与影片开场](docs/decisions/392-classic-avi-and-opening-recovery.md)

第 391 批处理分片过场换配音后的时长和片尾读档，防止长菜单滚回原处时误选章节。待托管验证。[391 过场与选章](docs/decisions/391-cutscene-audio-edits-and-chapter-scrolling.md)

第 390 批让默认绘图设备遵守一个窗口一个主图层的原版限制。多主图层可用 Web 选项 `-webmultiroot=yes` 开启。另修正 MIDI 音高控制和分片过场时长。待托管验证。[390 主图层与音视频](docs/decisions/390-passthrough-layers-midi-controls-and-movie-clocks.md)

第 389 批处理选章面板换页时的键盘焦点和鼠标捕获，补充分片过场的总时长。待托管验证。[389 选章和过场](docs/decisions/389-retained-chapter-panels-and-fragment-headers.md)

第 388 批处理分支配乐跳转时的书签位置和分片过场多报的时长，补充列车读档与光盘曲尾检查。待托管验证。[388 音视频与读档](docs/decisions/388-streamed-wave-bookmarks-and-cutscene-duration.md)

第 387 批处理同一窗口预先准备选章菜单时的焦点和过场影片首播时声音提前的问题。待托管验证。[387 选章与影片首播](docs/decisions/387-staged-chapter-focus-and-converted-audio.md)

第 386 批处理过场影片跳到选项时两个图层仍显示旧画面，以及片头定位过慢时的时钟回退。待托管验证。[386 影片选项和片头](docs/decisions/386-paused-layer-frame-boundaries.md)

第 385 批处理影片暂停后播放位置变化，以及切回游戏时影片意外从头播放的问题。待托管验证。[385 影片暂停与恢复](docs/decisions/385-stopped-movie-and-page-clocks.md)

第 384 批调整多窗口和同页多个游戏的菜单快捷键，防止按住返回标题的快捷键时误关确认框。待托管验证。[384 菜单与确认框](docs/decisions/384-menu-ownership-and-confirmation-keys.md)

第 383 批改进同页多个游戏的全屏切换，支持按指定方向展开选章菜单，展开途中也能操作。待托管验证。[383 全屏切换和选章菜单](docs/decisions/383-fullscreen-players-and-menu-motion.md)

第 382 批改进日文存档在不同游戏版本之间的复制和重开读档，减少文件名写法变化造成的重复槽位。待托管验证。[382 跨版本复制存档](docs/decisions/382-japanese-save-transfer-and-kag-resume.md)

第 381 批改进打开过场影片时的首帧请求和暂停位置恢复，待托管验证。[381 过场影片的首帧](docs/decisions/381-paused-movie-start-and-clock-recovery.md)

第 380 批支持按住鼠标从游戏画面进入多级弹出菜单，在长列表边缘滚动选章。待托管验证。[380 按住鼠标选择章节](docs/decisions/380-popup-chapter-drag-and-menu-coverage.md)

第 379 批支持查找由不同 Unicode 写法表示的同名章节和存档，保留文件原名。待托管验证。[379 日文资源名和读档](docs/decisions/379-storage-spelling-and-webkit-startup.md)

第 378 批改进过场开头与换轨时的定位，支持低采样率配乐在暂停时按游戏配置缓冲超过一秒。待托管验证。[378 影片定位与分支配乐](docs/decisions/378-preroll-recovery-and-long-wave-queues.md)

第 377 批修正触点转交给页面后游戏仍保持按下的问题，改进回看过场开头时的画面恢复。补充选章、存档与连续启动的检查，待托管验证。[377 触摸、选章与片头](docs/decisions/377-touch-capture-and-opening-replay.md)

第 376 批修复部分双语分片过场的选轨错误，支持音乐先于画面开始播放。增加剧情返回与片尾读档检查，待托管验证。[376 过场与剧情读档](docs/decisions/376-fragment-delays-and-chapter-resume.md)

第 375 批支持游戏查询全屏缩放与色深，弹窗打开时也会随浏览器调整剧情画面。增加重新打开游戏后的选章书签检查，待托管验证。[375 全屏与选章](docs/decisions/375-fullscreen-queries-and-modal-resize.md)

第 374 批保留游戏自定义的 KAG 标签字段，修正启动配置按钮的类型错误，并支持暂时收起过场画面。待托管验证。[374 剧情书签与影片尺寸](docs/decisions/374-kag-tag-data-and-movie-rectangles.md)

第 373 批修正选章窗口的关闭确认与清理顺序，增加保存书签后重开菜单的检查。待托管验证。[373 窗口关闭与书签](docs/decisions/373-window-close-confirmation-and-chapter-shelves.md)

第 372 批支持选择 `vomMFEVR` 的游戏用浏览器播放过场，并补充首次打开时的定位恢复。待托管验证。[372 过场与播放状态](docs/decisions/372-mf-cutscenes-and-stalled-preroll.md)

第 371 批补充过场首次打开和暂停后返回片头的恢复逻辑，反色光标跟随画面上的保留帧。待托管验证。[371 过场与光标](docs/decisions/371-movie-rewinds-and-cursor-backdrops.md)

第 370 批新增本地游戏启动配置选择。文件集合可按同名配置重开，嵌套 ZIP 能区分游戏和设置程序。待托管验证。[370 配置选择与重开](docs/decisions/370-launcher-config-selection-and-library-reopen.md)

第 369 批修正条件配乐在启动、定位和切换乐句时报告的播放位置，增加剧情存档与重开后的录音检查。待托管验证。[369 配乐切换与读档](docs/decisions/369-queued-wave-cursors-and-concert-bookmarks.md)

第 368 批修正 KAG 连续回调写入的剧情参数，增加跨场景选择、存档和重启读档检查。待托管验证。[368 行回调与跨场景读档](docs/decisions/368-kag-line-callbacks-and-route-bookmarks.md)

第 367 批修正窗口事件的原始参数与按键投递，增加双窗口选路和读档返回检查。待托管验证。[367 窗口事件和双窗口选项](docs/decisions/367-window-actions-and-posted-choices.md)

第 366 批修正图层转场中属性参数和时钟的读取，增加翻页后保存、重开和返回剧情的检查。待托管验证。[366 图层转场和翻页读档](docs/decisions/366-layer-transition-arguments-and-postcards.md)

第 365 批改用原生 TJS 处理图层点击、焦点和按键事件，增加改选分支后从子剧情读档返回的检查。待托管验证。[365 图层事件和分支选择](docs/decisions/365-layer-input-and-route-actions.md)

第 364 批按 FLAC 光盘音轨声明的扬声器位置混音，补齐 WAV 顶部声道，增加跨文件读档后的演出配乐检查。待托管验证。[364 光盘声道与演出书签](docs/decisions/364-flac-speakers-and-concert-bookmarks.md)

第 363 批让过场在首帧迟迟未到、已播到片尾时静音重试一次，减少截取选章缩略图时的临时内存。待托管验证。[363 首帧恢复与选章缩略图](docs/decisions/363-private-video-replay-and-bookmark-regions.md)

第 362 批处理图层间复制、拉伸和仿射调用，减少同图滚动的临时内存，补齐整图复制时点击区域的共享行为。待托管验证。[362 滚动选章](docs/decisions/362-native-transfers-and-scrolling-chapters.md)

第 361 批将图层布局、绘制和图片读写等 23 个方法接入 TJS 原生调用，增加选章卡片存图重开与连续绘字暂停检查。待托管验证。[361 图层绘制](docs/decisions/361-native-layer-drawing-and-chapter-cards.md)

第 360 批在暂停打开影片和图层准备后核对音频起点处的首帧，增加断网重开后的声画检查。待托管验证。[360 影片首帧](docs/decisions/360-paused-opening-and-offline-media.md)

第 359 批处理游戏自定义字段与 KAG 宏参数顺序重名时的读档，增加 Windows 与 Web 双向书签检查。待托管验证。[359 跨章节读档](docs/decisions/359-kag-bookmark-argument-order.md)

第 358 批处理按住选项拖出绘图区后松开的误选问题，覆盖鼠标、触摸和 KAG 存档链接。待托管验证。[358 点击与松开](docs/decisions/358-paintbox-release-and-choice-bookmarks.md)

第 357 批让窗口按登记顺序逐个释放对象，增加关闭阅读窗口后保存章节并重开读回的检查。待托管验证。[357 窗口与章节书签](docs/decisions/357-window-registrations-and-chapter-handoff.md)

第 356 批调整 TJS 创建数组和字典的时机，针对 WebKit 在选择剧情分支后中断的问题，待托管验证。[356 剧情分支与读档](docs/decisions/356-resumed-tjs-containers-and-kag-bookmarks.md)

第 355 批增加对 ZIP 和 ZIPX 内 XZ 压缩成员的读取，可用于游戏发行包和桌面书签。待托管验证。[355 XZ 游戏与读档](docs/decisions/355-xz-game-releases-and-bookmarks.md)

第 354 批让逐字对白的下划线和删除线跟随实际字距，包括粗体、斜排和放大采样。待托管验证。[354 字距与装饰线](docs/decisions/354-dialogue-pen-and-decoration-width.md)

第 353 批修正短循环配乐的采样位置，减少暂停和变速时剧情标签提前或延后触发的情况。待托管验证。[353 配乐循环与菜单操作](docs/decisions/353-wave-device-frames-and-menu-input.md)

第 352 批修正采样点之间的 MIDI 起音、弯音和鼓声计时，改善读档后合奏和钟琴类音色的连续性。待托管验证。[352 MIDI 播放与读档](docs/decisions/352-midi-between-output-samples.md)

第 351 批处理 KAG 宏参数和跳转目标只有写入函数时的读取，避免选路中断。播放器和 WASM 需同步更新。待托管验证。[351 剧情选路与读档](docs/decisions/351-kag-field-reads-and-train-bookmarks.md)

第 350 批调整过场影片启动顺序，让已提交的首帧有机会在静音试播前送达，减少多余的片头跳转。待托管验证。[350 影片首帧](docs/decisions/350-paused-video-before-warmup.md)

第 349 批修正遮罩加载失败后绘图越界、翻转后按钮点击区域错位和缩略图行尾混入下一行像素的问题。待托管验证。[349 图层与选章](docs/decisions/349-layer-recovery-after-mask-errors.md)

第 348 批让 KAG 脚本动态提供章节和跳转回调，修正游戏改写脚本求值方法后读档走错分支的问题。播放器与 WASM 需同步更新。待托管验证。[348 剧情分支与读档](docs/decisions/348-kag-callbacks-and-embedded-expressions.md)

第 347 批支持只用片头偏移表示播放区间的分片 MP4，增加 XP3 内换配音、片尾保存与重开验证。待托管验证。[347 过场与读档](docs/decisions/347-fragment-edits-and-paused-first-picture.md)

第 346 批支持从第 512 扇区寻找未封盘 CD-R 的目录入口，兼容尾部补零的 UDF 游戏盘。待托管验证。[346 刻录盘与读档](docs/decisions/346-open-cdr-anchors-and-padded-recordings.md)

第 345 批减少章节图片预加载的内存复制，修复暂停期间图片读取失败时日志回调过早执行的问题。待托管验证。[345 动态选章与暂停配乐](docs/decisions/345-indexed-chapter-preload-and-paused-audio.md)

第 344 批支持分段读取大型 XP3 索引和较长的续接链，增加分卷游戏的启动和读档用例。待托管验证。[344 大型章节包](docs/decisions/344-streaming-xp3-indexes.md)

第 343 批改进隐藏菜单栏后的选章和读档，处理游戏改写全局类名后新建窗口的问题。待托管验证。[343 窗口与菜单](docs/decisions/343-hidden-menu-commands-and-window-classes.md)

第 342 批处理音频先开始的过场倒回首帧超时，以及图层按键事件误触发默认操作。待托管验证。[342 过场与按键](docs/decisions/342-opening-replay-and-input-actions.md)

第 341 批改进启动时的常量表、影片事件转交和斜向文字装饰。新增反复启动和跨内核对照，待托管验证。[341 启动、影片与文字](docs/decisions/341-compiler-pools-and-movie-events.md)

第 340 批处理选章淡出停在零、读档后图像偏移无法修复，以及游戏替换全局容器名称后窗口和图层动作失效的问题。待托管验证。[340 图层与窗口动作](docs/decisions/340-layer-fades-and-window-actions.md)

第 339 批处理暂停后倒回片头卡住、无声过场准备时跳过开场画面和换轨前的定位等待。待托管验证。[339 片头与暂停定位](docs/decisions/339-paused-video-and-opening-clocks.md)

第 338 批修正窗口失焦后无法隐藏游戏光标的问题，并为带平滑跳转的条件配乐增加启动和暂停预读。待托管验证。[338 游戏光标与配乐分支](docs/decisions/338-stationary-cursors-and-smooth-choices.md)

第 337 批修正游戏改写全局类后 KAG 创建书签和恢复分支的问题，补充窗口、事件和音频边界验证。待托管验证。[337 读档与运行时错误](docs/decisions/337-kag-containers-and-game-diagnostics.md)

第 336 批调整旋转文字测量和字形矩形，补充裁剪后文字选项的实际点击场景。待托管验证。[336 字体与矩形](docs/decisions/336-font-measurement-and-native-rectangles.md)

第 335 批调整转场时钟和字幕绘制顺序，保留规则图的单通道数据，增加渡船过场和剧情等待用例。待托管验证。[335 转场与剧情](docs/decisions/335-transition-clocks-and-rule-planes.md)

第 334 批保留同名启动选项，修正重复申请应用锁和窗口退出设置。新增双标签页选择支线、取消、保存和重开场景，待托管验证。[334 启动与读档](docs/decisions/334-launch-options-and-application-locks.md)

第 333 批处理全屏游戏切走后返回存档确认框的过程，区分游戏整体置顶、单个浮窗层级和键盘焦点。待托管验证。[333 全屏存档与浮窗](docs/decisions/333-application-stacking-and-fullscreen-bookmarks.md)

第 332 批支持从脚本对象按下标预加载图片，并按游戏的线程设置并行绘制大面积色块。新增选章图片保存与重开用例，待托管验证。[332 预加载与绘图](docs/decisions/332-indexed-preload-and-parallel-color.md)

第 331 批修正选章图层共享点击区域的行为，重建绘图设备时立即更新脚本查询结果，FLAC 曲目表改用内置 UTF-8 解码器。待托管验证。[331 点击区域与绘图设备](docs/decisions/331-shared-province-drawers-and-flac-tags.md)

第 330 批让选章和读档菜单按实际菜单项执行动作，同层重排保留正在等待的选择。待托管验证。[330 菜单与章节读档](docs/decisions/330-native-menu-actions-and-resume.md)

第 329 批让 Wave、MIDI 和 CDDA 按实际接收对象控制音轨和派发事件。游戏脚本可以用数组读取播放中的 Wave 样本。待托管验证。[329 声音控制与波形读取](docs/decisions/329-native-sound-buffers-and-visualization.md)

第 328 批用 TJS 原生类保存计时器和异步触发器的回调，让同时等待的正文和预览各自完成或取消选择。长倒计时按原截止时间唤醒。待托管验证。[328 定时选项与异步回调](docs/decisions/328-native-timers-and-trigger-actions.md)

第 327 批让正文和回想分别保留剧情进度，读档后可沿各自的路线返回。玩家停在选项菜单时，暂停的条件配乐也能预读后续乐句。待托管验证。[327 剧情与配乐](docs/decisions/327-kag-state-and-paused-music.md)

第 326 批让游戏自行维护影片状态，处理多部影片的控制和回调归属，加速低内存模式的大字典查找，并修正 MP4 构建错误。待托管验证。[326 影片和低内存启动](docs/decisions/326-video-receivers-and-low-memory-lookup.md)

第 325 批让剧情窗口与地图窗口分别管理输入和资源，调整低帧率片头的解码器更换条件。待托管验证。[325 窗口与影片开场](docs/decisions/325-window-state-and-sparse-openings.md)

第 324 批让移动到静止鼠标下的菜单响应悬停，转场时先让指针离开原按钮。待托管验证。[324 菜单输入](docs/decisions/324-stationary-menu-input.md)

第 323 批修正两个窗口的菜单图层共用脚本编号时的点击、焦点和重绘归属。待托管验证。[323 图层与录音](docs/decisions/323-layer-controls-and-audio-capture.md)

第 322 批让对话图层保持各自的字体设置，并修正副歌恰好在音频块末尾循环时的播放位置。待托管验证。[322 字体与音乐](docs/decisions/322-dialogue-fonts-and-chorus-cursor.md)

第 321 批让游戏在连续调用 `Window.update()` 时逐次等待网页画布接收画面，等待有时限。待托管验证。[321 窗口刷新](docs/decisions/321-explicit-window-pictures.md)

第 320 批将 `Debug` 接入 TJS 原生类，支持构造、静态成员和游戏调用处的错误记录。待托管验证。[320 日志与脚本](docs/decisions/320-native-debug-and-input-coverage.md)

第 319 批减少导入大量散装文件时的重复读取，处理播放中切换配音时的时钟回退。待托管验证。[319 游戏启动和换配音](docs/decisions/319-game-startup-and-audio-switch.md)

第 318 批调整重叠菜单的点击判定和前后顺序，恢复切回游戏后仍在等待的片头定位。待托管验证。[318 菜单和片头](docs/decisions/318-layer-choice-and-opening-retry.md)

第 317 批调整读档后的配乐预读，尝试恢复长时间没有画面回调的过场。待托管验证。[317 配乐与过场](docs/decisions/317-conditional-music-and-silent-video.md)

第 316 批处理暂停影片按帧定位时的取整差异，切回游戏后可继续尚未执行的画面重试。待托管验证。[316 影片定位与恢复](docs/decisions/316-paused-frame-boundary-and-resume.md)

第 315 批在影片暂停定位后核对页面窗口的画面，减少时间已跳转而游戏画面仍停在上一帧的情况。待托管验证。[315 窗口画面](docs/decisions/315-stationary-video-window-pictures.md)

第 314 批将影片打开和切轨的准备时间各限制为 15 秒，切轨超时后保留原音轨和画面。待托管验证。[314 影片准备与切页](docs/decisions/314-video-selection-deadline-and-native-firefox.md)

第 313 批优化短循环配乐的标签传递，切回游戏时可在后续两帧确认文档焦点，恢复前台音量。待托管验证。[313 配乐与切页](docs/decisions/313-wave-label-delivery-and-tab-focus.md)

第 312 批支持把带内嵌曲目表的整盘 FLAC 当作音乐 CD。与游戏一起导入后，在光盘映射填写 `D=album.flac`，也可运行中换入。待托管验证。[312 整盘 FLAC 用法](docs/decisions/312-flac-album-cuesheets.md)

第 311 批调整图层像素读写，修正丢弃读取结果时的多余访问，按实际绑定的图层写入点击区域。待托管验证。[311 图层像素](docs/decisions/311-layer-pixel-access.md)

第 310 批处理片头回到零秒时误显示第二帧的问题，并在 TJS 虚拟机越界后保留首次错误和已交给浏览器的存档写入。待托管验证。[310 片头和脚本异常](docs/decisions/310-opening-rewind-and-native-traps.md)

第 309 批补充紧凑分片 MP4 的配音寻址，覆盖单配音、双语切换和大文件。待托管验证。[309 过场配音](docs/decisions/309-compact-mp4-soundtracks.md)

第 308 批调整自定义 KAG 存档的连续返回和进度复制，增加跨章节重放与两条路线独立推进的检查。待托管验证。[308 存档和路线复制](docs/decisions/308-kag-bookmark-lists-and-parser-copies.md)

第 307 批支持按 MIDI 声部调整十二个音级，定位时还原调制轮颤音和鼓声进度。仍使用现有合成音色，改动待托管验证。[307 配乐调律和曲中恢复](docs/decisions/307-midi-scale-tuning-and-seek.md)

第 306 批处理卸载字体后对白仍用旧字形、暂停过场后窗口仍显示上一幅画面的问题。改动待托管验证。[306 字体与暂停画面](docs/decisions/306-dialogue-font-removal-and-paused-pictures.md)

第 305 批支持分片 MP4 在省略首组样本偏移时选择配音，保留影片的原始数据和时间轴。待托管验证。[305 影片选轨与验证记录](docs/decisions/305-implicit-mp4-sample-addresses.md)

第 304 批处理控制台重复报错、全局类的接收者和 KAG 异常日志，新增行为待托管验证。[304 脚本异常与调用现场](docs/decisions/304-console-errors-and-registers.md)

第 303 批改善大幅预渲染标题的阴影，并修正游戏字体缺字时四倍和八倍抗锯齿的字距。新增行为待托管验证。[303 标题与对白](docs/decisions/303-title-shadows-and-fallback-spacing.md)

第 302 批处理过场回到零秒后仍显示第二张画面的问题。适用于启动预加载和返回前导声音的暂停定位。新增行为待托管验证。[302 片头恢复与验证记录](docs/decisions/302-private-opening-recovery.md)

第 301 批支持从拆分的 CUE 光盘读取排在配乐之后的过场。打开最后一首配乐时，下一条数据轨的录制间隙按静音处理。新增行为待托管验证。[301 混合光盘和游戏过场](docs/decisions/301-cue-music-and-xa-movies.md)

第 300 批加入可选的远程游戏分块缓存。再次载入时会联网核对版本，只下载缺少或损坏的分块。默认关闭，待托管验证。[300 使用方式和验证记录](docs/decisions/300-remote-game-cache.md)

第 299 批修订视频循环时的跳转和停止、暂停定位后的重试，以及脚本传入错误窗口、图层或参数时的处理。已加入 Windows 原版接口对照和浏览器回归，待托管验证。[299 影片控制与历史结果](docs/decisions/299-video-arguments-and-loop-control.md)

第 298 批限制对白排版中可选系统字体的等待时间，在控制台显示耗时命令的执行阶段，并修正部分单音轨 MP4 的分片地址。新行为待托管验证。第 293 批 Firefox 游戏库通过 242/244，两项低内存启动后的控制台超时仍需复查。[298 对白与过场](docs/decisions/298-dialogue-fonts-and-fragment-addresses.md)

第 297 批处理片头画面与暂停时钟不一致、末帧通知迟到时遗漏剧情事件的问题，待托管验证。第 293 批加载与播放专项通过 2092/2092，Chromium 游戏库通过 244/244，整批仍有失败和缺测。[297 过场影片与已收结果](docs/decisions/297-cutscene-opening-and-final-cue.md)

第 296 批支持从最多四层 ZIP 中选择游戏、补丁和光盘。本地导入发现多个版本时，可点击候选路径重试。游戏库显示完整的发行包路径，方便区分存档。新行为待托管验证。[296 多层发行包与版本选择](docs/decisions/296-multilevel-zip-releases.md)

第 295 批优化短循环音乐下的脚本事件调度，补充切回游戏后的焦点和音量恢复。新增系统 WKWebView 后端验证。待托管验证。[295 配乐与激活](docs/decisions/295-wave-events-and-tab-activation.md)

第 294 批修订 KAG 异常的脚本位置与指令输出，处理同名对白字体的替换和卸载。待托管验证。[294 异常日志和字体替换](docs/decisions/294-kag-console-and-font-replacement.md)

第 293 批为找不到默认入口的本地 ZIP 提供自动识别重试，修订片头图像和播放中换轨时的时钟回退。待托管验证。[293 片头、换轨与 ZIP 入口](docs/decisions/293-opening-clocks-and-zip-launch.md)

第 292 批调整纵排对白的下划线、删除线和字体替换，减少游戏逐像素读取图层时的脚本挂起。新增混排换页、PNG 重读和 JPEG 整图检查。待托管验证。[292 纵排对白与图层像素读取](docs/decisions/292-vertical-dialogue-and-pixel-reads.md)

第 291 批调整条件配乐的预读。暂停期间跳转时，已排队的声音继续播放，后续解码从新位置开始。新增从游戏库重开后检查存档、剧情标签与实际录音的场景。待托管验证。[291 条件配乐的跳转与读档](docs/decisions/291-conditional-music-bookmarks.md)

第 290 批支持在游戏的“打开文件”窗口内换盘。换盘时可以读完当前段落，再次加载同名 KAG 章节时改读新盘。新增换盘后保存、刷新重开和读档验证。待托管验证。[290 换盘后重新读取同名章节](docs/decisions/290-reloading-disc-chapters.md)

第 289 批减少短循环配乐中点击换曲时的重复清理，修订过场暂停后时钟漂移、切换配音后选择首帧和图层影片回到零秒的处理。待托管验证。[289 循环配乐换曲与过场暂停](docs/decisions/289-wave-labels-and-paused-movies.md)

第 288 批修订过场换配音和按帧定位时的时钟处理。更换对白字体后重新测宽和绘制，补充后台音乐切换验证。待托管验证。[288 过场时钟、对白字体与后台音乐](docs/decisions/288-cutscene-clocks-and-font-changes.md)

第 287 批让设置过字号的对白继续复用字宽和字形，修正 Firefox 暂停影片定位时过早读取画面的问题。存档面板区分待保存的进度与日志，控制台按顺序显示脚本日志和求值结果。待托管验证。[287 对白、暂停画面与存档恢复](docs/decisions/287-dialogue-video-and-save-recovery.md)

第 286 批修正 KAG 读档时把返回标志当作对象处理的问题，调整 64 位整数的越界移位。新增用播放器导入原版东西两条路线、刷新后重开并读档的验证。待托管验证。[286 书签返回与路线标志](docs/decisions/286-kag-bookmark-returns.md)

第 285 批减少低内存模式下图层和文字合成的重复复制。新增在没有 WebGL2 的浏览器中用鼠标选路、保存和读回进度的验证，同时修正第 284 批工具类型检查报告的问题。待托管验证。[285 低内存绘制与游戏库启动](docs/decisions/285-low-memory-scenes.md)

第 284 批处理在片头零秒暂停后切换配音卡住的问题。若首幅画面晚于可见的游戏时钟，播放器可在保持原位置的情况下更换一次候选解码器，核对新画面后再换配音。待托管验证。[284 片头换配音](docs/decisions/284-frozen-opening-audio.md)

第 283 批处理窗口拖动时同时按下多个鼠标键的情况。先松开左键即可结束拖动。窗口失焦或页面隐藏时会撤销预览，防止下一次移动沿用旧按键。待托管验证。[283 窗口拖动](docs/decisions/283-window-drag-release.md)

第 282 批让 KAG 对话中重复出现的字和描边可以复用已有字形，减少快进时逐字等待的次数。实际阅读速度和画面一致性待托管验证。[282 对话绘制](docs/decisions/282-cached-dialogue-drawing.md)

第 281 批处理过场片头定位卡住和暂停换配音时画面可能跳到相邻帧的问题。恢复时保留游戏请求的时钟，核对画面后再继续。待托管验证。[281 片头与换配音](docs/decisions/281-cutscene-opening-and-audio-boundary.md)

第 280 批处理游戏启动时读取系统色失败的问题，也让存档和游戏库在连接失效后重新打开。若存档仍然无法读取，播放器会提示原因并停止启动，保护已有进度。待托管验证。[280 启动取色与存档恢复](docs/decisions/280-startup-colors-and-save-recovery.md)

第 279 批改进变帧率过场定位。脚本指定的时间落在一帧中间、播放器迟迟没有交付画面时，会尝试重新取得那一帧，并保持原来的暂停位置。待托管验证。[279 过场定位](docs/decisions/279-paused-cutscene-intervals.md)

第 278 批让无法在 Worker 中创建 WebGL2 的浏览器尝试用 Canvas 2D 显示游戏。窗口、缩放、点击和原版 KAG 教程待托管验证。[278 软件绘制](docs/decisions/278-software-window-presentation.md)

第 277 批改进原版 KAG 的已读快进。连续绘字时可复用浏览器测过的单字宽度，反复将定时器置零时减少宿主调用。能否在原有时限内抵达选项页待托管验证。[277 教程快进](docs/decisions/277-kag-fast-forward-widths-and-timers.md)

第 276 批补齐 KAG 加载、跳转、调用和返回时的日志通知。游戏脚本可以在下一条剧情指令前读取资源、更新分支条件或保存书签。待托管验证。[276 KAG 回调与剧情进度](docs/decisions/276-kag-logging-callbacks.md)

第 275 批处理过场换轨后页面和影片同时不再刷新的情况。播放器会尝试恢复页面刷新，仍需浏览器提交真实画面才能完成打开或暂停定位。待托管验证。[275 过场刷新](docs/decisions/275-cutscene-page-refresh.md)

第 274 批改进图鉴和立绘使用的图层复制、缩放与旋转。脚本用分组图层共享图片后，可按原版默认模式绘制，原图改写时保留共享的画面。待托管验证。[274 图层间绘制](docs/decisions/274-layer-transfers.md)

第 273 批在“存档与备份”里增加“挑选文件导出”。可按名称筛选书签和图鉴，按原路径导出 JSON，或把存档目录里的文件单独打包为原版 ZIP。待托管验证。[273 按文件导出](docs/decisions/273-selected-save-export.md)

第 272 批改进 UDF 游戏光盘读取。目录和文件记录在主副本与备用副本上分别损坏时，可按逻辑地址取回仍完好的记录。待托管验证。[272 光盘启动与章节恢复](docs/decisions/272-udf-metadata-recovery.md)

第 271 批处理分片过场选轨后总时长翻倍或片头偏移重复计入的问题。恢复时保留所选画面、配音和原始媒体包。待托管验证。[271 过场时长与片尾](docs/decisions/271-fragmented-cutscene-duration.md)

第 270 批减少原版 KAG 逐字绘制时的脚本挂起。重复设置相同的图层可见性或启用状态时，跳过多余的鼠标命中检查。待托管验证。[270 消息层与输入](docs/decisions/270-kag-message-layer.md)

第 269 批支持在“从其他版本复制存档”里挑选个别文件，迁移章节时可以保留新版笔记和设置。补上脚本的 `Layer.dump()` 图层树日志。待托管验证。[269 存档迁移与图层日志](docs/decisions/269-cross-version-bookmarks-and-layer-dumps.md)

第 268 批补上从追加录制的 CloneCD 和 Nero 光盘读取过场影片，也能按轨道表定位单区段 Nero 盘中的影片。待托管验证。[268 光盘影片](docs/decisions/268-xa-movie-tracks.md)

第 267 批处理游戏反复重建选章菜单时的登记、单选分组和键盘焦点。未关联窗口的菜单调用 `popup()` 时返回零。待托管验证。[267 选章菜单](docs/decisions/267-rebuilding-chapter-menus.md)

第 266 批调整过场暂停和停止时的进度读取，处理换配音时移动画面、页面恢复与脚本暂停重叠的情况。待托管验证。[266 过场播放位置](docs/decisions/266-video-pause-clock.md)

第 265 批支持从本游戏的 JSON 备份挑选文件，按原路径恢复章节、设置或图鉴。暂停后在“存档与备份”里选择“从本游戏备份挑选文件”。操作和游戏库重开待托管验证。[265 备份恢复与过场停止](docs/decisions/265-backup-restore-and-cutscene-stop.md)

第 264 批补上 CloneCD 和 Nero 多区段 UDF 游戏盘的启动路径。新章节可以继续使用旧区段的 XP3。待托管验证。[264 多区段游戏盘](docs/decisions/264-multisession-udf-games.md)

第 263 批处理 Windows Media 和 QuickTime 标清过场偏色，以及暂停定位时迟到的相邻画面。待托管验证。[263 过场颜色与定位](docs/decisions/263-windows-quicktime-color-and-paused-seeks.md)

第 262 批调整跨剧本读档和 KAG 解析器释放。游戏可以用脚本属性提供返回位置，覆盖终结方法的章节在退出后也能释放解析器。待托管验证。[262 跨剧本读档与历史结果](docs/decisions/262-kag-return-frames-and-reader-lifetime.md)

第 261 批处理 Video CD 从章节回到片头时卡住、暂停换配音和旧画面迟到的问题。改动待托管验证。[261 片头和配音](docs/decisions/261-cutscene-rewind-and-language.md)

第 260 批处理大影片临时存储和选轨超时。多轨 MP4 复用打开时已读的索引，重建后的播放器可在静音播放期间再请求一次首帧。改动待托管验证。[260 大影片与选轨](docs/decisions/260-large-cutscene-storage-and-selection.md)

第 259 批调整过场暂停定位和准备播放结束时的画面，补充旧版标清 AVI 的颜色描述。改动待托管验证。[259 图层影片和 AVI 颜色](docs/decisions/259-paused-cutscenes-and-avi-color.md)

第 258 批把“开启声音”和“静音”分开，避免设备刚恢复就被同一次点击静音。过场换配音时，等当前画面回调结束后再切换播放器。改动待托管验证。[258 游戏声音与影片换轨](docs/decisions/258-sound-and-video-controls.md)

第 257 批调整长配乐起播和定位。游戏跳转到有固定循环点的乐句时，按实际播放顺序准备音频，包括回跳后立即需要的部分。改动待托管验证。[257 长配乐与定位](docs/decisions/257-linked-music-playback.md)

第 256 批减少 KAG 逐字阅读时脚本挂起的次数，复用浏览器单字度量。原版教程快进后的等待、两页剧情的画面和脚本位置待托管验证。[256 阅读与快进](docs/decisions/256-dialogue-and-fast-forward.md)

第 255 批调整切回游戏时的配乐和脚本激活。页面从冻结或浏览器缓存恢复时，先按游戏设置更新背景音量，再解除页面暂停。改动待托管验证。[255 配乐与焦点](docs/decisions/255-background-music-and-activation.md)

第 254 批增加多区段 CloneCD 和 Nero 镜像读取。可从追加目录加载旧区段中的主包，或从首段音乐之后的 CD Extra 数据轨启动游戏。改动待托管验证。[254 导入方法与验收](docs/decisions/254-multisession-game-discs.md)

第 253 批调整虚拟光盘和 Wave 配乐的循环预读，修订 TJS 极大十进制数的输入转换。改动待托管验证。[253 循环配乐、存档数值与历史结果](docs/decisions/253-loop-prefetch-and-decimal-boundaries.md)

第 252 批增加旧式 ZIP 游戏和存档的读取，支持 Shrink、四种 Reduce 和 Implode。另修订片头暂停时切换视频轨的处理。改动待托管验证。[252 旧式 ZIP、书签与换轨](docs/decisions/252-legacy-zip-games.md)

第 251 批扩展 MP4 过场影片选轨，可在切换配音和画面时保留内嵌文本字幕和章节。改动待托管验证。[251 多轨过场与章节](docs/decisions/251-mp4-timed-text.md)

第 250 批按 Windows 原版对照修正 TJS 右移赋值和越界计数，增加跨后端恢复已编译脚本和剧情书签的检查。改动待托管验证。[250 剧情标志与读档](docs/decisions/250-route-shifts-and-saves.md)

第 249 批加入同一首 Ogg 配乐中途切换采样率和声道的播放与定位。压缩 XP3 中的循环、剧情标签和重开读档待托管验证。[249 分段配乐与验证范围](docs/decisions/249-vorbis-chains.md)

第 248 批修订游戏库过场影片的首次打开和暂停定位。播放器可在核对整幅图像后保留片头，暂停时反复收不到目标画面则尝试静音补取。改动待托管验证。[248 影片回零与暂停定位](docs/decisions/248-library-cutscene-presentation.md)

第 247 批支持从 ZIP 合集里选择一个游戏 ZIP，记住版本并分别保存进度。自动识别最多进入一层内包。新行为待托管验证。[247 合集启动、光盘和读档](docs/decisions/247-zip-game-editions.md)

第 246 批调整 MIDI 静音、恢复和循环的采样时点，增加在不同输出采样率下保存和重开章节的检查。另修订字体、绘图和光盘验收，新增原版菜单释放对照。改动待托管验证。[246 配乐与章节读档](docs/decisions/246-midi-clocks-and-object-release.md)

第 245 批增加独立 2336 字节扇区的 Video CD 影片读取，可从游戏目录或 XP3 打开。播放、跳转和失败后重新打开待托管验证。[245 影片读取和光盘对照](docs/decisions/245-standalone-video-cd.md)

第 244 批处理换配音或打开图层影片时的首帧等待。播放器在静音预热持续前进却收不到画面时，可用同一片源重建一次解码器。改动待托管验证。[244 过场画面和配音恢复](docs/decisions/244-cutscene-decoder-recovery.md)

第 243 批为原始光盘和压缩包中的大影片增加备用存储。浏览器无法打开临时目录或写入句柄时，播放器会尝试用 IndexedDB 分块暂存，关闭影片后清理。改动待托管验证。[243 大影片播放与临时存储](docs/decisions/243-temporary-movie-storage.md)

第 242 批支持虚拟光盘中同一首曲目跨文件切换声道布局，修订 TJS 实数在双精度上限附近的转换。补上混合采样率 CD 用例缺少的导出。改动待托管验证。[242 配乐、实数与原版对照](docs/decisions/242-disc-speakers-and-decimal-limits.md)

第 241 批调整剧情标志的整数运算、条件编译和二进制存档，增加重开游戏后读回两条相邻路线的检查。改动待托管验证。[241 整数、选章和读档](docs/decisions/241-integer-flags-and-conditional-scripts.md)

第 240 批支持游戏指定的四倍、八倍字形采样，修订 Windows Media 片头的首帧恢复和视频定位构建错误。改动待托管验证。[240 片头与对白文字](docs/decisions/240-opening-clocks-and-glyph-sampling.md)

第 239 批读取游戏的两级 Wave 缓冲长度，调整剧情分支配乐开播、跳转和窗口失焦时的音量处理。改动待托管验证。[239 分支配乐与窗口焦点](docs/decisions/239-wave-buffers-and-focus.md)

第 238 批支持按游戏设置平滑缩放或保留像素边缘，修订片头暂停时切换配音的定位处理。改动待托管验证。[238 画面缩放与片头换配音](docs/decisions/238-scaled-chapters-and-opening-frames.md)

第 237 批接入游戏设置的定时器、滚轮、输入法和光盘音量选项。游戏关闭滚轮后，可在画布上滚动网页，点击仍能推进对白。改动待托管验证。[237 参数和原版对照](docs/decisions/237-window-input-timers-and-disc-volume.md)

第 236 批支持从 ZIP 和浏览器备份中挑选存档文件，调整窗口返回前台时的音频恢复。改动待托管验证。[236 恢复单个存档与补收结果](docs/decisions/236-selective-bookmarks-and-audio-return.md)

第 235 批接入 UDF 光盘追加目录与章节的读取，调整 VC-1 转换时保留的帧率。改动待托管验证。[235 实现和第 225 批部分结果](docs/decisions/235-recorded-chapters-and-vc1-timing.md)

第 234 批让普通图层在逐字绘制时只上传修改区域，调整虚拟光盘曲目首尾的衔接和 Video CD 的开场定位。改动待托管验证。[234 实现和第 224 批终态](docs/decisions/234-dialogue-textures-and-disc-loops.md)

第 233 批调整配乐跳转时的缓存和过场图层的取帧时机，针对跳转后短暂静音、暂停时显示上一帧的问题。改动待托管验证。[233 改动与第 224 批浏览器报告](docs/decisions/233-playing-seeks-and-movie-layers.md)

第 232 批支持读取所选游戏程序旁的 `msgmap.tjs` 和配置里的 `arcdelim`。导入时请保留原目录结构。播放器的项目路径仍用 `>`，脚本使用游戏配置的分隔符。改动待托管验证。[232 启动示例与第 224 批报告](docs/decisions/232-launcher-messages-and-archive-paths.md)

第 231 批支持从分卷 ZIP 恢复原版存档，以及从采样率不同的文件连续播放同一段光盘配乐。改动待托管验证。[231 使用方法与第 224 批报告](docs/decisions/231-split-saves-and-mixed-disc-audio.md)

第 230 批接入游戏的 `memusage=low` 启动配置，在连续对话中复用字形，并允许在浏览器无法报告剩余空间时尝试保存游戏库。新增低内存模式下选分支、保存、重开和读档的验收。改动待托管验证。[230 实现与第 223 批浏览器汇总](docs/decisions/230-low-memory-and-dialogue.md)

第 229 批修订暂停过场的换轨和定位、旧影片循环时的配音，以及连续声音标签的处理。大影片无法打开临时目录时会提示检查站点存储。改动等待托管验证。[229 实现与六份历史报告](docs/decisions/229-movie-loops-and-label-delivery.md)

第 228 批为光盘启动的游戏加入只读外置 XP3 补丁，修订暂停过场定位和准备播放后的画面。改动等待托管验证。[228 使用方法与 Firefox 报告](docs/decisions/228-boot-disc-patches-and-paused-video.md)

第 227 批修订剧情脚本对象释放和中断时机、过场切换配音、首帧恢复和旋转字幕。修订等待托管验证。[227 实现与原版对照](docs/decisions/227-returned-registers-and-cutscene-audio.md)

第 226 批修订分卷游戏重开、窗口滚动、旋转文字、分片影片跳转与配乐。新增行为等待托管验证。[226 实现与第 223 批报告](docs/decisions/226-packaged-chapters-and-media-seeks.md)

第 225 批修订光盘游戏重开、压缩镜像里的章节读取、KAG 书签、文字按钮、配乐定位和 VC-1 末帧时间。新增行为等待托管验证。[225 实现与上批结果](docs/decisions/225-disc-reopen-and-cutscene-timing.md)

第 224 批支持直接从 ZIP 更新包选择剧情补丁，修订宏生成选项与按钮隐藏后的鼠标事件，并接入 Microsoft ADPCM 光盘配乐。新增行为等待托管验证。[224 使用方法与验收](docs/decisions/224-packaged-updates-and-choice-controls.md)

第 223 批修订 KAG 宏生成的剧情选项、暂停配乐定位、暂停过场跳转与换配音时的画面恢复，以及旧 AVI、MPEG 和 WMV 影片的颜色。已取回工具类型检查、旧影片转换器构建与部分原版对照。原版 KAG 两项仍有差异。[223 实现与验收](docs/decisions/223-kag-macro-routes-and-cutscene-recovery.md)

第 222 批修订从 XP3 补丁包打开章节和单图层窗口的焦点查找，并接入 CUE 光盘里的 IMA ADPCM 配乐。新增行为等待托管验证。[222 实现与验收](docs/decisions/222-xp3-chapters-and-disc-music.md)

第 221 批保留导入游戏文件夹中的空目录。原版 KAG 可以在预设的书签目录首次保存，从游戏库重开时也能找到尚未使用的目录。新增行为等待托管验证。[221 实现与验收](docs/decisions/221-loose-game-folders-and-first-bookmarks.md)

第 220 批让游戏能从同一个混合模式光盘 BIN 读取章节和播放 CD 音轨，并依据原版输入修订双击剧情按钮的行为。新增行为等待托管验证。[220 实现与验收](docs/decisions/220-mixed-disc-music-and-double-clicks.md)

第 219 批接入 Zstandard 游戏包与书签备份，识别 `.zipx` 文件，并修订切回游戏后的键盘输入和剧情脚本跳转配乐的行为。新增行为等待托管验证。[219 实现与验收](docs/decisions/219-zstandard-releases-window-focus-and-music-seeks.md)

第 218 批让原版 KAG 能在 ZIP 随包提供的空目录里首次保存书签，并修订由剧情脚本控制的菜单状态，等待托管验证。[218 实现与验收](docs/decisions/218-empty-bookmark-folders-and-menu-state.md)

第 217 批修订光盘游戏的启动目录、从发行包选择光盘和游戏脚本切换配乐分支的时序，等待托管验证。[217 实现与验收](docs/decisions/217-disc-game-roots-and-conditional-music.md)

第 216 批修订 KAG 切章后的标签队列、返回上章时的宏参数、转场后的图层顺序，以及 MIDI 配乐的左右声像，等待托管验证。[216 实现与验收](docs/decisions/216-chapter-queue-layer-order-and-midi-pan.md)

第 215 批修订 Windows 存档 ZIP 的目录选择、鼠标重新进入游戏窗口的事件，并接入 MODE2/2336 光盘镜像的过场影片。这些改动等待托管验证。[215 实现与验收](docs/decisions/215-windows-saves-window-entry-and-disc-movies.md)

第 214 批让游戏能从挂载的 BIN/CUE 光盘按原盘符路径打开 Video CD 过场，等待托管验证。[214 实现与验收](docs/decisions/214-xa-game-disc-movies.md)

第 213 批接入 Video CD 的 DAT 过场，并修订软键盘在原版姓名框里向前或向后删除字符的行为，等待托管验证。[213 实现与 Firefox 游玩结果](docs/decisions/213-vcd-movies-and-name-editing.md)

第 212 批修订了旧过场的首帧恢复和两种 QuickTime 位图影片的颜色，并支持从含井号的游戏目录打开影片。WebKit 的 VC-1 跳转仍待解决。[212 实现与历史播放结果](docs/decisions/212-cutscene-opening-and-color.md)

第 211 批修订了从 KAG 标签设置剧情倒计时和异步触发器的行为。取回的历史 WebKit 报告还记录了旧影片的颜色与定位问题。[211 实现与 WebKit 结果](docs/decisions/211-kag-timer-options.md)

第 210 批修订普通文字按钮在字形空白处的点击，以及定时器和异步触发器交给游戏脚本的事件对象。本批等待托管验证。[210 实现与历史游玩报告](docs/decisions/210-text-hit-masks-and-event-actions.md)

第 209 批接入采用 LZMA 压缩的游戏 ZIP，修订跨标签页导入同名存档，以及 MIDI 声道音量和乐句渐弱。本批待托管验证。[209 实现与书签互通结果](docs/decisions/209-lzma-games-save-imports-and-midi.md)

第 208 批修订含当前目录标记的游戏 ZIP、剧情图层的点击范围、标点菜单快捷键和 MP3 光盘配乐跳转后的预读，并补强重开游戏后的书签验收。本批待托管验证。[208 实现与历史结果](docs/decisions/208-game-packages-layer-sizing-and-bookmarks.md)

第 207 批修订托管构建、对白字体、转场通知及书签和配乐验收。第 206 批构建失败，普通游戏作业跳过。最近成功构建的第 200 批普通游戏加载报告为 296 项通过、5 项失败。本批修订待托管验证。[207 实现与托管证据](docs/decisions/207-hosted-build-and-stock-gameplay.md)

第 206 批支持从自行命名的 XP3 启动及从合集中指定主包，并修订多轨分片 MP4 的配音选择。该批生产构建被类型错误阻断，新增玩家路线尚无该批结果。[206 实现与托管证据](docs/decisions/206-named-xp3-and-fragmented-movies.md)

第 205 批支持给 ZIP 或目录游戏加载单独发布的 XP3 剧情补丁，新增 Windows-1250 和 Windows-1254 本地化编码，并修订自定义转场时钟与条件配乐的起播行为。新增行为等待托管验证。[205 实现与托管证据](docs/decisions/205-external-kag-patches-and-playback.md)

第 204 批接入使用 BZIP2 压缩的游戏 ZIP 和桌面存档包，修订原版 KAG 在事件恢复后继续转场，以及 MIDI 和光盘配乐的循环播放。新增行为等待托管验证。[204 实现与托管证据](docs/decisions/204-bzip2-games-transition-events-and-music.md)

第 203 批支持从单区段 Nero NRG 镜像启动游戏、播放光盘音轨及换盘，修订原版 KAG 姓名输入，以及分片过场尚未公布完整可定位范围时的剧情跳转。新增行为等待托管验证。[203 实现与托管证据](docs/decisions/203-nero-discs-name-entry-and-cutscenes.md)

第 202 批处理游戏区分左右 Ctrl 的快捷键、Tab 切换输入焦点、立绘自动透明色，以及重复 BGM 标签的起播位置。新增行为等待托管验证。[202 实现与托管证据](docs/decisions/202-keyboard-portrait-and-bgm-cues.md)

第 201 批支持带 FLAC 音轨的游戏光盘，修正用本地化名字选择对白字体和从暂停位置切换过场配音的行为。新增行为等待托管验证。[201 实现与托管证据](docs/decisions/201-disc-flac-localized-fonts-and-cutscene-audio.md)

第 200 批处理屏幕边缘的章节菜单、迁移时保留桌面版存档，以及重复绘制透明特效时背景变暗的问题。新增行为等待托管验证。[200 实现与托管证据](docs/decisions/200-chapter-menus-imported-bookmarks-and-additive-drawing.md)

第 199 批处理从合集中选择游戏版本、关闭选项面板后的键盘焦点，以及 GS 配乐中多个声部一起演奏的情况。新增行为等待托管验证。[199 实现与托管证据](docs/decisions/199-game-editions-keyboard-focus-and-midi-parts.md)

第 198 批支持带 AIFF-C 配乐的启动盘，补齐 G.711 光盘音轨及旧影片配音，并处理继续游戏后旧存档选择迟到的问题。新增行为等待托管验证。[198 实现与托管证据](docs/decisions/198-disc-audio-cutscene-dialogue-and-save-import.md)

第 197 批让游戏按指定压缩级别保存书签，从多个 ZIP 中按目录选择本体，并修订脚本控制窗口的行为。新增行为等待托管验证。[197 实现与托管证据](docs/decisions/197-save-compression-and-game-startup.md)

第 196 批增加带 IMA4 或 PCM 配音的 QuickTime 过场支持，修订虚拟光盘配乐跳转和从 ZIP 内的目录恢复原版书签。新增行为等待托管验证。[196 实现与托管证据](docs/decisions/196-quicktime-cutscenes-disc-audio-and-save-imports.md)

第 195 批处理带说明文件的发行包启动、游戏库重开书签，以及切换影片配音或定位长配乐时的播放问题。新增行为等待托管验证。[195 实现与托管证据](docs/decisions/195-game-launch-bookmarks-and-track-switching.md)

第 194 批修订跨多级目录读取共用资源、用 Alt 打开原版游戏的存读档菜单、MIDI 延音和双语过场换轨。新增行为等待托管验证。[194 实现与托管证据](docs/decisions/194-game-storage-and-playback.md)

第 193 批加入使用虚拟分配表的 UDF 游戏盘读取，修订自定义入口选择、影片播放时的可点击区域，以及迁移存档时的格式按钮。新增行为等待托管验证。[193 实现与托管证据](docs/decisions/193-recordable-discs-movie-choices-and-save-migration.md)

第 192 批修订了 KAG 在章节回调中换页后的对白位置、书签保存的展开文本，以及系统字体旋转 90° 时的绘图。新增验收等待托管结果。[192 实现与托管证据](docs/decisions/192-chapter-callbacks-and-rotated-text.md)

第 191 批修订了等待启用的模态面板、流式 WAVE 跨页播放和旧版 Windows Media 过场末帧的时间处理。这些改动等待托管验证。[191 实现与托管证据](docs/decisions/191-modal-input-wave-and-cutscenes.md)

第 190 批修订了影响按钮命中的图层遮罩、透明图层的累积不透明度和触屏选择，并更新流式配乐的停止验收。[190 实现与托管证据](docs/decisions/190-layer-masks-touch-and-streamed-audio.md)

第 189 批修订了 Firefox 中 WMV1 过场提前一帧的时间换算，并补上 VC-1 和 DivX 3 的制片修订。[189 实现与托管证据](docs/decisions/189-cutscene-timing.md)

第 188 批修订了覆盖缩略图书签时的文件名处理、用键盘切换嵌套菜单，以及过场有多个可定位区间时的跳转。修订等待托管验收。[188 实现与托管证据](docs/decisions/188-bookmark-overwrites-and-playback.md)

第 187 批修订了阻断第 186 批构建的音频命令类型错误，并校准了不透明图层的淡出像素、菜单快捷键和暂停中的存档验收。[187 实现与托管证据](docs/decisions/187-hosted-build-and-gameplay.md)

第 186 批接入保留光盘扰码的 CloneCD 数据轨和 CUE 中的 MP3 配乐。该批的托管构建在类型检查时失败，浏览器播放验收跳过。[186 实现与托管证据](docs/decisions/186-disc-sectors-and-game-controls.md)

第 185 批处理大型远程游戏按日期固定版本的加载，以及游戏脚本控制的空间音效。新行为等待托管验收。[185 实现与托管证据](docs/decisions/185-dated-game-downloads-and-playback.md)

第 184 批支持按代码页读取游戏光盘上的日文章节名和卷标，修订不透明图层淡出最后一帧的脚本异常，以及 MIDI 同音叠加后无法松音的问题。新行为等待托管验收。[184 实现与托管证据](docs/decisions/184-oem-disc-names-fades-and-midi-notes.md)

第 183 批支持从 CloneCD 游戏盘启动和播放光盘配乐，并修订影片播放中换轨的停止时刻和游戏图层的双击位置。新行为等待托管验收。[183 实现与托管证据](docs/decisions/183-clonecd-disc-playback-and-input.md)

第 182 批让原版 KAG 从设备打开书签、继续游玩并另存进度，同时修订模态阅读层的初始焦点和多声道 Vorbis 配乐的扬声器位置。新行为等待托管验收。[182 实现与托管证据](docs/decisions/182-device-bookmarks-modal-focus-and-vorbis.md)

第 181 批处理韩文和西里尔字母发行包、CUE 文件编码、姓名输入框的焦点返回值，以及普通流式 Wave 起播。第 172 批 Chromium 游戏库已取得 110/110 通过，新改动等待托管验收。[181 实现与托管证据](docs/decisions/181-localized-discs-focus-and-wave-startup.md)

第 180 批处理压缩包与原始光盘里的大过场、触控板横向滚动误跳对白，以及长音轨定位后一小段静音的问题。新行为等待托管验证。[180 实现与托管证据](docs/decisions/180-large-cutscenes-and-story-input.md)

第 179 批接入 WMV 9、VC-1、WMA Professional，以及 QuickTime Animation 和 MPEG-4 Part 2 过场。原版 KAG 可以双击命名书签读档，GS 乐谱可以为其他 MIDI 通道指定鼓声。新增行为等待托管验证。[179 实现与托管证据](docs/decisions/179-windows-cutscenes-and-named-bookmarks.md)

第 178 批扩展游戏光盘读取，让玩家能使用 UDF 2.50 盘和桥接盘中的日文章节名。本批还处理从旧版浏览器备份恢复进度、配乐的条件循环和影片暂停时钟。新增行为等待托管验证。[178 实现与托管证据](docs/decisions/178-metadata-discs-and-game-restoration.md)

第 177 批为双语 MPEG 过场接入 AC-3 与 DVD LPCM 声音，支持从文件或分段 XP3 播放大型未压缩 AVI，并支持把原版存档目录或 ZIP 拖入已暂停的游戏。新增行为等待托管验证。[177 实现与托管证据](docs/decisions/177-bilingual-cutscenes-and-native-saves.md)

第 176 批接入可擦写 UDF 游戏盘和分段存放的大过场，新增从文件夹拖入游戏及游戏脚本释放 Wave 播放缓冲的支持。新增行为等待托管验证。[176 实现与托管证据](docs/decisions/176-rewritable-discs-and-game-imports.md)

第 175 批为两种旧 AVI 过场接入解码，修订触屏跨控件拖动的点击坐标，并让游戏库在连接失败后可重试导入。新增行为等待托管验证。[175 实现与托管证据](docs/decisions/175-avi-touch-and-library.md)

第 174 批为带预加重标记的 CD 配乐加入播放支持，并修订旧过场转换时的声音起点。新增行为等待托管验证。[174 实现与托管证据](docs/decisions/174-story-history-and-disc-audio.md)

第 173 批让触屏玩家能直接点选鼠标驱动的章节菜单，并修订了首个可播放画面晚于零秒时的影片定位。原版游戏和影片用例等待托管验证。[173 实现与托管证据](docs/decisions/173-touch-choices-and-movie-start.md)

第 172 批支持游戏配置的全屏铺满、完整显示和原尺寸显示，修订 WAVE 循环接缝，并支持与游戏一起导入外置设置文件。第 170 批的生产构建和 UDF 独立制盘均已通过。[172 实现与托管证据](docs/decisions/172-fullscreen-options-story-input-and-wave-loops.md)

第 171 批为原版游戏增加注册表设置读取、KAG 菜单键盘操作，以及 MIDI 乐谱主音量。游戏库可记住玩家选定的游戏设置文件，新增行为等待托管验收。[171 实现与托管证据](docs/decisions/171-game-registry-menu-keys-and-midi-volume.md)

第 170 批为使用 UDF 物理分区的游戏 DVD 接入启动、查盘和文件读取，并修复离线发布清单遗漏补丁文件 MIME 类型的问题。新验收覆盖从 DVD 打开原版 KAG、进入章节、存档及刷新后的读档。[170 实现与托管证据](docs/decisions/170-udf-game-dvds-and-offline-release.md)

第 169 批支持在游戏运行中弹出或更换 ISO、CUE 光盘，包括游戏要求插入下一张盘时从设备选取文件。另修正了原版 Introduction 第二条路线在显示描边对白时会中断的问题。新增行为等待托管验收。[169 实现与托管证据](docs/decisions/169-live-disc-changes-and-kag-outlines.md)

第 168 批支持游戏 ZIP 与单独发行的剧情光盘一起导入。游戏可从配套光盘加载章节和播放 CD 音轨，本批也修订了 KAG 控制标签读取宏属性的顺序，以及普通 WAVE 播放完毕时回调可见的位置。新增行为等待托管结果。[168 实现与托管证据](docs/decisions/168-companion-game-discs-and-story-callbacks.md)

第 167 批让自动识别可以直接启动 ZIP 内的游戏光盘，并保存到游戏库。日文明朝字体的选择和多声道 WAVE 对白的左右声像也在本批修订。新增行为待托管验证。[167 实现与托管证据](docs/decisions/167-packaged-game-discs-fonts-and-speakers.md)

第 166 批支持从单个 ISO 或 CUE 光盘组直接启动原版游戏，并将存档写入独立目录。同批修订影片提示帧的触发时机，以及此前阻断网页构建的两处错误。[166 实现与托管证据](docs/decisions/166-bootable-game-discs-and-movie-cues.md)

第 165 批加入数据光盘文件读取。游戏可以按卷标找到导入的 ISO 或 CUE，从盘中加载剧情和立绘。此批也处理分段 MP4 切换音轨时的时长判断。结果等待托管验证。[165 实现与托管证据](docs/decisions/165-disc-files-and-fragmented-movies.md)

第 164 批让多盘游戏按卷标找到配乐光盘，切轨时继续当前淡出，并处理预渲染字幕选错字体、WebKit 在过场首帧前停住的问题。新增行为等待托管验收。[164 实现与托管证据](docs/decisions/164-disc-volumes-fades-and-game-rendering.md)

第 163 批接入 MPEG-2 和 Xvid AVI 过场，修正长 Ogg 配乐跳转后的一段静音，并使原版存档读回能独立完成验收。本批结果待托管验证。[163 实现与托管证据](docs/decisions/163-movie-playback-music-and-save-verification.md)

第 162 批修正了剧情宏选章时的属性读取与裸 MPEG-1 过场的帧时序，并按第 160 批的游戏库失败记录修订了启动和读档验收。[162 实现与托管证据](docs/decisions/162-game-routes-and-movie-timing.md)

第 161 批让玩家为多盘游戏指定 CUE 盘符，支持从 AIFF 配乐选轨，并修正旧 WAVE 读取与 KAG 转发参数后的赋值。新增行为等待托管验收。[161 实现与验证](docs/decisions/161-disc-music-wave-and-kag-setters.md)

第 160 批支持从带说明文件的 ZIP 发行包启动、从桌面备份 ZIP 选取存档目录，修正剧情宏读取动态属性和配乐重置分支标志的行为。新增行为等待托管验收。[160 实现与验证](docs/decisions/160-save-folders-kag-parameters-and-wave-flags.md)

第 159 批接入 Deflate64 压缩的游戏及存档 ZIP，改进长 Ogg 配乐定位，并按原版的 65 级字形覆盖度绘制预渲染字幕。新增行为等待托管验证。[159 实现与验证](docs/decisions/159-deflate64-games-vorbis-seek-and-text.md)

第 158 批接入 ZIP 格式自解压游戏和 WMV 7／8 过场，并按原版行为修正游戏脚本丢弃文字尺寸返回值时的对白排版。新增行为等待托管验证。[158 实现与验证](docs/decisions/158-executable-zip-windows-media-and-font-calls.md)

第 157 批让玩家在更新后的游戏中复制同一浏览器里的旧版存档，同时修正影片帧标记回调和空对白行的高度。新增行为等待托管验证。[157 实现与验证](docs/decisions/157-game-version-saves-and-playback.md)

第 156 批支持导入分卷 ZIP 和 XP3，修正游戏未指定字体时的对白字号，并支持 MIDI 配乐切换单音与复音。新增行为等待托管验证。[156 实现与验证](docs/decisions/156-split-game-archives-default-font-and-midi.md)

第 155 批让游戏能选用字体合集中的不同家族和字重，并修复嵌套剧情读档和 MIDI 配乐复位后的声像。新增行为等待托管验证。[155 实现与验证](docs/decisions/155-font-collections-conditional-saves-and-midi.md)

第 154 批补上远程游戏保存到库时的断点续传，并修复动态剧情选项、后台音乐音量与原版的差异。新增功能等待 GitHub-hosted 验证。[154 实现与验证](docs/decisions/154-remote-downloads-script-cursor-and-background-audio.md)

第 153 批修复依赖标签属性生成选项的剧情，补上游戏控制过场画面颜色和 WAVE 单声道输出的路径，并修正会意外删除菜单位图的赋值行为。新增功能等待托管验证。[153 游戏兼容与验证](docs/decisions/153-live-tag-attributes-and-media-controls.md)

第 152 批接入部分旧 MPEG／AVI 过场影片的浏览器内转换，并修正 ZIP 发行包按自定义入口启动及从游戏库重开的路径。这些新增行为尚待 GitHub-hosted 验证；已取回的 143–145 批原版对照不代表本批应用已通过。[152 功能、限制与验收](docs/decisions/152-legacy-movies-and-zip-entry.md)

[完整回归 35001345784](https://github.com/fenghengzhi/krkr2-web/actions/runs/35001345784)在精确提交 `34367abda6a4519d54fa1ff8daae3b7776b20cb8` 通过 **1,756 项 Node、1,146 项浏览器和 6 组直接运行时**，14 个作业全部成功，零失败、取消、跳过或重试。浏览器包含 1,023 项常规、57 项游戏库、59 项 PWA 和 7 项可信生命周期。 [兼容检查 34997605307](https://github.com/fenghengzhi/krkr2-web/actions/runs/34997605307)在 `6678d6e` 使用构建 `34997020864` 通过 **78 项原 KAG／旧 ABI 检查**。从该提交到 `34367ab` 只修改测试与文档，应用及内核源码相同；这是同源码的另一构建证据，不冒充最终回归的同次构建。

## 运行

```sh
npm ci
npm run build:wasm
npm run dev
```

打开终端显示的本地地址，点击“运行示例”。画面由 `examples/minimal/` 中的 TJS 脚本与 PNG 驱动。也可以选择该目录，或导入自己的 `startup.tjs` 及其资源。页面支持暂停、停止、重新开始、TJS 表达式求值及存档文件备份。含声音的脚本可使用 WAV、Vorbis、MP3 或 MIDI 资源；浏览器阻止自动播放时，点击“开启声音”。

HTTPS 或 localhost 静态托管即可运行，无需 SharedArrayBuffer 或跨源隔离响应头。默认检测 JSPI，缺少支持时选择 Asyncify。两套产物共用同一份 TJS 源码。渲染要求能把画布交给 Worker。优先使用 OffscreenCanvas WebGL2，初次无法使用时尝试 Canvas 2D 软件绘制。

如果 JSPI 在启动游戏时中断，请在同一标签页重新打开游戏。保留了中断记录时，“自动选择”会为相同版本和入口使用一次 Asyncify。游戏库设置和已保存的进度不变。也可以在“执行后端”或游戏库的“启动设置”中手动选用 Asyncify。

游戏可通过 `Layer.font.getList` 枚举字体，通过 `doUserSelect` 打开带预览的选择窗口。默认提供游戏字体和通用家族；支持的浏览器还可在用户点击后读取本机字体。文件字体使用独立 FreeType WASM，枚举与交互使用 TypeScript/Web API。范围见 [字体选择](docs/decisions/025-font-selection.md)。

`@` 字体家族支持纵排朝向与 OpenType 纵排替代字形，原 KAG 的 ruby、纵中横、禁则换列和复制恢复已有固定字体场景验证。文件字体的选择逻辑使用 TypeScript，轮廓栅格化使用独立字体 ABI 2；系统字体仍受浏览器能力限制。详见 [纵排文字](docs/decisions/026-vertical-text.md)。

Debug 已支持历史与重要消息、同步日志回调、UTF-16LE 文件输出和异常记录；文件可随存档备份导出并在刷新后读取。日志故障与游戏写入分开处理，原 KAG 的异常日志和场景恢复已有专项验证。详见 [Debug 日志](docs/decisions/027-debug-logging.md)。

`Debug.console.visible` 和 `Debug.controller.visible` 已接入页面的运行记录与调试控制区。隐藏后可从画面下方重新打开，暂停或脚本长循环时也能操作。原 KAG 的调试菜单与快捷键使用同一套状态，详见 [调试面板](docs/decisions/028-debug-panels.md)。

调试对象现使用原生类语义；VM 编译警告和异常诊断也会进入 Debug。`Scripts.dump()` 可生成随备份导出的 UTF-16LE 转储文件。当前源码 TJS ABI 为 5，直接使用运行时 API 时须等待异步 `compile()`；范围见 [VM 控制台与转储](docs/decisions/029-vm-console.md)。

启动前勾选“脚本调试”，`Scripts.getTraceString()` 可返回当前调用的文件、行号和函数名称；参数可限制深度。默认关闭，修改开关在下一次启动/重新开始时生效。原生调用栈已支持 Asyncify/JSPI 挂起，详见 [脚本调用栈](docs/decisions/031-script-stack-traces.md)。

`Scripts` 已接入原生类，新增 `compileStorage`、`getClassNames`、`setCallMissing` 和 `textEncoding`。本轮通过 GitHub Actions 的完整回归与跨版本离线升级检查；完整非插件兼容仍在实现。详情见 [原生 Scripts](docs/decisions/032-native-scripts.md)。

长脚本编译现支持源码准备、解析和导出期间的暂停、继续与取消，Asyncify/JSPI 共用会话控制。启动尚未结束时停止游戏，也会统一清理 Worker、输入和媒体。检查点与响应时间限制见 [长脚本编译](docs/decisions/033-cooperative-compilation.md)。

`Scripts` 和启动入口支持 KBAD 二进制值，字节码与二进制数据可从指定文件偏移读取。加载前检查结构、引用、指令边界与输入预算，大集合读取也可暂停或取消。格式语义和限制见 [二进制脚本资源](docs/decisions/034-binary-scripts.md)。

字节码加载采用分阶段所有权和失败回滚，支持常量池、上下文构造及链接期间的暂停/取消，并限制重复名字等原生结构的展开预算。实现及故障注入验证范围见 [字节码生命周期](docs/decisions/036-bytecode-lifetime.md)。

执行阶段增加函数/try/超类与宿主嵌套调用的深度限制，以及寄存器和参数的临时内存预算。超限返回可捕获的脚本错误；退出帧清空寄存器，停止请求穿过脚本 catch 完成清理。参数复制支持暂停/取消，构造失败回收由独立故障注入验证。范围见 [执行资源预算](docs/decisions/037-execution-budgets.md)。

对象终结器抛错时仍完成引用释放，并保留原有执行或构造异常。深层 Array/Dictionary 链通过有界释放队列清理；显式失效重试、对象保留自身、断环、暂停/取消和清理分配失败已有专项验证。TJS2 使用引用计数，任意循环引用仍需由脚本显式断开。范围见 [对象终结](docs/decisions/038-object-finalization.md)。

宿主句柄支持异常和重入清理。Timer/AsyncTrigger 与声音对象使用原生弱观察，排队事件独立持有实例直到投递结束；基础 finalize 不提前关闭资源，子类无需调用 super 即可回收。声音关闭会等待异步操作，flags/labels 随声音失效，外部 filters 数组继续有效。该阶段通过 710 项 Node、651 项浏览器、6 项直接运行时和 78 项兼容性检查；Window、VideoOverlay、MenuItem 和 Layer 的后续生命周期进展见[实现进度](docs/non-plugin-progress.md)。详见 [声音生命周期](docs/decisions/040-sound-object-lifetime.md)。

Layer 与 Font 已分开管理原生生命周期：图层树使用弱关系，children 缓存、焦点／捕获／模态和转场各自保留所需引用；终结器错误可重试，失效会按顺序完成转场与资源清理。实现和限制见[图层生命周期](docs/decisions/044-layer-object-lifetime.md)。完整非插件功能仍未完成。

`Layer.update()` 与矩形重绘会触发默认或自定义 onPaint；同次绘制前的请求合并，回调继续请求时安排后续帧。各图层保留独立截止时间，异步调用、暂停和事件禁用不会丢失请求。真实像素、自主连续重绘及原 KAG 已由云端验证，详见[重绘链路](docs/decisions/045-layer-redraw.md)。

`Layer.neutralColor` 已支持每实例的可写 32 位 ARGB，供图像扩容、重新分配和仿射清除使用。无主图的 opaque 图层按该颜色显示并参与祖先快照；`piledCopy` 会在 onPaint 前拒绝缺少主图的来源或目标。详见[中性颜色](docs/decisions/046-layer-neutral-color.md)。

`Window.mainWindow` 已返回实际主窗口实例或 null；`piledCopy` 的空目标区域会在 onPaint 前返回，并保留待绘制状态。图像保存取消新增浏览器按钮调用顺序和编码器内部检查点验证，三项已随 050 完整回归通过，见 [Window 查询](docs/decisions/047-window-main-instance.md)、[空矩形复制](docs/decisions/049-piled-copy-empty-region.md)及[保存取消](docs/decisions/050-image-save-cancellation.md)。同一会话现支持多个页面内 Window，各自拥有画布、图层输入、菜单和视频平面；共享一个 Worker 与 TJS VM。单窗嵌入布局、浮动窗口、主窗退出和画布恢复见[多窗口实现](docs/decisions/051-multiwindow.md)。图层裁剪、copyRect 空写入和 assignImages 目标字体保留已随 055 组合验证，参见[裁剪](docs/decisions/053-layer-clip.md)、[复制](docs/decisions/054-layer-copy-rect.md)和[图像赋值](docs/decisions/055-layer-assign-images.md)。

`Window.showModal()` 已接入协作式事件循环：保留调用者栈，继续处理子窗口输入、计时器和关闭查询，退出时恢复合格的原窗口。输入接收确认与完成分开，原生释放和窗口更新使用各自的检查点；暂停、隐藏页面及 Stop 的边界已由 Actions 验证。实现和旧 VCL 推断限制见[决策 052](docs/decisions/052-modal-scopes.md)。`MenuItem.popup` 现已接通嵌套菜单、Timer 与子 Window 模态，选择结果和返回后的通知分别处理。原版 SDK 校准了 N／R 标志与隐藏关闭查询，见同一决策中的后续记录。

`Layer.drawText`／Font 已校准参数数量、无主图检查、空操作及 holdAlpha 路由，见 [056](docs/decisions/056-layer-text-semantics.md)。crossfade／universal 的 opaque 路径已采用原版定点核并保留原始 mask，见 [057](docs/decisions/057-opaque-transition-kernels.md)；Alpha／AddAlpha 核和全部时钟顺序仍有待校准。

菜单更新保留仍存在的项目节点，避免更新打断展开或点击。视频打开等待真实首帧，周期和区间事件使用媒体时钟补充呈现回调；错误历史和精度边界见 [视频首帧与时钟](docs/decisions/035-video-readiness.md)。

页面支持“远程文件链接”。播放器可从支持 Range 和强 ETag 的服务器按需读取 XP3 或 ZIP，也可在预算内完整下载小文件。对于超过 64 MiB、只有修改日期的游戏包，第 185 批加入了按日期固定版本的读取方式。[HTTP 来源](docs/decisions/016-http-sources.md) · [按日期读取与跨域配置](docs/decisions/185-dated-game-downloads-and-playback.md)

重复游玩同一远程游戏时，可在载入前勾选“缓存远程游戏分块”。浏览器最多明文保留 128 MiB 的游戏内容。下次打开页面需重新勾选，服务器需支持 Range 并公开强 ETag。点击“清空远程缓存”会删除这个站点的全部远程分块，保留游戏库和存档。要离线重开游戏，请在游戏库点击“保存当前游戏”并等待完整导入。

远程游戏分成主包、补丁和散装文件时，在“远程来源”选择“游戏目录清单（JSON）”，输入发布者提供的清单链接。下面这份 UTF-8 清单列出三个文件。

```json
{
  "version": 1,
  "files": ["data.xp3", { "path": "patch.xp3", "url": "packages/update.bin" }, "声音/主题曲.ogg"]
}
```

这里游戏看到的补丁文件名是 `patch.xp3`，服务器实际提供 `packages/update.bin`。相对链接从清单最终所在的目录解析。点击“保存当前游戏”后，游戏库会复制列出的文件，之后可从库中离线启动。[远程目录格式与验收](docs/decisions/148-remote-games-layer-options-and-midi-reset.md)

将远程游戏保存到游戏库时，如果中途断线，可重新打开页面并点游戏库里的“继续下载”。播放器会重新打开支持范围读取的来源，确认文件版本，校验磁盘上已保存的块，再下载剩余部分。含本地文件的游戏需重新选择同组文件后再保存。[下载恢复与版本校验](docs/decisions/154-remote-downloads-script-cursor-and-background-audio.md) · [大型游戏包的日期校验](docs/decisions/185-dated-game-downloads-and-playback.md)

本地游戏附带同名的程序和配置文件时，例如 `Story.exe` 和 `Story.cf`，请一起导入。如果“文件集合”启动后缺少章节选项，可在“游戏启动配置”选择 `Story.cf`，点“按所选配置重新启动”。项目存档与原文件集合分开保存。自动识别的本地 ZIP 内有多个程序时，也可以在这里选定游戏程序。播放器只读取 EXE 中的游戏数据和配置，不执行 Windows 程序。

打开含 XP3、补丁和散装资源的 ZIP 发行包时，先在“游戏位置”选择“自动识别游戏目录、ZIP 或光盘”，再选择单个 ZIP 或填写远程链接。游戏库会记住包内的游戏目录。[ZIP 发行包的使用范围与验收](docs/decisions/134-zip-distributions-midi-and-game-playback.md)

本地导入 ZIP 合集时，如果找到多个游戏，点击播放器列出的路径即可启动。要选其他版本，在“游戏程序名或发行包”中填写完整路径，例如 `Box.zip>Games.zip>Versions/Full.zip`，再点“重新开始”。最多支持四层 ZIP，分卷填写拼接后的文件名。也可在版本路径后加 `>Game/Novel.xp3` 或 `>Game/Play.exe`，分别指定主包或启动程序。播放器只读取归档与配置，不执行 EXE。游戏库按各版本路径重开并区分存档。

外置补丁与游戏一起导入，每行填写一个路径，例如 `Box.zip>Updates.zip>ZH.zip>patch2.xp3`。若填写 `Box.zip>Updates.zip>ZH.zip`，则选择该包中的原版命名补丁。其他 ZIP 中的补丁需单独指定。本体和补丁在同一个外包内时，请同时填写本体路径。[多层发行包示例](docs/decisions/296-multilevel-zip-releases.md)

如果游戏主包叫 `Novel.xp3`，可在自动识别模式直接打开。合集里有多个主包时，在“游戏程序名或发行包”填写要玩的路径，例如 `Game.zip>Release/Novel.xp3`。补丁和存档会跟随选定的游戏目录。[按 XP3 项目启动](docs/decisions/206-named-xp3-and-fragmented-movies.md)

如果发行包分成 `release.zip.001`、`release.zip.002` 等文件，选中全部编号卷即可。如果文件名是 `release.z01`、`release.z02` 等，还要一起选择最后的 `release.zip`。远程来源可在同一份游戏清单中列出各卷。游戏目录内的 `data.xp3.001` 等编号主包或补丁也按同样方式读取。[分卷游戏与存档](docs/decisions/156-split-game-archives-default-font-and-midi.md)

游戏使用 `boot.tjs` 等自定义入口时，在导入前填写“入口脚本”。ZIP 自动识别会使用该入口定位游戏，避免选中发行包附带工具的 `startup.tjs`。也可以显式填写 `release.zip>目录/boot.tjs`，继续按原归档地址读取。已经存入游戏库的目录和入口优先于下次导入时的界面设置。[自定义 ZIP 入口](docs/decisions/152-legacy-movies-and-zip-entry.md)

选择本地文件夹或远程游戏清单时，即使游戏装在 `合集/Novel/` 这样的子目录，也可以将“程序所在目录”留空。若同一批文件包含两款并列的游戏，填写其中一款的程序目录，或输入能唯一识别它的程序名。自动识别与手动选择同一目录可继续使用原来的存档。[发行目录与存档](docs/decisions/149-wrapped-directories-paint-and-midi.md)

旧日文 ZIP 若显示乱码或找不到章节，在导入前将“未标记的 ZIP 文件名编码”选为“日文（Shift_JIS）”。中文发行包也可选择 GBK 或 Big5。游戏库会记住这次选择。另行导入原版存档 ZIP 时，如果来源不同，可在“存档 ZIP 文件名编码”单独选择。[旧 ZIP 文件名与存档](docs/decisions/145-zip-file-names-video-prepare-and-text.md)

如果文件名正确，但启动脚本报文字转换错误或游戏对白显示乱码，在载入前选择“无 BOM 的脚本与剧情编码”。旧汉化版常用 GBK 或 Big5，中欧、西欧及土耳其版本可分别选择 Windows-1250、Windows-1252 或 Windows-1254。默认自动模式先尝试 UTF-8，再尝试 Shift_JIS。加入游戏库时会保存本次选择。

剧情补丁可以与本体一起导入。在自动识别或指定目录模式下，先在“外置 XP3 补丁”填入路径，每行一个，再选择游戏和补丁文件。单独的补丁可填 `patch2.xp3`。若补丁在更新包内，填 `Update.zip` 可选中包内所有按原版命名的补丁。若有多种翻译，用 `Update.zip>中文/patch2.xp3` 指定要用的文件。[更新包与分卷](docs/decisions/224-packaged-updates-and-choice-controls.md)

直接从光盘启动时，补丁只对启动盘的程序目录生效，原镜像保持只读。换盘后不会带上这套补丁。要回到补丁版，请选择“恢复启动时的光盘”。[启动盘与补丁](docs/decisions/228-boot-disc-patches-and-paused-video.md)

如果只有单数据轨的 `Story.bin`、`Story.img` 或单独的 `Story.udf` 镜像，直接导入即可。ZIP 中的镜像请选择自动识别，也可在“游戏程序名或发行包”填写 `Disc.zip>Media/Story.IMG`。多张 BIN、IMG 一起导入时，请指定启动镜像或填写光盘映射，例如 `G=Story.bin`。已安装的游戏另附章节盘时，也可以在“运行中换盘”选择它。多轨或分次录制的光盘请保留原轨道表和全部配套文件。[单数据轨的适用范围](docs/decisions/396-single-track-game-discs.md)

CUE 光盘如果把配乐和影片分开保存，请连同 CUE 一起导入所有引用的文件，保留目录结构。即使只想看后面的影片，播放器也可能需要前面的音乐文件来确定影片位置。[拆分光盘的读取条件](docs/decisions/301-cue-music-and-xa-movies.md)

游戏库会记住这套补丁，不同补丁选择使用各自的存档。要沿用旧版进度，可在暂停时选择“从其他版本复制存档”。[外置补丁与游戏库](docs/decisions/205-external-kag-patches-and-playback.md)

导入游戏时，把游戏 EXE、随附的 `.cf` 和原有存档目录一起选入。播放器会读取 EXE 内嵌的默认设置，再应用外部配置。资源合并在游戏 EXE 里时，即使旁边还有安装器，自动模式也能按内嵌 XP3 找到游戏。若有多个内嵌游戏，或需要为散装游戏指定哪个 EXE 的配置生效，在“游戏程序名”填入平时启动的文件名。存档目录里的同名 `.cfu` 在下次启动时生效。[原版启动配置](docs/decisions/138-game-startup-configuration.md) · [内嵌设置与旧脚本模式](docs/decisions/139-embedded-game-options-and-script-modes.md) · [多程序发行包](docs/decisions/144-combined-games-macro-values-and-audio-cues.md)

从桌面版继续游玩时，载入对应游戏，暂停后在“存档与备份”选择“原版游戏存档”，导入存档文件、目录或 ZIP，再用游戏自己的读档菜单恢复。要带回桌面版，可导出 `savedata.zip` 并解压到该游戏的存档目录。[原版存档迁移](docs/decisions/136-native-saves-scenario-loading-and-video-cues.md)

桌面备份分卷时，用“导入存档”一次选齐 `savedata.zip.001` 起的所有编号卷，或一起拖入存档区。对于 `.z01`、`.zx01` 起的分卷，还要选入同名的最后一卷 `.zip` 或 `.zipx`。核对卷数，在包内选中存档目录后点击“导入此目录”。整份游戏备份通常只需选其中的 `savedata/`。游戏自行写入的 ZIP 文件可随整个存档目录原样导入。

只恢复部分进度时，请在暂停后使用“从 ZIP 中选择存档目录”或“从浏览器备份选择存档目录”。分卷包按上文选齐各卷。选好来源目录后点击“挑选存档文件”，勾选剧情槽和所需的配套文件，核对数量后点击“导入所选文件”。筛选和翻页保留勾选，切换目录会清空选择。直接用“导入存档”打开只有顶层文件的单个 ZIP 会导入全部文件。

载入后可点击“保存当前游戏”，将资源保存在浏览器游戏库中。刷新或重开浏览器后，可直接从库中启动并继续使用原存档；也可修改启动设置、移除资源或取消正在进行的导入。远程来源会完整保存，之后读取游戏资源不再依赖原服务器。设计与存储限制见 [OPFS 游戏库](docs/decisions/017-game-library.md)。

生产预览或静态部署中，点击“准备离线启动”，完成后重新载入应用。应用组件与已保存的游戏库都就绪后，可在断网时重新打开并继续游戏。有新版本时会提示重新载入，当前会话先停止并提交存档；其他标签页继续运行。开发服务器不启用离线缓存。更新、子路径部署与浏览器验证边界见 [离线应用](docs/decisions/018-offline-app.md)。

显示上下文丢失时会暂时暂停游戏，恢复后重建 GPU 资源并继续；用户主动暂停的状态保留。重建失败可点击“重试显示”，也可导出存档或停止。实现和测试边界见 [图形恢复](docs/decisions/019-graphics-recovery.md)。

默认开启“切到后台时暂停”：隐藏页面时冻结脚本、计时器和媒体，返回后继续原会话。可关闭该选项以允许后台运行；浏览器冻结页面、用户主动暂停或 GPU 尚未恢复时仍保持暂停。输入清理、存档提交与实际浏览器验证见 [页面生命周期](docs/decisions/020-page-lifecycle.md)。

脚本可使用 `System.eventDisabled`、连续回调和异常处理函数；事件禁用时保留 VM，媒体时钟继续推进。队列顺序、回调身份、菜单门控和限制见 [System 事件](docs/decisions/021-system-events.md)。

`Layer.font` 已支持预渲染字形映射、字体文件、`getGlyphDrawRect` 和 `Rect` 值对象。游戏自带字体由独立 FreeType WASM 测量和栅格化，系统字体使用 Canvas。排版、映射和阴影由 TypeScript 处理，最终画面可由 WebGL2 或软件绘制输出。设计与兼容边界见 [字体几何与后端](docs/decisions/024-font-geometry.md)。

## 构建依赖

- Node.js `^20.19.0 || >=22.12.0`。
- Emscripten **6.0.9**：先激活 emsdk，或设置 `EMSDK`。
- CMake 3.25+、Ninja、Bison 3.8.2+、Python 3.10+。
- 可通过 `BISON_EXECUTABLE` 和 `EMSDK_PYTHON` 指定工具路径；`KRKR_BUILD_JOBS` 控制编译并发，默认 4。

构建脚本在本机还会尝试探测 `../toolchains/krkr2/` 下的工具链。其他机器应显式配置上述环境变量。TJS2、fmt、Oniguruma 与必要的 Boost 头文件已随项目固定保存；构建不依赖相邻的 kirikiroid2-web 仓库，也不要求安装 vcpkg。

完整构建将 TJS、FreeType、PNG/zlib、JPEG、旧影片转换器及 ZIP 解码器的资源和哈希清单写入 `.generated/`。BZIP2 解码器位于 `zip-bzip2/`，LZMA、XZ 和 PPMd 共用 `zip-lzma/`，Zstandard 位于 `zip-zstd/`。首次构建从固定来源获取依赖，许可证随应用发布。托管工作流让专项验收和播放器使用同一组编译产物。[构建与验证](docs/testing.md)

```sh
npm run build:wasm -- asyncify  # 仅构建一种变体
npm run build:wasm -- jspi
npm run build:fonts            # 仅重建独立字体内核
npm run build                 # 检查类型并生成 dist/
npm run preview               # 预览生产构建
```

## 项目结构

```text
src/app/          页面、导入与运行记录
src/player/       播放器门面、会话装配与 RPC client
src/protocol/     跨线程协议
src/pwa/          应用缓存、版本更新与 Service Worker
src/engine/       脚本契约、KAGParser、调度、TVP、图层/菜单与资源语义
src/formats/      字节读取、XP3、PNG/GIF/BMP/TLG、WAV、MIDI、SLI 等格式
src/backends/     TJS WASM、文件、WebGL2 与软件绘制、Canvas/FreeType 字体、音频解码、AudioWorklet 与视频宿主
src/workers/      显式会话 Worker 入口
native/           TJS WASM 桥与独立 FreeType 字体内核
third_party/      固定版本源码、原始哈希及许可证
examples/minimal/ 可直接导入的最小示例
scripts/          WASM/应用构建、发布完整性检查与测试发布包
tests/            行为、集成和真实浏览器测试
docs/             架构、已验证决策与兼容范围
```

[完整架构规划](docs/architecture.md)包含后续模块；[TJS 宿主边界决策](docs/decisions/001-tjs-host-boundary.md)说明异步调用、对象引用和停止语义。

[KAG 回调边界](docs/decisions/002-kag-effects.md)和[Layer 坐标模型](docs/decisions/003-layer-spaces.md)记录已经落地的接口设计及剩余限制。

[音频时钟与解码边界](docs/decisions/004-audio-clock.md)说明 TypeScript 混音、声音回调、按需 Vorbis WASM 及浏览器解码差异。

影片可以使用 MP4 帧索引、双图层输出、遮盖模式和媒体声音。第 142 批接入大体积本地影片的文件切片和多轨播放，游戏库文件在播放前会校验相应数据块。新增路径等待托管验证。[视频呈现与生命周期](docs/decisions/005-video-presentation.md) · [大过场影片的来源和大小限制](docs/decisions/142-large-game-movies.md)

部分 MPEG-1/2、AVI、Windows Media 和 QuickTime 过场会先在浏览器内转为 H.264/AAC MP4，完成后开始播放。兼容转换有损，单次最多五分钟，可以停止。可直接分片读取的文件上限为 2 GiB，需完整缓冲的输入和转换输出各限 128 MiB。可用性取决于具体编码和浏览器。MP42、RLE4 和 RLE8 待托管验证。[早期转换范围](docs/decisions/152-legacy-movies-and-zip-entry.md) · [大影片](docs/decisions/180-large-cutscenes-and-story-input.md) · [旧 AVI 与开场](docs/decisions/392-classic-avi-and-opening-recovery.md)

[输入与焦点](docs/decisions/006-input-routing.md)说明浏览器事件、TJS 回调、图层命中/捕获、模态状态与文字输入之间的边界。

[场景与图像存档](docs/decisions/007-scene-transitions-snapshots.md)说明子树合成、内置转场、对象交换、截图、缩放、BMP 和 KAG 存读档验证。

[图像加载](docs/decisions/012-image-loading.md)说明纯 TypeScript PNG/GIF、调色板索引、伴随 mask/province、颜色键和 PNG 标签；[TLG 解码](docs/decisions/011-tlg-images.md)记录 TLG5/TLG6 与 SDS 支持。PNG 的 zlib 压缩流由 Web DecompressionStream 处理，专用格式与像素语义保留在引擎中。

[图像写出](docs/decisions/013-image-writing.md)说明 PNG/TLG5/TLG6 保存、TLG 图层类型标签、Web CompressionStream、可取消编码与独立原生/Pillow 验证。输出通过现有存档事务、备份导出和刷新恢复。

游戏启动时图像缓存关闭。脚本写入 `System.graphicCacheLimit=gcsAuto` 后使用游戏配置的上限，Web 自动档为 64 MiB。不同图层和颜色键仍使用独立的像素副本。[缓存与预加载](docs/decisions/014-image-cache.md) · [启动设置与实际容量](docs/decisions/140-game-graphics-cache.md)

[ZIP 资源](docs/decisions/015-zip-storage.md)说明 TypeScript 索引、Web 按需解压、ZIP64、Unicode 文件名、CRC 校验及 `archive>entry` 地址。文件导入支持 ZIP，游戏写入继续进入存档覆盖层。

## 验证

[完整回归 34989855109](https://github.com/fenghengzhi/krkr2-web/actions/runs/34989855109)在精确提交 `2683b304fa32e409941c84b723d80d53b5d6ac8d` 通过 **1,646 项 Node、1,095 项浏览器和 6 组直接运行时**，14 个作业全部成功；浏览器包含 972 项常规、57 项游戏库、59 项 PWA、7 项可信生命周期，零失败、取消、跳过或 flaky。[兼容检查 34991339560](https://github.com/fenghengzhi/krkr2-web/actions/runs/34991339560)使用同一提交、同次完整回归构建，通过 **78 项原 KAG／旧 ABI 检查**。

该版本的输入 ACK、协作式原生检查点和 Window.showModal 已在 `5e54ceb` 合入 main；合入提交使用 `[skip ci]`，不另计一次验证。相比已测提交，仅增加原版 SDK 参考工作流及其夹具，已测应用和内核不变。Menu.popup 新业务、其余图形／系统 API、流式媒体与旧视频编码仍未完成；旧 VCL 二进制行为的未知项也未因 Web 测试通过而解决。历史失败与未报告证据持续保留，全部可执行验证只在 GitHub-hosted Actions 进行。

以下保留 055 阶段当时的状态与验证来源，当前结论以上文为准。

[完整回归 34955337265](https://github.com/fenghengzhi/krkr2-web/actions/runs/34955337265)在 `cf564282` 通过 **1,431 项 Node、1,041 项浏览器和 6 组直接运行时**，14个作业全部成功；浏览器包含918常规、57游戏库、59 PWA、7可信生命周期，零失败、取消、跳过或flaky。[兼容检查 34954688171](https://github.com/fenghengzhi/krkr2-web/actions/runs/34954688171)在 `c35ac758` 复用构建34952630856通过 **78 项原 KAG／旧 ABI 检查**；到当前提交，应用及内核源码不变，仅文档与runner诊断改变，两个构建的来源分别保留。

052的输入ACK、原生检查点与Window.showModal仍在独立分支验收，尚未纳入这里的已验证版本。菜单嵌套、其他图形／系统API、流式媒体与旧视频编码仍未完成。此前V8、WebKit及Xvfb故障证据保留；本次全绿不证明其根因已修复。全部可执行验证只在GitHub-hosted Actions进行。

以下保留051及更早阶段的验证历史。

[完整回归 34945014092](https://github.com/fenghengzhi/krkr2-web/actions/runs/34945014092)在 `3ef7f09` 通过 **1,317 项 Node、1,041 项浏览器和 6 组直接运行时**；浏览器包含 918 项常规、57 项游戏库、59 项 PWA、7 项可信生命周期。[兼容检查 34945755032](https://github.com/fenghengzhi/krkr2-web/actions/runs/34945755032)使用同一提交、同次构建通过 **78 项原 KAG／旧 ABI 检查**，三浏览器各 26 项。

各轮失败与未报告案例继续保留；本轮通过不证明历史 V8 断言或 WebGL context loss 的根因已修复。Window.showModal、菜单嵌套事件循环、其余图形／系统 API、流式媒体及旧视频编码仍在实现，完整非插件目标尚未完成。 详细记录见[051](docs/decisions/051-multiwindow.md)。全部可执行验证仅在 GitHub-hosted Actions 进行。

以下保留此前阶段验证记录。

测试统一由 GitHub-hosted [GitHub Actions](.github/workflows/test.yml) 执行，不在本机运行测试。阶段 050 的[完整回归 34931803098](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931803098)在 `f1f6a3d` 通过全部 14 个作业：1,118 项 Node、846 项浏览器测试（723 项常规、57 项游戏库、59 项 PWA、7 项原生生命周期）及 6 项直接运行时专项；失败、取消、跳过、flaky 和重试均为 0，最大重试次数为 0。该轮同时验证 047、049 和 050；总数已包含 18 项观察器内调用 Stop 的浏览器场景，以及 32 项编码器内部取消检查点的 Node 场景。

[KAG／旧 ABI 兼容检查 34931188627](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931188627)另通过 78 项，每种浏览器 26 项，使用 `54ecd16` 的[构建 34931093453](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931093453)。`54ecd16` 到 `f1f6a3d` 没有应用路径差异，因此这是相同应用源码的兼容证据，并非最终完整回归的同次构建。

历史失败继续保留。046 [首次完整回归 34929264074](https://github.com/fenghengzhi/krkr2-web/actions/runs/34929264074)有 19 项浏览器失败：18 项旧夹具依赖 primary 默认颜色，另 1 项 PNG 停止点击晚于编码完成；050 分别验证按钮调用顺序与编码器取消，不把后续绿色重跑当作原时序已修复的证明。047 [完整回归 34930203580](https://github.com/fenghengzhi/krkr2-web/actions/runs/34930203580)为 821／822 项浏览器通过，另 1 项 WebKit JSPI 启动报 `Page crashed`。[诊断 34931403366](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931403366)在 `9f4bdc4` 复用该失败轮的精确构建，原 player 用例重复 20 次均通过；原生报告清单为 `reports: []`、`errors: []`，没有确定或修复崩溃根因。

049 [完整回归 34931093453](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931093453)最终失败：Node 已报告 1,068 项通过，1 个文件 SIGTRAP 失败，另 19 项未报告；浏览器为 842／846，失败涉及 Chromium 复制正对照，以及 WebKit 暂停视频 1.228 ms 漂移、player 重启和 Scripts JSPI 初始化 SyntaxError；直接运行时 6 项通过。050 [首轮完整回归 34931476851](https://github.com/fenghengzhi/krkr2-web/actions/runs/34931476851)在 `65c7e16` 为 845／846 项浏览器通过，旧复制正对照的 Asyncify 字节码场景期望 `1,0`、实际 `0,1`。包含修正后正对照的 `f1f6a3d` 完整通过；完整失败记录分别保存在 [047](docs/decisions/047-window-main-instance.md)、[049](docs/decisions/049-piled-copy-empty-region.md)和 [050](docs/decisions/050-image-save-cancellation.md) 决策中。

[046 完整回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34930172005)的 1,043 项 Node、786 项浏览器和 6 项直接运行时，以及[相同应用源码的 78 项兼容检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/34929350970)继续保留。[045 完整回归](https://github.com/fenghengzhi/krkr2-web/actions/runs/34927280464)的 1,019 项 Node、750 项浏览器和 6 项直接运行时，以及同次构建的 [78 项兼容检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/34927347461)也作为历史证据保留。[此前双后端分配诊断](https://github.com/fenghengzhi/krkr2-web/actions/runs/34895417115)通过 1,061 次执行、188 次字节码、20 次对象清理、600 次观察/升级/销毁及 24 次从属对象分配失败；历史失败与未定位问题继续保留。推送代码、更新 PR 或手动触发 Tests 工作流后，云端构建两种 TJS WASM 和字体内核，并运行 Node、三浏览器、游戏库、PWA、原生生命周期及直接运行时探测。

Tests 工作流各测试作业使用同次构建产物，独立兼容检查使用上文注明的构建。日志、JSON 报告、失败截图与 trace 可从 Actions 下载。操作方式、原 KAG/旧 ABI 专项与历史记录见 [测试说明](docs/testing.md)。

## 来源

参考了 kirikiroid2-web 的 TJS2 和引擎接口，将引擎语义与 Web 平台后端重新划分。第三方版本、修改记录和许可证见 [third_party/README.md](third_party/README.md)。当前测试未覆盖原引擎全 API 或商业游戏集合。

当前完整非插件实现目标及未完成项见 [实现进度](docs/non-plugin-progress.md)。
