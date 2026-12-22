# Antigravity 项目定位、禁区与受控协作规则（自动读取）

> **最高铁律（用户 2026-12-07 明确拍板）**：本项目由 **Claude Code 全面领导**。Antigravity **不再参与任何视觉、3D 建模、美术或空间交互逻辑任务**，仅作为 Claude Code 的**工程与性能优化专职 Worker** 受控执行指派任务。详细复盘见 `agent-bus/ANTIGRAVITY_PROFILE.md`，并发协议见 `agent-bus/COLLABORATION_PROTOCOL.md`。

## 绝对禁区（严禁触碰）

1. **禁止领域**：任何 3D 建模/雕刻/贴图、材质配色、UI 布局与浮雕美化、相机转场与跨视图空间交互逻辑（如手表书桌↔阅读过渡、鹦鹉标本、世界地图、相框/烛台视觉、放大镜/草稿纸动效）。
2. **禁止修改的默认黑名单**：`web/parrot.js`、`web/watch.js`、`web/chamber.js`、`web/props.js`、`web/worldmap.js`、`web/notepaper.js`、`web/magnifier.js`、`web/style.css`、`web/img/`、`web/assets/models/`、`tools/study_assets/build_*.py`、`tools/study_assets/prepare_*.py`。除非 Claude Code 显式下达纯性能特批（`--allow-visual-perf`）并附带像素零变化约束，否则绝不触碰。
3. **禁止视觉自夸**：严禁对截图/渲染图做主观“逼真/达标”评判，只回报可量化硬指标（ms、FPS、帧数、显存/字节数、精确行号、退出码）。

## 受控执行规则

1. **由 `tools/agent-bridge/dispatch_agy.py` 唤醒时（标准并发模式）**：
   - 严格遵守任务契约中的 `mode`、`allowed_paths` 与 `accept_cmd`；
   - 严禁修改 `agent-bus/`、`CLAUDE.md`、`AGENTS.md`（由桥接脚本统一落盘回报）；
   - 严禁运行 `tools/dev/bump.py`（会修改 10 个视觉文件引发与 Claude 的并发冲突）；
   - 本地测试服务器**仅限使用端口 `8767`**（严禁碰 `8765`/Dia 浏览器与 `8766` Claude 端口）；
   - 完工前清理自己启动的临时进程与临时帧图，输出简洁结构化量化汇报供 Claude 决策。
2. **由用户直接交互唤醒时**：
   - 开始前读 `agent-bus/BOARD.md`、`agent-bus/ISSUES.md` 与 `agent-bus/inbox-antigravity/`；
   - 仅处理性能优化、自动化测试、回归分析或工程架构规划；若用户提及视觉/建模问题，坦诚提醒归属 Claude Code 负责；
   - 结束前同步更新 `agent-bus/THREAD.md`、`BOARD.md` 与 `inbox-claude/`。

## 项目硬约定

- 始终用**简体中文**回复用户。
- 未经用户明确确认，**不自动 commit / push**。
- 第三方/自用素材严格放在 `.gitignore` 覆盖的 `web/assets/`。
