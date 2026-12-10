# 第 210 批　文字按钮的命中遮罩与定时事件

## 字母空白处的点击

第 200 批 Chromium 第 2 分片中，四条章节路线都停在第一个按钮。浏览器记录显示鼠标点到了画布，游戏却在按钮局部坐标 `(40,30)` 读到遮罩 0，`getLayerAt` 也没有命中按钮。四份画布在该点的 RGBA 均为 `[33,65,97,255]`，与同一行远离文字的按钮底色相同。第 204 批为该场景保留了标签下的整块按钮遮罩。本次还修订了普通字体在允许修改遮罩时的绘制行为。[四条玩家路线的原报告](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323880211)

原版 Windows 的 `dfOpaque` 在文字不透明度为 255 且 `holdAlpha=false` 时按字形覆盖程度衰减目标遮罩。未落墨处保留原值，完全落墨处降为零。此前普通宿主字体只要字框与图层相交，整块遮罩都会被清零。新实现保留宿主的 8 位字形边缘，并在原生 65 级对应的采样值上复现整数衰减。托管用例核对半覆盖、重复绘制、裁切和低不透明度，另用实际字体绘制一个 `O`，由鼠标点击两侧笔画之间的空白并检查游戏收到的坐标。[原版绘字实现](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/IA32/colormap.nas#L70) · [文字合成](../../src/engine/graphics/bitmap.ts) · [点击验收](../../tests/browser/layer-color-opacity.spec.ts)

## 定时器和异步触发器的回调参数

原版 `Timer` 和 `AsyncTrigger` 调用作者注册的动作时，每次都传入一个新字典。动作可通过 `event.type` 区分 `onTimer` 与 `onFire`，并通过 `event.target` 操作触发它的对象。例如，一次性倒计时可在回调中关闭自己的定时器，再排队确认章节选择。此前 Web 端调用动作时省略了这个参数。本批修订默认、具名和直接函数回调，验收覆盖事件来源、对象身份、返回值和正常排队调用。[原版 Timer](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/TimerIntf.cpp#L160) · [事件入口](../../src/engine/tvp/events.ts) · [源码与字节码验收](../../tests/integration/event-actions.test.ts)

浏览器路线用真实剧情链接启动 400 毫秒倒计时，经过两次回调后选择第 7 章并保存。玩家切换到另一章节后读档，还要在重启游戏后再次读回相同的书签，确认倒计时没有被重放。[KAG 游玩验收](../../tests/browser/kag-event-actions.spec.ts)

## 托管结果

第 200 批 Chromium 第 2 分片共 376 项，371 项通过、5 项失败、0 项跳过。该分片的 56 项 KAG 与原生存档验收均通过。除四项文字按钮失败外，另一项菜单验收在绑定快捷键后仍用旧名称寻找按钮。原页面记录的可访问名称为 `Choose 11 Alt+X`，已按该名称核对焦点，并单独检查菜单标题和快捷键提示。[历史作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323880211) · [菜单验收](../../tests/browser/menu-modal-host.spec.ts)

第 207 至 210 批尚待 GitHub-hosted Actions 验证。本次检查时，远端分支仍在第 206 批提交 `be3c897`，SSH 推送认证被拒绝。
