# 读一本已有译文的书（tools/align）

手里有原书的 PDF，别处有一份现成译文：把两者逐句对上，写成阅读器的页面数据。不调用任何翻译引擎，
除首次下载模型外全部在本机完成。

## 两步对齐

译文通常不是照着你书架上那一版译的，所以中间要经过它实际依据的原文（下称“参照本”）：

1. **译文 ↔ 参照本**，逐句。两种方法各做一遍：按句长和标点、专名的动态规划（Gale–Church），
   以及 Bertalign（LaBSE 语义向量）。两者一致的直接采用；不一致的列出来人工裁定。
2. **参照本 ↔ PDF 文字层**，逐词。同一种语言，用 `difflib` 按词序列对齐，OCR 错字不影响定位。

## 用法

```bash
tools/align/setup.sh                                       # 一次：.venv-align 与 bitext/_bertalign
.venv-align/bin/python tools/align/bitext.py fetch proust1     # 拉取译文仓库
.venv-align/bin/python tools/align/bitext.py align proust1     # 写出 bitext/proust1/align.json
.venv-align/bin/python tools/align/bitext.py review proust1    # 看两种方法不一致的地方
.venv-align/bin/python tools/align/bitext.py publish proust1 --web /tmp/x   # 先发到别处看看
.venv-align/bin/python tools/align/bitext.py publish proust1               # 写进 web/data
.venv-align/bin/python tools/align/bitext.py rebind proust1 proust2        # 复用缓存一键重对齐并发布
tools/align/rebind_proust.sh [1|2|3|4|all] [--with-ocr] [--fetch]          # 普鲁斯特 4 卷一键重绑（见 docs/proust-rebind.md）
```

`bitext/` 整个不入 git（别人的译文和书）。

## bitext/NAME/config.json

| 键 | 含义 |
|---|---|
| `id`, `title`, `title_zh`, `lang` | 书目。`title` 用 PDF 自带的书名 |
| `credit` | 译者与许可，显示在译注卡片下方 |
| `repository` | `fetch` 用的 git 地址 |
| `pdf` | 原书，只读 |
| `pages` | 这几章所在的 PDF 页 |
| `chapters` | 每章一组 `reference` / `translation`（markdown，空行分段） |
| `glossary` | 专名表（可无），做长度法的锚点 |
| `running`, `fixed` | 页眉、标题的固定译法 |
| `head_y` | 行首高于页高这个比例的算页眉、页码 |
| `footnote_h` | 页面下方、行高低于它（pt）的算脚注，不参与对齐 |
| `descender` | 有些扫描件的行框只到基线，下划线会压在字上：框向下加长这个比例 |

## 裁定（decisions.json）

`review` 列出每处分歧：原文句（F）、译文句（Z）、两种分组（`[原文句数, 译文句数]`）。
在 `bitext/NAME/decisions.json` 里按它给出的键写下正确分组，再跑一次 `align`：

```json
{ "a229a6a2fd06": [[1, 1], [1, 2]] }
```

键由这一段的文字算出，译文改了那一处，旧裁定自动失效。没有裁定的地方暂用 Bertalign。

## 页面数据里多出来的东西

- `external`：这页的译文是带进来的。`build.py`（含 `retranslate`）和 `tools/translation/check.py` 跳过它，
  不会拿机器翻译覆盖；同一本书的其他页照常处理。
- 句子的 `tn`：译注 `[{"q": 被注的词, "k": [类型], "t": 正文}]`。句末显示“※”，点句子看注。
- `rev`：涂抹框变了就变，页面图片按它重新缓存。

没有译文的部分（如下一章的开头）右页保留原版印刷。跨页的句子，译文按原文长度比例在标点处分开。

## 再次发布后

改过 `serve.py` 之后要重启阅读器服务；仅数据变化不用。

## 第一本：《追忆似水年华》第一卷 贡布雷（一）

PDF 186–230 页，译文来自 QriDoki/in-search-of-lost-time-translation-project（提交 5459499）。
452 句原文、507 句译文，两种方法 4 处分歧（Bertalign 对 3 处、长度法对 1 处），117 条译注。
抽查一致部分 40 组，39 组正确。没有逐句全部人工校对。
