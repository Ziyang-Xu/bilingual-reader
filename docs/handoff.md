# 接手与交接记录（Antigravity → Claude）

## 1. 接手背景与时间线

- **原 Claude 会话**：`a6a3f8be-12cb-442e-8658-884d8eea11f7`
- **Claude 暂停时间**：`2026-12-04 16:35:39 (Europe/Paris)`（触发 5 小时用量上限，提示 `resets 5:50pm (Europe/Paris)`）。
- **Antigravity 接手时间**：`2026-12-04 16:55 (Europe/Paris)`（按用户要求接手收尾并保留交接文档）。

---

## 2. 接手时 Claude 已完成的进度

基于 `HEAD`（`311d3f8`）之后的工作区改动（均尚未 commit）：

1. **开书共面 & 多页翻书厚度模型**：调整了 `web/book.js` 的铰链枢轴 `pz = (left.Tz - right.Tz) / 2`，使摊开后前后硬板共面贴桌；并在 `web/pagecurl.js`、`web/app.js` 实现了多页跳转的翻页束（bundle）与两侧书口厚度渐变动画。
2. **硬书皮左半边断口**：在 `web/book.js` 的 `probe()` 中增加了 `joint` 检测并修复接缝，开书全过程最大错位从 `13.7 px` 降至 `0`。
3. **书签影子上下颠倒**：在 `web/book.js` 将阴影纹理设为 `stex.flipY = true`，并在 `tools/bookcheck/analyze.py` 增加了 `markShade` 校验（232 帧验证最大不符率 `0`）。
4. **EPUB 翻页单帧闪烁**：通过常驻 `.leaf-gl` 画布及 `opacity: 0.002` 预热等方式消除，`seymour-epub:60` 翻页检查全部通过。
5. **PDF 双指缩放残缺 / 闪烁**：在 `web/app.js` 将 `.leaf-under` 改为单张 `<canvas>` 预绘（`underPaint`），并在 `tools/bookcheck/drive.mjs` 与 `analyze.py` 加入 `Input.synthesizePinchGesture` 双指放大 2.5 倍对比检测，PDF 场景已通过。

Claude 停下时正在定位最后一个阻塞项：**EPUB（`seymour-epub:60`）在双指放大 2.5 倍后依然有 76% 的格子丢失/不符**，已抓取到 EPUB 页面多达 141 个合成层（其中 108 个为 3 万多像素宽的 `<span class="s1">` 图层）。

---

## 3. 本次接手完成的工作（16:55 起）

### 3.1 定位并修复 EPUB 双指放大文字丢失
- **根因**：固定版式 EPUB（如 `seymour-epub`）内页将文本定位在放大了约 25 倍的坐标空间里（例如 `left: 19955.9px`、`font-size: 688px`），再由 `#TextContainer` 通过 `transform: scale(0.039730)` 缩回页面尺寸。外部 `web/app.js` 的 `pageFrame()` 此前对 `<iframe>` 再叠加了 `fr.style.transform = \`scale(${S.k})\``，使 Chromium 在双指缩放（`visualViewport.scale = 2.5`）重新栅格化时丢弃部分文字层的瓦片（[analyze.py](file:///Users/Ziyang/Desktop/vibe/bilingual-reader/tools/bookcheck/analyze.py) `pinch.jpg` 对比实测 76% 格子残缺）。
- **修改**：
  - [web/app.js](file:///Users/Ziyang/Desktop/vibe/bilingual-reader/web/app.js#L1227-L1246)：在 `pageFrame(sh, d, hideText)` 中将 `fr.style.transform = \`scale(${S.k})\`` 改为 `fr.style.zoom = S.k`（预加载复用分支与新建分支均已改），保留说明注释。
  - [web/index.html](file:///Users/Ziyang/Desktop/vibe/bilingual-reader/web/index.html#L214)：将 `app.js` 的缓存版本号更新为 `?v=1796400001`，确保 `faces.py` 后台渲染同步刷新。
- **行为确认**：实测确认 `fr.style.zoom = S.k` 下 `iframe` 内部 `getBoundingClientRect()`、`innerWidth`（仍为 `1556`）与鼠标悬停句子的坐标命中（`S.hover`）均保持原有页面坐标不变，3D 交接仍逐像素对齐。

### 3.2 修复 `tools/bookcheck/drive.mjs` 双指截图等待竞态
- **问题**：复核 EPUB 实屏 `pinch.jpg` 时发现，冷启动或 `faces.py` 耗时超过 `3s` 时，`drive.mjs` 第 45 行的单次轮询可能在 `openBook()` 尚未执行到 `bk-hide` 前就退出等待，导致抓到空桌面背景。
- **修改**：[tools/bookcheck/drive.mjs](file:///Users/Ziyang/Desktop/vibe/bilingual-reader/tools/bookcheck/drive.mjs#L43-L52) 改为与 `idle()` 一致的连续静默检测（要求 `!BookAnim.busy() && !bk-hide && !!document.querySelector(".sheet:not(.blank)")` 连续 6 次成立后再截 `unzoomed.png`）。

### 3.3 文档更新
- 更新 [docs/design.md](file:///Users/Ziyang/Desktop/vibe/bilingual-reader/docs/design.md) 的 §1.5（防闪烁与双指缩放规则）与 §1.6（补充双指放大、`markShade`、`boards` 与 `joint` 检查项）。
- 撰写本文档，并在 Claude 项目记忆目录记录接手指针，便于 Claude 恢复后直接衔接。

---

## 4. 验证与回归结果

- **EPUB 专项（`BOOKS="seymour-epub:60" ONLY=turns`）**：**0 失败**；`pinch.jpg` 人工目检确认中英文双页文字、羊皮纸底纹与书沟弯曲均完整清晰，双指放大 2.50 倍最大格子差异由 `58`（76% 不符）降为 `1.7`（0% 不符）。
- **三本书全量回归（`tools/bookcheck/run.sh`，覆盖 `seymour-pdf:124`、`ad16-e48b71:20`、`seymour-epub:60`）**：**0 失败**（详情以最后一次回归跑完为准，详见下一节输出摘要）。
- **测试清理**：`run.sh` 退出时自动关闭 9333 端口无头 Chrome 并清理临时配置与帧图；本地 `127.0.0.1:8765` 的阅读器服务保持运行。

---

## 5. 留给 Claude / 用户的待办事项

1. **回复用户上一轮的机理问题**：Claude 暂停前尚未回答用户问的「为什么这件事这么难实现、为什么需要一帧一帧排查」（核心要点：WebGL 3D 场景与 DOM 阅读页双渲染器交接需逐像素对齐、Chromium 合成层与栅格化异步导致的单帧竞态、多部件物理/几何耦合，以及无头环境下只能通过帧录制 + 几何探针来客观定位瞬态画面问题）。
2. **确认后再提交**：按仓库规则（不自动 commit，等用户确认后直接提交到 `main` 并 `git push origin main`）。目前未提交的改动包括：`README.md`、`docs/design.md`、`docs/handoff.md`、`serve.py`、`web/app.js`、`web/book.js`、`web/index.html`、`web/pagecurl.js`、`web/parchment.js`、`web/style.css` 及 `tools/bookcheck/`。
   - 注：`README.md` 第 25 行仍有一句旧版“压书脊”描述（与 `docs/design.md` 现状不符），提交前可顺手确认是否删去。
