# 第 203 批　Nero 游戏光盘、姓名输入与过场定位

## 从 Nero 光盘镜像进入游戏

玩家现在可以直接选择单区段 Nero NRG 镜像启动游戏，也可以在 ZIP 内指定 `release.zip>Story.nrg`。游戏能按卷标找到光驱、读取镜像里的 XP3、切换盘片，并通过 `CDDASoundBuffer` 按轨号播放配乐。游戏库沿用已有的项目与光盘身份保存书签。[启动盘选择](../../src/engine/storage/boot-disc.ts) · [光驱与音轨绑定](../../src/engine/storage/cdda.ts)

读取器从文件尾读取旧版 NERO 或新版 NER5 索引，按每一轨的字节起点、扇区几何与录制间隙读取数据。支持 DAOI、DAOX、TINF、ETNF 和 ETN2 单区段轨道表。连续的数据轨可向过场播放器提供底层 Blob 切片。每扇区附带 96 字节子通道时，读取器只交付主通道。数据轨内的普通文件沿用现有 ISO 9660、Joliet 和 UDF 支持范围。[libMirage 对 NRG 轨道的解释](https://github.com/cdemu/cdemu/blob/7e54116abe60a167aaff0385e9fff48e414e2a24/libmirage/images/image-nrg/parser.c) · [NRG 读取器](../../src/formats/disc/nrg.ts)

托管验收包含两份独立制作的原版 KAG 启动 ISO，分别装入带音轨的 NRG。玩家可进入章节、保存、换盘、从游戏库重开并恢复同一份书签。音轨另有左右声道逐采样、跨循环边界和暂停验收。独立参考使用 libcdio 项目的两份正常镜像，检查 DAO 音轨及其间隙、XA 格式的卷标与文件内容。新增用例等待托管执行。[KAG 启动与书签验收](../../tests/library-browser/disc-boot.spec.ts) · [音轨与换盘验收](../../tests/integration/nero-game.test.ts) · [libcdio 的参考目录](https://github.com/libcdio/libcdio/blob/0451033ae49d34810c8c54c9fa17d3614899e877/test/videocd.right)

## 在原版 KAG 的姓名框里直接改名

原版 KAG 的 `[input]` 最终调用 VCL 的单行输入框。新对话框出现时会选中默认姓名，玩家直接打字即可替换。输入期间暂停、恢复或从子对话框返回时，会恢复玩家当时的光标与选区。验收要求玩家键入的姓名精确匹配才进入下一章，随后检查取消改名、保存、读档及重启后的书签内容。[原版输入函数](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/base/win32/SystemImpl.cpp#L58) · [VCL AutoSelect](https://docwiki.embarcadero.com/Libraries/Florence/en/Vcl.StdCtrls.TCustomEdit.AutoSelect) · [KAG 姓名与读档验收](../../tests/browser/kag-input-name.spec.ts)

## 过场定位

分片 MP4 已能读出完整时间表时，浏览器的可定位范围有时仍只覆盖开头。此前游戏请求跳到第 3 秒，若浏览器当时只公布了前 1 秒，播放器可能把目标提前改成第 1 秒。此次让播放器等待索引覆盖目标，再按原有的时钟与画面要求确认定位。浏览器已把时钟更新为目标、但仍在定位时，也要等当前操作完成。[过场时间与可定位范围](../../src/backends/video/browser/clock-seek.ts) · [播放器定位](../../src/backends/video/browser/host.ts)

托管场景控制已公布索引的长度，让播放器通过时间和帧号定位到同一段蓝色画面，并与浏览器解码器的完整图像逐像素比较。还会在等待期间再次定位或关闭影片，检查旧请求是否会覆盖新操作。[浏览器过场验收](../../tests/helpers/web-video-lifetime.ts)

第 190 批 Firefox 游戏库验收成功从 144 MiB 的 XP3 恢复并显示游戏菜单，随后报告画面定位超时。原报告缺少打开、暂停、换轨和定位各自的完成记录。本批分别记录这些步骤，并保留解码器的媒体事件、呈现回调和画面，继续核对第 3 秒的时间和选中视频轨的像素。[原失败作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48195012058/job/147973735464) · [游戏库过场验收](../../tests/library-browser/video-large-file.spec.ts)

## 已取回的托管结果

第 191 批生产构建通过。游戏载入、焦点和声音作业的 11 份报告共 268 项，全部通过。Chromium 第 3 分片共 332 项，330 项通过，2 项失败。失败的两种后端都已从远程包进入章节并保存，服务器的三次分段响应覆盖了游戏实际读取的内容。旧验收要求请求次数大于三。第 192 批已经改为检查实际传输范围与日期条件，仍待结果。取回时第 192 至 202 批仍在排队。[生产构建](https://github.com/fenghengzhi/krkr2-web/actions/runs/48197036028/job/148014349288) · [游戏加载与播放](https://github.com/fenghengzhi/krkr2-web/actions/runs/48197036028/job/148015564502) · [Chromium 分片](https://github.com/fenghengzhi/krkr2-web/actions/runs/48197036028/job/148015564961)

第 203 批实现提交 `52fa5d8` 已在 GitHub-hosted Actions 登记，初始状态为 `Waiting`。下次运行时取回结果。[第 203 批托管验证](https://github.com/fenghengzhi/krkr2-web/actions/runs/48223607097)
