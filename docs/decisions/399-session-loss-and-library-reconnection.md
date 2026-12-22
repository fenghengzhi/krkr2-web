# 第 399 批　游戏中断后的重开与游戏库重连

本批改动待 GitHub 托管的 Actions 验证。以下托管结果与跟踪均来自先前提交。

## 关掉章节后，存档是否还在

[第 389 批 WebKit 第 8 组的跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17542111425)里，JSPI 字节码场景 `window-main-window` 在最后检查页面错误时失败。关闭章节和重新载入后的两份附件都指向同一个游戏 ID 和 `savedata/window-bookmark.txt`，内容均为 `7|seal,ticket,save` 加回车换行。第 7 条路线、终结器顺序和写入结果均已保留。

跟踪时间以毫秒计。`1048278.408` 开始刷新，`1048300.524` 请求游戏库 Worker。`1048321.627` 用例又导航至相同地址，`1048327.458` 页面报告 `Importing a module script failed.`，`1048343.694` 新页面再次请求游戏库 Worker。错误没有 URL 和调用栈，无法从这次跟踪确认具体失败的模块。

[章节用例](../../tests/browser/window-main-window.spec.ts)重开时只刷新一次，保留页面异常、导出文件、游戏 ID、窗口和路线断言。[游戏库用例](../../tests/library-browser/library.spec.ts)另外保留快速刷新后再次导航的场景，核对游戏资源目录、修改后的名称和已保存进度。

## 后台线程退出后的行为

查阅[锁定版本](../../package-lock.json#L1987-L1997)的 `vite-plugin-worker-rpc` 0.4.0 发现，收到 `error` 或 `messageerror` 时，通信库会拒绝尚未返回的调用、终止线程，并永久拒绝后续调用。游戏库原来仅在首次连接失败时放弃连接。连接一旦建好，之后的故障会使“刷新列表”继续使用旧连接。游戏会话则可能在停止时一直请求已失效的线程，无法清理窗口并重开。

- [故障处理](../../src/player/worker-failure.ts)在这两种事件到达时解除页面所有权并关闭端口。保留通信库的事件监听，由它带着原始错误拒绝尚未返回的调用。普通脚本报错、存储容量不足和可重试的保存失败不会触发这条路径。
- [游戏库连接](../../src/player/library-client.ts)可在下次调用时重新建立。[游戏库面板](../../src/app/game-library.ts)显示重连提示，保留已有目录和正在编辑的设置。刷新只重新读取目录，无法确定是否已提交的导入、更新和删除都不自动重放。离开页面时关闭游戏库连接。浏览器暂存页面时保留连接，恢复页面后再读取目录。
- [会话](../../src/player/session-client.ts)在无法创建线程或线程已经失败时释放消息端口。[播放器](../../src/player/create-player.ts)关闭窗口、输入、声音和视频。[页面](../../src/app/app.ts)提示未保存的进度可能丢失，并可用原来的选择重新开始。只恢复游戏已经写入的进度，无法从故障线程取回内存状态。

## 新增的托管用例

1. [客户端](../../tests/browser/client-stop.spec.ts)使用实际的通信库和线程。拦截真实导入及列表回执后，分别注入两类事件，检查两次调用的错误、端口释放、旧线程迟到的事件以及新连接中恰好一款游戏。另查线程构造失败和收到停止回执前断开。
2. [章节读档](../../tests/browser/window-main-window.spec.ts)在两种后端各用源码、字节码运行。关章、导出书签后向实际会话线程对象注入故障，检查页面提示、窗口释放、重新开始、两份存档和旧线程的迟到事件。
3. [游戏库](../../tests/library-browser/library.spec.ts)让首次加载的线程模块抛错，再恢复原模块并刷新列表。另一条路径在编辑名称时中断连接，检查草稿、保存设置、未重复导入和连续导航后重开。事件注入用于检查页面的故障响应，不能证明旧版 WebKit 的模块错误已消失。

## 取回的历史结果

本轮按第一次尝试取回报告。归档与 GitHub 公布的 SHA-256 一致。浏览器分组核对运行号、提交、构建、计划和结束事件，并按项目及用例检查重复。未取回和中断的分组不计通过。

### 第 378 批执行中

[Tests 462](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108) 对应 `a4dbea31`。快照中 57 个作业成功、18 个失败、1 个取消、5 个执行中、8 个排队。新收 14 份浏览器日志和[集成覆盖报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17541546812)，累计 48 份归档。集成计划 296 个文件，收到 222 个，无重复和额外文件。第 2 组的 74 个文件全部缺报，包括 `layer-order`、`window-lifetime`、`window-modal` 和 `cdda-change`。分拆第 2 组的改动见[第 393 批](393-kag-branch-fields-and-chapter-returns.md)。

| 范围 | 已收分组 | 通过 | 失败 | 跳过 | 已收用例 |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2085 | 22 | 6 | 2113 |
| Firefox 普通 | 6/8 | 1563 | 21 | 1 | 1585 |
| WebKit 普通 | 1/8 | 174 | 1 | 0 | 175 |
| 普通合计 | 11/20 | 3822 | 44 | 7 | 3873 |
| 游戏库 | 2/5 | 396 | 0 | 0 | 396 |
| 离线应用 | 2/3 | 48 | 0 | 0 | 48 |

- [Chromium 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17542179226)两项触摸操作未收到画布移动。[Chromium 第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17539924986)和 [Firefox 第 5 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17541573526)各有四项显示尺寸不符、四项等待 `reopened` 失败。后续改动见[第 383 批](383-fullscreen-players-and-menu-motion.md)和[第 388 批](388-streamed-wave-bookmarks-and-cutscene-duration.md)。
- Chromium 第 3 组另有八项分片影片时长不符，首项相差约 0.167 秒。[Firefox 第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17542982557)八项未等到分片影片菜单就绪。[Firefox 第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17540514074)直接播放 `inherited.mp4` 的校准失败，六个播放器都没取得第一帧。
- [Chromium 第 4 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17541293484)和 [Firefox 第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17540869779)各有四项长循环配乐采集超时，改动见[第 391 批](391-cutscene-audio-edits-and-chapter-scrolling.md)。[WebKit 第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17543202405)的混合影片缺少首帧释放记录，后续区分请求与撤销的改动见[第 395 批](395-modal-cleanup-and-save-confirmation.md)。
- 游戏库 [Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17541463715) 265/265、[Firefox 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17541828363) 131/131。[Firefox 离线应用](https://github.com/fenghengzhi/krkr2-web/actions/runs/50966595108/artifacts/17542335590) 24/24。仍缺 Firefox 普通第 2、3 组和游戏库第 1 组，WebKit 除普通第 7 组外均未取回。

### 第 389 批执行中

[Tests 473](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653) 对应 `a807c02a`。快照中 64 个作业成功、17 个失败、1 个取消、2 个执行中、5 个排队。新收两份 WebKit 日志和一份附件，累计 54 份归档。

| 范围 | 已收分组 | 通过 | 失败 | 跳过 | 已收用例 |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium 普通 | 4/4 | 2144 | 14 | 6 | 2164 |
| Firefox 普通 | 8/8 | 2152 | 11 | 1 | 2164 |
| WebKit 普通 | 3/8 | 807 | 5 | 3 | 815 |
| 普通合计 | 15/20 | 5103 | 30 | 10 | 5143 |
| 游戏库 | 3/5 | 530 | 0 | 0 | 530 |
| 离线应用 | 3/3 | 71 | 0 | 0 | 71 |

[WebKit 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17540612979) 271 项通过、1 项跳过。[第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51008354653/artifacts/17540489241) 263 项通过、5 项失败、2 项跳过。失败包括四项长循环配乐采集超时和上文所述的章节重开。仍缺 WebKit 普通第 2、3、4、6、7 组和游戏库两组。

取回时，[第 379 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046)至[第 387 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50999503641)和[第 390 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51013757752)至[第 398 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51051128760)仍在排队。
