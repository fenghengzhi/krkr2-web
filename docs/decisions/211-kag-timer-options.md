# 第 211 批　用 KAG 标签设置剧情倒计时

剧情作者可以把等待时间写在 KAG 标签上，例如 `[courierwait delay=400]`。宏收到的 `mp.delay` 是字符串。此前直接把它赋给 `Timer.interval` 时，Web 宿主只接受数值，剧情可能在启动倒计时时中断。现在脚本先按原版 TJS 规则转换参数，再交给调度器。等待时间保留小数，容量和模式取整数，启用开关和异步触发器的缓存开关使用 TJS 的布尔转换。[原版 Timer 属性](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/utils/TimerIntf.cpp#L185) · [Web 事件对象](../../src/engine/tvp/events.ts)

游玩用例从菜单链接进入等待场景，由剧情宏传入倒计时和触发器选项。验收要求游戏自行进入第七章，玩家能保存路线、更换章节，并在重启后读回同一份书签。集成用例还区分字符串 `"0.5"` 和实数 `0.5` 在触发器缓存开关上的效果。第 207 至 211 批等待托管验证。[剧情路线](../../tests/helpers/event-actions.ts) · [浏览器验收](../../tests/browser/kag-event-actions.spec.ts) · [事件回归](../../tests/integration/event-actions.test.ts)

## 已取回的 WebKit 结果

第 200 批 WebKit 第 2 分片共 376 项，339 项通过、37 项失败。该分片的 56 项 KAG 和原生存档用例全部通过。失败项包括 4 项章节按钮命中和 1 项菜单名称检查，第 210 批已提交本地修订，仍待重跑。[历史作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323880548) · [第 210 批说明](210-text-hit-masks-and-event-actions.md)

其余 32 项失败均涉及旧格式影片。24 项超过颜色差阈值，4 项 WMV1 开片超时，4 项 VC-1 定位超时。本报告记录的是第 200 批的运行结果，这些影片在当前版本上的表现仍需托管验证。[历史作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323880548)
