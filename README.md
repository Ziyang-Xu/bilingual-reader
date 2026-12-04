# 双语对照阅读器 · Bilingual Reader

把你自己的 PDF 和 EPUB 书，翻译成**保留原书排版**的中文对照版：左边是原书页面，右边是同一页的中文。译文放在原文段落所在的位置，两边滚动完全同步。鼠标悬停任意一句，另一侧对应的那一句同时高亮。全部在本机运行，翻译用本地的 TranslateGemma 模型。

A local, layout-preserving bilingual reader for your own PDFs and EPUBs. The left pane shows the original page and the right pane the same page with the text removed and the Chinese translation set where each paragraph was. Both panes scroll in sync, and sentences highlight each other on hover. Translation runs on your Mac with TranslateGemma (MLX); no account or cloud API is needed.

## 功能

- **句子级对照**：悬停任一侧的句子，另一侧对应句同时高亮；点击固定高亮。
- **原位排版**：PDF 去掉文字只留背景，EPUB 隐藏文字层，译文按原文段落的位置和大小排进去。
  - 正文每段首行缩进，整栏用统一字号。
  - 标题单独加粗放大，放大倍数和粗细可以用滑块调。
  - 文字绕图的段落会拆开排版，不会盖住插图。
  - 目录这类逐行列表保持逐行。
- **版式**：单页对照、双页左右（四页并排）、双页上下；适宽或整页显示；全屏；顶部工具栏自动隐藏。
- **主题**：浅色、深色调暗、深色反色。
- **全文搜索**：中英文都能搜，范围可以是所有书和笔记，也可以只搜当前这本，点结果直接跳到那一句。
- **笔记**：选一句或一段（Shift+点击）后写笔记，用 `#标签` 归类。
  - 笔记靠原句文本定位，页面重建后也能找回位置。
  - 有专门的笔记视图，可以按书或标签筛选，也可以导出 Markdown。
- **目录、书签、阅读进度**：EPUB 目录和 PDF 书签都能读；每本书记住读到哪一页。
- **书本是一个实物**：打开、合上、换书时，书出现在桌上（WebGL，Three.js）。
  - 皮面书板、有厚度的书页、书脊，丝带会被拿起摆到书后，桌上有阴影。
  - 书翻开后，相机移到正上方，再把书压平：两侧纸叠摊开，露出纸边的厚度。合书时先松开，再升起相机。
  - 动画结束时，相机正对书本，和阅读页面逐像素对齐后交还给页面，不会跳。
  - 翻页是真实的卷页：纸贴在圆柱上卷过去，正反两面都是这一页本身的图。
- **纸张与台灯**：每页的羊皮纸旧化效果（泛黄、霉斑、水渍）由页面文字生成，相邻页的污渍连贯。可以开一盏台灯照亮书页，光圈可拖动、可调。
- **不闪烁**：按钮、设置、侧边栏的切换都在 View Transition 里完成，不会出现空白帧。

## 翻译做得比逐句机翻好在哪里

- **带上下文**：每次把一整段交给模型，每句一行，前面附上本节标题和上一句话。翻完按行拆回各句，所以句子级高亮仍然准确。比如 "1 One-Year Ley" 能译成"一年的轮作草地"，而不是"一年期利率"。
- **术语表**：`glossary.tsv` 里每行是"英文、Tab、中文"，翻译时只把这一段里出现的术语加进提示词。改了某个词条，含这个词的句子会在下一轮自动重翻。
- **版面修复**：
  - 拼回被换行拆开的标题（"The Complete Book of / SELF-SUFFICIENCY"）。
  - 识别段首缩进和段首粗体小标题。
  - EPUB 两端对齐行里用边距代替的空格会补回来。

## 做成应用：开机自启、后台常驻

```bash
app/install.sh ~/Books        # 参数是你的书库文件夹
open ~/Applications/双语阅读器.app
```

- 安装后会生成 `~/Applications/双语阅读器.app`，它是一个**菜单栏应用**（不占 Dock）。
- 开机后它会自动启动，并在后台做三件事：
  1. 提供阅读器网页（`http://127.0.0.1:8765`）；
  2. 继续翻译书库，进度显示在菜单里；
  3. 提供按需加载的 TranslateGemma 服务（端口 8090）。
- **按需加载**：模型在第一次需要翻译时才加载，空闲 15 分钟后自动卸载，释放约 7 GB 内存。其他本机程序（比如 [粤提示](https://github.com/Ziyang-Xu/cantonese-helper)）也可以共用这个服务。
- 菜单里有：打开阅读器、暂停或继续翻译、选择书库文件夹、查看翻译日志、立即释放模型内存、开机启动开关。
- 在 Finder 或启动台里再次点开这个应用，会直接打开阅读器。
- **PATH**：从 Finder、Dock 或开机自启打开的应用，macOS 只给 `/usr/bin:/bin:/usr/sbin:/sbin`，不含 Homebrew 的 `/opt/homebrew/bin`，于是找不到 poppler，书库里的 PDF 全部打不开。现在启动脚本、`reader_app.py`、`build.py`、`serve.py` 都会把 Homebrew 的目录加进 PATH。`install.sh` 会先检查 poppler 是否已安装；如果翻译时仍找不到，日志里只记一行提示（`brew install poppler`），不会每本书各报一次错。

## 安装

需要 macOS（Apple Silicon）、poppler 和 Python 3。

```bash
brew install poppler                       # pdftotext / pdftoppm / pdftohtml
python3 -m pip install --user Pillow
uv venv --python 3.12 .venv-mlx && VIRTUAL_ENV=.venv-mlx uv pip install mlx-lm pyobjc-framework-Cocoa
```

第一次翻译时会自动下载 TranslateGemma 12B（4-bit，约 6.7 GB），模型保存在 `~/.cache/huggingface`。

## 使用

```bash
# 翻译一个文件夹里的所有书（先 EPUB 后 PDF，可以随时中断，下次接着翻）
python3 -E build.py library ~/Books --recursive

# 或者只翻一本书的部分页
python3 -E build.py pdf  book.pdf  --pages 18-39
python3 -E build.py epub book.epub --pages 1-40

# 打开阅读器
python3 serve.py        # http://127.0.0.1:8765/
```

- 翻译程序会自动启动 MLX 服务（`mlx_server.sh`，端口 8090）。它一次批量处理 4 句，在 M4 上比逐句翻译快约 2.5 倍。
- 后台翻译期间，新完成的页每分钟自动出现在阅读器里。
- 进度见 `cache/build.log` 和 `cache/status.json`。

其他翻译引擎：`--engine translategemma:12b`（Ollama）或 `--engine google`（非官方免费接口，大量使用会被限流）。

### 支持的书

- **PDF**：需要有文字层。扫描版要先做 OCR。
- **EPUB**：目前只支持固定版式（fixed-layout，比如 InDesign 导出的图文书），可重排的 EPUB 会被跳过。

## 快捷键

| 键 | 作用 |
|---|---|
| `←` `→` | 翻页 |
| `/` 或 `⌘K` | 搜索 |
| `N` | 为选中的句子写笔记（没有选中时打开笔记列表） |
| `T` / `B` | 目录 / 书签 |
| `D` | 切换主题 |
| `F` | 全屏 |
| `Esc` | 关闭面板 / 取消选择 |

## 文件

```
build.py        提取、分段、分句、翻译，生成 web/data/<book>/pNNN.json
serve.py        静态文件 + 接口（搜索、笔记、目录、书签与进度）
mlx_server.sh   TranslateGemma 的 MLX 服务（命令行单独使用时）
app/            菜单栏应用（reader_app.py）、按需加载的模型服务（model_service.py）、安装脚本
glossary.tsv    术语表
faces.py        后台无头 Chrome：给翻页和书本动画拍页面图
web/            阅读器（index.html、app.js 排版与高亮、features.js 搜索/笔记/目录/书签、style.css）
  book.js       书本场景（Three.js）：开书、合书、换书，丝带、桌面、阴影、相机
  pagecurl.js   翻页（WebGL 卷页）
  parchment.js  羊皮纸效果
  lamp.js       台灯
  vendor/       Three.js r187、OpenCC（繁体转换）
docs/design.md  设计文档：已完成部分的原理、已知问题、台灯与书架的计划、开销分析
```

以下内容**不在仓库里**，只保存在本机：

| 位置 | 内容 |
|---|---|
| `web/data/` | 由你的书生成的页面图片、文字和译文 |
| `cache/` | 翻译缓存和日志 |
| `notes/` | 你的笔记、书签和阅读进度 |

请只用于你有权使用的书。
