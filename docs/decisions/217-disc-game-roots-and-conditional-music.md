# 第 217 批　从光盘继续游戏与条件配乐

## 让启动脚本回到自己的项目目录

玩家直接填写 `D:/DiscGame/data.xp3>startup.tjs` 时，该地址同时指明了光盘、项目包和启动脚本。此前自动识别会把盘根当作工作目录。这样即使读到了脚本，原版 KAG 也可能找不到程序旁的 `patch.xp3`、配置和后续章节。现在先按盘内完整路径找到 XP3，再分别设置程序目录和归档工作目录。单独选择命名 XP3 并把 `scenario/` 填为项目根时，播放器会在包内打开该目录。验收同时核对同名包位于另一目录、重新映射盘符及存档身份。[光盘项目选择](../../src/engine/storage/boot-disc.ts) · [入口解析](../../src/engine/storage/distribution.ts) · [项目及存档位置验收](../../tests/conformance/boot-project.test.ts)

有的发行包会将光盘放在 ZIP 内，另附说明文件。一起导入这些文件时，现在可以直接选择 `Media/boot.cue`。若多个包都包含所选光盘，玩家可以按完整发行包路径指定其中一份。浏览器验收使用分卷 ZIP、包内的 CUE 和包外的说明文件，实际点击进入章节、保存进度，刷新后从游戏库读回原存档。[多发行包和盘符验收](../../tests/conformance/disc-distribution.test.ts) · [原版 KAG 游玩验收](../../tests/library-browser/disc-boot.spec.ts)

还有一种游戏能在首次导入时运行，刷新后却报项目目录不存在。盘中的 `DiscGame/data/` 只有子目录，入口藏在 `scenario/boot.tjs`；重开时只列出直接子项，原先从文件名反推目录的办法漏掉了这个真实目录。现在项目选择会接收光盘文件系统实际列出的目录。托管制盘为这条路线单独制作 Joliet 镜像，再从镜像独立提取输入文件。浏览器验收使用原版 KAG 菜单保存章节，从游戏库重开后核对存档字节，并点击读档恢复进度。[制盘步骤](../../scripts/generate-boot-disc.mjs) · [项目选择](../../src/engine/storage/project.ts) · [游戏库验收](../../tests/library-browser/disc-boot.spec.ts)

## 游戏脚本改变配乐分支

使用普通 WAVE 配乐的游戏可以在剧情变化时写入标志位，由 SLI 文件选择接下来播放的乐句。原引擎在开始播放时先填充缓冲，脚本随后改动标志位时，已经解码的乐句仍会先播完。现在由游戏脚本直接控制的条件跳转也使用这一队列。验收检查暂停起播、恢复、定位和重播，并对照左右声道采样与实际听到的标签。本批覆盖未使用平滑跳转或滤镜的普通 WAVE。[原版起播顺序](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L2798) · [配乐采样验收](../../tests/conformance/wave-conditional-unit.test.ts) · [浏览器播放验收](../../tests/browser/wave-conditional-unit.spec.ts)

新用例让一段 8 kHz 配乐暂停起播，由脚本把标志从 0 改为 1，再让玩家恢复播放。验收要求前五次听到旧乐句的标签，随后才听到新乐句，并比较对应时间段的录音频率。原版 SDK 对照单独记录最先播放的乐句、标志值和播放状态。[原版 SDK 对照](../../tests/probes/sli-sdk.ts) · [游戏脚本](../../tests/helpers/wave-conditional-unit.ts)

## 托管验证状态

远端最近的提交仍为第 206 批 `be3c897`，该次托管运行已经结束，结论为失败。第 207 至 217 批等待推送和托管验证。[第 206 批运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/48229951649)
