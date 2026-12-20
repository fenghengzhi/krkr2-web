# 第 306 批　卸载对白字体和暂停后提交过场画面

本批待 GitHub 托管验证。两个改动分别针对[第 294 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806)首次运行中可由附件复核的失败。对应提交为 `a55206def1e154b2eed41870906a1d6c536b0696`。

## 对白字体卸载

[Firefox 第 2 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17390863392)的 `font-backend-result` 记录了字母 A 的实际测量。字号为 20 像素，冷测量 9 次，缓存命中后额外测量 0 次。首次载入、替换和还原同名文件字体分别得到 10、18、10 像素。外部字族的变化如下。

| 外部字族 | 字体集版本 | 宽度 | 上升部 |
| --- | ---: | ---: | ---: |
| 加载前 | 4 | 14 | 19 |
| 宽字体 | 5 | 18 | 16 |
| 换成窄字体 | 6 | 10 | 16 |
| 已卸载 | 7 | 10 | 16 |

最后一次请求与最初的 CSS 相同。重新测量和新建画布之后，仍未恢复原始宽度。最终逐像素比较在宽度检查时失败。[第 294 批的方案](294-kag-console-and-font-replacement.md)已经处理了同名字体替换，但仅给当前已加载的字族加后缀，移除后还会把这个名字交给画布。[Firefox 的 Worker 实现](https://github.com/mozilla-firefox/firefox/blob/main/layout/style/FontFaceSetWorkerImpl.cpp#L192-L220)会重新整理字族并递增版本，当前证据还不能确定平台内部是哪一层沿用了窄字体。

[绘图后端](../../src/backends/text/browser/graphics.ts)按 Worker 的 `FontFaceSet` 共享观察结果。快照通过弱引用核对字体身份，并检查顺序、名称、加载状态与样式描述符。旧实例在下次使用时同步，刚创建的实例能直接看到注销记录。字体重新加入或仍有同名字体时继续使用。已卸载的名字需要独立的 `local()` 成功结果才能作为系统字体重新选入。原来限时的异步查询继续生效，迟到的回复不改变选择。

[候选顺序](../../src/backends/text/browser/families.ts)逐个比对字族，识别大小写与竖排前缀，保留英文和日文别名、后面的明确候选及通用回退。最多保留 256 个已卸载名字和每个绘图实例 256 个系统命中名字，每个名字上限 512 个 UTF-16 单元。更早被淘汰或过长的名字仍依赖浏览器自己的选择。

[原有测量和整幅字形断言](../../tests/browser/font-backend.spec.ts)保留。新增三个绘图实例对照两种文件字体，依次加载、移除、重加、改名和全部卸载，在每一步比较宽度、上升部、字形边界和全部像素。[名称测试](../../tests/conformance/font-localized-mincho.test.ts)覆盖竖排明朝体、相近名字、通用字族和替代字体。

## 暂停过场的最后一幅画面

[Chromium 第 1 组](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17391690536)的 Asyncify 字节码游戏从 XP3 中打开 XVID。初始画面和第 25 帧符合预期。第二次点击后脚本已打印暂停状态，视频定位到 2 秒，回调给出第 3 次提交、媒体时刻 2 秒。解码元素的中心像素为 `[25,210,37,255]`。生产路径读取的像素已经通过与视频的逐字节比较。窗口画布为 200×128，取横坐标 0 和 104 开始的两块 96×64 画面，二者各自 24576 个通道值都与第 25 帧相同。整个窗口也与上一次采样相同。用例在左侧图层比较时中止。

同步影片命令已经写入图层，但外层脚本结束后才有正常的窗口提交机会，脚本可以先输出完成消息。现有附件不能区分当时是还没提交窗口，还是浏览器尚未更新 [OffscreenCanvas 对应的页面画布](https://html.spec.whatwg.org/multipage/canvas.html#the-canvas-element)。

1. [影片服务](../../src/engine/media/videos.ts)为命令返回的静止图层图片保留一次性序号和原来两个绑定的身份。[TJS](../../src/engine/tvp/video.ts)执行完原有回调后再交付序号。后续跳帧、重新打开、关闭、切换播放及失效会取消旧交付。回调解除或改换的绑定不会沿用。
2. [会话](../../src/engine/session.ts)根据仍可见的图层确定窗口，每个窗口只提交一次。沿用原有的画面版本和窗口接收判断。此时不重新进入 `onPaint`，不消费正常的窗口更新，也不等待当前脚本退出后才能完成的事件回执。连续播放保留原来的事件和回执机制。
3. 已成功提交的静止画面在 [Worker](../../src/workers/canvas-update.ts) 等到刷新回调之后的任务再继续脚本。暂停的标签页可能没有刷新，另设 64 毫秒定时器。不支持该接口时直接让出一次任务。退出时撤销等待。这个等待给浏览器更新画布的机会，无法证明显示器已经呈现该帧，忙碌时定时器也可能延后。
4. [集成用例](../../tests/integration/video-checkpoints.test.ts)覆盖两个输出窗口、无关窗口、回调中再次定位和解除绑定、拒绝提交和关闭影片。[Worker 调度](../../tests/conformance/window-surfaces.test.ts)覆盖正常刷新、丢失刷新、接口不可用及取消。[浏览器](../../tests/browser/avi-color.spec.ts)保留原来的取样和全画面比较，XVID 在第 80 帧之后再到第 25、50 帧，额外保存每次生产路径读回的像素。

| 第 294 批原始附件 | SHA-256 |
| --- | --- |
| Firefox 字体追踪 | `061cee2d6e498232ada6bd115f5e9c01e7cb52b6cf1deb0b5f86a84395c105bb` |
| `font-backend-result` | `8130d989e92f7b26ca2285bd05403358f37225b81d00faea0dc148fc7378fe77` |
| Chromium XVID 追踪 | `95d29555c2449977200c933fc2b1784dffd33ec07d412422cd26d487bbe1fb7f` |
| `avi-colors` | `5c08f40cc711c446674e7b18c2c605a39559d10b4d6d6fd954d1f23a84d4e571` |
| `avi-images.json.gz` | `abc46827cce32005251a7ca16110e3f9ba2927d4b42719e4c597b772bb5263e0` |

## 托管结果增量

延续[第 305 批记录](305-implicit-mp4-sample-addresses.md)。新收九份分组日志的构建、提交、运行号和首次尝试信息一致。开始与结束的用例身份都与计划一致，没有重试。下表只列这次新增的分组。

| 分组 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| 第 294 批 [Chromium 普通 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17390598795) | 463 | 1 | 0 |
| 第 294 批 [Firefox 普通 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17390658822) | 225 | 1 | 0 |
| 第 294 批 [Firefox 普通 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17391716149) | 233 | 0 | 0 |
| 第 294 批 Firefox 游戏库 [1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17390688661)、[2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806/artifacts/17391542289) | 244 | 0 | 0 |
| 第 274 批 [WebKit 普通 1](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17391542807) | 235 | 0 | 1 |
| 第 274 批 [WebKit 普通 4](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17391461980) | 215 | 5 | 0 |
| 第 274 批 [WebKit 普通 6](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17390727732) | 204 | 12 | 0 |
| 第 274 批 [WebKit 游戏库 2](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301/artifacts/17390528117) | 113 | 0 | 0 |

[第 294 批 Tests 378](https://github.com/fenghengzhi/krkr2-web/actions/runs/50664699806)普通浏览器累计 11/20 组，3439 项通过、7 项失败、5 项跳过。除上面两项，还有 Firefox 原始视频校准 1 项与切换标签页 4 项。游戏库收到 3/5 组，Chromium、Firefox 分别 244/244。每个浏览器都含 32 项自选入口和 50 项光盘启动。两种浏览器各 4 项原版存档、8 项多窗口、24 项影片配音选择通过。离线应用已收 46/46。仍缺 Firefox 普通第 3 组和 WebKit 普通、游戏库及离线应用。Node 集成作业取消和此前其他失败仍保留。

[第 274 批 Tests 358](https://github.com/fenghengzhi/krkr2-web/actions/runs/50282182301)提交 `339fecab`，普通浏览器累计 19/20 组，4922 项通过、147 项失败、6 项跳过，尚缺 WebKit 普通第 2 组。游戏库 5 组收齐，通过 680、失败 25。离线应用 68/68 通过。

- WebKit 普通 1 跳过旧文件系统目录元数据用例。普通 4 有 1 项多窗口重启失败，首次就绪后没有收到第二次就绪，并有连接被重置的记录。4 项原版存档都在点击 SDK 书签链接后等不到状态回显，另有清理失败。
- WebKit 普通 6 的四项带字幕及章节影片都报告 `Invalid MP4 chapter reference`。[第 286 批](286-kag-bookmark-returns.md)已修改样片生成方式。第 294 批 Chromium 和 Firefox 这四项各自通过，仍需 WebKit 验证。另有 4 项指定帧的时钟回读失败、3 项暂停事件与随后时钟不一致、1 项混合模式颜色检查未到达覆盖显示阶段。

取回时[第 305 批](https://github.com/fenghengzhi/krkr2-web/actions/runs/50689311676)提交 `be90281e` 尚在排队。第 275 至 283 批、第 295 至 304 批仍待调度。未执行、取消和缺少报告的项目不计为通过。
