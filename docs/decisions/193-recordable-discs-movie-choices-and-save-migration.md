# 可记录光盘、影片选择区与存档迁移

## 从刻录盘启动

有些 CD-R 或 DVD-R 把更新后的章节目录写到光盘末端。UDF 虚拟分配表（VAT）记录当前目录和文件所在的扇区。播放器现在能读取 UDF 1.50 的表尾格式和 2.x 的表头格式。它从已记录区域末端取得当前表，按需读取游戏内容，并在游戏按卷名找盘时使用更新后的卷名。可用表既能内嵌在文件条目中，也能分散在物理分区的多个区间中。[UDF 1.50 规范](https://ecma-international.org/wp-content/uploads/ECMA_TR-112-6_1st_edition_december_2023.pdf) · [UDF 2.01 虚拟分配表](https://ecma-international.org/wp-content/uploads/ECMA_TR-112-4_1st_edition_december_2023.pdf#page=39)

当前支持只读、2048 字节逻辑块的镜像，单张分配表上限为 64 MiB。托管验收包含两类数据。第一类用独立的 `mkudffs` 制作 UDF 1.50 和 2.01 镜像，以 `udfinfo` 和 Linux 只读挂载核对实际卷名与根目录。第二类包含启动脚本、章节与历次刻录的内容，验收检查播放器能从最新目录读章并写出书签。本批提交时上述验收均待运行。[分配表读取](../../src/formats/disc/udf-vat.ts) · [独立制盘对照](../../tests/conformance/udf-vat-reference.test.ts)

## 游戏入口与影片上的选择

发行包内可能同时包含正篇和工具示例。玩家把入口设为 `boot.tjs` 时，自动识别会优先选取实际含有该文件的候选目录。验收使用带平级示例的发行包，核对正篇能启动、写书签，加入游戏库后还能重开读档。[发行包选择](../../src/engine/storage/distribution.ts) · [游戏启动验收](../../tests/integration/zip-custom-entry.test.ts)

游戏可以在影片图层上指定可点击的区域，并限制字幕的绘图范围。此前每帧到达都按重新载入整张图像处理，会清掉这些区域。现在同尺寸帧只更新主画面，影片尺寸变化时按普通图层的缩放尺寸规则调整配套像素平面。验收通过图层点击、暂停、定位和循环播放，分别检查两个目标图层的可点击区域和裁剪范围。[影片图层更新](../../src/engine/scene/layers.ts) · [游戏操作验收](../../tests/browser/video-hotspots.spec.ts)

## 取回的托管结果

第 187 至 189 批 Chromium 游戏库报告的 138 项中，134 项通过。四项跨版本存档迁移都停在同一处。玩家选择浏览器备份格式时，ZIP 按钮已有 `hidden` 属性，但按钮的 `display: flex` 样式仍使它可见。现在只为可见按钮设置弹性布局。旧报告确认了新旧版本都能保存，未执行到迁移后的刷新读档。此次保留完整的迁移验收。[Chromium 游戏库作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48192809837/job/147930469417) · [跨版本存档验收](../../tests/library-browser/save-backup-migration.spec.ts)

同批 WebKit 离线应用有 20 项通过、1 项超时。失败用例已在关闭服务器后重开游戏、恢复旧日志并追加新日志，随后在关闭第二个浏览器时超过时限。本批将浏览器关闭放到测试清理阶段，功能断言保留原时限，清理失败仍会被报告。同批 Node 综合作业已取消。第 190、191、192 批取回时均在排队。[WebKit 离线作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48192809837/job/147930469622) · [Node 作业](https://github.com/fenghengzhi/krkr2-web/actions/runs/48192809837/job/147930468940)

第 193 批实现提交为 `1f57414ea8e2215d52f382ef9854721a1ed34148`。对应运行登记时为 `pending`。[第 193 批托管运行](https://github.com/fenghengzhi/krkr2-web/actions/runs/48201018897)
