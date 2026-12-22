# 书的真实封面（bookcovers.py）

只做数据，不画任何东西。提取与缓存在仓库根的 `bookcovers.py`（不叫 `covers.py`：`tools/library/covers.py` 是批量工具，任何把 `tools/library` 放在 `sys.path` 最前面再 `import covers` 的程序都会拿到工具，`tools/dev/test_cloud.py` 就是这样）。书库里每本书的封面提取成一张小图并缓存，前端据此给书模型做外壳：有封面的书用它，没有的由前端画布面精装。

## 字段（前端拿到的）

`/api/library` 每个条目有 `cover`，没有封面或还没做完是 `null`：

```json
"cover": {"kind": "binding", "rgb": [60, 45, 38], "dom": [52, 36, 30], "w": 655, "h": 900}
```

- `kind`：`"binding"` 扫描到的就是实物书壳（扫描版 PDF 的第 1 页不是纸色、CBZ 的第 1 张）；`"art"` 现代封面图（EPUB 封面、排版 PDF 的封面页）。
- `rgb`：图片外圈 8% 的平均色，`[r, g, b]` 整数。
- `dom`：主色：排除近白（三通道都 > 235）、近黑（三通道都 < 28）后的 k-means（k=5）最大簇的均值。只剩黑白时等于 `rgb`。
- `w`、`h`：JPEG 的像素尺寸，长边不超过 900。

图本身：`GET /api/cover?id=<书 id>`（也认 `fp=<指纹>`），JPEG，`Cache-Control: max-age=86400` 加 ETag（`If-None-Match` 回 304）。没有封面、书不认识、还没做完都是 404（不缓存，做完后再要就有）。`id` 取 `data/books.json` 或按印刷本读的书的 `id`；没注册的书用 `/api/library` 条目里的 `fp`。`data/books.json` 本身没有加 `cover`：它的 ETag 与快照由文件决定，封面在后台陆续做出来，会让它反复失效；前端用 `id` 与 `/api/library` 条目对上就行。

## 怎么找封面

- **EPUB**：按 OPF 的话找，依次 `meta name="cover"`、`properties="cover-image"`、guide 的 `type="cover"`（指向的可以是图，也可以是展示这张图的 xhtml）；都没有就取清单里第一张图，且只在高/宽 1.2 到 1.8 时才用。声明了的封面不管形状都用（至少 64 px）。`kind` 一律 `art`。Gutenberg 的 EPUB 多半是它自动生成的几何图案封面（上面写着 Project Gutenberg），也算 `art`。
- **PDF**：`pdftoppm -f 1 -l 1 -scale-to 900 -jpeg -jpegopt quality=85` 渲染第 1 页，再判断：
  1. 是不是扫描版：用 `pdfimages -list`（不解码）看书里面三页（约 20%、45%、70% 处）是不是整页一张图（图占页面面积 ≥ 75%），且第 1 页的图的像素密度与它们相近（0.8 到 1.25 倍）。是则文字层（若有）只是 OCR 留下的。判断不看字体、不看文字：Internet Archive 的老扫描件 OCR 层用的是非嵌入的 Courier，会被当成有文字层。
  2. 扫描版：第 1 页外圈颜色与里面三页的外圈颜色距离 ≥ 42，或偏暗（亮度 < 120 且比里页暗 40 以上），或饱和度 > 0.30 且比里页高 0.15 以上，就是书壳，`binding`；否则是标题页，没有封面。真实书库里：封面距离 140 到 380，标题页 0 到 12，门槛很宽。
  3. 其他 PDF（排版的，或后加了封面的扫描）：第 1 页非纸色的像素占比 ≥ 30%（亮度 < 200 或饱和度 > 0.25），且是竖页（高/宽 ≥ 1），就是封面，`art`；一页文字（标题页、目录页）约 0 到 5%，远低于门槛。横页（幻灯片、目录页）不算。
- **CBZ**：自然排序的第 1 张图，`binding`。书库的遍历目前不收 CBZ（`/api/library` 里没有），`tools/library/covers.py --all` 会做。

## 缓存

`cache/covers/<指纹>.jpg` 与 `cache/covers/index.json`（`指纹 → {kind, rgb, dom, w, h, v, why, name}`；查过没有封面的是 `{none: true, v, why, name}`）。`.gitignore` 里 `cache/` 已忽略。以指纹为键，书改名、搬家不用重做。`v` 是规则版本 `bookcovers.VERSION`，改了判定规则就加 1，旧结论会被重做。`why` 是判定理由的一句话，查错用。

写入在锁里（线程锁加 `fcntl.flock`，服务器与批量工具可同时跑），图片与索引都是先写临时文件再改名。做失败（坏文件、poppler 出错）的书下一轮再试，第三次失败记为没有封面。没有 Pillow 的 Python 不会记任何结论。

## 绝不触发云端下载

`cloud.is_dataless(path)` 为真的书一律跳过：不 `open()`、不跑 poppler，不记结论，等它到了本机再做。后台一轮只做 `library()` 条目里 `materialized`（在本机磁盘上）的书，且在 `rack_reading` 里，免得做到一半被架子还回去。

## 后台与批量

- `serve.py` 的 `watch_library`（每分钟一轮）在 `rack_gc` 之后调用 `covers_round(lib)`：每轮最多 20 本（`BR_COVERS_PER_ROUND` 或 config.json 的 `covers.per_round`）、最多 40 秒，已做成阅读的书（有 `id`）先做，外部程序用 `nice -n 10`。新书进库自动补上。
- `python3 tools/library/covers.py --all [--jobs 3] [--report 文件]`：一次做完，打印进度与 总数 / 有封面（binding、art）/ 无封面 / 跳过（云端占位）/ 失败 / 已有 / 耗时 / 缓存占用。只读书库。`--library`、`--only`、`--limit`、`--force`、`--no-cbz`、`--cache`、`--min-free-gb` 见 `--help`。

## 测试

`python3 tools/dev/test_cover.py`（已挂进 `tools/dev/verify.sh` 的 2e）：样本全部由测试自己用 Pillow、手写 PDF、zip 生成在临时目录，不用用户书库的文件；缓存指向临时目录；服务器是临时端口上的线程。
