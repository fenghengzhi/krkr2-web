# 第 414 批　片头恢复时收到重复的画面计数

本批实现和用例等待 GitHub 托管验证。

## Firefox 在哪一步停止

[第 381 批 Firefox 第 6 组跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17571003195)记录了两个场景的定位顺序。影片含三幅画面，分别从 43、1043 和 2043 毫秒开始，声音从零开始。测试先改变一次读回结果，要求播放器重新取得片头。两次都定位到 43 毫秒，回到零，前往 1043 毫秒，再经过 43 毫秒到达 1543 毫秒。

| 场景 | 归档中的事实 | 尚不能确定的部分 |
| --- | --- | --- |
| `opening-retry-drift` | 耗时 15021 毫秒。超时时处于 `excursion`，时钟 1.543 秒，解码器已暂停，定位已结束，`readyState` 为 4，已接受的计数为 2。只读回了两次，未到达第二次像素差异检查 | 归档没有记录上一幅画面和返回后的回调计数及提交时间。无法确定最后一次提交被拒绝的原因 |
| `opening-retry-deadline` | 用例故意扣留回调。宿主按预期报片头恢复超时，清理后用例总耗时 15649 毫秒，超出旧检查的时间窗口 | 只有消息返回时的总耗时，无法判定打开影片的计时器是否被重建 |

## 有限的恢复机会

[影片宿主](../../src/backends/video/browser/host.ts)在首次打开影片且原元素仍处于透明的临时容器中时，允许[定位逻辑](../../src/backends/video/browser/clock-seek.ts)再尝试一次。举例来说，解码器从 43 毫秒回到 1543 毫秒，报告了第二幅画面，提交计数却和之前的画面相同。另一种情况是报告时间落在第二幅画面范围内，但提交早于本次定位，且缺少其他有效证据。

1. 先保留当前回调请求。若一秒内有合格提交，取消重试。没有回调、只有其他画面、计数无效或来自已撤销请求，都不会单独触发新定位。
2. 仅在定位完成、解码器暂停、时钟仍然正确时，允许转到下一幅画面一次。目标必须有唯一的样本，且原来和当前的可定位范围都连续覆盖它。例中的前往位置是 2043 毫秒，随后回到 1543 毫秒。游戏暂停或页面隐藏时，等恢复后再返回并重新核对位置和范围。
3. 等待期间观察到的最大提交计数继续有效。返回后的目标画面必须有更大的计数，随后还要恢复片头、归零并比较整幅图像。游戏主动定位和更换配音不使用这次额外尝试。
4. 打开影片的 15 秒期限保持不变。若等待超时，在释放元素前记录当前步骤最后一次拒绝的有效注册回调，包含请求位置、是否定位完成、是否命中样本、原计数上限、本次计数与提交时间。进入下一个步骤即清除。

[一致性用例](../../tests/conformance/video-private-opening.test.ts)检查定位和画面到达的两种顺序、原区间增长、区间收缩、重复时间戳、暂停、关闭与到期。[浏览器场景](../../tests/helpers/web-video-lifetime.ts)在真实短片的回调中仅把一次计数改为首帧的计数，保存原始值和修改值，再检查未经修改的后续提交、零秒时钟和 12288 个 RGBA 字节。[浏览器断言](../../tests/browser/video-host-lifetime.spec.ts)保留原有漂移、取消和完全扣留回调的场景。期限检查记录真实计时器的创建、检查、到期和取消，核对只创建一次及最初的到期时间，避免用异步消息收到的时刻推断续期。

## 本次取回的托管结果

以下为两个旧提交的阶段性记录。保留[此前的结果](413-private-preroll-after-late-video-end.md)，本次新取得的 21 份归档均已核对 SHA-256。

### [第 381 批 Tests 465](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195)　`40eb58b9`

89 个作业中 51 个成功、22 个失败、11 个取消、4 个执行中、1 个排队。下表补入普通浏览器四组和游戏库一组。

| 报告 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| [Chromium 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17572231537) | 533 | 2 | 0 |
| [Firefox 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17573347202) | 266 | 0 | 0 |
| [Firefox 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17572628388) | 271 | 0 | 0 |
| [Firefox 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17571858761) | 351 | 10 | 0 |
| [Firefox 游戏库 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/artifacts/17573215109) | 131 | 0 | 0 |

- 普通浏览器累计收到 12/20 组。Chromium 为 2103 项通过、22 项失败、6 项跳过，Firefox 为 2106 项通过、24 项失败、1 项跳过。游戏库 1/5 组，离线应用 2/3 组共 48 项通过。
- Chromium 新增的两项失败均涉及触摸捕获后的画布移动，[第 391 批](391-cutscene-audio-edits-and-chapter-scrolling.md)已有后续改动。Firefox 除上面的两项片头恢复外，还有八项分片影片未出现预期菜单。
- WebKit 普通第 2 至 8 组、游戏库第 1 组和[系统 WKWebView](https://github.com/fenghengzhi/krkr2-web/actions/runs/50975502195/job/157815330255)均在执行步骤前取消。另两项取消是此前已记录的 WebKit 兼容性和 Node 集成第 1 组。均保留缺口。

### [第 392 批 Tests 476](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033)　`da1f1393`

取回时有 89 个作业，49 个成功、5 个失败、13 个执行中、22 个排队。[生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17571932465)已成功。先前记录的工具类型检查和原版对照仍失败。

| Node 组别 | 完整文件 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| [一致性](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17573256066) | 316 | 3583 | 3 | 7 |
| [集成 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17571768786) | 74 | 490 | 0 | 0 |
| [集成 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17573135990) | 74 | 658 | 0 | 0 |
| [集成 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17570819050) | 74 | 611 | 0 | 0 |
| [集成 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17570494881) | 74 | 652 | 0 | 0 |

- 集成报告合计 296 个不同文件，2411 项通过。单独的[覆盖清单作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/job/157861388761)在排队。[诊断报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17572439144)的 16 份 TAP 均无失败、取消和跳过，未计入主套件。
- 三项一致性失败均在 `video-fragment-duration`。一项在剪切配音后遇到随机访问索引时间不符，另两项在第 0、1 版编辑表中把长配音误判为重复时长。后续改动见[第 401 批](401-cutscene-audio-tail-and-prepared-playback.md)和[第 407 批](407-short-voice-and-fragment-index-clocks.md)。[独立影片读回](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17573135488)包括十份完整的百帧参考和十四份 MP4 数据包记录。
- [Web 书签](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17572462662)为 508/508，返回对象 44/46。`menu-construction` 的源码与字节码都返回两项所有者错误和两项窗口错误，原版四项均为 `EAccessViolation`。[Chromium 窗口活动](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17573072949)为 31/31。
- [原版光盘启动](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17573465934)六条记录完整，[卷标查找](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17572698557)五条匹配，[存档迁移](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17572254500)六条完整。[声道掩码](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17571050798)16/16。[UDF 对照](https://github.com/fenghengzhi/krkr2-web/actions/runs/51024643033/artifacts/17570489443)七组中六组完成。`vat-150` 原始镜像在 Linux 挂载时报无法读取超级块，补齐后的挂载、Web 读取和 `udfinfo` 成功。原始挂载仍记失败。

[第 413 批 Tests 497](https://github.com/fenghengzhi/krkr2-web/actions/runs/51119670454)取回时正在排队。本批及其他未完成的工作流均待后续取回。
