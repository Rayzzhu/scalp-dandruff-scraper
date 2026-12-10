<div align="center">

# 头皮屑刮除 · Scalp Dandruff Scraper

**3D 写实头皮微距去屑护理解压模拟游戏**  
**A Tactile 3D Macro Scalp Exfoliation & Spa Simulation Web Game**

[中文说明](#-中文说明) | [English](#-english)

**在线游玩 / Live Demo**  
- Cloudflare Pages: https://scalp-dandruff-scraper.pages.dev/  
- GitHub Pages: https://rayzzhu.github.io/scalp-dandruff-scraper/

</div>

---

## 中文说明

> 灵感致敬：参考了大市こんにゃく（[@oichi_konnyaku](https://oichikonnyaku.com/hanakakusen/)）制作的《鼻の角栓除去》，将其日式极简护理美学与 3D 微距解压手感完整重构为**头皮屑刮除与头皮护理**体验。

### ✨ 核心特色

- **三阶段完整 Spa 流程**
  1. **热毛巾敷压软化**：3D 针织热毛巾与上升蒸汽软化顽固油脂与厚块头屑，揭开毛巾时自动拍摄「清理前」对比照。
  2. **6 种 3D 立体去屑工具**：
     - **密齿刮屑梳**：34 齿深玳瑁梳，支持「轻刮 / 深刮」，碎屑实时卡在齿缝中，支持「查看」及「拍落」到黑色理发布上。
     - **金属刮板**：磨砂炭黑手柄 + 镜面钢刃，支持「无震动 / 震动」（蓝色 LED 指示灯与细雾粒子），刀刃实时堆积油脂屑垢，支持「查看 / 擦拭」。
     - **精密镊子**：按住大块头屑慢拉可整片剥离并记录 `最大完整片 (mm)`，过快则会碎裂。
     - **微型吸尘器**：烟熏透明集尘仓 + 三档吸力，实时吸入漂浮与散落碎屑。
     - **去屑粘贴条**：「标准 / 加长」两档炭灰异形贴，贴合发缝后拖拽拉片动态 3D 卷曲撕除，背面粘满高对比白/黄头屑。
     - **软毛清扫刷**：胡桃木手柄软刷，扫除落在深色发丝上的干屑与表面浮油。
  3. **头皮舒缓护理**：琥珀玻璃精华滴管（滴落扩散、舒缓揭屑后的泛红）+ 磨砂硅胶按摩梳（提亮头皮水润光泽）。
- **多层次 3D 头皮与头屑系统**
  - **三层合成动态皮肤纹理**：真皮底层 + 发根暗影渐变、动态泛红/投影状态层、1536px 高清毛囊微孔层；精华护理只修护泛红与水润度，不会糊掉毛孔细节。
  - **丝滑成束 3D 发丝**：最高 3,200 根渐细发丝沿自然发缝分列，工具划过会实时弯曲回弹。
  - **4 种头皮类型 & 4 档密度**：`熬夜程序员`、`干燥换季肌`、`三天没洗头`、`极度重度头屑`；支持 `简体中文 / 日本語 / English` 实时切换。
  - **4 种头屑形态**：干性细屑（含落在黑发肩上的浮屑）、发根油脂粒、可方向性卷边整片剥离的大块厚屑、以及发根管状屑鞘。
- **3D 战利品展示台、相册与结算卡片**
  - 每次查看工具堆积物、黑布拍落或撕下粘贴条都会进入 360° 展示台并自动存入本地相册（最多 12 张）。
  - 结算时生成「清理前 / 清理后」对比图、战利品特写与完整统计卡片，支持电脑端一键下载图片或手机端分享 / 长按保存。
- **纯合成 Web Audio ASMR 音效 & 手机 PWA**
  - 零外部音频资源，纯 Web Audio API 实时合成蒸汽嘶声、刮齿摩擦、剥离脆响与精华液滴声。
  - 适配手机竖屏视口、防下拉刷新误触，并附带 PWA 清单（支持添加到手机主屏幕）。

### 🎮 操作指南

| 平台 | 操作工具 | 缩放视野 | 转动头部视角 |
| :--- | :--- | :--- | :--- |
| **手机触屏** | 单指按住拖动 | 双指捏合缩放 | 点击左上角「转动头部」后单指拖动 |
| **电脑键鼠** | 左键按住拖动 | 鼠标滚轮缩放 | 右键按住拖动，或开启「转动头部」 |

### 🛠️ 本地运行

项目采用零打包原生 ES Modules（内置 `vendor/three.module.min.js`），只需 Node.js 即可启动：

```bash
npm install
npm start
```

然后在浏览器访问 `http://127.0.0.1:5173`。  
Windows 用户也可以直接双击 [start-game.bat](./start-game.bat) 一键启动并打开页面。

---

## English

> Inspired by [Nose Blackhead Removal (`hanakakusen`)](https://oichikonnyaku.com/hanakakusen/) by `@oichi_konnyaku`, **Scalp Dandruff Scraper** brings the same minimalist Japanese spa aesthetic and hyper-tactile 3D simulation to macro scalp exfoliation and care.

### ✨ Features

- **Complete 3-Phase Spa Ritual**
  1. **Warm Steamed Towel**: 3D textured towel with rising steam softens stubborn sebum and thick plaques; lifting it captures the canonical **Before** snapshot.
  2. **6 Sculpted 3D Removal Tools**:
     - **Fine Comb**: 34-tooth tortoiseshell comb (`Light / Deep`), visibly trapping flakes between teeth with `Look` and `Tap off` onto a dark barber cloth.
     - **Metal Scraper**: Matte charcoal handle with beveled steel blade (`No vibe / Vibe` cyan LED + micro-mist), visibly mounding waxy sebum along the edge (`Look / Wipe`).
     - **Precision Tweezers**: Pinch and drag gently to peel large plaques intact (tracking `Longest intact mm`), or pull too fast and shatter them.
     - **Micro-Vacuum**: Smoked-glass dust cup (`Low / Med / High`) with helical intake particles.
     - **Adhesive Strip**: Contoured charcoal pore strip (`Regular / Long`) that bonds along the hair part and dynamically curls in 3D as you peel dozens of flakes at once.
     - **Soft Brush**: Walnut barber brush to sweep loose flakes off the surrounding hair shoulders and reduce surface oil sheen.
  3. **Soothing Care**: Amber glass **Serum Dropper** (calms localized redness) + frosted **Silicone Massager** (restores healthy hydrated luster).
- **Multi-Layer Procedural Scalp, Hair & Dandruff**
  - Layered `1536×1536` dynamic skin compositor (dermal base + hair-root ambient shadow + redness/plaque-shadow state layer + crisp pore overlay) + procedural micro-bump & roughness maps.
  - Up to `3,200` silky clumped 3D hair strands framing an organic hair parting with real-time cursor deflection.
  - 4 client presets (`Late-Night Dev`, `Dry Winter Scalp`, `3-Day Unwashed`, `Heavy Crusts`), 4 density levels, and 3 UI languages (`简体中文`, `日本語`, `English`).
- **3D Trophy Inspection, Album & Summary Card**
  - 360° rotatable inspection view for used tools, barber cloth hauls, and peeled strips; automatically saves up to 12 snapshots in `localStorage`.
  - Editorial **Before / After** summary card with per-tool breakdown and PNG export (with native share / long-press save modal on mobile).
- **Zero-Asset Web Audio ASMR & Mobile PWA**
  - Synthesized Web Audio API sound effects (steam, comb teeth friction, crisp peels, vacuum airflow, serum droplets) + responsive portrait mobile camera & PWA manifest.

### 🎮 Controls

- **Mobile / Touch**: One finger to operate tool · Two-finger pinch to zoom · Tap **Turn head** to orbit 360°
- **Desktop**: Left-drag to operate tool · Scroll wheel to zoom · Right-drag (or **Turn head**) to orbit

### 🛠️ Local Development

Zero build step required (uses native ES Modules + bundled Three.js r170):

```bash
npm install
npm start
```

Open `http://127.0.0.1:5173` in your browser (or double-click `start-game.bat` on Windows).

### 📁 Project Structure

```text
├── index.html               # App shell, HUD, modals, importmap
├── styles.css               # Minimalist Japanese spa editorial styling + mobile breakpoints
├── manifest.webmanifest     # PWA manifest for mobile home-screen install
├── icon.svg                 # App icon
├── server.mjs               # Zero-dependency local static HTTP server
├── start-game.bat           # Windows one-click launcher
├── vendor/
│   └── three.module.min.js  # Self-hosted Three.js r170 bundle
├── scripts/
│   ├── deploy-gh-pages.mjs  # GitHub REST API atomic uploader + Pages enabler
│   └── upload-cf-assets.mjs # Cloudflare Pages Direct Upload asset uploader
└── js/
    ├── main.js              # Renderer, lighting, camera, pointer loop, HUD state
    ├── scalp.js             # Curved scalp geometry + multi-layer dynamic skin canvas
    ├── hair.js              # Silky clumped 3D instanced hair strands + deflection
    ├── flakes.js            # 4 stateful dandruff types + loose debris & dust motes
    ├── sound.js             # Synthesized Web Audio ASMR engine
    ├── state.js             # Client presets, density configs, default settings
    ├── i18n.js              # Chinese / Japanese / English localization
    ├── inspect.js           # 3D trophy staging & snapshot capture
    ├── album.js             # Local 12-slot trophy album
    ├── summary.js           # Editorial Before/After card + PNG export/share
    └── tools/               # towel, comb, scraper, tweezers, vacuum, strip, brush, care
```
