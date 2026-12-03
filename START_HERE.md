# 拾光素材库：分享版使用说明

这是本机运行的素材管理与分镜设计网页，不是云盘。可以管理照片、视频、音乐、音效、标签、二级分类、重复音频和项目使用记录。

**不需要安装 MySQL。新安装默认使用内置 SQLite，首次启动是空素材库。**

分享包包含源代码、已构建网页和安装说明，不含原作者的素材、数据库、密码、API Key、缓存或操作记录。不是免安装二进制 App，也不是已有素材库的备份。

## 方式 A：普通电脑安装，推荐

1. 完整解压 ZIP，不要直接在压缩包里运行，也不要只打开 `dist/index.html`。
2. 安装 [Node.js 22.x](https://nodejs.org/en/download/archive/v22)。本版按 Node 22 验证，不建议直接换成其他大版本。
3. Mac 双击 `启动分享版.command`；Windows 双击 `安装并启动.cmd`。首次需要联网下载 npm 依赖，完成后打开本机浏览器。
4. 终端用户也可以在解压目录运行：

```sh
npm run setup
npm start
```

`setup` 会重新构建当前源码，已有旧网页也会更新；构建失败会停止，不能跳过错误继续启动。Windows 新建文件夹会提前拒绝设备保留名、非法字符和尾点/尾空格；不会批量改写已有目录名称。Windows 实机验证仍需单独完成。

上面的 `npm start` 指**分享包**。维护者原始源码的 `npm start` 保留旧库启动方式，原始源码要测试隔离分享模式请用 `npm run portable`。可检查 `SHARE_PACKAGE.json` 判断是否为分享包。

地址通常是 `http://127.0.0.1:4317/`。端口占用会使用下一个端口，请看终端实际输出。关闭浏览器不会停止后台服务。栏目网址支持刷新和前进后退；「界面设置 → 浏览器记忆」可控制上次栏目、侧栏展开状态及显示/搜索偏好，素材目录也可折叠。

```sh
npm run doctor
npm run stop:portable
```

`doctor` 只检查环境，不安装系统软件、不连接或打印 MySQL 密码。Windows 后台实例可用 `stop:portable`：同源本机会话核对实例后申请正常关闭，只有资源收尾及签名回执读回通过才显示已停止；未确认时保留现场，不强制结束。`portable --foreground` 仍拒绝启动，请用后台方式。不要用强制信号、taskkill 或 PID 消失代替安全结清证明。非 Windows 沿用原停止路径，但本轮没有将其验证为完整安全关闭。

Mac 若提示没有执行权限，可在此目录运行 `chmod +x ./启动分享版.command` 后再打开；不要为此关闭系统安全设置。

### 媒体工具

| 工具 | 是否必须 | 缺少时的影响 |
|---|---|---|
| Node.js 22 + npm | 普通安装必须 | 无法启动 |
| SQLite | 已随依赖提供 | 不用单独安装，也不用安装 MySQL |
| FFmpeg、FFprobe | 媒体库强烈建议 | 波形、媒体参数、缩略图和兼容预览可能失败；标签、项目、普通文件索引仍可用 |
| ExifTool | 建议 | 可能读不到照片/视频内嵌拍摄日期 |
| macOS Command Line Tools | Mac 可选 | 无法编译废纸篓组件时，删除功能安全禁用 |
| OpenAI API 额度 | 可选 | 不影响本地整理；ChatGPT Plus 不等于 API 额度 |

视频收纳、分镜视频探测使用 `MEDIA_STORYBOARD_FFPROBE`。可明确设为 ffprobe 可执行文件的绝对路径；显式配置优先，配置失效时不会静默换另一个工具。未配置时先检查程序目录 `tools/ffprobe`（Windows 为 `tools/ffprobe.exe`）和平台常见安装位置：Mac 的 `~/.local/bin`、`/opt/homebrew/bin`、`/usr/local/bin`、`/usr/bin`，Linux 的 `/usr/local/bin`、`/usr/bin`。最后查找当前启动进程继承的 PATH。不会扫描整个磁盘、安装依赖或修改全局 PATH。桌面双击、便携启动和交互终端可能继承不同环境，不保证读取 shell 配置。

Mac/Linux 可在本次启动前使用 `MEDIA_STORYBOARD_FFPROBE="/绝对路径/ffprobe" npm run portable`；Windows PowerShell 先设置 `$env:MEDIA_STORYBOARD_FFPROBE='C:\工具目录\ffprobe.exe'` 再 `npm run portable`。只在用户正常停止旧实例后重新启动；不要为应用配置强杀旧服务。服务启动时解析并固定绝对路径，执行版本自检。失败时，启动日志和网页会提示修法，依赖探测的操作会提前返回错误，其他素材功能可照常使用。`/api/session` 的 `probeTool` 返回路径、状态和版本。`npm run doctor` 使用同样的定位和版本检查。本轮未做真实 Windows 实机验证。

文件任务回执在目录持久化确认后才调度。提交已确认但临时文件清理失败不再当成未接收；目录同步等结果未知仍需按原请求编号核对，不自动继续或重放。历史 failed 若符合页面的“已处理”条件可收起，保留原结果；unknown 仍不能标记已处理。不能仅凭相同文件摘要，把早期失败或待核回执改成成功，也不会自动清理旧回执或临时文件。


已安装 Homebrew 的 Mac 可运行 `brew install ffmpeg exiftool`。Debian/Ubuntu 可运行 `sudo apt-get install ffmpeg libimage-exiftool-perl`。Windows 请从 [FFmpeg 官方下载入口](https://ffmpeg.org/download.html) 和 [ExifTool 官网](https://exiftool.org/) 安装并加入 PATH，再重新打开终端。不要执行陌生来源的一键安装脚本。

如果 `npm ci` 报原生模块编译错误，先确认 Node 是 22，且没有复制其他电脑的 `node_modules`；再按错误安装本机编译工具（Mac Command Line Tools、Linux 的 Python3/make/g++、Windows 的 Python/Visual C++ 构建工具）。使用 `node scripts/setup.mjs --reinstall` 重装依赖。

## 添加素材

打开“添加素材目录”，选择目录类型。Mac 和 Windows 原生运行时可点击“选择文件夹”；Windows 使用系统自带 Windows PowerShell / WinForms，不需要另装选择器。取消选择不会登记或扫描目录。若系统组件被组织策略禁用、窗口不可用，或运行在容器中，仍可在“素材文件夹绝对路径”填写目录并点击“添加路径”。例如 Mac `/Users/你的用户名/Movies/素材`，Windows `D:\素材\音效`。Windows 原生弹窗代码已加入，尚未在真实 Windows 桌面验收；不要据此视为全部 Windows 功能已通过。

只扫描主动添加的目录，不扫描整台电脑。音乐目录请明确选“音乐”，音效目录选“音效”；不要为了省事添加整块系统盘。外接硬盘断开会保留离线记录，不会自动删除。

时间线的“成片设置”也提供 Mac / Windows 原生文件选择；能力未知、Linux 或容器环境会禁用选择按钮，仍可手填成片绝对路径。取消选择保留原关联、路径草稿和偏移，不保存；成功选择仍经过原成片文件与时间线校验。Windows / Mac 原生弹窗未在本轮实机验证，系统组件受组织策略限制时请使用手填方式。

## 项目资产库

在「项目设计和管理 → 项目资产」管理人物、多个造型及参考图片，以及场景、道具资料。支持从公共人物库或其他项目复制人物、改名导入、两级默认、归档恢复和编辑冲突提示。详见 [项目资产库](PROJECT_ASSETS.md)。资料共用当前SQLite/MySQL，图片复用素材库；分镜完整清单中的资产受保护、禁止归档，资料与名称仍可编辑；携带原始图片的资产包本期未提供。

## 分镜设计

同一次启动、同一个地址即可使用「项目设计和管理 → 分镜设计」，无需另开分镜服务。先选择普通项目，再用完整中文/标准 JSON 初始化；自动创建或复用人物、场景、道具。后续表格与详情编辑保存在当前SQLite/MySQL，支持连续镜头提示词及完整JSON导出。再次初始化覆盖全部分镜，不保留分镜历史；主题和布局由外层「界面设置」控制。详见 [分镜说明](STORYBOARD.md)。

## 提示词模板

同一地址的「项目设计和管理 → 提示词模板」提供模板编辑、多选输入、完整历史版本与回滚、删除恢复和备份。模板、草稿、生成记录跟随素材库当前 SQLite / MySQL，含创建和更新时间；使用说明见 [提示词模板](PROMPT_TEMPLATES.md)。已支持通过本机 Codex 选择模型和推理强度、流式图文回答与持续对话。需在运行服务的电脑安装并登录 Codex；不需要第二个端口，详见 [Codex 图文对话](CODEX_CHAT.md)。

## 数据位置与迁移

- Mac/Linux 普通分享模式：解压目录的 `data/`，首次启动自动创建；SQLite 文件为 `data/library.sqlite`。
- Windows 新装默认 `%LOCALAPPDATA%\ShiguangMedia`；若原解压目录有已确认的 `data/` 库，继续原库。两处都有有效库或标记无法核清时拒绝自动选择，须用 `MEDIA_DATA_DIR` 明确指定，不搬动、合并或删除库。启动、停止、doctor 共用此规则；下文的 `data/` 指实际所选完整数据目录。
- 分镜保存在当前数据库；`data/storyboards/` 仅为旧版保留目录。标准JSON用于目标项目初始化；分镜设置中的完整备份保留项目、分镜和资产编号，不含原媒体。分享包不包含使用者数据。
- 数据文件夹还包含预览缓存、操作记录、备份和本机加密密钥，不要随意分享。备份时先停止服务，再备份整个 `data/`，不要只复制一个运行中的 SQLite 文件。
- 可用 `MEDIA_DATA_DIR` 显式指定其他数据目录；它的优先级高于便携模式。交给 AI 时应提醒它不要擅自使用你现有库的目录。
- 移动整个程序目录前先停止服务。程序目录可移动，但素材路径仍是原来的绝对路径；换电脑后需要重新添加本机素材，旧路径不会自动变成新路径。
- 可选 MySQL 由使用者在“设置与缓存”自行配置；不要使用原作者账户。已有数据目录若配置了 MySQL，连接失败会明确报错，不会静默退回空 SQLite。不要删除配置来“修好”已有库。

## 方式 B：Docker，可不在宿主机安装 Node/MySQL/媒体工具

需要先安装并启动 Docker（包含 Compose）。这是可选配置：本次交付环境的 Docker 守护进程未启动，因此**仅校验了 Compose 配置，未实际构建/运行 Docker 镜像**。普通 Mac + SQLite 启动另有实际验收。

将 `.env.example` 复制为 `.env`，把 `MEDIA_SOURCE_DIR` 改成你明确允许容器读取的素材文件夹绝对路径；Windows 推荐 `D:/MyMedia`。如使用默认 `./media`，先在项目目录创建 `media` 文件夹并放入测试素材。

```sh
docker compose up --build -d
```

打开 `http://127.0.0.1:4317/`，添加素材路径时填**容器内路径 `/media`**，不是宿主机路径。端口 4317 被占用时先停止占用服务，或同步修改容器内 PORT、健康检查及端口映射；不要只改映射端口，否则现有会话/Host 校验会拒绝。

- 镜像内含 Node 22、FFmpeg、FFprobe、ExifTool，不含 MySQL 服务。
- 只发布宿主机 `127.0.0.1`，不要改成公网监听，也不要当成多用户服务器。
- 素材目录默认只读挂载；可加标签、分类和项目记录，但禁止原文件改名、移动、删除和恢复。
- 容器不能弹出宿主机文件夹选择器或打开宿主机访达；用 `/media` 添加目录。原文件定位请在宿主机完成。
- 数据在 Compose 命名卷 `shiguang_data`（实际卷名带项目名前缀）。`docker compose down` 保留数据；**不要使用 `docker compose down -v`，它会删除数据库卷**。
- Docker/Linux 中 HEIC/RAW 预览不保证成功；失败不影响索引和原文件。

停止：`docker compose stop`。查看启动日志：`docker compose logs --tail=100 app`，分享日志前注意隐藏本机路径和私密内容。

官方参考：[Docker Compose 挂载配置](https://docs.docker.com/reference/compose-file/services/)、[只读挂载](https://docs.docker.com/engine/storage/bind-mounts/)。

## 平台与测试边界

Mac 原生模式验证最完整。Windows 提供系统文件夹选择与手动路径添加，Linux 提供手动路径添加；本次未在真实 Windows/Linux 电脑完整验收。非 Mac 废纸篓禁用，Finder 名称仍沿用原界面。浏览器兼容不等于操作系统兼容。普通分享包初次安装需要联网，不包含 Node 安装器、npm 离线缓存或跨平台原生二进制。

完整功能说明见 `README.md`。交给其他 AI 时先让它读 `AGENTS.md` 和 `AI_HANDOFF.md`，不要把当前私人 `data/` 一起发给它。
