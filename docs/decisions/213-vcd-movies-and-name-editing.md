# 第 213 批　Video CD 过场与姓名编辑

## 打开 Video CD 的 DAT 影片

KRKR2 的 Windows 播放器把 `.dat` 选为 MPEG-1 Video CD。Web 版现已接入这一入口。对于 Windows 导出的 RIFF/CDXA 文件和保留原始 XA 扇区的 DAT，读取器从每个 2352 字节的 Mode 2 Form 2 扇区中取出 2324 字节用户数据，按 MPEG 字节位置读取与定位。来自浏览器文件的影片按需读取，已提取为紧凑 MPEG 的文件可直接进入解码器。[原版格式选择](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/krmovie/dsmovie.cpp#L1154) · [Windows CDFS 文件头](https://github.com/microsoft/Windows-driver-samples/blob/main/filesys/cdfs/cddata.c#L139-L165) · [扇区读取](../../src/formats/video/video-cd.ts) · [播放器接线](../../src/backends/video/legacy/convert.ts)

托管样本是一段 352×288、每秒 25 帧、带 MP2 立体声的 PAL 影片。验收比较紧凑流、裸扇区和 RIFF/CDXA 的样本数据，检查跨扇区定位，并由游戏脚本打开 DAT、播放和进入下一幕。本批覆盖游戏目录或归档里可读取的影片文件。从多轨 VCD 镜像挂载 XA 影片文件仍需另行实现。[独立样本](../../scripts/generate-vcd-video-fixtures.mjs) · [读取验收](../../tests/conformance/video-cd.test.ts) · [游戏过场验收](../../tests/browser/video-cd.spec.ts)

## 用软键盘纠正角色姓名

原版 KAG 的 `EditLayer` 在 `onKeyDown(VK_BACK)` 和 `onKeyDown(VK_DELETE)` 中删除选区或光标旁的字符。文本和选区都保存在游戏脚本里。网页用来接收输入的文本框通常为空，因此软键盘请求删除时，浏览器可能只发送 `beforeinput`，随后没有 DOM 内容变化。现在网页会将 `deleteContentBackward` 和 `deleteContentForward` 送给当前游戏窗口。同一个物理按键已经送达时会去重；输入法仍在选字时，由输入法处理自己的删除动作。[浏览器输入实现](../../src/backends/input/browser.ts) · [W3C 编辑事件定义](https://www.w3.org/TR/input-events-2/#interface-InputEvent)

托管游玩用例用原版姓名编辑框输入 `ALICXEX`，通过两次删除把名字改成 `ALICE`，再确认、存档和重开读档。该用例在桌面浏览器中发送软键盘使用的 DOM 编辑事件。实体手机输入法仍待设备验收。[姓名与书签路线](../../tests/browser/kag-name-focus.spec.ts) · [窗口路由和按键去重](../../tests/conformance/browser-input-coordinator.test.ts)

## 取回的 Firefox 结果

第 200 批 Firefox 第 2 分片共 376 项，370 项通过、6 项失败。该分片的 56 项 KAG 与存档用例、32 项旧影片用例均通过。四项章节按钮命中失败和一项菜单快捷键名称失败已有第 210 批修订。另一项在缩小视口后右键点击 `(470,310)`，菜单仍未关闭。历史记录没有保存该点实际命中的元素。[第 200 批 Firefox 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323880329) · [第 210 批修订](210-text-hit-masks-and-event-actions.md)

菜单验收现在先确认旧坐标是否落在本次弹出菜单的背景上。只有旧坐标无法命中时，才改用菜单下方经过命中检查的空白位置。验收仍通过真实右键关闭菜单，并核对返回的窗口和请求编号。[菜单验收](../../tests/browser/menu-modal-host.spec.ts)

本次核对时，远端分支仍在第 206 批提交 `be3c897`，GitHub 拒绝了 SSH 推送认证。第 207 至 213 批的修改均待 GitHub-hosted Actions 验证。
