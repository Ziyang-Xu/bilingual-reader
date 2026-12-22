# 腾讯混元 3D（Hunyuan3D-2.1）照片级建模与项目接入实战文档

> 本文档完整沉淀 2026-12-06 在本项目中使用 **Tencent Hunyuan3D-2.1** 重建巴西肉桂绿颊小太阳鹦鹉（*Pyrrhura molinae*）标本（v2 初版，最终成品 `web/assets/models/conure.glb`，11,299 面 / 439 KB，`bookcheck` 全绿 `FAIL 0 WARN 0`）的全部实操流程、原始参数、避坑细节与复用脚本，供后续其他高精 3D 物件建模直接复用。

> **2026-12-07 实测更正（Claude Code）**：当前首选流程见文末第七节（实拍照 + 本机抠图 + 匿名只出形状 + 照片投射贴图）。下文第二节的“原生支持四视图”**不成立**；`/generation_all` 现在单次申请 270 秒显卡时间，匿名调用会被直接拒绝。

---

## 一、核心思路：为什么那次效果好？

直接拿生活抓拍照扔给图生 3D 模型往往会带入复杂背景、硬阴影与遮挡残影；而完全靠代码/程序化几何体拼装复杂有机体几乎不可能逼真。那次效果好的关键在于一条四段式管线：

1. **真实实拍解剖对齐**：先看 Wikimedia 等真实高清实拍图，明确目标物件的准确比例、姿态与配色；
2. **制作“摄影测量级”纯白无影棚拍参考图**：用高精生图（或棚拍实物照）产出一张**纯白无缝背景（`#FFFFFF`）、零投影、均匀柔光箱打光、四周留白无裁切、完整清晰主体**的单视图（条件允许时更推荐多视图）；
3. **云端 GPU 调用 `tencent/Hunyuan3D-2.1`（`/generation_all`）**：约 **2 分钟**内一次生成高精度网格 + **2K BaseColor + 2K MetallicRoughness PBR 贴图**；
4. **保真减面与 1K 贴图拆包装裱（绝不代码强雕原网格）**：只做干净减面、坐标系对齐、贴图降采样至 1K 与底座装裱，保留原重建的完整有机形态与材质质感。

---

## 二、Step 1 · 准备高质量输入图（决定 80% 成品质量）

### 1. 输入图硬标准
- **背景**：纯白无缝背景（`#FFFFFF`），无地面阴影、无杂物、无文字水印；
- **布光**：**均匀无影的柔光箱漫射光**（photogrammetry softbox lighting），避免死黑阴影或过曝高光被永久烘焙进 BaseColor 贴图；
- **构图**：经典 3/4 视角（约 45°），主体从头到尾完整入画且四周留足白边（绝不裁切尾尖/边缘）；
- **多视图无效**：接口虽然留着 `mv_image_front/back/left/right` 参数，但 [Space 源码](https://huggingface.co/spaces/tencent/Hunyuan3D-2.1/raw/main/gradio_app.py) 只在多视图专用模型（路径含 `mv`）下读取它们，2.1 会忽略。需要多视图只能用混元官网的 3.x（要登录）。

### 2. 当次实测成功的参考图生成 Prompt（存档复用）
当年生成 `conure_studio_cinnamon_3dref.jpg` 所用的完整英文提示词（按需替换物种/物件即可复用其布光与构图约束）：

```text
Generate ONE ultra-photorealistic studio natural-history photograph of a single living Cinnamon Green-Cheeked Conure (Pyrrhura molinae, cinnamon color mutation) perched naturally on a short horizontal weathered natural fruitwood branch stub, isolated completely on a pure solid seamless white (#FFFFFF) studio background with zero drop shadows and zero other objects.

Exact anatomical accuracy of a real Pyrrhura molinae (cinnamon mutation):
- Camera angle: classic three-quarter view facing 45 degrees toward the left, full bird visible from top of crown to very tip of long pointed tail with comfortable white margin all around (nothing cropped!).
- Posture: authentic alert, compact, plump yet sleek conure posture leaning gently forward at ~50 degrees on the short horizontal bark branch, gripping the branch naturally with both small pinkish-grey zygodactyl scaly feet.
- Head & face: compact rounded slightly flat-topped head covered in soft velvety warm khaki-taupe/pale-beige feathers, delicate muted olive-green cheek patches, a TINY compact tucked-in hooked pale horn-ivory parrot beak (NOT oversized!), fluffy cheek feathers softly framing the lower beak, and a large expressive glossy pitch-black eye with a crisp bright creamy-white bare periophthalmic eye-ring.
- Body & plumage: soft scalloped pale buff-beige barred throat and upper chest, lush warm olive-lime green folded wings tightly hugging the body with sleek dusty cobalt-turquoise primary flight feather tips, a small soft mottled warm terracotta-maroon patch on the lower center belly, and a long slender sleek graduated cinnamon-maroon pointed tail extending cleanly downward behind the perch.
- Lighting & style: completely even, shadowless, diffuse professional 3D-photogrammetry studio softbox lighting (ideal for 3D reconstruction: no harsh black shadows, no blown highlights, razor-sharp macro feather barb detail everywhere, realistic natural photography on 100mm macro lens). No text, no watermark, no pedestal, no extra twigs or leaves blocking the bird.
```

---

## 三、Step 2 · 零依赖调用云端 `tencent/Hunyuan3D-2.1`

### 1. 接口与当次实测参数
- **HuggingFace Space**：`tencent/Hunyuan3D-2.1`（`https://tencent-hunyuan3d-2-1.hf.space`）
- **核心端点**：`/generation_all`（一步完成去背 → 形状生成 → 减面 → 2K PBR 纹理烘焙 → GLB 导出）
  - （若只需白模不烤贴图，可用 `/shape_generation`）
- **当次实测参数与耗时明细**：
  - `steps=30`、`guidance_scale=5.5`、`octree_resolution=320`、`check_box_rembg=True`、`num_chunks=8000`、`seed=42`、`randomize_seed=False`
  - 实测总耗时 **119.55 秒**（去背 1.0s + 形状生成 23.4s + 减面 3.5s + 2K 纹理生成 90.3s + GLB 转换 1.3s）
  - 原始输出：
    - `res[0]` → `white_mesh.obj`（**1.46 MB**，299,706 面未减面高模，已留存于 `web/assets/models/raw/conure_hunyuan21_white.obj`）
    - `res[1]` → `textured_mesh.glb`（**7.12 MB**，40,000 面带 UV 与内嵌 2K `baseColorTexture` + 2K `metallicRoughnessTexture`，已留存于 `web/assets/models/raw/conure_hunyuan21_raw.glb`）

### 2. 可直接复用的调用脚本（已修正 Gradio 返回字段坑）
本机无需全局安装依赖，直接用 `uv run --with gradio_client` 即可运行：

```bash
uv run --with gradio_client python3 - <<'EOF'
import os, shutil
from gradio_client import Client, handle_file

IMG = "path/to/studio_ref.jpg"         # 单图输入（纯白无影背景）
OUT_DIR = "web/assets/models/raw"      # 放在 .gitignore 覆盖的 web/assets/ 下
PREFIX = "my_asset_hunyuan21"
os.makedirs(OUT_DIR, exist_ok=True)

# 若有 HuggingFace Token（Pro/自建副本可免受免费 ZeroGPU 每日配额限制），传入 hf_token=os.environ.get("HF_TOKEN")
client = Client("tencent/Hunyuan3D-2.1", hf_token=os.environ.get("HF_TOKEN"))

res = client.predict(
    image=handle_file(IMG),
    mv_image_front=None,               # 2.1 忽略多视图参数
    mv_image_back=None,
    mv_image_left=None,
    mv_image_right=None,
    steps=30,                          # 1..100，30 为标准质量
    guidance_scale=5.5,                # 推荐 5.0..6.0
    seed=42,
    octree_resolution=320,             # 16..512，256=Standard，320~384 细节更锐利
    check_box_rembg=True,              # 自动抠图去背
    num_chunks=8000,
    randomize_seed=False,
    api_name="/generation_all",
)

def extract_path(item):
    # 关键坑点：Hunyuan3D-2.1 Space 的 Gradio File 返回 dict 键名是 'value'（不是 'path'）！
    if isinstance(item, str):
        return item
    if isinstance(item, dict):
        return item.get("value") or item.get("path")
    return None

white_src = extract_path(res[0])
glb_src   = extract_path(res[1])
if white_src and os.path.exists(white_src):
    dst = os.path.join(OUT_DIR, f"{PREFIX}_white.obj")
    shutil.copy2(white_src, dst)
    print("SAVED WHITE OBJ:", dst, os.path.getsize(dst), "bytes")
if glb_src and os.path.exists(glb_src):
    dst = os.path.join(OUT_DIR, f"{PREFIX}_raw.glb")
    shutil.copy2(glb_src, dst)
    print("SAVED TEXTURED GLB:", dst, os.path.getsize(dst), "bytes")
print("STATS:", res[3])
EOF
```

> **配额**（[官方文档](https://huggingface.co/docs/hub/spaces-zerogpu)，2026-12-07 查）：匿名每天 2 分钟，免费账号 5 分钟，PRO 40 分钟。`/shape_generation` 实际约 30 秒；`/generation_all` 单次申请 270 秒，匿名调用报 “larger than the maximum allowed”。
>
> **令牌**：上面脚本里 `hf_token=os.environ.get("HF_TOKEN")` 在变量未设置时，客户端仍会自动带上本机缓存的 HuggingFace 令牌（`~/.cache/huggingface/token`）。未经用户同意不要这样调用；`tools/study_assets/hunyuan_shape.py` 会拒绝带令牌运行。

---

## 四、Step 3 · 后处理、贴图拆包与 WebGL 性能预算

参考已验证脚本：`tools/study_assets/prepare_conure_scan.py`（当前已还原为干净的 v2 版本）。运行命令：

```bash
python3 tools/study_assets/prepare_conure_scan.py --textures
blender --background --python tools/study_assets/prepare_conure_scan.py
```

### 1. 从原始 GLB 拆出独立 1K PBR 贴图（极其关键的性能红线！）
- `textured_mesh.glb` 内嵌的贴图通道：`gltf['images'][0]` 为 BaseColor（注意在混元导出中它以 `data:image/png;base64,...` 写在 `uri` 中，而非 `bufferView`，解析代码需同时兼容 `uri` 与 `bufferView`），`gltf['images'][1]` 为 glTF MetallicRoughness（G=Roughness，B=Metallic）。
- **必须降采样到 `1024×1024`**（不要直接上 2K）：
  - **实测血泪教训**：最初把 3 张 2048×2048 贴图（约 48 MB 未压缩 RGBA 显存解码上传）+ 20K 面直接挂到书房场景时，触发了 `s-up` 阶段 **1.78 秒 GPU 上传卡顿**，`bookcheck` 直接报 `FAIL 7`；
  - 将 `diff / nor / arm` 降采样为 1024×1024 并把主体减面至 **~9,600 面**后，总 GLB 仅 **439 KB（11,299 面）**，`bookcheck` 3,575 帧立即恢复 **`FAIL 0 WARN 0`**。
- **贴图通道微调**：
  - `conure_real_diff.jpg`（1K, quality=92）：Lanczos 下采样原 BaseColor；
  - `conure_real_nor.jpg`（1K）：对 BaseColor 亮度做轻量 Sobel（`strength=2.2`）生成微羽丝/树皮切线法线，弥补减面后的微观光影层次；
  - `conure_real_arm.jpg`（1K）：按本项目 `web/pbr_mat.js` 约定打包——`R=255`（满 AO）、`G=clip(rough, 115, 245)`（防止生物羽毛出现塑料高光）、`B=min(metal, 18)`（锁定非金属介质，杜绝金属反光）。

### 2. Blender 减面、坐标系对齐与底座装裱
1. **减面比例**：用 Blender `DECIMATE` 从 40,000 面压至 **~9,600 面**，开启全表面 `use_smooth = True`，调用 `mesh.validate(verbose=False)` 清理导出前潜在非流形告警；
2. **坐标系与镜像**：
   - 本项目书房场景为 **Z-up 毫米坐标系**，因此导出 glTF 必须设 **`export_yup=False`**、`export_materials='NONE'`（材质由前端 `web/pbr_mat.js` 接管统一打光）；
   - 如需左右镜像翻转朝向（让鸟朝向书桌右侧书页），对顶点 X 取反后**务必执行 `mesh.flip_normals()`**，否则面片法线全部内翻发黑；
3. **无损装裱**：保留原扫描主体与原栖木枝干，仅在底部生成胡桃木车削底座（`plinth`）、黄铜颈环（`brass_collar`）、拉丁铭牌（`plaque`）与一根向上无缝插进原栖木底部的果木支杆（`branch_stem`）。

---

## 五、Step 4 · 前端 WebGL 接入（`web/parrot.js` + `web/pbr_mat.js`）

- **纹理加载**：用 `loadPbrTex('assets/models/textures/conure_real_*.jpg?v=...', { normal, onLoad: notify })`（内部已设 `flipY = false`，与 glTF `TEXCOORD_0` 原生匹配）；
- **PBR 材质**：
  ```js
  const conureRealMat = makePbrMat(LU, conureDiffTex, {
    norMap: conureNorTex,
    armMap: conureArmTex,
    tint: [0.91, 0.89, 0.86], // 轻微收敛棚拍自带亮度，贴合书房暖光
    metal: 1.0,
    rough: 0.96,
    aoStr: 0.55,
    norStr: 0.78,
    sheen: 0.16,
  });
  ```
- **羽色型切换**：复用同一套真实羽丝纹理，通过 `conureRealMat.uniforms.tint` 实时切换肉桂/蓝化肉桂/原始/凤梨/白耳 5 种羽色型。

---

## 六、避坑与经验总结

1. **原始素材务必永久留档在 `web/assets/models/raw/`**：该目录受 `.gitignore` 保护，随时可无损重跑后处理而不消耗云端额度。
2. **绝不要用 Python 数学位移公式强行雕改重建好的有机体**（v3 惨痛教训）：若发现脚偏大、头型或羽毛边缘不够满意，正确做法只有两条——① **上游换更准确的参考图 / 补齐正背左右四视图重跑 Hunyuan3D-2.1**；② **在 Blender 图形界面里用真实雕塑笔刷人工精修**。
3. **永远做 4 视角 Blender 环拍检查后再进 WebGL**：`conure_hunyuan21_raw.glb` 导出后，先用 EEVEE 拍 `front / left34 / right34 / back / head` 确认无破面与穿帮，再装裱上线，避免把坏模型直接塞进书房。
4. **守住 1K 贴图 + ≤ 12K 面预算**：既能保持近景照片级观感，又能确保 `tools/bookcheck/run.sh` 稳定高帧率零告警。

---

## 七、2026-12-07：实拍照 + 照片投射贴图（匿名可跑，当前首选）

**结论**：用一张清楚的实拍侧面照代替生成的棚拍参考图，白模细节明显更好（蜡膜、嘴裂、眼睑、胸羽起伏、脚趾与爪）；贴图直接用那张照片投射，拍到的一侧几乎与照片一致，另一侧镜像。弱处是正前方和背顶（照片没拍到，靠邻近羽毛推出来）。

**选照片**：一张全身侧面照，尾尖、脚都完整，鸟不被遮挡，背景越简单越好。姿态就是成品姿态——想要停在树枝上的标本，就得找停在树枝上的照片。

```bash
# 1. 抠图（macOS 自带的主体分割）。接口自带的抠图在杂乱背景下会失败：木柱被长成一大片薄板。
swift tools/study_assets/lift_subject.swift web/assets/models/raw/<photo>.jpg web/assets/models/raw/<photo>_cut.png

# 2. 只出形状（上传到 Hugging Face；匿名，每天约两次）
HF_HOME=<空目录> HF_HUB_DISABLE_IMPLICIT_TOKEN=1 HF_HUB_DISABLE_TELEMETRY=1 \
  uv run --no-project --python 3.12 --with gradio_client python tools/study_assets/hunyuan_shape.py <photo>_cut.png <下载目录>

# 3. 在抠图上量出眼睛、喙、脚的轮廓，写进 marks.json（格式见 photo_bake.py 开头）
# 4. 减面到 4 万面、展 UV、投射照片、从高模烘法线
blender --background --factory-startup --python tools/study_assets/photo_bake.py -- white_mesh.glb <photo>_cut.png marks.json <输出目录>
# 5. 出样张给用户认形认色
blender --background --factory-startup --python tools/study_assets/photo_views.py -- <输出目录>/bird.blend <渲染目录>
```

**小太阳现有素材**：照片 `raw/conure_photo_cinnamon.jpg`（Wikimedia Commons “Pyrrhura molinae - cinnamon mutation.jpg”），白模 `raw/conure_hunyuan21_photo_white.glb`，标记 `tools/study_assets/conure_photo_marks.json`，成品与样张 `web/assets/models/candidates/conure-2026-12-07c/`（均未上线）。

**还没做**：绒羽与光泽（沿用 `conure_parts.py` 的做法）、底座装裱、接入书房（贴图降到 1K、守住第四节的性能预算）。

**换物种**：同样五步，只换照片和 marks.json。冠羽（如玄凤）这类薄结构预计重建不好，需要用羽片补上。
