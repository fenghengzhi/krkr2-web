# 第 300 批　远程游戏跨会话分块缓存

本批实现待 GitHub 托管验证。[上批记录](299-video-arguments-and-loop-control.md)和以下取回的分组保留各自的提交及结论。

## 玩家使用方式

载入远程文件或游戏目录清单前，勾选“缓存远程游戏分块”。同一页面重启沿用当前选择。重新打开页面时默认关闭，需再勾选才能使用已有分块。启动后页面显示本次从持久缓存复用和写入的字节数。后续游戏中读取的内容也能进入缓存，启动统计不会持续刷新。嵌入播放器可指定 `PlayerOptions.cacheRemote`，会话协议版本升至 87。

缓存以明文保存在当前浏览器的站点存储中。公用设备上请保持关闭，或在退出前点击“清空远程缓存”。关闭复选框只影响下一次载入。清空操作可以在没有运行游戏时使用，会取消勾选并清除这个站点下所有游戏的远程分块，保留已打开游戏的内存、游戏库和存档。存储配额由站点共享，缓存可能被浏览器回收。

启动时仍需联网。目录清单每次重新下载，文件逐个向服务器确认版本。需要断网游玩时，在游戏库点击“保存当前游戏”并等待完整导入。导入过程保留原来的独立网络读取和 OPFS 校验。

## 复用条件与失败处理

- [远程来源](../../src/backends/files/http-range.ts)每次打开仍发出 `Range: bytes=0-0`。只在返回正确的 206、长度、未压缩内容和强 ETag 时启用持久分块。完整快照、仅有修改时间的来源和清单正文都跳过。发现响应或分块响应中的 `no-store`、`no-cache`、`private` 或可见的 `Vary: *` 时跳过相应缓存操作。分块组合依据 [RFC 9111 第 3.4 节](https://www.rfc-editor.org/rfc/rfc9111.html#section-3.4)，禁止存储的响应遵循[第 5.2.2.5 节](https://www.rfc-editor.org/rfc/rfc9111.html#section-5.2.2.5)。
- 原始 URL（含查询参数）、最终 URL、强 ETag、总长度和分块长度共同参与摘要。索引只写摘要和块号。游戏和存档的身份算法保持原样。服务器须为不同内容提供不同的强 ETag。下载时继续省略凭据，跨域服务器须公开校验所需的响应头并允许 `If-Match`。
- 每组最多四块。先查会话内存，再查持久分块。缺失的相邻分块合并下载，检查版本、范围、编码和实际长度后写入。发现服务器已换版时使当前来源失效，停止使用该来源已经读进内存的块。不会自动拼入新版数据。
- [独立的 IndexedDB 数据库](../../src/backends/files/indexeddb-http-cache.ts)最多保留 512 个 256 KiB 分块，游戏数据上限为 128 MiB，另有索引和数据库开销。每条记录用块键和内容的 SHA-256 检查意外损坏。长度或摘要不符时重新下载该块。读写更新最近使用顺序，超出上限时淘汰最久未访问的块。
- 索引、内容、淘汰和清空共用事务范围。清空时更换代次，已读过旧代次的会话不能回填晚到的下载。缓存操作与网络共享四个并发名额。队列已满时跳过额外写入。存储失败或读写超时后，当前会话可继续联网。停止和来源失效仍会取消读取。

## 本次取回的托管结果

新增九份浏览器报告。逐份核对下载摘要、运行、构建提交、尝试次数、套件、分组及结束记录。每组计划与实际结束的用例 ID 一致。与已收的同批记录合并后，按浏览器、套件、文件和用例标题未发现重复。

| 批次及套件 | 报告 | 通过 | 失败 | 跳过 |
| --- | --- | ---: | ---: | ---: |
| 293 普通 | [WebKit 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17385414221) | 237 | 0 | 1 |
| 293 游戏库 | [WebKit 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676/artifacts/17386475947) | 118 | 0 | 0 |
| 274 普通 | [Chromium 3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17385987632) | 437 | 5 | 0 |
| 274 普通 | [Chromium 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17385992397) | 433 | 1 | 4 |
| 274 普通 | [Firefox 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17386716174) | 235 | 0 | 1 |
| 274 普通 | [Firefox 5](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17386382647) | 225 | 1 | 0 |
| 274 普通 | [Firefox 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17385958674) | 212 | 4 | 0 |
| 274 普通 | [Firefox 7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17385589264) | 217 | 1 | 0 |
| 274 普通 | [Firefox 8](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17386680696) | 210 | 10 | 0 |

[第 293 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50662079676)提交 `3d5f9c07` 的普通浏览器已收 15/20 组，4337 项通过、13 项失败、6 项跳过。新收 WebKit 第 1 组跳过了旧版文件系统入口的拖放场景。游戏库已收 4/5 组，604 项通过、2 项失败。离线应用 68/68 通过。仍缺 WebKit 普通第 2、3、4、6、8 组和游戏库第 1 组。已记录的类型错误、集成中断和原版差异继续保留。

- 三种浏览器的远程清单各通过普通 4/4、游戏库 4/4。原有 HTTP 场景 Chromium 和 Firefox 各通过 12/12。以上用例执行时没有本批的持久分块功能。
- 三种浏览器的存档导出各通过 2/2，写入恢复各通过 4/4。[第 287 批](287-dialogue-video-and-save-recovery.md)已分别统计游戏文件和诊断日志。

[第 274 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301)提交 `339fecab` 的普通浏览器已收 7/20 组，1969 项通过、22 项失败、5 项跳过。Chromium 和 Firefox 各有一次跨标签页存档配额测试要求待写入 2 项，界面显示了 3 项。旧报告没有列出第三个文件的名字。其余失败为视频多音轨 8 项、视频宿主生命周期 1 项、呈现校准 1 项、声音焦点 8 项和声道掩码 2 项。此前收到的两组离线应用通过 46/46。游戏加载与播放中的 65 项失败、工具类型检查的 7 条错误仍保留。

取回时[第 299 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50677177341)提交 `651ded4b` 仍在排队。第 275 至 283、294 至 298 批也尚待调度。缺失、跳过、等待和中断都不计为通过。

## 下一次核对

检查托管的应用和工具类型检查、构建及 `game-remote-and-spatial.tap`。[HTTP 用例](../../tests/conformance/http-range.test.ts)核对部分命中、链接与版本隔离、缓存策略、存储配额、超时、排队、停止和失效。对照[浏览器用例](../../tests/browser/http-cache.spec.ts)的请求记录、像素和存档检查，确认再次载入同版 XP3 只请求首字节，损坏首块时只补首块。另查 ZIP 清单、跨标签页清空、已满缓存的淘汰顺序和数据库不可用后的启动。[游戏库磁盘测试](../../tests/library-browser/library.spec.ts)关闭整个浏览器再用同一配置目录启动，复用缓存后完整导入，清空缓存并关掉服务器，再从库中读档和执行迟加载的脚本。继续核对[原有 HTTP 测试](../../tests/browser/http.spec.ts)、远程游戏库、离线应用及历史未完成分组。
