# 第 280 批　启动取色与存档连接恢复

## 游戏尚未加载就报错

[第 247 批 WebKit 第 3 组的详细报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17226843080)里，Asyncify 字节码场景没有显示 `reference-story-ready`。`reference-story-observations` 的剧情观察和页面异常列表均为空。应用日志只有 `The object is in an invalid state.`。

该用例的 Playwright 追踪在选入文件期间记录了 `Unable to get image data from canvas. Requested size was 1 x 1`，位置在 `index-BbimobML.js`。网络记录里有游戏库 Worker，没有游戏会话 Worker。对应提交的[页面取色](https://github.com/fenghengzhi/krkr2-web/blob/5f231a33275760c7cb9af21de4957aee03ddd7c1/src/player/system-colors.ts#L51)在[建立播放器](https://github.com/fenghengzhi/krkr2-web/blob/5f231a33275760c7cb9af21de4957aee03ddd7c1/src/player/create-player.ts#L130)时读取一个像素。故障发生在取得角色和回调的数据之前。游戏库另报存储暂时不可用，现有记录无法证明二者同源，也没有证据表明游戏存档已损坏。

## 启动时的颜色

[系统色采样器](../../src/player/system-colors.ts)先按游戏窗口的配色方案保存各 CSS 角色的计算值。正常路径仍用页面 Canvas 2D 合成。遇到 2D 上下文缺失、读取抛出 `InvalidStateError` 或 `UnknownError`，或原本不透明的底色丢失时，改用同一份计算值重算整张调色板。旧的部分读数不会和重算结果混用。

- 只接受可以直接解释的 sRGB 数值。先把 CSS `Canvas` 叠在白底上，再把其余角色分别叠在所得的底色上。每步按通道舍入，系统色 25 仍为零。半透明颜色可能与浏览器的原生舍入略有差异。
- 无法解析的颜色、需要转换的广色域值和权限拒绝仍会报错。临时节点和位图在退出时释放。调用方显式提供的 31 个数仍按[原有接口](065-system-colors.md)校验和复制。
- 恢复只涉及建立会话前的取色。实际绘制仍需要[可用的窗口输出](278-software-window-presentation.md)。

## 存档、游戏库与写入边界

[存档](../../src/backends/files/indexeddb-saves.ts)和[游戏库索引](../../src/backends/files/library-index.ts)现在共用[连接管理代码](../../src/backends/files/indexeddb-connection.ts)，数据库名称、版本、表和游戏标识保持不变。打开失败、浏览器关闭连接或出现版本变更后，下次操作可以重新打开。已放弃的打开请求即使迟到也不能升级数据库或替换新连接。断开时清除存档容量缓存。

打开游戏库根目录、打开数据库、创建事务和读取快照遇到上述两种临时异常时，等待 25 毫秒后最多重试一次。只读事务按整次操作重读。权限拒绝、版本冲突、配额不足和主动取消直接返回。写事务一旦创建就不会自动重放。只有事务完成才发布存档容量和游戏库结果，导入失败时继续保留原进度。存档读取最终失败将停止启动，并在日志保留错误名称和原因。页面停止显示上一局的保存状态。

## 待托管验证

- [原版 KAG 角色传递](../../tests/browser/kag-reference-values.spec.ts)保留正常的四种组合，另在 Asyncify 字节码启动时注入一次取色异常，检查实际点击两次、角色身份、历史及退出。[系统色](../../tests/browser/system-colors.spec.ts)另查缺失上下文、读到透明像素、第三次读取失败时的合成数值。[播放器](../../tests/browser/player.spec.ts)继续检查权限拒绝后零游戏 Worker、清理和手动重开。
- [连接用例](../../tests/conformance/indexeddb-connection.test.ts)覆盖并发、过期通知、被阻塞的升级、取消和失败后重开。由 Node 主套件和加载播放专项的 `game-split-saves-and-disc-audio.tap` 运行。
- [存档用例](../../tests/browser/save-storage-recovery.spec.ts)在真实 Worker 启动时中断打开、写入前关闭连接，检查三次启动的进度。另检查拒绝访问时脚本未运行，以及导入第二个文件失败时页面导出和持久化字节均未改变。再次导入必须由用户发起。
- [游戏库用例](../../tests/library-browser/library.spec.ts)用独立持久配置模拟首次打开根目录失败，以及读写事务开始前连接关闭。刷新后从同一份安装资源重开，再移除资源。Linux WebKit 补充组加入存档和 KAG 角色传递，其证据与常规三浏览器分开。

## 第 247 批新增证据

读取 [Tests 331](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732) 第一次尝试时，提交为 `5f231a33275760c7cb9af21de4957aee03ddd7c1`，运行仍在进行。下表把新取回的八份事件记录与[先前各组](279-paused-cutscene-intervals.md)合并。新事件 ZIP 均核对了发布的 SHA-256、提交、运行编号和尝试次数。计划、开始和结束的用例标识逐项一致，未重试。同浏览器同套件的各分组没有重复标识。

| 浏览器及新增分组 | 累计组数 | 用例 | 通过 | 失败 | 超时 | 跳过 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chromium [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17225269766) | 4/4 | 1641 | 1632 | 5 | 0 | 4 |
| Firefox [2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17227425403)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17226091672)、[7](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17225313771) | 8/8 | 1641 | 1561 | 78 | 1 | 1 |
| WebKit [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17226349406)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17227356134)、[3](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17227143611) | 6/8 | 1241 | 1186 | 54 | 0 | 1 |
| 普通浏览器合计 | 18/20 | 4523 | 4379 | 137 | 1 | 6 |
| 游戏库新增 [Firefox 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17228025009) | 3/5 | 426 | 425 | 1 | 0 | 0 |

[Firefox 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17226402631)的 Asyncify 第一条路线在刷新后读回书签，完成第 2、3 页。最后一次点击前在第 4 页第 142 行等待，随后控制台已经报告第 144 行。整项到达 180 秒上限，未见完整退出。两项阅读模式都已到达自动阅读选项页，按 F 后分别没有按时收到第 140 和 127 次回复。另有 [WebKit 两项阅读模式](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17225414971)失败。需对照[第 277 批快进改动](277-kag-fast-forward-widths-and-timers.md)继续检查。

三个浏览器各有四项 KAG 剧情标志失败。[Firefox 第 7 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17225578260)的 54 项失败包含 46 项影片和 8 项声音焦点。WebKit 第 3 组另有 26 项旧影片失败，[第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50194725732/artifacts/17227207205)有一项旋转字形失败。离线应用仍为 68/68。Node 主套件以 143 退出。WebKit 普通第 7、8 组和两组游戏库未取回。

详细报告按范围读取，核对 ZIP 成员 CRC-32 和两份构建身份，未核对整份详细报告 ZIP 的 SHA-256。下列 SHA-256 对应解压后的成员。

| 成员 | CRC-32 | SHA-256 |
| --- | --- | --- |
| WebKit 3 `results.json` | `3e0d093c` | `5747e26bf4a4d39b8ea2e784e3e5814092f90fd1d02fc25a1f0722004d00744a` |
| WebKit 3 角色传递 `trace.zip` | `62a1ac4a` | `2a6c0c80bb8b00c75c175c6f9d668c9ee212f09d2dfb687b19a8721d2466e4d7` |
| Firefox 2 `results.json` | `cb2944ec` | `b535e27f6a3b95e21320243ed9ad7d0f278ececf2af082c68dbfbfefc40da46f` |

读取时第 248 至[第 279 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50298515285)均待执行。第 280 批只提交 GitHub 托管验证，后续按提交取回结果。历史失败、超时和缺失结果均保留。
