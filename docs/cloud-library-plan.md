# Google Drive 云端流式书库 + 本机新书收件箱 架构与迁移方案

> **编写日期**：2026-12-21 · Antigravity（架构与工程方案稿，供 **Claude Code** 审阅与实施）  
> **目标**：把当前占本机 **20 GB** 的 `~/Desktop/books` 迁移到与桌面同步解耦的 Google Drive `My Drive/books`（云端流式、本机零常驻占用）；同时在本机保留独立的「近期新书收件箱」文件夹，阅读器同时呈现云端主库 + 本机新书，并支持定期一键将新书归档到 Google Drive 并释放本机空间。

---

## 0. 本机实测基线（2026-12-21）

| 观测项 | 实测值 | 工程含义 |
|---|---|---|
| 系统盘 `/` 总容量 / 可用空间 | 228 GiB / **9.2 GiB**（数据卷已用 96%） | 空间极其紧张，迁移 `~/Desktop/books` 可直接释放 ~20 GB |
| `~/Desktop/books` 体积 | **20 GB**（含 `agriculture` / `atlas` / `history` / `literature` / `österreich` / `patent` / `nobel`） | 当前随 Google Drive「备份桌面」强保留完整本地副本 |
| `cache/native/` + `web/data/` | **981 MB** + **1.2 GB** ≈ **2.2 GB** | 若不改按需整理 + 缓存淘汰，书库缓存仍会慢慢吃满 SSD |
| Google Drive for Desktop 挂载点 | `~/Library/CloudStorage/GoogleDrive-<account>/My Drive` | **已处于流式传输（Stream files）模式**，且已有空目录 `My Drive/books/` |
| FileProvider 无数据占位文件（Dataless Stub）实测特征 | `os.lstat()` 返回 `st_blocks == 0` 且 `st_flags & 0x40000000 != 0`（`SF_DATALESS`） | 可在 **< 0.01 ms 内零下载判断**文件在云端还是已落盘 |

---

## 1. 总体架构选型：为什么用 macOS FileProvider 流式挂载而非 Drive REST API？

```mermaid
flowchart TB
    subgraph Local["本机 SSD（极低占用，目标 ≤ 1.5 GB 缓存）"]
        INBOX["~/Books-Inbox/<br/>（不参与 Google Drive 桌面/下载同步）<br/>近期新书 · 零延迟打开"]
        CACHE["cache/library-cache.json + cache/native/ (LRU ≤ 400 MB)<br/>web/data/ (页 JSON + 检索索引)"]
        NOTES["notes/{notes,state,titles,shelves,native}.json"]
    end

    subgraph Cloud["Google Drive（My Drive/books · FileProvider 流式模式）"]
        GDRIVE["~/Library/CloudStorage/GoogleDrive-.../My Drive/books/<br/>全量 20+ GB 书库 · 静止时 0 字节本地占用 (SF_DATALESS)"]
        MANIFEST[".library-index.json<br/>便携式云端元数据清单（指纹/页数/书名/开本 mm）"]
    end

    subgraph Reader["Bilingual Reader（serve.py + native.py）"]
        SCAN["双源零下载扫描器<br/>cloud + inbox 合并进 /api/library"]
        LAZY["按需拉取与整理队列<br/>点开云端书才流式下载 & native.prepare()"]
        EVICT["LRU 驱逐器 (evict.swift)<br/>超期自动 evictUbiquitousItem 归零本地块"]
    end

    PROMOTE["定期归档工具<br/>tools/library/promote.py"]

    GDRIVE --> SCAN
    MANIFEST --> SCAN
    INBOX --> SCAN
    SCAN --> LAZY
    LAZY --> CACHE
    EVICT -.->|"释放已读旧书本地块"| GDRIVE
    EVICT -.->|"LRU 裁剪衍生 PDF"| CACHE
    INBOX -->|"定期一键归档 + 校验上传 + 驱逐"| PROMOTE --> GDRIVE
```

**选型结论**：直接复用用户已登录的 **Google Drive for Desktop（macOS FileProvider Stream 模式）**，而非自建 Google Drive OAuth API / `rclone`：
1. **零鉴权维护成本**：无需申请 Google Cloud OAuth 密钥、处理 token 过期或自定义 FUSE 内核扩展；
2. **POSIX 路径天然兼容**：`pdftoppm`、`pdfinfo`、`ZipFile`、`bitext.py`、`tools/novel/` 全部继续读普通文件路径，无需重写底层 IO；
3. **原生状态可观测 + 可驱逐**：macOS 原生提供 `SF_DATALESS`（只读 `lstat` 不触发下载）与 `NSFileManager.evictUbiquitousItem(at:)`（把已读旧书秒级驱逐回 0 字节云端占位符）；
4. **Finder 友好**：用户在 Finder 里也能随时浏览 `My Drive/books`，但不会自动把 20 GB 拖回桌面。

> [!WARNING]
> **切勿直接把现有 `config.json` 的 `"library"` 改成 `My Drive/books`！**  
> 现有代码存在 3 处「全库触发下载炸弹」，如果不先做第 2 节的改造，打开一次 `/api/library` 就会把 20 GB 全部重新拉回 SSD，瞬间撑爆剩余 9 GB 空间！

---

## 2. 现有代码必须拆除的 3 颗「全量物化炸弹」

经源码逐行核查，以下 3 处会在目录扫描时对 `SF_DATALESS` 云端占位文件执行 `open()/read()`，导致 macOS FileProvider 强制全量下载：

1. **炸弹 ①：[serve.py](../serve.py#L1306-L1341) `library()` 扫描阶段**：
   - `library-cache.json` 未命中时（包括迁移换路径后首次扫描），对每本书依次调用 `bm.fingerprint(f)`（[build.py](../build.py#L1974-L1983)，读首尾各 1 MiB）、`bm.open_book(f)`、`page_mm(f)`（[serve.py](../serve.py#L1261-L1285)，调 `pdfinfo` 或读 EPUB zip）。
   - **后果**：任何一次打开读字节都会触发 Google Drive 下载整本 50–200 MB 文件。
2. **炸弹 ②：[serve.py](../serve.py#L1368-L1372) 后台激进预整理 `NATIVE.want(f, c[2])`**：
   - `library()` 每发现一本尚未进入 `web/data/native.json` 的书，就**全部立即丢进 `native.py` 后台队列**。
   - [native.py](../native.py#L730-L770) 会逐本把 EPUB 交给无头 Chrome 排成 PDF 存进 `cache/native/<fp>.pdf`，并跑 `pdftotext` + Vision OCR，导致 20 GB 原书全被物化 + `cache/native/` 暴涨数 GB。
3. **炸弹 ③：[build.py](../build.py#L1997-L2006) 与 [build.py](../build.py#L2421-L2460)**：
   - 翻译任务全目录 `os.walk` + `fingerprint(f)` 同样会触发云端占位符下载。

---

## 3. 核心设计方案（供 Claude Code 实施）

### 3.1 配置升级：双根目录 + 云端预算策略

扩展 `~/Library/Application Support/BilingualReader/config.json`（向后兼容旧版单 `"library"` 字段）：

```json
{
  "library": "~/Library/CloudStorage/GoogleDrive-<account>/My Drive/books",
  "inbox": "~/Books-Inbox",
  "translate": false,
  "cloud": {
    "lazy_prepare": true,
    "native_pdf_budget_mb": 400,
    "evict_after_days": 14,
    "max_materialized_mb": 1500
  }
}
```

- **`library`（云端主库）**：`~/Library/CloudStorage/GoogleDrive-<account>/My Drive/books`（位于 `My Drive`，**彻底独立于 Desktop/Downloads 备份**）。
- **`inbox`（本机新书收件箱）**：**`~/Books-Inbox`**（严禁放在 `~/Desktop` 或 `~/Downloads` 下，否则仍会被 Google Drive 自动双份同步占空间）。
  - 既支持直接把刚下载的新书散放进 `~/Books-Inbox/新书.epub`（书架默认归入「近期新书」分类，或按子文件夹如 `~/Books-Inbox/literature/新书.epub` 自动归入对应分类），立即可读、零云端延迟。

---

### 3.2 便携式云端索引清单（`.library-index.json`）与「零下载扫描」

在云端主库根目录放置一个极小的纯 JSON 清单（约 200–400 KB）：
`My Drive/books/.library-index.json`

```json
{
  "schema": 1,
  "updated_at": "2026-12-21T17:30:00",
  "entries": {
    "literature/de/Der Zauberberg.epub": {
      "size": 1245678,
      "mtime": 1796168885.6,
      "fp": "0be246171d783c98",
      "pages": 1225,
      "meta": "Der Zauberberg",
      "mm": [148.0, 210.0],
      "kind": "epub"
    }
  }
}
```

**关键设计规则**：
1. **以相对路径为键（而非绝对路径）**：换机器或改挂载路径都不失效；
2. **`is_dataless(path)` 零下载探针**（新建公共模块 `cloud.py`）：
   ```python
   SF_DATALESS = 0x40000000  # macOS APFS / FileProvider dataless stub flag

   def is_dataless(path):
       st = os.lstat(path)
       return bool(st.st_flags & SF_DATALESS) or (st.st_size > 0 and st.st_blocks == 0)
   ```
   - `os.lstat()` 只读本地 APFS inode 元数据，**绝对不会触发 Google Drive 下载**。
3. **`serve.py` `library()` 零物化扫描规则**：
   - 扫描 `library`（cloud）与 `inbox`（local）两个根目录；
   - **当 `is_dataless(f)` 为 `True` 时，严禁调用 `fingerprint()`、`open_book()`、`page_mm()`**：
     - 优先按相对路径查 `.library-index.json`（及本地 `cache/library-cache.json`）获取 `fp`、`pages`、`meta`、`mm`；
     - 哪怕用户在别处往 Google Drive 传了一本尚未建索引的新书，`library()` 也只用文件名推导标题，返回 `state: "cloud"`、`fp: null`、`mm: null`，**绝不在列表扫描时触发下载**；
   - **当 `is_dataless(f)` 为 `False`（如 `~/Books-Inbox` 里的新书，或已落盘的云端书）时**：照常快速计算 `fingerprint` / `pages` / `mm` 并缓存。
4. **`/api/library` 新增只读字段**（向后兼容前端）：
   - `"storage": "cloud" | "local"`（来自云端主库还是本机收件箱）
   - `"materialized": true | false`（是否已落盘本机，便于 UI 显示云朵图标 vs 本地就绪；UI 样式交由 Claude Code 决定）
   - `"state"` 新增 `"cloud"`（位于云端且尚未本地整理/准备，点开才拉取）

---

### 3.3 按需拉取与延迟整理（Lazy Prepare）

把 [serve.py](../serve.py#L1368-L1384) 的激进 `NATIVE.want()` 改为**分层策略**：

| 书籍位置 | 扫描 `/api/library` 时 | 用户点击打开该书时 |
|---|---|---|
| **本机收件箱 `~/Books-Inbox`** | 保持现行 eager 行为：自动 `NATIVE.want()` 后台整理，开书即读 | 已就绪，秒开 |
| **云端主库 `My Drive/books`（已有 `web/data/native.json` 且非 EPUB 缺失 PDF）** | `state: "native"`，**不物化原文件**，书架直接显示正确厚度与中文名 | 仅在渲染具体页（`PageCache.render`）时由 FileProvider 流式拉取该书 |
| **云端主库 `My Drive/books`（未整理或 `cache/native/<fp>.pdf` 已被淘汰）** | `state: "cloud"`，**不调用 `NATIVE.want()`**，零后台下载 | 前端调新接口 `POST /api/prepare` `{path}` → 排到 `NATIVE` 队首 → 触发该单本流式拉取 + 整理 → 轮询/SSE 通知就绪后自动开书 |

**需同步修改的 4 处后端细节**：
1. **新增 `POST /api/prepare`（[serve.py](../serve.py)）**：
   - 接收 `{path, storage}`，验证路径在 `library` 或 `inbox` 内（防目录穿越）；
   - 若 `fp` 未知（云端新增未索引书），在后台工作线程里打开算 `fp` 并回写 `.library-index.json`；
   - 调用 `NATIVE.want_front(abs_path, fp)`（把用户当前点击的书插到 `OrderedDict` 队首 `move_to_end(..., last=False)`，而不是排在队列末尾！），返回 `{status: "preparing" | "ready", id, fp}`。
2. **`native.py` `books()`（[native.py](../native.py#L651-L658)）**：
   - 原逻辑 `os.path.exists(e["source"])` 会在 EPUB 的衍生 PDF `cache/native/<fp>.pdf` 被 LRU 淘汰后把该书从 `books()` 中隐藏；
   - 改为检查 `os.path.exists(e.get("origin") or e["source"])`，并在 `source_of(book_id)` / `PageCache.render()` 发现 EPUB 衍生 PDF 缺失但 `origin` 存在时，自动按需重排 `cache/native/<fp>.pdf`（几秒完成，保留全部 `web/data/<id>/` 笔记、书签与全文索引！）。
3. **超时容忍（[serve.py](../serve.py#L605-L634) & [native.py](../native.py#L488)）**：
   - 打开一本云端 100 MB 大 PDF 时，macOS FileProvider 首次 `open()` 可能需要 5–40 秒流式下载；
   - 对 `storage == "cloud"` 的文件，把 `pdfinfo` / `pdftoppm` / `open()` 超时从 20s 放宽至 90s，并避免因短暂断网把该书永久写进 `cache/skipped.json`。
4. **阅读时间记录（[serve.py](../serve.py) `PUT /api/state`）**：
   - 在 `notes/state.json` 中增加 `"last_read": {book_id: unix_ts}`，供 LRU 缓存淘汰器精确知道哪些书是最近在读的。

---

### 3.4 本地空间自维护：FileProvider 驱逐 + `cache/native/` LRU 预算

新建极简 Swift 工具 `tools/library/cloudctl.swift`（编译缓存至 `cache/bin/cloudctl`，复用项目现有 `tools/novel/hyphen.swift` 模式，零第三方依赖）：
- `cloudctl status <path>`：查询 `NSURLUbiquitousItemDownloadingStatusKey` 与 `NSURLUbiquitousItemIsUploadedKey`（精确判断文件是否已完全上传到 Google Drive，**迁移/归档前必校验！**）；
- `cloudctl evict <path>`：调用 `FileManager.default.evictUbiquitousItem(at: URL(fileURLWithPath: path))` 将已读旧书的本地物理块清零（恢复 `SF_DATALESS` 0 字节云端占位符）；
- `cloudctl download <path>`：调用 `startDownloadingUbiquitousItem(at:)` 显式预拉取用户点击打开的云端书。

**LRU 自动回收器（`tools/library/gc_cache.py`，并在 `serve.py` 启动后每 6 小时温和运行一次）**：
1. **保护集合（永不驱逐）**：当前正在读的书 + 书桌上摆着的书（`desk` 列表）+ 最近 `evict_after_days`（默认 14 天）打开过的书 + `~/Books-Inbox` 本机新书。
2. **云端原书物理块回收**：扫描 `My Drive/books` 中已物化（`not is_dataless`）的文件，若总占用 > `max_materialized_mb`（默认 1500 MB），按 `last_read` 从最久未读开始调用 `cloudctl evict` 归零本地占用。
3. **EPUB 衍生 PDF 回收**：若 `cache/native/` > `native_pdf_budget_mb`（默认 400 MB），按 `last_read` 淘汰最久未读的 `cache/native/<fp>.pdf`（**保留 `web/data/<id>/pNNN.json`** 以维持毫秒级全文搜索与笔记定位，重开时按需重建 PDF）。
4. **安全守门**：驱逐前必查 `cloudctl status` 确认 `isUploaded == true`，**绝不驱逐尚未完成上传的文件**。

---

### 3.5 定期「本机新书 → 云端书库」一键归档工作流（`tools/library/promote.py`）

对应你的日常使用习惯：**平时新书全放 `~/Books-Inbox/`，隔一段时间让 Claude / Antigravity 一键归档进 Google Drive**：

```bash
# 1. 预览将要归档的新书、目标分类、是否重复（只读）
python3 tools/library/promote.py --dry-run

# 2. 正式归档到 Google Drive 并释放本机空间
python3 tools/library/promote.py [--category literature] [--keep-local-days 0]
```

**原子执行流程（零丢书、零丢笔记）**：
1. 扫描 `~/Books-Inbox/` 下全部 `.pdf` / `.epub`；
2. 计算每本书的 `fingerprint` 与元数据（`pages`、`meta`、`mm`）；
3. **指纹去重**：查 `My Drive/books/.library-index.json`——若云端已存在同 `fingerprint` 的书，提示重复并跳过上传（不浪费云端空间）；
4. **确定目标路径**：
   - 若在 `~/Books-Inbox/<category>/...` 子目录下，保留 `<category>/...` 路径；
   - 若散放在 `~/Books-Inbox/` 根目录，按 `--category` 或交互分类归入 `My Drive/books/<category>/`；
5. **安全复制 + 上传确认**：
   - 先复制到 `My Drive/books/<target>`（临时不删源）；
   - 轮询 `cloudctl status <dest>` 直到 `isUploaded == true`（超时则保留源文件并报错，**绝不删未传完的书**）；
6. **状态无缝迁徙（保留全部笔记/书签/进度/书架自定义/诺奖记录）**：
   - 更新 `My Drive/books/.library-index.json`；
   - 更新 `cache/library-cache.json`、`web/data/native.json`（`origin` / `source`）、`web/data/books.json`（`source`）；
   - 若 `notes/shelves.json` 的 `overrides` 里有该书旧相对路径，同步改写为新相对路径；
   - 若归入 `nobel/`，自动同步更新 `tools/nobel/.nobel_manifest.json` 与诺奖 Excel；
7. **释放本机空间**：
   - 对 `My Drive/books/<target>` 调用 `cloudctl evict`（转为云端 0 字节占位符）；
   - 校验目标在云端可见后，删除 `~/Books-Inbox/` 中的本地源副本（支持 `--trash` 移入废纸篓而非 `rm`，双重保险）。

---

## 4. 一次性存量 20 GB 迁移操作手册（零重传、零数据丢失）

> [!IMPORTANT]
> **利用云端已有副本实现「秒级迁移、零 20 GB 重传」**：因为你此前已把 `Desktop` 同步到 Google Drive，这 20 GB 的书**已经在 Google Drive 服务器上**（位于 Drive 网页端左侧「电脑 / Computers → 我的 Mac → Desktop → books」）。

**严格按以下 6 步执行，任何一步失败都可无损回滚**：

1. **Step 1：在删除任何本地文件前，先离线生成 `.library-index.json`（零网络耗时）**
   - 运行迁移脚本 `python3 tools/library/migrate_to_gdrive.py --build-index`：
   - 直接读取本地 `~/Desktop/books` 和现有 `cache/library-cache.json`，一次性生成完整的 `index`（涵盖全部 1,100+ 本书的 `rel_path / size / mtime / fp / pages / meta / mm`）以及一份完整校验清单 `cache/migration-checksums.json`。
2. **Step 2：在 Google Drive 网页端把云端已有副本放到 `My Drive/books`（避免重新上传 20 GB）**
   - 打开 `https://drive.google.com` → 左侧「电脑 / Computers」→ 你的 Mac → `Desktop` → `books`；
   - 核对其中 7 个顶层目录（`agriculture`、`atlas`、`history`、`literature`、`österreich`、`patent`、`nobel`）是否均已同步完毕（尤其是刚才新拉的 346 MB `nobel/`，确认 Google Drive 客户端顶部托盘显示「已是最新」）；
   - **安全做法**：先关闭 Google Drive 客户端里仅针对 `books` 的风险操作，或直接把 `~/Desktop/books` 改名/移入 `My Drive/books`（注：在 Drive 网页端直接将「电脑/Desktop/books」下的子文件夹**移动**到「我的云端硬盘 / books」会自动解除与本机 Desktop 的绑定，**无需重新上传 20 GB**，并且 Google Drive 客户端会自动清理桌面上的对应本地副本！*保险起见，建议先拿一个小文件夹如 `patent/` 实测一次确认行为完全符合预期，再批量移其余 6 个目录*）。
3. **Step 3：落盘 `.library-index.json` 与校验清单比对**
   - 把 Step 1 生成的 `.library-index.json` 写入 `My Drive/books/.library-index.json`；
   - 运行 `python3 tools/library/migrate_to_gdrive.py --verify`：仅用 `os.lstat()` 核对 `My Drive/books` 下**文件总数、每条相对路径与 `st_size` 字节数**与 `cache/migration-checksums.json` **100% 逐项一致**，且确认全部为 `SF_DATALESS`（本地块为 0，没有误触发下载）。
4. **Step 4：更新配置与全部路径引用**
   - 运行 `python3 tools/library/migrate_to_gdrive.py --apply-paths`（自动备份原文件 `.bak`）：
     - 创建 `~/Books-Inbox/`；
     - 更新 `~/Library/Application Support/BilingualReader/config.json`（`library` 指向 `My Drive/books`，`inbox` 指向 `~/Books-Inbox`，开启 `cloud.lazy_prepare: true`）；
     - 迁移重写：
       - `web/data/native.json`（`origin` 与 PDF 书的 `source`）
       - `web/data/books.json`（`source`）
       - `cache/library-cache.json`
       - `bitext/proust{1..4}/config.json`（4 卷七星本 `pdf` 路径）
       - `novels/der-zauberberg/config.json`（`source`；`reader/*.epub` 本来就在仓库 `novels/` 下不受影响）
       - `tools/nobel/` 默认路径常量 + `.nobel_manifest.json`
5. **Step 5：在隔离测试端口（8766/8767）实测验收**
   - 启动副本服务，检查 `/api/library`：
     - 验收标准 1：扫描耗时 < 1 秒，**0 个云端文件被物化**（`blocks > 0` 增量 = 0）；
     - 验收标准 2：普鲁斯特 4 卷精读、《魔山》试译、全部笔记/书签/进度/中文书名牌 100% 正常；
     - 验收标准 3：在 `~/Books-Inbox/` 放 1 本测试书立即可读；点击 1 本云端 `state: "cloud"` 书可自动流式拉取并打开；跑一次 `gc_cache.py` 可把该云端书驱逐回 `0 blocks`。
6. **Step 6：清理旧副本并回收空间**
   - 若 Step 2 采用复制而非移动，在 Step 5 全部验收通过并经你确认后，移除 `~/Desktop/books`；
   - 跑一次 `gc_cache.py` 把历史 981 MB 的 `cache/native/` 裁剪到 400 MB 预算内；
   - **预计总释放本机 SSD 空间：~20.5 GB**（`/` 剩余空间从 9.2 GB 提升至 **~29–30 GB**）。

---

## 5. 给 Claude Code 的分阶段实施清单与涉及文件

| 阶段 | 任务 | 涉及文件 | 验收标准 |
|---|---|---|---|
| **P1（基础云能力）** | 实现 `cloud.py`（`is_dataless`、`.library-index.json` 读写）+ `tools/library/cloudctl.swift`（`status/evict/download`） | 新增 `cloud.py`、`tools/library/cloudctl.swift` | 单测覆盖 `SF_DATALESS` 判定；对 `My Drive` 任意单文件实测 `status` 零触发下载 |
| **P2（双根 + 零物化扫描 + 延迟整理）** | 改造 `serve.py`、`native.py`、`confio.py`、`app/reader_app.py` 支持 `library` + `inbox` 双根、零下载扫描、`POST /api/prepare` 队首按需整理与超时放宽 | `serve.py`、`native.py`、`confio.py`、`app/reader_app.py` | 指向模拟/真实 FileProvider 目录跑 `/api/library` 时 `open()` 次数为 0；点击云端书触发按需准备并可读；`verify.sh` 全绿 |
| **P3（前端云端状态提示，Claude 主导）** | 在书目抽屉与书房取书流程中，对 `state === "cloud"` 的书点击时调 `POST /api/prepare` 并展示「正在从云端拉取…」温和提示（及区分本机收件箱标牌） | `web/features.js`、`web/app.js`、`web/shelf.js`、`web/style.css` | 点选云端书平滑拉取后打开，不报错、不白屏 |
| **P4（缓存 LRU + 迁移 + 定期归档工具）** | 实现 `tools/library/migrate_to_gdrive.py`、`tools/library/promote.py`、`tools/library/gc_cache.py`，适配 `tools/nobel/` 读取 `config.json` 的 `library` | 新增 `tools/library/`、`tools/nobel/__init__.py`、`tools/dev/test_cloud.py` | 全链路端到端演练（inbox → promote → 云端校验 → evict → 重开可读 → 笔记不丢）通过 |

---

## 6. 需要注意的 3 个边界坑

1. **Google Drive 客户端设置核查**：确保 Google Drive 偏好设置中「My Drive 同步选项」保持为 **Stream files（流式传输文件）**，切勿切到 Mirror files（镜像模式会把 `My Drive/books` 再次全量下回本机）。
2. **`~/Desktop` / `~/Downloads` 备份与 `~/Books-Inbox` 隔离**：`~/Books-Inbox` 建在用户家目录根下（不在 `Desktop` 或 `Downloads` 内），避免被 Google Drive「备份电脑文件夹」自动上传造成双份副本；同时 `~/Downloads` 下新下载的书移到 `~/Books-Inbox/` 后，Google Drive 备份端也会自动清理 `Downloads` 里的旧副本。
3. **翻译与精读大工程书（`bitext/` / `novels/`）**：正在深度精读的《追忆似水年华》4 卷（约 2 GB OCR PDF）在 `evict` 保护期（14 天）或固定在书桌上时可保留本机流畅翻页，读完合上放回书架超 14 天后自动驱逐回云端 0 字节，再次翻开时按需流式拉回即可。

---

## 7. 已实现的 API 与工具（Implemented API，s14，2026-12-21）

> 与上文方案的出入先说在前面：
> 1. **§4 第 2 步不可靠**：「在 Drive 网页端把『电脑/Desktop/books』移到『我的云端硬盘/books』就免重传、且自动清掉桌面副本」未经证实，只当作用户可以自己手动试的选项。`migrate_to_gdrive.py` 另有不依赖它的安全路径 `--copy-batches`（分批复制 → 等上传完成 → `cloudctl evict` → 下一批，磁盘低于 `--min-free-gb` 即停，`cache/migration-journal.json` 可续跑）。
> 2. **磁盘只有约 7 GB**：所有工具默认 dry-run（要 `--apply` 才动手），单批 ≤ `--batch-mb`（1500）且 ≤ 空闲盘的 25 %，任何一步本地临时占用 < 2 GB；删源目录只有 `--remove-source`，且必须先有同一 journal 里通过的 `--verify --apply`。
> 3. **SF_DATALESS 是主判据**：`st_flags & 0x40000000`。`st_blocks == 0 and st_size > 0` 只作后备，且只在云挂载路径下、非软链、非 `UF_COMPRESSED` 时才算（本机压缩小文件、软链也是 blocks 0）。真实 My Drive 文件实测：占位文件 `st_flags = 0x40000060`（DATALESS | COMPRESSED | TRACKED），`blocks = 0`，`cloudctl status` 报 `download: notDownloaded, uploaded: true`；本地文件（`.DS_Store`）`blocks = 16`，`flags = 0x8000`，`download: current`，`uploaded: false`（Drive 不同步它）。
> 4. **「本机书」不再是一个预算，而是一个明确的书架（rack）**：服务器保存一份有序名单，最老的先出（FIFO），超出容量就还给云端；见下 `/api/local`。

### 7.1 配置（`~/Library/Application Support/BilingualReader/config.json`，全部可选；只有 `"library"` 的旧配置行为不变）

```json
{"library": "…/My Drive/books", "inbox": "~/Books-Inbox", "translate": false,
 "cloud": {"lazy_prepare": true, "local_books": 8, "background_gc": true, "native_pdf_budget_mb": 400, "evict_after_days": 14, "max_materialized_mb": 1500}}
```
`background_gc`（默认 true）：`serve.py` 每分钟看管一次 rack（见 7.4），false 则只在请求时整理。环境变量：`BR_LIBRARY`、`BR_INBOX`（覆盖配置）；`BR_LOCK_DIR`（`.library-index.json` 的跨进程锁文件放哪，默认 `<仓库>/cache/locks`，测试用）；测试用 `BR_CLOUD_ROOTS`（把某目录当云挂载）、`BR_FAKE_DATALESS=<文件>`（列出被当作占位文件的路径，`cloud.download/evict` 会改写它）。`inbox` 在 `library` 里面（或反之）时被忽略。

### 7.2 `GET /api/library`（原有字段不变，新增）

顶层：`inbox`（收件箱绝对路径或 null）。每本书：
| 字段 | 含义 |
|---|---|
| `storage` | `"cloud"`（库在云挂载上，或文件本身是占位文件）/ `"local"`（本机收件箱，或普通本地库） |
| `materialized` | 书的字节在本机吗（占位文件为 false） |
| `inbox` | 来自收件箱（`path` 是相对收件箱的路径）；否则相对库根 |
| `fp` | 内容指纹；占位文件又没进索引时为 null |
| `racked` | 在 `/api/local` 的名单上 |
| `state` | 新增 `"cloud"`：在云端库、还没整理成可读，点开才取（`native: true`，`mm`/`total` 取自 `.library-index.json`，没有则 null）；取的过程中为 `"preparing"` |

收件箱里的书和以前的本地库一样立即整理（eager）；云端库里的书**从不**自动整理（`cloud.lazy_prepare: false` 才恢复旧行为）。同一本书（指纹相同）在库和收件箱都有时只列收件箱那份。云端库里已落盘、信息齐全的书会被写进 `<库>/.library-index.json`（相对路径为键）。

### 7.3 取书（点开一本云端书）

* `POST /api/prepare {path, inbox?, storage?, open?, desk?, keep?}` → `{status: "preparing"|"fetching"|"ready"|"translate", id, fp, materialized, racked?, evicted?}`。把这本书排到整理队列**最前**；占位文件同时 `cloudctl download`（它立刻返回，文件要过一会儿才到）。云端库的书同时进 rack（见 7.4）。
  * `ready`：给出可开的 `id`，**现在就能打开，不会卡在等云端**（读页面用的文件已在本机）。
  * `fetching`：这本书的页面早就整理过（`id` 已给出，例如迁移后 `native.json` 里已有记录，`/api/library` 里 `state` 是 `native`/`done`、`materialized: false`），但读页面要用的文件（PDF 本身）还是占位文件、正在下载：**再问一次**（`GET /api/prepare` 或再 `POST`），文件不再是占位文件时才变 `ready`。不等它直接去读 `/api/page` 也行，但那一次请求会阻塞到下载完（最长 90 s）。EPUB 若其印刷 PDF（`cache/native/<fp>.pdf`）在本机，哪怕 EPUB 本身还是占位文件也是 `ready`，不会去下载那个 EPUB。
  * `translate`：这本书被选为译本，不做原版整理（有译文页时是 `ready`）。
* `GET /api/prepare?path=…[&inbox=1]`（轮询，什么都不启动）→ 同样结构，`status` 另有 `"failed"`（带 `reason`）、`"cloud"`（没人要过；页面已整理过、文件还是占位文件、也没人要它下载时也是 `cloud`，但 `id` 已给出）；`fetching` 只在服务器 10 分钟内为这个文件发过下载请求时才会报。也可以轮询 `/api/library` 的 `state`。
* `PUT /api/native {path, native, inbox?}`：多一个可选 `inbox`；路径解析先库后收件箱（`storage: "local"` 则先收件箱）。
* 超时：对云文件 `pdfinfo` 20 s → 90 s，`pdftoppm`/`pdftohtml` 60 s → 90 s；云书整理失败记为「暂时」（`NATIVE.transient`），不会像本地坏书那样一直挂着，再点开会重试。
* EPUB 的印刷 PDF（`cache/native/<fp>.pdf`）被清掉后，该书仍在 `/data/books.json` 里、页文本/笔记/书签/全文索引都在；翻页（`/api/page`）、目录（`/api/toc`）时按需重排（Chrome，几秒到几十秒），`POST /api/prepare` 也会提前重排。

### 7.4 rack：本机保留的云端书（`notes/state.json` 的 `local`）

`local` 是 `[{path, fp, id, added[, stuck]}]`，最老在前，`path` 相对库根；容量 `cloud.local_books`（默认 8，最少 1），**桌上书槽有书时容量是 `max(local_books, 桌上书数 + 1)`**（桌上 12 本不会被裁成 8）。客户端 `PUT /api/state` 回传的 `local` 与 `desk` 会被服务器忽略（以磁盘上的为准）。
* **书怎么上 rack**：① 被要过（`POST /api/local {add}`、`POST /api/prepare`）；② **被读过**：经服务器读书的每条路径——`/api/page`（pdftoppm 渲染）、EPUB 的 zip 打开（`/data/<id>/book/…` 各资源，含 `/api/toc` 对 EPUB）、`/api/toc` 对 PDF（pdftohtml）、被清掉的印刷 PDF 重排——读到云端库里的书且它不在名单上时（占位文件被读而取回，或本来就在盘上），把它补进名单末尾，同样按容量把最老的还回。同一本书一分钟内只看一次（占位文件被这次读取回的，2 秒内一次）；在后台线程里做，不拖慢页面。这样迁移后已有页面记录的书（`state` 是 `native`/`done`）也受容量约束。EPUB 印刷 PDF 的书以 EPUB 路径入名单。
* **不会还回**：`open` / `desk` / `keep`（请求里的）、`notes/state.json` 的 `desk`（见 sync）、`paged` 里 10 分钟内翻过页的书、正在被读的文件（pdftoppm/pdftohtml 进行中）、10 分钟内要过下载且还没到的文件、还在队列里取着的书、刚加的这本。还给云端前，该 EPUB 已打开的 zip 句柄会先关掉（否则系统不肯还）。
* **后台看管**（`serve.py` 的 `watch_library` 每分钟，`cloud.background_gc: false` 可关；库不在云挂载上则什么也不做）：① 盘上已落盘、不在名单上的云端书（别的程序取下来的，或迁移前就在的）每轮最多 4 本按文件 mtime 最旧的先补进名单**最前面**（最先出）；② 名单超过容量就还最老的；③ 上次没还成的（Drive 没传完）再试。
* `GET /api/local` → `{capacity, cloud, desk, used_bytes, books: [{path, id, fp, title, status: ready|fetching|preparing|cloud|failed, materialized, size, added, stuck}]}`。`capacity` 是上面算出的有效容量，`desk` 是服务器存着的桌上书 id。库不在云挂载上时 `cloud: false`，名单恒空。
* `POST /api/local {add: path, inbox?, open?, desk?, keep?}`：取书（同 `/api/prepare`）、放到名单末尾；超出容量则**最老的**还回云端（`cloudctl evict`，EPUB 的印刷 PDF 一并删，页文本留着）。**不会还回**：`open`（打开着的书 id）、`desk`（桌上的书 id 数组）、`keep`（id/指纹/路径）、`notes/state.json` 的 `paged` 里 10 分钟内翻过页的书、还在队列里取着的书、刚加的这本。还不上（Drive 还没传完，`uploaded != true`）的标 `stuck`，换下一本最老的，下次变动再试。返回 `{…GET /api/local, added: {…prepare 的结果}, evicted: [{path, id}]}`。收件箱的书不进 rack。
* `POST /api/local {clear: true, open?, keep?[, sweep: true]}`：除打开着的书外全部还回（取着的书、正在读的文件除外；桌上的书**也**还），并把服务器存的 `desk` 清成 `[]`。`sweep` 另外把库里任何已落盘且 Drive 说已上传的书还回，但**不碰**名单上的书、代码工程目录、本程序自己的目录（`HERE`）下的东西、`.` 开头的目录；清空与 sweep 在同一把锁下做，sweep 里重新读名单。
* `POST /api/local {sync: true, desk: [id, …最新在前], open: id|null[, keep]}`：桌上的书槽就是 rack。服务器把 `desk` 存进 `notes/state.json` 的 `desk`（不是云端库的书的 id——本地库、收件箱、不认识的 id——被忽略，不存；最多 64 个），并**整理 rack：只留下打开着的书、桌上的书、`keep`、取着/读着的书、队列里在整理的书，其余全部还回云端**。返回 `{…GET /api/local, evicted: [{path, id}]}`。之后 `add` 与「读到就上 rack」都把存着的 `desk` 当作不可还回，容量按 `max(local_books, len(desk)+1)`。`open` 与 `keep` 会被记 1 小时，供没有请求的后台轮次用。`desk: []` 合法（只留打开着的书）。缺 `desk` 返回 400。
* 前端怎么知道「打开着/桌上的」：服务器不知道，前端在 `sync`（以及 `add`/`prepare`/`clear`）的请求里带 `open`/`desk`。
* `notes/state.json` 另有 `last_read`（书 id → 秒；`PUT /api/state` 里页码变了、或取书时更新）和 `paged`（只在页码变化时更新，用来判断「正在读」）。

### 7.5 工具（`tools/library/`，全部默认 dry-run）

| 工具 | 作用 |
|---|---|
| `cloudctl.swift` → `cache/bin/cloudctl` | `status`（只读元数据，不触发下载）/ `download` / `evict`（只还已上传的），退出码 3 无此文件、5 未上传 |
| `migrate_to_gdrive.py` | `--status --build-index --copy-batches --verify --apply-paths --undo-paths --remove-source`（见文件头） |
| `promote.py` | 收件箱 → 云端库：指纹去重、`<目录>/<名>`、复制 → 等上传 → 写索引 → 迁移笔记/书架记录 → 还回 → 删收件箱副本（`--trash`/`--keep-local`/`--drop-duplicates`） |
| `gc_cache.py` | ① 落盘却不在 rack、近 14 天没读的「散书」还回（桌上 `desk` 的书不动）；② `cache/native/*.pdf` 超 400 MB 预算时按最久没读先删（EPUB 还在、不在 rack 才删） |

`.library-index.json` 的写入（`serve.py`、`promote.py`、`migrate_to_gdrive.py` 可同时在写）：`cloud.merge_index/save_index` 在 `fcntl.flock` 锁（`BR_LOCK_DIR` 或 `<仓库>/cache/locks/<索引路径哈希>.lock`，不放进云端文件夹以免被同步）下读最新内容再合并，写临时文件后 `os.replace`；等锁超过 60 s 抛 `TimeoutError`（`OSError` 子类，`serve.py` 里忽略并下次再写）。

`tools/nobel/` 的书库路径改读 config（`BR_NOBEL_DIR` 可指定）；`build.py library` 多一个 `--also <收件箱>`，`app/reader_app.py` 会带上。`build.fingerprint(path)` 对占位文件直接抛 `cloud.Stub`（除非 `fetch=True`）。

### 7.6 真实迁移的命令顺序（由 lead 在用户确认后执行；每一步先不带 `--apply`）

```bash
cd ~/Desktop/vibe/bilingual-reader
python3 tools/library/migrate_to_gdrive.py --build-index                       # 干跑：文件数/体积
python3 tools/library/migrate_to_gdrive.py --build-index --apply --publish-index   # 写 cache/migration-*.json 与 My Drive/books/.library-index.json
python3 tools/library/migrate_to_gdrive.py --copy-batches                      # 干跑：批次计划
python3 tools/library/migrate_to_gdrive.py --copy-batches --apply              # 长任务，可中断重跑；盘 < 4 GB 自动停
python3 tools/library/migrate_to_gdrive.py --verify --apply                    # 只用 lstat 对大小，结果写进 journal
#   —— 退出阅读器 app（它会写 native.json 等）——
python3 tools/library/migrate_to_gdrive.py --apply-paths                       # 干跑：看要改哪些文件
python3 tools/library/migrate_to_gdrive.py --apply-paths --apply               # 改 config.json 与各记录（备份在 cache/migration-backups/，可 --undo-paths --apply）
#   —— 重启阅读器，确认 /api/library 扫描快、没有书被下载 ——
python3 tools/library/migrate_to_gdrive.py --remove-source                     # 干跑
python3 tools/library/migrate_to_gdrive.py --remove-source --apply [--trash]    # 删 ~/Desktop/books 里 journal 认定已复制且已上传的文件
python3 tools/library/gc_cache.py && python3 tools/library/gc_cache.py --apply
```

### 7.7 2026-12-22 正式迁移时补上的几处

* **逐字节比对**：`--copy-batches` 复制后把源文件与副本的 SHA-256 各算一遍，一致才记入 journal；目标处已有同名同大小的文件也要比，不同就停。`--remove-source` 只删「journal 记 done、大小相同、Drive 说已上传、源文件此刻的 SHA-256 仍等于复制时的」文件，其余逐个列出并保留。`--max-batches N` 只跑几批。
* **路径切换**多管三类：`web/data/nobel-catalog.json`、`novels/*/book.json`，以及用 `~/` 写的路径（`bitext/proust*/config.json`）。`tools/align/rebind_proust.sh` 与 `tools/study_assets/build_{binding,kpw_ui}.py` 改从 `cloud.library_path()` 取书库。
* **按 id 取书**：`POST /api/prepare {id, open, desk}`、`GET /api/prepare?id=`，回答里多了 `size`；不在云端库的书立即 `ready`。已翻译的书若源文件是占位，也会去取（以前直接答 `ready`，翻到没缓存的页会卡住）。
* **前端 `web/cloudbook.js`**：`openBook` 换书前先问一次。书在云端时窗口底边出一行「正在从云端取《…》· 71 MB · 5 秒 [不取了]」，当前这本照常可读；取到后自动换书；可取消，也可改选别的书；180 秒仍取不到就说明原因。启动时若第一本就在云端，会对着桌面等它取完；最后读的书一直在书立上，平时不会遇到。
* **Google Drive 没在运行**（2026-12-23）：`cloud.provider_down()` 看进程在不在（2 秒内只问一次），书是云端存根时回答里带 `"down": true`；窗口底边立刻说明并给「启动 Google Drive」（`POST /api/drive`，只在用户点按钮时启动）。站在门外时这一行显示在门上，可以「先进书房」。这时 `/api/page`、目录、EPUB 直接回“没有”，不再卡 40 秒。取不到的页上写明原因，每 6 秒重试，取到后重排并重拍这一页。
* **桌面镜像**：Google Drive 同时把整个 `~/Desktop` 镜像在云端「电脑」一栏，其中的 `books` 与 `My Drive/books` 是两份独立的文件。删掉本地的，镜像那份会进云端回收站，`My Drive/books` 不受影响。
* **不复制、也不删**：`.venv-ocr` 等点开头的目录（只在本机有用）。
* 巡检脚本 `tools/dev/tour.mjs` 会把所有非 GET 的 `/api/` 换成假回应，测取书时要放行 `/api/prepare`。
* **删除源文件时的筛选**：`--remove-source` 新增 `--books-only`（只删 pdf / epub / djvu / cbz / mobi）、`--scans 目录`（该目录的图片也算书）、`--keep 目录`（整个留下）。路径切换以后 `config.json` 的书库已是 Drive，所以必须明写 `--source ~/Desktop/books`。实际用的命令：`--remove-source --apply --source ~/Desktop/books --books-only --keep patent --scans "österreich/Kronprinzenwerk_AF"`。
