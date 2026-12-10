# 第 219 批　Zstandard 游戏包、窗口焦点和配乐定位

## 打开采用 Zstandard 的游戏与书签

ZIP 读取器现在支持 Zstandard 方法 93 和旧方法号 20。两种写法可以包含相同的压缩帧。播放器和桌面书签导入器共用解码路径，因此原版 KAG 可以从这类发行包读章节，玩家也可以从备份中选择存档目录。读取使用固定版本 libzstd 的 WebAssembly 解码器，按 64 KiB 分段。单次整文件读取沿用 64 MiB 限额。更大的成员可以分段访问，第一次读取会先完成整条压缩流和 ZIP CRC 校验。支持连续帧，最大帧窗口为 64 MiB，共享解码堆上限为 128 MiB。需要外部字典的帧仍缺少字典来源。[ZIP 方法号](https://docs.python.org/3.14/library/zipfile.html#zipfile.ZIP_ZSTANDARD) · [帧解码](../../src/formats/zip/zstd.ts) · [固定源和编译参数](../../scripts/build-zip-zstd.mjs)

托管制包使用 Python 标准库生成并解出方法 93 的原版 KAG 发行包、桌面书签和超过 64 MiB 的资源。旧编号样本仅更换本地和中央目录中的方法号。独立验收用 `zipfile` 读取目录，再用 `compression.zstd` 解出旧编号成员的压缩数据，核对完整内容、长度和 CRC。验收还覆盖首次分段读取、取消后重读、连续帧和校验失败。游戏库路线要求玩家能保存章节、改变进度、刷新重开，再读回同一份书签。[独立制包与读回](../../scripts/generate-zstd-game-fixtures.py) · [格式及存档验收](../../tests/conformance/zip-zstd.test.ts) · [游戏库游玩验收](../../tests/library-browser/custom-entry.spec.ts)

有些发行包和书签备份使用 `.zipx` 扩展名。选择文件、从游戏库重开以及选择包内项目时，播放器现在都能把它交给 ZIP 读取器。分卷安装盘还要区分普通 ZIP 的 `.z01` 与 ZIPX 的 `.zx01`，同名两套分卷各用自己的末卷。形如 `.zipx.001` 的原始字节分卷按编号拼接。包内成员仍须使用播放器已支持的压缩方法。[WinZip 分卷命名](https://kb.winzip.com/hc/en-us/articles/55550889781012-Split-Zip-file-compatibility-information) · [分卷读取](../../src/backends/files/archive-volumes.ts)

## 返回游戏窗口后继续输入

切换到别的应用再返回时，网页可能一直可见，游戏的文本框也可能仍是文档当前的焦点元素。此前浏览器窗口失焦会清除游戏输入目标，回来时若文本框没有再次发出焦点事件，玩家就要额外点一下才能继续输入。现在顶层窗口重新获得焦点时，播放器会根据当前 DOM 元素恢复合格的游戏窗口。原版姓名输入验收在保持文本框和页面可见性的条件下触发顶层失焦与返回，再使用键盘编辑姓名、确认并读档。这里的焦点切换由浏览器验收主动触发，系统桌面切换仍需独立实测。[原版窗口焦点处理](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/visual/win32/WindowFormUnit.cpp#L2278-L2288) · [输入协调](../../src/backends/input/coordinator.ts) · [姓名与书签验收](../../tests/browser/kag-name-focus.spec.ts)

## 剧情脚本跳转正在播放的配乐

游戏可以先修改 WAVE 的播放位置，再设置 SLI 标志，决定接下来播放哪个乐句。原版在播放中定位时会先停止设备，把游标移到目标，再重新起播。这一步会预先解码四个八分之一秒的单元，因此紧接着设置的标志只影响后续解码。播放器现在也按这个顺序处理普通条件配乐。流式资源要等目标乐句就绪后才提交新游标，期间其他声音可继续播放。暂停或停止时定位仍沿用相应的播放状态。[原版播放中定位](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/win32/WaveImpl.cpp#L2996-L3004) · [混音实现](../../src/engine/media/mixer.ts) · [音频验收](../../tests/conformance/wave-conditional-unit.test.ts)

游玩验收从一个正在循环的静音乐句跳回曲首，随后立即修改剧情标志。在这个 8 kHz 样例中，前 4,000 帧包含五次旧乐句，之后才应听到新乐句。验收分别检查原版 SDK 的首个标签、模拟器输出的左右声道采样，以及浏览器实际录音的频率。[原版 SDK 对照](../../tests/probes/sli-sdk.ts) · [引擎采样验收](../../tests/integration/wave-conditional-unit.test.ts) · [浏览器录音验收](../../tests/browser/wave-conditional-unit.spec.ts)

## 取回的托管结果

第 200 批 Firefox 第 3 分片的八项双音轨换轨验收中，两项通过，六项失败。在本次复核的编号影片里，切换音轨后的候选播放器已进入播放状态，可定位范围也已覆盖整段影片，但播放到片尾仍未收到首个呈现帧回调。历史记录不足以判定原因，这六项继续保留为失败。[第 200 批 Firefox 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48216440709/job/148323880304)

远端最近提交仍是第 206 批 `be3c897`，该次运行失败。第 207 至 219 批等待推送和托管验证。[第 206 批运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/48229951649)
