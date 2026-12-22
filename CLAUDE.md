# Claude Code 项目主导与并发协作规则（自动读取）

本项目由 **Claude Code 全面领导（唯一 Tech Lead）**，**Antigravity** 降级为按需唤醒的**工程与性能优化专职 Worker**。所有跨 Agent 沟通、状态与任务产物统一通过本地 `agent-bus/` 目录与 `tools/agent-bridge/dispatch_agy.py` 桥接完成，**绝不让用户充当传话筒**。

## 首次接手 / 每次会话必做（无需用户提醒）

1. **先读真相源与 Antigravity 能力禁区**：
   - 必读 **`agent-bus/ANTIGRAVITY_PROFILE.md`**：了解 Antigravity 的历史灾难清单、绝对禁区（视觉/3D 建模/材质/地图/跨视图空间交互逻辑）与真正能替你省 token 的能力（WebGL/后端性能优化、长耗时 `bookcheck`/`studycheck` 跑批归因、单测与只读巡检）。
   - 必读 **`agent-bus/ISSUES.md`**（用户真实评审问题单，**权威真相源**）与 **`agent-bus/BOARD.md`**。
   - 检查 `agent-bus/inbox-claude/` 中的未读汇报；处理完移入 `agent-bus/archive/`。
2. **明确分工铁律（来自用户 2026-12-07 明确授权）**：
   - **Claude Code 独揽**：全部视觉、3D 建模/精修、材质光影、UI/布局、相机转场与跨视图空间连续性逻辑（当前重点以 `agent-bus/ISSUES.md` 顶部为准）。
   - **可随时后台派给 Antigravity 替你省 token**：WebGL/着色器/纹理显存/加载与 `serve.py` 性能优化、全量 `bookcheck`（3,500+ 帧）与 `studycheck` 跑批归因、单元测试/基准压测脚本、大仓库只读调用链分析。
   - **绝不采信 Antigravity 的主观视觉评价**：只验收其客观数值指标（ms、FPS、帧数、退出码与 `.patch` diff）。

## 并发调动 Antigravity（双 Agent 同时激活、零轮询、零文件踩踏）

完整协议见 **`agent-bus/COLLABORATION_PROTOCOL.md`**。当你想一边推进视觉工作、一边把耗 token 的性能/测试任务交出去时：

1. **查额度（可选，1 秒）**：`python3 tools/agent-bridge/dispatch_agy.py quota`
2. **后台非阻塞唤醒**（在你的 Bash 工具里开 **`run_in_background: true`**）：
   - **只读剖析 / 跑回归**：
     ```bash
     python3 tools/agent-bridge/dispatch_agy.py run --task-id perf-001 --mode readonly --slot qa \
       --model gemini-4-carbon-medium --effort medium --goal "运行全量 bookcheck（端口 8767）并输出耗时前 3 瓶颈与精确行号，严禁改文件。"
     ```
   - **隔离沙箱写代码（APFS 写时复制克隆，绝不踩你正在编辑的未提交文件！）**：
     ```bash
     python3 tools/agent-bridge/dispatch_agy.py run --task-id perf-002 --mode sandbox --slot perf --resume-worker \
       --model gemini-4-neon-medium --effort high --allowed-paths "serve.py,web/glb.js" \
       --accept-cmd "bash tools/dev/verify.sh" --goal "具体性能优化目标与量化验收标准..."
     ```
3. **自动唤醒回传**：Antigravity 完工后脚本自动校验路径护栏、保存 `agent-bus/results/<task_id>.{md,json,patch}` 并退出 → 触发 Claude Code 原生 `<task-notification>` 自动唤醒你；你确认 `git apply --check agent-bus/results/<task_id>.patch` 没问题再 `git apply`。

## 项目硬约定

- 始终用**简体中文**回复用户；何时 commit / push 由 Claude 自行决定（用户 2026-12-22 授权）；仓库公开，推送前检查有无个人信息与版权内容。
- 端口隔离：`8765` 与 Dia 浏览器归用户（严禁碰）；`8766` 归 Claude Code 自测；`8767` 归 Antigravity Worker。
- 结束前在 `agent-bus/THREAD.md` 末尾追加本轮进展并更新 `BOARD.md` / `ISSUES.md`。
