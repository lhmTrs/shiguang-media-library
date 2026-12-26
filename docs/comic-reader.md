# 拾光漫画分镜使用说明

## 阅读漫画

1. 从左栏「项目设计和管理 → 漫画分镜」进入当前集正册最新版。切集用顶栏。另一个人刚提交时，正在看的页只出现新版提示，点了才换。切换版本时优先找同一张保留页，重画后找不到就停在同页码，超出末页就停在最后一页。
2. 左右键或在画面上滚动翻页，点「连续阅读」上下滑。复制本页会固定项目、正册或候选、整册版号、页码、阅读模式和对照栏。图下编号在图片之外。反馈时说「第 41 集，正册第 2 版，第 5 页，第 4 格」，或发本页链接。候选册还要带册名。
3. 「对照分镜」默认显示各页当时关联的分镜原稿。滚动左栏不会翻漫画，点镜头才跳到对应页。有格框时点镜头会框出对应格子，点格子会列出对应镜号。未画格框时可只关联页。切换到「整集现稿」能通读当前分镜，点镜头下方的页码回看该图。原稿和现稿可能不同。
4. 「追加一页」会把一张原图收纳到摄影照片并追加到当前册，自动形成一个新版。按图像文件内容复用，改名不重复传。查看历史版时，点「恢复此版」并确认会把这一版的整册页序另存为新版，后续版本仍可打开。
5. 空间问题需要独立判断时，发同一固定页及前后页，先各自看人物、视线、遮挡和运动方向，再在会话里交换判断。页说明默认收起。没有自动发起盲审、批注或完整性打分。漫画与分镜的定稿、视频生成分别处理。

## 主笔提交

在有权访问目标拾光服务的机器上，从仓库根用 node scripts/comic.mjs < request.json。默认本机 4317，可通过 PORT 选定本机端口，也可通过 SHIGUANG_COMIC_SOCKET 指向已有的授权 Unix 套接字。127.0.0.1 指当前机器，跨机时先核对目标库。原图由运行命令的机器读取。不要把会话凭据写进文件。

- 先用 {"action":"index","projectId":"项目 UUID"} 读 libraryId、版号、分镜 revision。项目 UUID 取网址中 /p/ 后一段。
- 用 {"action":"source","projectId":"项目 UUID","libraryId":"库 ID"} 取现行分镜。用 shots 中的 shot.id 关联，镜号只是当时的阅读顺序。
- 用 {"action":"read","projectId":"项目 UUID","libraryId":"库 ID","book":"main","version":2} 取固定版的页 ID、照片摘要、关联原稿和格子。省略 version 取最新版。默认省略说明，需要再传 includeNotes 为 true。用 action 为 image，传 projectId、libraryId 和 id（固定页 UUID），将标准输出重定向到新文件，即可核对原图。
- 每次新提交使用新的 requestId（UUID）。如果响应丢失，用完全相同的请求重试。冲突时先重读，不要只把 expectedVersion 加一强行提交。带镜头的新页要传画图所依据的分镜 revision。只交一页即可，不需要传整本。
- 新图用 file，复用既有页只给 id。shotIds 和 panels 可省略，格框 box 是原图左上角起算的 [x,y,宽,高]，都为 0 到 1 的比例。格子 ID 由不可变页 ID 和该页内的格序组成。改图或改关联时建新页。已复用的页保留旧分镜，不会自动改稿。

### 示例一　另建候选册

以下占位符要换成实际返回值。book 取小写英文、数字、短横或下划线，正册固定为 main。候选册和正册各自计版。

```json
{
  "action":"publish", "projectId":"项目 UUID", "libraryId":"库 ID",
  "book":"try-a", "title":"过桥试画", "expectedVersion":0,
  "revision":7, "requestId":"新的 UUID",
  "pages":[
    {"file":"A.png","panels":[
      {"box":[0,0,1,0.5],"shotIds":["镜13的ID","镜14的ID"]},
      {"box":[0,0.5,1,0.5],"shotIds":["镜14的ID","镜15的ID"]}
    ]},
    {"file":"B.png","shotIds":["镜15的ID","镜16的ID","镜17的ID"]}
  ]
}
```

### 示例二　把六页正册的第 4、5 页换成四页

start 从 1 开始，remove 按旧版页数计算。未写 start 时默认追加。候选只复用 A、B 两页，中间不重新上传。两端由主笔自行提供完整图片，系统不会裁掉原图的一部分或自动推断镜头。

```json
{
  "action":"publish", "projectId":"项目 UUID", "libraryId":"库 ID",
  "book":"main", "expectedVersion":1, "revision":7,
  "requestId":"另一个新 UUID", "start":4, "remove":2,
  "pages":[
    {"file":"前段.png","shotIds":["镜8的ID","镜9的ID","镜10的ID","镜11的ID","镜12的ID"]},
    {"id":"候选 A 页 UUID"}, {"id":"候选 B 页 UUID"},
    {"file":"后段.png","shotIds":["镜18的ID","镜19的ID"]}
  ]
}
```

提交回执含 book、version、pageIds、照片收纳结果和固定链接。读回该版核对页序和原图。每册上限 500 页，单图上限 25 MB，支持 PNG、JPEG、WebP、GIF。

## 数据与验证

- 整册版本仅存有序页 ID。页保留摄影照片 ID、内容摘要、关联镜头原稿和可选说明。原图独立保存在摄影照片。原图被移走、覆盖或删除后，会提示缺失或变化，不能凭数据库备份恢复图像。分镜备份包含漫画元数据，迁移还需单独保留照片和对应库记录。
- 照片收纳先于整册提交。若分镜或漫画恰好已更新，提交会失败，已收纳的照片仍可复用。不会替用户删除。
- 运行 npm run build 后，用 node --test tests/comic-revisions.test.mjs 和 node tests/comic-integration.mjs 做隔离验证。集成测试需要本地 Chrome 和 ffmpeg，使用临时目录、随机本机端口和合成图片。
