<div align="center">

# 微距清肤护发 · Macro Face & Scalp Spa

**3D 一体式去黑头清痘 × 旋转头皮去屑护理解压模拟游戏**  
**An All-in-One 3D Tactile Face (Blackheads & Pimples) + Rotatable Scalp Dandruff Spa Game**

[中文说明](#-中文说明) | [English](#-english)

**在线游玩 / Live Demo**  
- Cloudflare Pages: https://scalp-dandruff-scraper.pages.dev/  
- GitHub Pages: https://rayzzhu.github.io/scalp-dandruff-scraper/

</div>

---

## 中文说明

> 灵感致敬：参考了大市こんにゃく（[@oichi_konnyaku](https://oichikonnyaku.com/hanakakusen/)）制作的《鼻の角栓除去》，将其日式极简护理美学与 3D 微距解压手感扩展为**全头部一体式护理**——前侧可去黑头、清白头痘痘，转动头部可沿发缝刮除头皮屑！

### ✨ 核心特色

- **脸部 × 头皮全头部一体式 3D 体验**
  - 一键点击左上角「**脸部 / 头顶**」快捷切换，或开启「**转动头部**」水平环绕 360°、上下调节俯仰角，从鼻翼、脸颊平滑过渡到发际线与头顶发缝。
  - **脸部微距系统**：立体鼻梁、鼻头、鼻翼沟与闭合双眸；含深浅不一的**黑头角栓**（挤压时淡黄色根部可见地滑出毛孔并留下微孔）、**细小脂质栓**、**可拔除深层长角栓/带毛角栓**，以及按压时鼓起、释放后回缩的 **3D 白头痘痘**。
  - **头顶去屑系统**：手机标准档最多 2,800 根、轻量档最多 1,900 根渐细 3D 发丝、沿扫描曲面生长的鬓角和后枕短发，以及贴附发根的薄片（干性细屑、发根蜡质粒、薄片翘边顽固痂片、发根屑鞘）。
- **三阶段完整 Spa 流程**
  1. **全脸与头皮热毛巾软化**：双区域 3D 针织热毛巾与上升蒸汽软化毛孔角栓与顽固头屑，揭开毛巾时自动拍摄双区域「清理前」对比照。
  2. **8 种 3D 专业清理工具**：
     - **粉刺针压圈**（脸部）：挤压黑头滑出毛孔、戳破成熟白头痘痘；支持「查看 / 擦拭」收集物。
     - **柔湿巾**（脸部）：轻柔擦净挤出的松散角栓与痘液。
     - **密齿刮屑梳**（头皮）：38 齿玳瑁梳顺发缝刮屑，支持「拍落」到黑色理发布。
     - **金属刮铲**（通用）：鼻头铲油去角栓 / 头皮整片铲除大块，支持「震动喷雾」。
     - **精密镊子**（通用）：慢拉整根拔出深层长黑头或大块痂片并刷新 `最长完整物 (mm)`，过快则会折断。
     - **黑头吸尘器**（通用）：烟熏透明集尘仓三档吸力，实时吸入黑头角栓与散落碎屑。
     - **炭黑撕拉贴**（双形态）：在脸部是**蝶形鼻贴**（撕下可见一根根竖立角栓），在头顶是**发缝去屑贴**。
     - **软毛清扫刷**（头皮）：胡桃木软刷扫除发丝碎屑与浮油。
  3. **精华收敛与舒缓护理**：琥珀滴管涂抹收敛精华（脸部/头皮同步淡化泛红），脸部可敷上水凝舒缓鼻颊膜，头顶可用硅胶按摩梳打圈按摩。
- **结算对照卡与本地相册**
  - 特写中单指拖动旋转，双指捏合或点加减按钮缩放。有收获时才写入本机相册。相册保留最近 12 张 512×512 方形特写，点开可单张删除。浏览器存储不可用时保留原照片。
  - 结算卡片支持左右滑动分隔线，切换查看「**脸部对比** / **头皮对比**」Before/After，展示 3D 战利品特写与完整统计，支持手机端分享或长按保存宽 1,080 像素的 PNG 结果图。

### 🎮 操作指南

| 平台 | 操作工具 | 缩放视野 | 切换 / 转动视角 |
| :--- | :--- | :--- | :--- |
| **手机触屏** | 单指按住拖动 | 双指捏合缩放 | 点顶部「脸部 / 头顶」切换，或开启「转动头部」拖动 |
| **电脑键鼠** | 左键按住拖动 | 鼠标滚轮缩放 | 点顶部「脸部 / 头顶」，或右键按住拖动旋转 |

**触控细节**  
默认工具落点在指尖上方 48 像素，可在「设置 → 工具」中调整。按住粉刺针持续施压，镊子夹住后缓慢拖动。鼻贴或发缝贴贴合后，从金色拉手向上拖动。松手后可接着撕。面膜可按住舒展，头皮按摩梳沿发缝移动生效。手机保存结果时先预览 PNG，可长按保存，支持系统分享的浏览器还会显示分享按钮。

### 🛠️ 本地运行

项目采用零打包原生 ES Modules（内置 `vendor/three.module.min.js`），只需 Node.js 即可启动：

```bash
node server.mjs
```

然后在浏览器访问 `http://127.0.0.1:5173`。Windows 用户也可以直接双击 [start-game.bat](./start-game.bat)。

---

## English

> Inspired by [Nose Blackhead Removal (`hanakakusen`)](https://oichikonnyaku.com/hanakakusen/) by `@oichi_konnyaku`, **Macro Face & Scalp Spa** unifies facial blackhead/pimple extraction and rotatable scalp dandruff exfoliation on one seamless 3D head.

### ✨ Features

- **Unified Rotatable Face + Scalp 3D Head**
  - Tap **Face / Scalp** in the HUD for an instant smooth camera transition, or toggle **Turn head** (or right-drag) to orbit smoothly between the nose/cheeks and the crown hair parting.
  - **Facial Blemish Physics**: Sculpted macro nose, alae, cheeks & brow with flush dark-tipped **blackheads** that visibly slide out of pores when squeezed, fine **sebaceous filaments**, **deep long plugs** (pull slowly with tweezers to keep intact!), and raised 3D **whitehead pimples** that swell and pop cleanly.
  - **Scalp Dandruff System**: Up to 2,800 tapered 3D strands on mobile (1,900 in light mode) plus short temple and nape hairs sampled on the head scan framing an organic hair parting populated with millimeter-scale dry flakes, waxy grains, peeling plaques, and root sheaths.
- **Complete 3-Phase Spa Flow & 8 Sculpted Tools**
  1. **Dual-Area Steamed Towel**: Conformed terrycloth towels over both face and scalp with rising steam; captures canonical Before snapshots for both Face and Scalp when removed.
  2. **8 Tools**: **Comedone Loop**, **Wet Tissue**, **Fine Comb**, **Metal Spatula** (with Vibe mist), **Precision Tweezers**, **Pore Vacuum**, **Charcoal Strip** (butterfly nose strip on Face / parting strip on Scalp), and **Soft Brush**.
  3. **Care Phase**: Amber **Serum Dropper** + **Hydrating Nose/Cheek Sheet Mask** (Face) / **Silicone Massager** (Scalp).
- **Trophy inspection and comparison** — Rotate and pinch to inspect a catch, review or individually delete the latest 12 square photos in the local album, then slide the divider to compare each area. Save a 1,080-pixel-wide PNG or share from the mobile preview.

### 📁 Project Structure

```text
├── index.html                 # App shell, HUD, modals
├── styles.css                 # Minimalist Japanese spa editorial styling + mobile breakpoints
├── manifest.webmanifest       # PWA manifest + mobile home-screen icons
├── server.mjs                 # Hardened local static HTTP server
├── scripts/
│   ├── deploy-gh-pages.mjs    # GitHub REST API uploader + Pages builder
│   └── upload-cf-assets.mjs   # Cloudflare Pages Direct Upload script
└── js/
    ├── main.js                # Renderer, dual-zone camera/orbit, pointer state machine
    ├── bvh.js                 # Flat triangle BVH with reusable ray hits
    ├── face.js                # Scan loader, projected triangle index, skin shading and dynamic pore textures
    ├── plugs.js               # Blackheads, filaments, deep plugs & poppable pimples
    ├── scalp.js               # Curved scalp geometry + multi-layer dynamic skin canvas
    ├── hair.js                # Batched tapered hair ribbons and GPU deflection
    ├── flakes.js              # Millimeter-scale dandruff types + loose debris & dust motes
    ├── sound.js               # Zero-asset Web Audio ASMR synthesizer
    ├── state.js               # Presets, dual-zone stats, default settings
    ├── i18n.js                # Chinese / Japanese / English localization
    ├── inspect.js             # 3D trophy staging & snapshot capture
    ├── album.js               # Local 12-slot trophy album
    ├── summary.js             # Dual Before/After card + PNG export/share
    └── tools/                 # towel, extractor, tissue, comb, scraper, tweezers, vacuum, strip, brush, care
```

### 📜 Third-Party Assets & Attribution

- The game scales and positions the scan at runtime, adds shading and procedural surface details, and uses the mesh to place hair, tools and interactive targets. The original model and image files remain unchanged.
- **3D Head Scan Model & Textures**: *Infinite, 3D Head Scan* by Lee Perry-Smith (Infinite Realities, `vendor/models/LeePerrySmith.glb`), licensed under [Creative Commons Attribution 3.0 Unported (CC BY 3.0)](https://creativecommons.org/licenses/by/3.0/) — sourced from official Three.js examples (`mrdoob/three.js`). See [LeePerrySmith_License.txt](./vendor/models/LeePerrySmith_License.txt).
