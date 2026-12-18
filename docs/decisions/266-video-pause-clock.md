# 第 266 批　过场暂停、停止与换轨时的播放位置

## 游戏读取的位置

游戏可以在 `VideoOverlay.pause()` 或 `stop()` 返回后，以及 `onStatusChanged` 回调中读取进度，再从这个位置继续播放。旧版在普通暂停和停止时直接调用浏览器的 `pause()`，当场读取 `currentTime`。浏览器可以先将 `paused` 设为真，随后才在暂停事件中公布停下来的位置。此时立即回复脚本会带回过早的进度，紧接着的播放或换轨也可能遇到上一次的暂停事件。

[影片宿主](../../src/backends/video/browser/host.ts)把等待暂停事件的责任交给[当前播放器](../../src/backends/video/browser/first-frame-recovery.ts)。这次修改沿用原有的毫秒和帧号换算以及 15 秒暂停事件期限。已经停稳的影片无需等第二个事件。暂停或停止仍保留影片所在位置，回到片头由 `rewind()` 处理。

- 脚本暂停、停止、页面离开、游戏暂停和换轨共用正在等待的事件。读取位置、定位和播放都要等到当前位置确定后才继续。首帧预播和暂停定位的内部播放各自负责停止与复原。
- 若换轨已让原播放器停下，新命令等原播放器的暂停事件。若暂停还没生效，新命令可以接手。旧的换轨请求不得再次播放。移动画面等操作保留播放状态时，由获准的命令恢复原配音。显式暂停或停止会阻止恢复。
- 页面与游戏都已继续、脚本仍要求播放时，才能恢复画面回调和播放。关闭、取消和另开影片会中止旧播放器的等待。普通暂停调用抛错且影片仍在走动时，恢复原播放状态和画面通知，并把错误交回调用方。

## 托管验收

| 入口 | 观察内容 |
| --- | --- |
| [暂停事件与取消](../../tests/conformance/video-first-frame-recovery.test.ts) | `paused` 已更新而时钟仍为零、撤回尚未生效的暂停、旧请求迟到、超时和关闭时清理所有等待者。结果随 `game-lettering-and-openings.tap` 上传。 |
| [真实播放器](../../tests/browser/video-host-lifetime.spec.ts)和[操作过程](../../tests/helpers/web-video-lifetime.ts) | 四项 `playback-pause-*` 检查暂停和停止时并发读取、暂停失败后继续交付画面、页面和游戏先后恢复、换配音途中移动画面、等待中关闭。对照浏览器实际事件，检查播放次数、连接、回调和地址释放。查看 `video-host-ownership`。 |
| [游戏脚本](../../tests/browser/video-clock.spec.ts) | Asyncify 和 JSPI 各运行源码及编译后的脚本。让实际播放再前进至少 120 毫秒才调用浏览器暂停。核对回调中、方法返回后和重复调用后的状态、位置和帧号。查看 `script-pause-clock`。 |

本批待 GitHub 托管验证。下文只记录以前提交的观测。

## 第 244 批补收

[Tests 第 328 次运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727)首次尝试对应 `ec614d6b7506249e9ccb4fbe21787efdb429460d`。回收时该批仍在执行，第 245 至 [265 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50250385602)仍在排队。[上次记录](265-backup-restore-and-cutscene-stop.md)已列出 Chromium 和 WebKit 游戏库第 2 组。下列 18 份新增日志的 SHA-256 与 GitHub 公布值相符，每组的提交、运行、尝试和计划、开始、结束的用例编号均已核对。仍缺 WebKit 普通第 2、3 组及游戏库第 1 组。

| 分组 | 计划 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| [Firefox 普通 1/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17201078804) | 208 | 207 | 0 | 1 |
| [Firefox 普通 2/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17202433468) | 204 | 202 | 2 | 0 |
| [Firefox 普通 3/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17203154884) | 227 | 223 | 4 | 0 |
| [Firefox 普通 4/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17202152900) | 184 | 184 | 0 | 0 |
| [Firefox 普通 5/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17201197364) | 204 | 204 | 0 | 0 |
| [Firefox 普通 6/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17201203316) | 210 | 195 | 15 | 0 |
| [Firefox 普通 7/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17202567730) | 196 | 143 | 53 | 0 |
| [Firefox 普通 8/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17201963172) | 204 | 203 | 1 | 0 |
| Firefox 普通合计 | 1637 | 1561 | 75 | 1 |
| [Firefox 游戏库 1/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17204440243) | 110 | 110 | 0 | 0 |
| [Firefox 游戏库 2/2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17202439651) | 99 | 94 | 5 | 0 |
| [Firefox 离线](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17200796411) | 23 | 23 | 0 | 0 |
| [WebKit 普通 1/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17205340319) | 208 | 206 | 1 | 1 |
| [WebKit 普通 4/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17202104012) | 184 | 184 | 0 | 0 |
| [WebKit 普通 5/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17201419303) | 204 | 204 | 0 | 0 |
| [WebKit 普通 6/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17203779480) | 210 | 197 | 13 | 0 |
| [WebKit 普通 7/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17202663027) | 196 | 167 | 29 | 0 |
| [WebKit 普通 8/8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17201718680) | 204 | 203 | 1 | 0 |
| WebKit 普通已收六组 | 1206 | 1161 | 44 | 1 |
| [WebKit 离线](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17202656951) | 22 | 21 | 1 | 0 |

### WebKit 的换轨失败

[第 7 组报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17203925248)中的 `switch-pause-clock` 在人为拒绝新音频连接后报 `Rollback restarted the old graph from a different clock`。本次按字节区间取回该用例的跟踪，并核对 ZIP 条目，未核对整份大归档的 SHA-256。旧断言合并了恢复次数、是否为同一播放器、恢复位置是否等于暂停事件位置三项条件。仅据报错无法确定哪一项出错，更不能认定上一次暂停事件迟到就是原因。本批保留三项要求，失败时输出每次播放的对象身份、位置和原播放器状态。

### Firefox 的首帧和第 6 帧

[Firefox 第 6 组完整报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17202021938)已核对 SHA-256。八项配音交接失败都有如下顺序。第二台播放器的首幅画面到达宿主，第一台播放器的观察请求被取消，随后独立观察器才收到第二台播放器同一幅画面。第三台播放器均未收到首帧。两项只记录宿主回调的对照均完成五次读图。

- 普通 MP4 四项中，第三台播放器静音运行，时间前进超过 750 毫秒，新增 10 帧后执行了[第 244 批的重建](244-cutscene-decoder-recovery.md)。第四台播放器两次到达 6 秒片尾，计数 144，丢帧 0。两台播放器的五次画面请求全部取消，均未交付。只重建一次无法解决该组失败。
- 交错 MP4 四项中，第三台播放器加载完成，停在 0 秒等待片头画面，计数为零。没有启动静音预播或重建。两次请求均已取消。
- 另七项在读完关闭声音的状态后，没有返回下一条暂停、定位第 6 帧和换回配音的表达式。三项带继承偏移的分片 MP4 依次定位至 0.5、约 0.417 和 0.5 秒。四项双语 MPEG 依次定位至 0.24、约 0.165 和 0.24 秒。定位事件中的最后画面时间仍为 2 秒。相同分片 MP4 的 JSPI 源码用例通过，到达游戏停止步骤。

这批没有包含[第 258 批延后切换播放器](258-sound-and-video-controls.md)、[第 260 批重建后再请求首帧](260-large-cutscene-storage-and-selection.md)或此后的暂停定位改动。仍要对照新结果确认首帧和第 6 帧是否分别交付。

### 其他失败

- Firefox 普通套件另有两项教程阅读模式、四项路线标志、一项多声道 Wave 失败。第 7 组的 53 项失败中，大影片占 18 项，视频流选择占 16 项，首帧恢复和分片时长各四项，画面校准一项，HTTP 回退两项，失焦音量八项。游戏库四项旧版 WORM 样本及一项大影片失败。
- [WebKit 第 1 组完整报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50185936727/artifacts/17205345019)已核对 SHA-256。24 像素、45 度、下划线、无阴影的字形中，坐标 (295, 258) 参考透明度 1、实际 2，(290, 263) 参考 2、实际 1。RGB、边缘和边界外无差异。与[第 242 批的观测](254-multisession-game-discs.md)相同，仍待第 254 批的同原点绘制对照。
- WebKit 第 6 组有两项临时影片、四项换轨、六项 Video CD 失败。另一次普通 MP4 未返回第 10 帧、833 毫秒的脚本结果。第 7 组另有八项大影片、分片时长和视频流选择各四项、三项首帧恢复、四项失焦音量，以及帧事件、播放控制、热点、图层位置、就绪状态各一项。第 8 组一项多声道 Wave 失败。离线媒体测试在首次启动仍显示“等待会话启动…”，未执行到保存游戏和离线重开。
