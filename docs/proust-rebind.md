# 《追忆似水年华》（七星本 1–4 卷）修改与一键重新绑定手册

四卷七星文库 PDF（共 32 章、3,052 页正文）均已逐句绑定到双语阅读器。**日后阅读中发现任何法语 OCR 错字、中文译文笔误、译注补充或句子对齐偏移，都不需要重跑耗时的 OCR 或模型向量对齐**，改完对应文件后跑一条命令即可秒级更新阅读器。

> 所有命令在项目根目录 `~/Desktop/vibe/bilingual-reader` 下执行。

---

## 一键重新绑定命令总览

```bash
# 1. 重绑全部 4 卷（复用 Bertalign 与 PDF 缓存，约 15 秒）
tools/align/rebind_proust.sh

# 2. 只重绑某一卷（如第 2 卷，约 4 秒）
tools/align/rebind_proust.sh 2

# 3. 改了法语 OCR 补丁（OCR_Clean/fixes.json）后，先重封 PDF 再重绑（约 20 秒）
tools/align/rebind_proust.sh 2 --with-ocr

# 4. 上游译文仓库更新后，拉取最新译文并全量重绑（未改动章节自动复用缓存）
tools/align/rebind_proust.sh all --fetch

# 5. 先试发布到临时目录检查，不改线上 web/data
tools/align/rebind_proust.sh 1 --web /tmp/proust-preview
```

---

## 常见 4 类修改场景怎么改

### 场景 1：修改中文译文或补充自己的译注（推荐，永不被 `--fetch` 覆盖）

编辑对应卷的 `bitext/proust{1..4}/edits.json`（例：`bitext/proust1/edits.json`）：

```json
{
 "replace": [
  ["整卷通用的旧中文片段", "改成的新中文片段"]
 ],
 "pages": {
  "200": [
   ["只在第 200 页改的旧译文", "改成的新译文"]
  ]
 },
 "add_notes": {
  "200": [
   {
    "match": "斯万",
    "q": "斯万",
    "k": ["人物与文化"],
    "t": "这里写你想补充的译注内容。"
   }
  ]
 }
}
```

保存后执行：
```bash
tools/align/rebind_proust.sh 1
```
也可以直接改译文源文件 `bitext/proust1/source/polish/dev/chapters/polished-vol*.md`（适合大段改写），改完同样执行 `tools/align/rebind_proust.sh <卷号>`。

---

### 场景 2：某处法中句子对齐偏了一句（多对一 / 一对多分错）

1. 查看该卷两种算法（长度法 vs Bertalign）的分歧及对应 `key`：
   ```bash
   tools/align/rebind_proust.sh 2 --review
   ```
2. 打开 `bitext/proust2/decisions.json`，填入对应 `key` 与正确分组 `[法文句数, 中文句数]`：
   ```json
   {
    "a229a6a2fd06": [[1, 1], [1, 2]]
   }
   ```
3. 秒级重绑生效：
   ```bash
   tools/align/rebind_proust.sh 2
   ```

---

### 场景 3：修改法语 PDF 原文 OCR 错字

1. 打开 `~/Desktop/books/literature/fr/à la recherche du temps perdu/OCR_Clean/fixes.json`，在 `page_fixes` 里加上 `"卷号:PDF页码"` 的替换（详见同目录 `FIX_GUIDE.md`）：
   ```json
   {
    "page_fixes": {
     "1:1200": [["on hous réunit", "on nous réunit"]]
    }
   }
   ```
2. 一条命令连带重封无损 PDF + 重新绑定阅读器（PDF 指纹变化会自动刷新文字层缓存）：
   ```bash
   tools/align/rebind_proust.sh 1 --with-ocr
   ```

---

### 场景 4：修改页眉、章节标题译法或页码范围

直接编辑对应卷的 `bitext/proust{1..4}/config.json` 里的 `running`、`fixed`、`pages`、`head_y`、`footnote_h`，保存后执行：
```bash
tools/align/rebind_proust.sh <卷号>
```

---

## 目录与缓存位置速查

- 四卷配置与人工修改：`bitext/proust1/` ～ `bitext/proust4/`
  - `config.json`：章节列表、PDF 页码范围、页眉/标题译法
  - `decisions.json`：句子对齐人工裁定
  - `edits.json`：个人中文译文修改与补充译注（不被 `fetch` 覆盖）
  - `bertalign-*.json`：LaBSE 语义对齐缓存（只要对应章节文字没变就秒复用）
  - `pages-*.json`：PDF 文字层提取缓存（PDF 内容不变就秒复用，重封 PDF 后自动失效）
- 发布产物：`web/data/proust{1..4}-*/p*.json` 与 `web/data/books.json`（每页带 `external` 标记，`build.py` 机翻自动跳过，不会覆盖）
