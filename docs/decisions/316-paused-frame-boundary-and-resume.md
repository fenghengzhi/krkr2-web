# 第 316 批　暂停影片的帧边界和切回游戏后的定位

本批改动待 GitHub 托管机验证。问题出现在 `VideoOverlay.frame` 设置暂停影片的播放位置时。脚本按平均帧率读写帧号，实际提交的样本有各自的时间戳。

## 从第 295 批恢复的现场

[WebKit 普通第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/job/156447699991)在 Asyncify 字节码模式下打开 12 fps 双语 MP4。脚本执行 `clockMovie.frame=10` 后没有返回期望的 `10,833`。[原始附件](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17400798074)中的 `public-video-clock` 记录了实际错误 `Paused video changed the submitted picture while restoring its clock`，定位追踪没有丢弃事件。以下时刻相对于页面计时起点。

| 时刻（毫秒） | 真实解码器操作 | 结果 |
| ---: | --- | --- |
| 7991、9008 | 两次写入 0.8333333 秒 | 未收到相应的暂停画面回调 |
| 10014 | 在遮盖下将时钟移到 0.633334 秒 | 静音，以一半速度播放 |
| 10361 | 第 6 次画面提交 | 时间戳 0.75 秒，图片 9 |
| 10526 | 第 7 次画面提交 | 时间戳 5/6 秒，图片 10 |
| 10531 | 恢复 0.8333333 秒 | 暂停读回和图片 10 不一致 |
| 10549 | 独立观察器收到第 8 次提交 | 时间戳 0.75 秒，时钟 0.8333333 秒，呈现时间 10459 毫秒 |

按[原版的 100 纳秒时钟换算](../../src/engine/media/video-time.ts)，第 10 帧对应 833.3333 毫秒，比图片 10 的精确起点早约 33 纳秒。旧版在预播中只保留了图片 10。原附件未保存两个候选的完整读回，无法事后证明第 8 次提交的所有像素。

## 处理范围

- [帧定位](../../src/backends/video/browser/clock-seek.ts)继续区分公开时钟、区间、精确时间戳和实际提交。只有符合既有取整判断的相邻两个唯一时间戳才进入新路径。普通暂停回调的条件不变。通过时间定位、变帧率区间内部定位或保留旧图的语言切换，都不会启用额外读回。
- [影片宿主](../../src/backends/video/browser/host.ts)只在原有 128 MiB 共享读回额度允许时额外保留一幅。超出额度或没看到前一幅时仍要求原目标图像不变。可见的覆盖层和混合层继续使用遮盖，图层模式保持游戏当前的画面。
- [静音预播](../../src/backends/video/browser/paused-seek.ts)从真实移动回调保存前一幅，再取得原来要求的目标幅。恢复时钟前注册新回调。只有递增计数、有效时间、准确的前一幅时间戳、仍在前一幅区间内的实际时钟和完整像素比对全部成立，才能使用前一幅。按时钟差修正的呈现时间也必须落在本次恢复与回调接收之间。返回的是这次暂停提交的元数据。脚本仍读到第 10 帧和 833 毫秒。
- 恢复定位结束后最多另等 120 毫秒收取画面回调。未收到有效回调时只接受和预播目标完全相同的图像。原始定位的总时限不变，取消或超时会撤销回调。
- 页面与游戏暂停可能重叠。先前一次性重试到期时若页面隐藏或仍有暂停，可能错过重试机会。公开定位和切轨的画面重试现在等两者都恢复后执行。真实回调先到、关闭或超时会取消等待。冻结与返回缓存仍沿用原有请求计时规则。

## 验证场景

[受控时钟](../../tests/conformance/video-paused-seek.test.ts)重现表中计数、时刻和原始呈现时间。覆盖前一幅、目标幅、无新回调但画面保持、单字节错误、缺失前一幅、重复计数、过早或未来时间戳、第三幅画面、时钟已越过边界、无回调且画面改变、缺少额外空间、公共时限到期和关闭。另测页面和游戏先后恢复、定时前取消及隐藏时取消。

[脚本与真实视频](../../tests/browser/video-clock.spec.ts)保留原有的正常定位与变帧率场景。新增四种组合，在 Asyncify、JSPI 下使用源码覆盖模式和字节码混合模式。只扣住前两次暂停请求的回调。检查静音预播的真实视频回调、时钟写入序列、遮盖、最终读回的 12288 字节、独立七位图片编号、恢复音量控制及脚本的 `pause|10|833`。若最终解码为图片 9，还要在图片 10 的移动提交前后各观察到图片 9，且后一条为计数更高的暂停提交。

[真实图层定位](../../tests/browser/video-host-lifetime.spec.ts)分别按两种顺序解除页面和游戏暂停。一次按帧号，一次按毫秒定位。第一方恢复后不能提前访问中间位置，完全恢复后只能向脚本交付一幅最终图像。场景细节见[生命周期用例](../../tests/helpers/web-video-lifetime.ts)。

## 历史结果增量

沿用[第 315 批](315-stationary-video-window-pictures.md)的取回记录。本轮新增 12 份浏览器日志，核对了归档 SHA-256、运行号、尝试次数与构建提交。开始和结束的用例编号与计划一致，没有重试。

### 第 295 批

[Tests 379](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532)首次尝试对应 `4fbd7c3a97d82c475c953ec7a4ea766867d916fc`，取回时仍在执行。85 个作业中 66 个成功、15 个失败、4 个未结束。新增 [WebKit 普通 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17400124402) 通过 241/241，[WebKit 普通 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532/artifacts/17400579147) 通过 231 项、失败 2 项。后者的普通及分片时钟八种组合中另外七项通过。

另一处失败为 Asyncify 字节码的延迟片头。时钟到 2.116385 秒放行时，实际画面的七位标记为 `[242,14,14,14,14,14,14]`，即图片 1，期望图片 2。其后真实回调先提交图片 1，再提交图片 0。恢复后的媒体像素和生产读回均与原始图片 0 相同。脚本读数为 `pause|0|0|0|0`，一次帧回调为 `0/0/0`。和[上一批的 Chromium 记录](315-stationary-video-window-pictures.md)一样，失败发生在检查放行时的图片。第 297 批已增加实际图片检查，待托管验证。

第 295 批累计收齐普通浏览器 18/20 组，5060 项通过、18 项失败、10 项跳过。游戏库 3/5 组，487 项通过、1 项失败。离线应用通过 68/68。未收齐 WebKit 普通第 2、7 组及游戏库两组。

### 第 276 批

[Tests 360](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333)首次尝试对应 `e9dfeac72d93f1c23ef45473628cb31d9b2b2eee`，79 个作业中 41 个成功、21 个失败、3 个跳过、14 个未结束。[WebKit 兼容性清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/artifacts/17401970418)通过 32/32，但[该作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/job/156476976691)的类型检查失败。

| 新增分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| Chromium 普通 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/artifacts/17400959239)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/artifacts/17400889417)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/artifacts/17401230364)、[4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/artifacts/17400971953) | 1718 | 47 | 4 |
| Firefox 普通 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/artifacts/17400497484)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/artifacts/17402015399)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/artifacts/17401285829)、[8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/artifacts/17399954388) | 856 | 29 | 1 |
| [Chromium 游戏库](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/artifacts/17401820872) | 227 | 8 | 0 |
| [Firefox 游戏库 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50288742333/artifacts/17400993462) | 113 | 0 | 0 |

累计收齐普通浏览器 10/20 组，2971 项通过、81 项失败、5 项跳过。游戏库 2/5 组，340 项通过、8 项失败。离线应用 2/3 组通过 46/46。按浏览器、套件、文件名和完整标题比较新增 84 条失败，在[第 294 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806)和[第 295 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50667147532)均有 79 条同名通过记录。其余五条在两批中都失败，分别为 Firefox 的继承偏移独立校准以及 Asyncify 和 JSPI 的源码与字节码切页。

取回时第 277 至 283 批和第 296 至[第 315 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50714364675)仍待调度。第 316 批采用完整验证，结果在后续批次取回。
