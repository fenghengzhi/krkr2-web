# 第 397 批　过场第一幅画面的定位和独立声道对照

本批改动待 GitHub-hosted Actions 验证。以下故障定位和统计都属于先前的提交。

## 过场卡在声音和第一幅画面之间

[第 377 批 WebKit 普通第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17537856604)的 `edit-return-stalled-resume-mixer` 在打开过场时已失败。画面前有 43 毫秒声音。播放器在 15 秒期限到达时处于暂停状态，时钟显示 0.043 秒，`seeking` 仍为真。视频元素已连接，尺寸 64 × 48，`readyState` 为 4，浏览器记录 1 帧且没有丢帧。初始画面回调仍在等待，私下试播尚未开始。这次失败发生在测试控制后续回零操作之前。

[首次定位](../../src/backends/video/browser/host.ts)现在等可定位范围覆盖目标后才开始计算重试间隔。只在有先行音频、从零前往第一幅画面、等待满一秒且仍未收到真实画面时考虑再写一次相同的地址。[重试条件](../../src/backends/video/browser/first-frame-recovery.ts)包括同一台已暂停的解码器、定位仍未结束、当前时钟已经到第一幅画面、媒体准备就绪、视频时间表可明确区分第一帧，且零到第一帧在同一段可定位范围内。

重试保留原来的画面回调、定位等待和打开期限。页面或游戏暂停时不能重试。阶段被取代或已关闭时不再写入。帧计数和定位结束都不能单独证明画面已经交付。返回音频起点仍需沿用原先的首帧检查。

[条件用例](../../tests/conformance/video-first-frame-recovery.test.ts)检查 43 毫秒和 1/6 秒、时钟偏移、重复的时间戳、范围空洞、未就绪和失效的播放器。[浏览器场景](../../tests/helpers/web-video-lifetime.ts)在真实的三幅编号画面上保留第一次定位的等待标志，并扣住真实回调。让页面和游戏先后恢复，检查未播放、未出声且仍在私有区域，随后放行原回调。要求回到零时的 12288 字节与首幅图像一致。另一条路径在恢复前关掉影片，检查没有后续写入和残留资源。

## WAVE 参考环境

[第 378 批的安装日志](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17539890777)列出 87 个包，共 62.8 MB，最后一条是下载 `libcodec2-1.2`。托管作业在准备步骤超出 6 分钟，WAVE 和跨文件 CD 的比较都没有执行。

[准备步骤](../../scripts/prepare-wave-reference.sh)保留已有的 FFmpeg 和 ffprobe。缺少工具时将索引更新与软件包下载分别限制为 45 秒和 95 秒。若托管机配置的源未能完成下载，再用临时 Ubuntu 24.04 软件源列表尝试一次，仍由 APT 核对归档。软件安装在下载完成后执行一次。现有步骤时限、版本记录、比较程序、音频采样和作业要求不变。

## 暂停时显示零秒，定位结束后却到了三秒多

从[同一组的画面与时钟附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494/artifacts/17536628864)中取回下列四份记录。时间以各自页面的毫秒数计。四次暂停事件记录到的位置都是零，紧接着第一次请求的目标都是 0.125 秒。

| 场景与附件 | 开始播放 | 暂停 | 请求定位 | 最后一次 seeked | 当时的位置 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 双层静音解码器 `19af2` | 3105 | 7423 | 7427 | 8425 | 3.446166333 秒 |
| 混合模式设置 `44936` | 2994 | 5217 | 5219 | 6221 | 0 |
| XP3 双语章节 `7f964` | 4442 | 5146 | 5149 | 6149 | 0 |
| 片尾事件 `b5ea3` | 2862 | 3972 | 3974 | 4976 | 0 |

`19af2` 还没有进入刻意扣住替换解码器画面的阶段。日志没有保存暂停前最后一次移动的时钟，不能据此确定暂停事件隐藏了哪一帧。`7f964` 在 6149 毫秒撤销旧请求并重新登记，7581 毫秒收到时间戳为 1/12 秒、计数为 2 的画面，时钟依然为零。`b5ea3` 最后报告恢复开头时钟超时。回零与通知迟到的处理见[第 378 批](378-preroll-recovery-and-long-wave-queues.md)和[第 386 批](386-paused-layer-frame-boundaries.md)。

[中间画面定位](../../src/backends/video/browser/clock-seek.ts)仅在私有试播、第一帧时间为零且暂停后读到零时补用暂停前的移动时钟。若当时有明确读数，重试仍须落在该帧内部且没有明显倒退。若两次读数都是零，只在卡住的第一次请求已重复发出，又落到后面某帧内部时，才用从连续播放开始到暂停事件到达的间隔乘速率限制最后一次写入。初次和当前的可定位范围都须覆盖这个位置。没有另开等待时间，仍须收到更高计数的中间画面和正确时钟，回到开头后才能呈现给游戏。

[回归用例](../../tests/conformance/video-private-opening.test.ts)重建了 4318 毫秒的试播和 3.446166333 秒的错误落点，分别让暂停前时钟读到 3.442 秒和零秒，检查过期回调、重复计数、定位范围收缩、画面边界和更换播放器。[真实浏览器用例](../../tests/browser/video-host-lifetime.spec.ts)保留试播的实际移动时钟，只在暂停后的首次读取阶段显示零。第三次请求 125 毫秒后，要求真实的中间画面、重新提交的第零幅画面和编号像素。

[双语过场](../../tests/browser/video-audio-tracks.spec.ts)分开记录进入 `open`、`open` 返回、音轨就绪的观察时间。原有测试把启动和媒体打开合在一个 12 秒等待内，早于宿主自身的 15 秒打开期限。现在 MP4 打开阶段使用与图形控件相同的 17 秒观察窗口，保留原来的总时限、音调、定位和整幅画面比较。启动失败时另外记录试播前后的时钟和实际播放时长。

## 取回的历史结果

本轮只在开始时取回此前各提交的第一次尝试。已收归档按 GitHub 提供的 SHA-256 核对，浏览器分组核对运行号、提交、构建、计划用例、结束事件与重复项。

### 第 377 批最终失败

[Tests 461](https://github.com/fenghengzhi/krkr2-web/actions/runs/50963015494) 对应 `f869257c`。90 个作业中 67 个成功、16 个失败、7 个取消。新收 WebKit 普通第 6 组的日志和附件，累计 48 份归档。该组 346 项中 328 项通过、18 项失败。除上面四个场景和 43 毫秒首次定位外，另有 8 项分片时长和 5 项暂停打开失败，相关修订见[第 391 批](391-cutscene-audio-edits-and-chapter-scrolling.md)和[第 394 批](394-movie-openings-and-final-cues.md)。

| 范围 | 已收分组 | 通过 | 失败 | 超时 | 跳过 | 已收用例 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2083 | 18 | 0 | 6 | 2107 |
| Firefox 普通 | 8/8 | 2089 | 17 | 0 | 1 | 2107 |
| WebKit 普通 | 3/8 | 857 | 26 | 0 | 0 | 883 |
| 普通合计 | 15/20 | 5029 | 61 | 0 | 7 | 5097 |
| 游戏库 | 3/5 | 530 | 0 | 0 | 0 | 530 |
| 离线应用 | 3/3 | 71 | 0 | 0 | 0 | 71 |

WebKit 普通第 1、3、4、7、8 组和游戏库两组未取得托管机，见[上批记录](396-single-track-game-discs.md)。没有拿到运行结果的组不计通过。

### 第 378 批执行中

[Tests 462](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108) 对应 `a4dbea31`。快照中 43 个作业成功、7 个失败、11 个执行中、27 个排队。已核对 21 份归档。

- [生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17539238173)、[工具类型检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17536939233)和 [Chromium 兼容清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17539496963) 32/32 通过。Node [集成第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17538249630)通过 610/610，[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/job/157587477279)以 143 退出，缺完整报告。普通浏览器、游戏库和离线应用尚无已收分组。
- [Windows 原版](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17538286965)的 ERI 像素 49/49、KAG 245/245、透明转场 102/102。转场和脚本 295/297，`video-arguments-first` 和 `video-arguments-changed` 的错误构造出现 `EAccessViolation`。返回对象 20/21，`menu-construction` 的 `new MenuItem(void)` 和 `new MenuItem(null,null)` 出现同一异常。Windows 声音有 66 项匹配、17 项缺声音设备。[Web 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17539538270)中 KAG 508/508，返回对象 40/42，两次菜单构造不一致。
- [启动盘](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17537734329)、[卷标](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17537854156)、[原版存档转移](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17540355251)和[配置](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17539845036)的对照完成。[UDF 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17538849025)仍为 6/7，原始嵌入式 VAT 1.50 的 Linux 挂载失败。[WAVE 参考作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/job/157577676692)安装超时。
- 菜单生命周期[默认模式](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/job/157587477417)与[仅 Liftoff](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/job/157587477511)均退出 1，两份归档下载超时，未作内容判断。清单检查的修订见[第 380 批](380-popup-chapter-drag-and-menu-coverage.md)。

### 第 389 批执行中

[Tests 473](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653) 对应 `a807c02a`。快照中 58 个作业成功、15 个失败、1 个取消、8 个执行中、7 个排队。新增 11 份日志，累计 44 份归档。

| 范围 | 已收分组 | 通过 | 失败 | 超时 | 跳过 | 已收用例 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2144 | 14 | 0 | 6 | 2164 |
| Firefox 普通 | 6/8 | 1611 | 10 | 0 | 1 | 1622 |
| 普通合计 | 10/20 | 3755 | 24 | 0 | 7 | 3786 |
| 游戏库 | 0/5 | — | — | — | — | — |
| 离线应用 | 3/3 | 71 | 0 | 0 | 0 | 71 |

- [Chromium 第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17539196233)分片影片失败 8 项，其中偏移剪辑相差 0.021333 秒。[Firefox 第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17538317322)延迟剪辑失败 4 项，要求至少 6.498999 秒，记录到 6 秒。[Chromium 第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17538840678)和 [Firefox 第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17538671361)长循环采样各超时 4 项。它们的测试结束状态是失败。
- [Chromium 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17538817800)两个触摸场景没有等到画布移动。[Firefox 第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17536474993)长菜单滚动失败。上述场景的后续修订见[第 391 批](391-cutscene-audio-edits-and-chapter-scrolling.md)。[Firefox 第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17538012490)直接播放 `inherited.mp4` 校准失败，六个解码器均未取得首帧。
- [WebKit 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17538246483)通过 23/23。[WebKit 兼容清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/job/157562661425)未获托管机。Firefox 普通第 2、3 组和所有 WebKit 普通分组、游戏库尚待取回。

取回时，[第 379 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046)至[第 387 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50999503641)和[第 390 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752)至[第 396 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51041567378)仍在排队。
