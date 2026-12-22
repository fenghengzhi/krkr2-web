# 第 409 批　暂停在零秒时换配音并恢复过场书签

本批代码和新增用例待 GitHub 托管验证。下文的运行结果均来自历史提交。

## 读档停在换轨这一步

[第 391 批 Chromium 第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17560714443)有四项分片影片失败。两种后端运行源码和字节码时都已完成片尾画面检查，保存了第二条配音的书签。游戏刷新后重新打开第一条配音，暂停在零秒。读档脚本先调用 `selectAudioStream(1)`，等换轨完成后才把 `position` 设为 6350 毫秒。

[四份跟踪](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17560944116)的媒体事件和定位登记一致，媒体事件丢失数均为零。

| 阶段 | 浏览器报告的片长 | 实际位置 |
| --- | ---: | ---: |
| 第一条配音恢复原片头后 | 6.5 秒 | 0 秒 |
| 第二条配音初次加载 | 6.022 秒 | 0.478 秒 |
| 补入绝对音轨终点后 | 6.5 秒 | 0.478 秒 |
| 定位到第一幅画面 | 6.5 秒 | 0.5 秒 |
| 换轨请求恢复零秒并收到 `seeked` | 6.5 秒 | 0.478 秒 |

最后一次定位时，浏览器报告可定位范围为 0 至 6.5 秒。画面回调返回 0.5 秒的首帧，计数为 4，媒体时钟却仍停在 0.478 秒。跟踪结束前没有发出 6.35 秒的定位请求。

## 为临时播放副本补上开头的静音

[选轨器](../../src/formats/video/mp4-audio.ts)只为片头时长全为零、保留一条画面和一条双声道 48 kHz AAC-LC 的连续分片建立方案。每个声音分片都要有唯一的首包索引，索引与解码时钟之差必须完全一致。还要核对画面起点、首包长度和音轨终点。排除含 `sidx`、需要移动分片头、声音含合成时间差、超过 4096 个声音分片或没有足够空闲空间的布局。

就这份样片而言，影片编辑表把音轨延迟取整到 478 毫秒。每项索引提供了更精确的 22976 个采样。加上首个 1024 采样的预备包后，声音从第 24000 个采样开始，恰好与第一幅画面同在 0.5 秒。

[静音分片](../../src/formats/video/mp4-silence.ts)写入 23 个完整的 AAC 静音包，通过编辑表从开头裁掉多出的 576 个采样。每个原音频分片的解码时间增加 23552 个采样，裁剪后仍与原索引逐项相符。选轨已释放的音轨头缩小 334 字节，正好放下新增分片。文件总长、画面轨、原始媒体包的字节和文件位置、选轨后的定位表均保持不变。

[播放宿主](../../src/backends/video/browser/host.ts)要求游戏已暂停于零秒且画面轨不变。新播放器还必须暂停在音轨延迟位置，片长、首帧时间和从零开始的完整定位区间全部吻合。此时才在[临时副本](../../src/backends/video/browser/encoded-source.ts)上补一次静音，保持原有的等待期限。仅在已补开头的副本上将精确匹配裁剪前音频终点的片长折回游戏时间。原播放器保留到换轨提交，仍须检查实际时钟和完整画面。游戏文件、存档和普通播放中的换轨逻辑保持原样。

## 本批托管用例

- [容器与解码](../../tests/conformance/video-audio-track.test.ts)对比内存和 Blob 来源、不同的片头恢复顺序、逐包地址和摘要、完整定位表、画面时间及音频起止采样。用 FFmpeg 对比原始声音和画面，再启用编辑表解码，检查静音、入声和片尾。覆盖索引偏一个采样、片长或区间不吻合、资源预算不足、创建地址失败和释放。结果写入 `out/ci/mp4-inherited/silent-opening.json`。
- [浏览器读档](../../tests/browser/video-fragment-duration.spec.ts)继续用 XP3 和游戏现有的读档脚本。检查换轨完成后跳往书签的起始时钟、第二条配音自己的首帧回调、临时分片内容、片尾两层画面和实际播放的 880 Hz 音调。

## 取回的历史结果

### [第 391 批 Tests 475](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769)　`dfce8c39`

取回时 89 个作业中 63 个成功、13 个失败、4 个执行中、9 个排队。新增归档已与 GitHub 发布的 SHA-256 核对。普通浏览器分组的提交号、计划数和结束数一致。

| 普通浏览器 | 已收分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: | ---: |
| Chromium | 4/4 | 2159 | 4 | 6 |
| Firefox | 7/8 | 1891 | 6 | 1 |
| WebKit | 0/8 | — | — | — |
| 合计 | 11/20 | 4050 | 10 | 7 |

新增 Chromium 普通[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17560989818)、[第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17560749866)、[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17560714443)以及 Firefox 普通[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17563250843)、[第 3 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17564555457)、[第 6 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17563270728)、[第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17561542985)、[第 8 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17561883873)。两个浏览器的 `wave-smooth` 各通过 8/8，分片过场各通过 8/12。

Firefox 第 6 组的四项延迟影片失败发生在第一条配音，浏览器只允许定位到 6 秒。[第 403 批](403-caption-first-movies-and-fragment-addresses.md)和[第 407 批](407-short-voice-and-fragment-index-clocks.md)已处理短配音片尾。Firefox 第 7 组的 `inherited.mp4` 原片独立校准仍失败，另有[第 408 批](408-chapter-popup-edges-and-bookmark-selection.md)记录的长菜单拖选失败。Chromium 长菜单 21/21。

游戏库已收 2/5 组，[Chromium](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17564835316) 265/265，[Firefox 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17562638059) 131/131。离线应用维持 2/3 组 48/48。补收 [WebKit 独立清单](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17562242345) 32/32，三种浏览器独立清单合计 96/96。工具类型检查、Node 一致性、原版对照等失败保留上次记录。

[独立 UDF 检查](https://github.com/fenghengzhi/krkr2-web/actions/runs/51018079769/artifacts/17558029046)为 6/7。Linux `7.0.0-1018-aws` 在 `vat-150` 的只读挂载步骤报告无法读取超级块。该样本的 Web 原始和补齐视图、`udfinfo` 检查通过。保留挂载失败。

### [第 379 批 Tests 463](https://github.com/fenghengzhi/krkr2-web/actions/runs/50969976046)　`9132a4e1`

仍有 WebKit 普通第 3 组在执行，62 个作业成功、17 个失败、9 个取消。没有新增已完成的浏览器分组。[上批记录](408-chapter-popup-edges-and-bookmark-selection.md)继续有效。第 380 至 387 批及第 392 至 [408 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/51098773161)取回时仍待执行。缺报、排队及取消均不计入通过。
