# 第 208 批　发行包、图层尺寸与章节读档

## 发行包的当前目录

有些 ZIP 包含显式的 `./` 目录项，随后是同一目录下的启动脚本或 XP3。此前读取中央目录时，`./` 被作为资源名交给路径检查，游戏在列出之前就报空路径。本批识别只代表当前目录的空目录项。托管用例用 Python 标准库独立制片，并从包含原版 KAG 的发行包走完选择、保存到库和刷新重开。[ZIP 目录读取](../../src/formats/zip/archive.ts) · [独立制片验收](../../tests/conformance/zip-directories.test.ts) · [游戏库路线](../../tests/library-browser/combined-launcher.spec.ts)

## 图像尺寸与点击范围

原版 KAG 的背景、历史和消息图层都会调用 `Layer.setSizeToImageSize()`。原生实现直接用位图的宽高设置图层。此前 Web 版本会调用子类覆盖的 `setSize` 或尺寸 getter，可能留下错误的绘制和点击范围。现在读取实际位图，并沿用正常调整尺寸时的窗口更新。源码和字节码用例核对图片末端像素、内外两个命中坐标和图像偏移。[原版实现](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/LayerIntf.cpp#L7045) · [图层验收](../../tests/integration/layer-set-pos.test.ts)

`setSize`、`setImageSize` 和 `setImagePos` 在参数不全时会报告脚本可本地化的参数数目错误，保留画面和图层范围。参数齐全时按原版 32 位整数转换尺寸和坐标。[脚本入口](../../src/engine/tvp/layer.ts)

## 菜单按键与重开读档

Firefox 的键盘事件有时把分号、等号和减号报告为 59、61 和 173。KAG 游戏和菜单使用 Windows 虚拟键。本批在浏览器输入入口转换这些事件，同时辨别独立的静音键和数字键盘。托管用例通过 `Ctrl+;` 打开原版 KAG 历史画面，再按 Esc 返回原章节。[MDN 键码表](https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent/keyCode) · [Windows 虚拟键表](https://learn.microsoft.com/en-us/windows/win32/inputdev/virtual-key-codes) · [键盘转换](../../src/backends/input/browser.ts)

第 200 批 Chromium 浏览器第 1 分片有 374 项通过、8 项失败。四条键盘菜单路线均已写入书签，重开游戏后「载入」槽却被禁用。原版 KAG 构造窗口时已经根据存档名称读取索引，夹具此前在 `AfterInit2.tjs` 才设置名称。本批将存档配置移到窗口创建前，重开时核对实际槽位、菜单状态和剧情。[Chromium 历史报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323880085) · [KAG 配置](../../tests/helpers/kag-menu-access.ts) · [玩家验收](../../tests/browser/kag-menu-access.spec.ts)

同分片还有一项竖排删除线和阴影的像素比较失败，首个差异在返回图像内部，红通道期望 203、实际 202。新的失败附件记录整幅图的差异范围、各颜色通道和首个差异周围的两份像素数据，继续按原有逐字节条件验收。[字体渲染验收](../../tests/browser/font-backend.spec.ts)

## 光盘配乐与双语影片

第 200 批同一 Chromium 分片还记录了三次 MP3 光盘配乐跳转后的短暂停顿。三份原始录音都在下一页前两帧停下，连续 674 帧的左右声道均为零，约 15.3 毫秒。新页到达后播放器从原位置继续。此前跳转时已预备半秒数据，但正常播放的预读窗口在进入下一页前没有给这些读取留足时间。[Chromium 原始录音和事件报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323880085) · [MP3 光盘玩家路线](../../tests/browser/cdda-mp3.spec.ts)

本批让顺序播放的虚拟光盘音轨沿用 Wave 的有界预读。在 44.1 kHz 下可提前读取约一秒数据。曲尾同时准备循环开头时，所有页仍须放得进每个声音的 16 页缓存。托管验收比较慢速分页时实际输出的 PCM，并在游戏配乐录音中检查静音缺口。[混音器](../../src/engine/media/mixer.ts) · [跳转与读页验收](../../tests/conformance/audio-source-seek.test.ts)

第 200 批 Firefox 浏览器第 3 分片有 374 项通过、10 项失败。12 项 AAC 选轨通过。4 项双语影片已记录玩家选择了第二条配音，后续音频观测却在等待画布滚动时超时。修订后的验收检查画布的实际可见范围，越界时滚回，再继续测量音频频率、时钟和画面。另 6 项未取得首帧呈现通知，原因仍待确认。[Firefox 历史报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323880304) · [影片声音和画面验收](../../tests/browser/video-audio-tracks.spec.ts)

第 207 批和本批的改动均待 GitHub-hosted Actions 验证。本次推送时，SSH 公钥认证被拒绝，HTTPS 未取得凭据。查询远端分支时仍指向第 206 批的 `be3c897`。
