# 第 215 批　导入 Windows 存档、鼠标返回窗口和光盘过场

## 从同一目录恢复全部存档

旧 ZIP 更新过几次后，缩略图槽可能保存在 `Savedata/`，而全局记录或玩家笔记保存在 `savedata/`。原生存档导入器现在把这些目录显示为一个选项。它按路径段比较目录名，按每个成员自己的目录边界取出相对路径，保留文件名和内容。若选中的两份文件在存档目录里实际重名，仍会报告冲突。托管验收在游戏暂停时导入整组存档，用原版 KAG 读回，再从游戏库重开。[导入实现](../../src/player/native-saves.ts) · [目录与重名验收](../../tests/conformance/native-saves.test.ts) · [游戏读档与重开](../../tests/library-browser/native-save-drop.spec.ts)

## 鼠标返回游戏窗口

Windows 版 KRKR2 收到游戏窗口的鼠标进入通知后会投递 `Window.onMouseEnter()`。网页原先只向游戏窗口报告离开，现在鼠标从外部返回游戏画布时也投递进入事件。鼠标在同一画布上的两个图层间移动，仍由图层接收各自的悬停事件。托管浏览器验收让玩家移入、离开再返回，检查回调顺序和窗口重新绘制的状态栏颜色。窗口与 Worker 的输入协议为 76。[原版窗口事件](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L2122) · [浏览器输入](../../src/backends/input/browser.ts) · [联动验收](../../tests/browser/input.spec.ts)

## 从 MODE2/2336 光盘镜像播放过场

这类 BIN 保留原始扇区的后 2336 字节。从 `D:/MPEGAV/AVSEQ01.DAT` 读取时，Web 版会按 CUE 轨道位置补回同步字节、以 BCD 表示的分秒帧地址及 Mode 2 标志。原有的 XA 子头、影片载荷和校验字节直接取自镜像。普通首轨的首个数据扇区地址是 00:02:00，每秒 75 帧。映射区分已写入 BIN 的 INDEX 00 和只占光盘时间的 PREGAP，也按各轨的扇区宽度计算文件偏移。若前置音轨采用独立编码且其时长未知，短扇区的绝对地址仍无法还原。[libcdio 的扇区地址转换](https://sources.debian.org/src/libcdio/2.1.0-2/lib/driver/sector.c/) · [CUE 轨道类型](https://www.gnu.org/software/ccd2cue/manual/ccd2cue.pdf#page=30) · [轨道读取](../../src/formats/disc/cue-sectors.ts)

托管制盘步骤用相同的 PAL 影片分别生成 2352 和 2336 字节两版，保留各自的 BIN、作者 CUE 和验证记录。播放器按 CUE 声明的扇区宽度读取。若作者把短扇区文件标成 2352，验收另存一份只校正 TRACK 模式的 CUE，并记录这个差异。验收比较经过游戏盘符打开的完整 RIFF/CDXA 字节，并检查游戏从短扇区版本打开影片、跳转、播放和继续剧情的过程。[制盘步骤](../../scripts/generate-vcd-disc-fixture.mjs) · [文件字节比对](../../tests/conformance/video-cd.test.ts) · [浏览器验收](../../tests/browser/video-cd.spec.ts)

## 本轮取回的历史结果

第 200 批的 WebKit 游戏库日志按顺序记录了 134 项通过，包括全部四项备份迁移。该作业已取消，计划中的最后六项缺少结果。第 207 至 215 批仍待推送和托管验证。[历史 WebKit 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323880365)
