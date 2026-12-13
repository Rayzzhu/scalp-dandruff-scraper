import * as THREE from '../vendor/three.module.min.js';
import { createRayHit } from './bvh.js';
import { t } from './i18n.js';
import { CLIENT_PRESETS, DEFAULT_SETTINGS, createInitialState } from './state.js';
import { ScalpSystem, getScalpHeight, getScalpNormal } from './scalp.js';
import { FaceSystem } from './face.js';
import { HairSystem } from './hair.js';
import { FlakeSystem } from './flakes.js';
import { PlugSystem } from './plugs.js';
import { SoundEngine } from './sound.js';
import { TowelTool } from './tools/towel.js';
import { ExtractorTool } from './tools/extractor.js';
import { TissueTool } from './tools/tissue.js';
import { CombTool } from './tools/comb.js';
import { ScraperTool } from './tools/scraper.js';
import { TweezersTool } from './tools/tweezers.js';
import { VacuumTool } from './tools/vacuum.js';
import { StripTool } from './tools/strip.js';
import { BrushTool } from './tools/brush.js';
import { CareTools } from './tools/care.js';
import { InspectController } from './inspect.js';
import { AlbumStore } from './album.js';
import { populateSummary, refreshSummaryZoneImages, downloadSummaryImage } from './summary.js';

const TOOL_ORDER = ['extractor', 'tissue', 'comb', 'scraper', 'tweezers', 'vacuum', 'strip', 'brush'];
const SCALP_TARGET = new THREE.Vector3(0, 1.32, -0.15);
const FACE_TARGET = new THREE.Vector3(-0.05, -8.3, 6.4);

function buildStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x585253);

  const geos = [];
  const mats = [];
  const makePanel = (w, h, col, pos, rot) => {
    const g = new THREE.PlaneGeometry(w, h);
    const m = new THREE.MeshBasicMaterial({ color: col });
    geos.push(g);
    mats.push(m);
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(...pos);
    mesh.rotation.set(...rot);
    envScene.add(mesh);
  };

  makePanel(10, 12, 0xfffaf0, [0, 8, 0], [Math.PI / 2, 0, 0]);
  makePanel(6, 11, 0xf5e8d8, [-8, 2, 0], [0, Math.PI / 2, 0]);
  makePanel(3, 11, 0xe8eef5, [8, 2, 0], [0, -Math.PI / 2, 0]);
  makePanel(6, 10, 0xfff3e6, [0, -2, 14], [0, Math.PI, 0]);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  for (const g of geos) g.dispose();
  for (const m of mats) m.dispose();
  return rt;
}

class ScalpApp {
  constructor() {
    this.state = createInitialState();
    this.album = new AlbumStore();
    this.sound = new SoundEngine();
    this.contextLost = false;
    this._needsStaticRender = true;
    this._awakeUntil = 0;
    this._lastPaint = 0;

    const isMobileViewport = window.innerWidth < 768 || (navigator.maxTouchPoints || 0) > 0;
    this.isMobileViewport = isMobileViewport;
    this.canvas = document.getElementById('c');
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: !isMobileViewport,
        // Snapshots are read immediately after an explicit render.
        preserveDrawingBuffer: false,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      this._showWebGLFallback(err);
      return;
    }

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobileViewport ? 1.35 : 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this._canvasRect = this.canvas.getBoundingClientRect();
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xd6d0c6);
    this._envRT = buildStudioEnvironment(this.renderer);
    this.scene.environment = this._envRT.texture;

    this.camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 100);
    this.camTarget = FACE_TARGET.clone();
    this.camYaw = 0.12;
    this.camPitch = 1.44;
    this.camDist = this._getDefaultCamDist('face');
    this._camAnim = null;
    this._updateCameraProjection();

    // Sculptural raking studio lighting (hanakakusen warmth + crisp macro relief)
    const hemi = new THREE.HemisphereLight(0xfff4ed, 0xc98e7b, 0.63);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff3e8, 1.88);
    key.position.set(-7.2, 9.7, 14.4);
    key.target.position.set(0, -4.2, 3.1);
    this.scene.add(key.target);
    key.castShadow = true;
    const shadowRes = isMobileViewport ? 512 : 2048;
    key.shadow.mapSize.set(shadowRes, shadowRes);
    key.shadow.bias = -0.00018;
    key.shadow.normalBias = 0.022;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 34;
    key.shadow.camera.left = -9;
    key.shadow.camera.right = 9;
    key.shadow.camera.top = 12;
    key.shadow.camera.bottom = -14;
    this.keyLight = key;
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0xf4f6ff, 0.47);
    fill.position.set(7, 1, 9);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffecdd, 0.45);
    rim.position.set(6.4, 3.2, -4.8);
    this.scene.add(rim);

    // Core 3D world container (hidden during 3D trophy inspection)
    this.worldGroup = new THREE.Group();
    this.worldGroup.visible = false;
    this.scene.add(this.worldGroup);

    this.scalp = new ScalpSystem(this.renderer);
    this.face = new FaceSystem(this.renderer);
    this.hair = new HairSystem();
    this.flakes = new FlakeSystem(this.scalp, this.hair);
    this.plugs = new PlugSystem(this.face);
    this.worldGroup.add(
      this.scalp.group,
      this.face.group,
      this.hair.group,
      this.flakes.group,
      this.plugs.group
    );

    // Subtle tool contact ring for precision aim (especially helpful with mobile finger offset)
    const ringGeo = new THREE.RingGeometry(0.16, 0.21, 28);
    ringGeo.rotateX(-Math.PI / 2);
    this.contactRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0x2a2521,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.contactRing.visible = false;
    this.worldGroup.add(this.contactRing);

    // All 8 tools + steam towel + care tools
    this.towel = new TowelTool(this.face);
    this.extractor = new ExtractorTool();
    this.tissue = new TissueTool();
    this.comb = new CombTool();
    this.scraper = new ScraperTool();
    this.tweezers = new TweezersTool();
    this.vacuum = new VacuumTool();
    this.strip = new StripTool(this.flakes, this.plugs, this.face);
    this.brush = new BrushTool();
    this.care = new CareTools();
    this.worldGroup.add(
      this.towel.group,
      this.extractor.group,
      this.tissue.group,
      this.comb.group,
      this.scraper.group,
      this.tweezers.group,
      this.vacuum.group,
      this.strip.group,
      this.brush.group,
      this.care.group
    );

    this.inspect = new InspectController(this.scene, this.camera, this.renderer);

    // Pointer & interaction state machine
    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this.pointers = new Map();
    this.gestureMode = 'idle'; // idle | tool | orbit | pinch | inspect
    this.activePointerId = null;
    this.lastHit = new THREE.Vector3(-0.06, -8.35, 8.8);
    this.lastHitNormal = new THREE.Vector3(0, 0, 1);
    this.lastHitZone = 'face';
    this.prevHit = null;
    this._previous = new THREE.Vector3();
    this._sample = new THREE.Vector3();
    this._surfaceSample = createRayHit();
    this._dragDir = new THREE.Vector3();
    this._pullDir = new THREE.Vector3();
    this._grabOffset = new THREE.Vector3();
    this._faceHit = createRayHit();
    this._scalpHit = createRayHit();
    this._coords = { x: 0, y: 0 };
    this._move = { clientX: 0, clientY: 0, pointerType: '', dragging: false };
    this._pendingPeel = 0;
    this._stripCapture = (items) => this._recordRemovals('strip', this.strip.zone, items);
    this.lastPtr = { x: 0, y: 0 };
    this.grabbedPlaque = null;
    this.grabbedPlug = null;
    this.grabStartPos = new THREE.Vector3();
    this.stripDragStartY = 0;
    this.stripDragArmed = false;
    this.careConfirmTimer = null;
    this.careConfirming = false;
    this.toastTimer = null;
    this.steamElapsed = 0;
    this.activeSettingsTab = 'tools';
    this._lastHudCounterAt = 0;
    this._lastDropAt = 0;
    this._lastMoveMs = performance.now();
    this._lastMoveSampleMs = performance.now();
    this._dragSpeedPx = 0;
    this._pendingToolMove = null;
    this._touchDownPos = { x: 0, y: 0 };
    this._up = new THREE.Vector3(0, 1, 0);
    this._countersEl = document.querySelector('.counters');
    this._lastPulseAt = 0;
    this._pulseTimer = null;
    this.aim = document.getElementById('aim');
    this._aimPoint = new THREE.Vector3();
    this._lastVacTickAt = 0;
    this._lastPressAt = 0;
    this._lastCareAt = 0;
    this._snapTarget = null;
    this._pointerIsTouch = false;
    this._activeHit = false;
    this._lastPinchDist = 0;

    this.sound.onInterrupt = () => this._endActiveGesture();
    this._bindWebGLContextEvents();
    // Avoid spending a full frame budget on a motionless close-up.
    const wake = () => { this._awakeUntil = performance.now() + 2300; };
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'click', 'resize', 'input']) {
      window.addEventListener(type, wake, { capture: true, passive: true });
    }
    document.addEventListener('visibilitychange', wake);
    this._resetCamera(this.state.startZone, false);
    this._bindUI();
    this._bindCanvas();
    this.applyLanguage(this.state.lang);

    this._faceLoadPromise = this.face.load((pct) => {
      const btn = document.getElementById('btn-start');
      if (btn) btn.style.setProperty('--load-pct', `${Math.round(pct * 100)}%`);
    })
      .then(() => {
        this.scalp.fitToHead(this.face.mesh.geometry);
        this.towel.rebuildFaceTowel(this.face);
        this.care.rebuildFaceMask(this.face);
        const s = this.face.getFaceSurface(-0.06, -8.35);
        if (this.state.activeZone === 'face' && s.valid) {
          this.lastHit.set(s.x, s.y, s.z);
          this.lastHitNormal.copy(s.normal);
        }
        this._buildPreviewWorld();
        this.worldGroup.visible = true;
        const startBtn = document.getElementById('btn-start');
        startBtn.classList.remove('loading');
        startBtn.disabled = false;
        startBtn.textContent = t(this.state.lang, 'startBtn');
        this._needsStaticRender = true;
      })
      .catch((err) => {
        console.error('Face model load failed:', err);
        this._showWebGLFallback(err);
      });

    this._lastFrame = performance.now();
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);

    const resize = () => {
      if (this._resizeRAF) return;
      this._resizeRAF = requestAnimationFrame(() => {
        this._resizeRAF = 0;
        this._onResize();
      });
    };
    window.addEventListener('resize', resize);
    window.visualViewport?.addEventListener('resize', resize);
    window.visualViewport?.addEventListener('scroll', resize, { passive: true });
    window.addEventListener('orientationchange', () => {
      this._endActiveGesture();
      resize();
      // Some WebViews report the pre-rotation bounds for the first frame.
      clearTimeout(this._rotationTimer);
      this._rotationTimer = setTimeout(resize, 300);
    });
    this._onResize();
  }

  _showWebGLFallback() {
    this.contextLost = true;
    this._endActiveGesture();
    this.sound.stopAllLoops();
    document.getElementById('webgl-fallback')?.classList.remove('hidden');
    const retryBtn = document.getElementById('btn-webgl-retry');
    if (retryBtn && !retryBtn.dataset.bound) {
      retryBtn.dataset.bound = '1';
      retryBtn.addEventListener('click', () => window.location.reload());
    }
  }

  _bindWebGLContextEvents() {
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this._showWebGLFallback();
      // Drop old render-target listeners while their owning GL context is
      // still lost. Disposing them after restore deletes foreign objects.
      this.inspect.releaseCapture();
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
      this.scene.environment = null;
      this._envRT?.dispose();
      this._envRT = null;
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      for (const skin of [this.face, this.scalp]) {
        skin.diffTex.needsUpdate = true;
        skin.roughTex.needsUpdate = true;
      }
      this._envRT = buildStudioEnvironment(this.renderer);
      this.scene.environment = this._envRT.texture;
      document.getElementById('webgl-fallback')?.classList.add('hidden');
      this._resumePage();
    });
  }

  _buildPreviewWorld() {
    if (!this.face.ready) return;
    const preset = CLIENT_PRESETS[this.state.presetId];
    this.scalp.reset(preset, this.state.settings);
    this.face.reset(preset, this.state.settings);
    if (this._hairQuality !== this.state.settings.quality) {
      this._hairQuality = this.state.settings.quality;
      this.hair.build(this._hairQuality, this.isMobileViewport);
    }

    const scalpCount = this.flakes.generate(preset, this.state.amountId, this.state.settings);
    const faceCount = this.plugs.generate(preset, this.state.amountId, this.state.settings);
    this.face.flush(performance.now(), true);
    this.scalp.flush(performance.now(), true);
    this.state.stats.scalpInitial = scalpCount;
    this.state.stats.faceInitial = faceCount;
    this.state.stats.totalInitial = scalpCount + faceCount;
    this._updateCounters();
  }

  _getZonePose(zone) {
    if (zone === 'face') {
      return {
        yaw: 0.095,
        pitch: 1.535,
        dist: this._getDefaultCamDist('face'),
        target: FACE_TARGET.clone(),
      };
    }
    return {
      yaw: 0.08,
      pitch: 0.36,
      dist: this._getDefaultCamDist('scalp'),
      target: SCALP_TARGET.clone(),
    };
  }

  _updateCamera() {
    // Move the pivot toward the skull center on rear views so the camera
    // never crosses the scanned surface, even at maximum zoom.
    const side = 1 - THREE.MathUtils.smoothstep(Math.cos(this.camYaw), -0.8, 0.72);
    const shift = Math.max(0, this.camTarget.z) * side;
    const r = this.camDist + shift;
    const sinP = Math.sin(this.camPitch);
    const cosP = Math.cos(this.camPitch);
    const x = this.camTarget.x + r * sinP * Math.sin(this.camYaw);
    const y = this.camTarget.y + r * cosP;
    const z = this.camTarget.z - shift + r * sinP * Math.cos(this.camYaw);
    this.camera.position.set(x, y, z);
    this.camera.lookAt(this.camTarget.x, this.camTarget.y, this.camTarget.z - shift);
    this.camera.updateMatrixWorld();
  }

  _getDefaultCamDist(zone = this.state.activeZone) {
    const aspect = this._canvasRect.width / Math.max(1, this._canvasRect.height);
    if (zone === 'face') {
      if (aspect < 0.85) {
        return THREE.MathUtils.clamp(9.4 + (0.85 - aspect) * 5.2, 10.2, 11.8);
      }
      return 8.4;
    }
    if (aspect < 0.85) {
      return THREE.MathUtils.clamp(9.6 + (0.85 - aspect) * 5.2, 10.4, 12.0);
    }
    return 9.8;
  }

  _updateCameraProjection() {
    const aspect = this._canvasRect.width / Math.max(1, this._canvasRect.height);
    this.camera.fov = aspect < 0.85 ? 46 : 40;
    this.camera.aspect = aspect;
    this.camera.clearViewOffset();
    if (this.state.phase === 'start') {
      const { width: w, height: h } = this._canvasRect;
      const compact = w < 760;
      const dx = compact ? 0 : Math.min(215, w * 0.21);
      const dy = compact ? Math.min(h * 0.25, 173) : 0;
      this.camera.setViewOffset(w, h, dx, dy, w, h);
    }
    this.camera.updateProjectionMatrix();
  }

  _resetCamera(zone = this.state.activeZone, animate = true) {
    const pose = this._getZonePose(zone);
    this.focusZone(zone, { animate, forcePose: pose });
  }

  focusZone(zone, opts = {}) {
    const animate = opts.animate !== false;
    this._endActiveGesture();
    this._stripZoom = this._priorZoom = null;
    this.camera.zoom = 1;
    this._updateCameraProjection();
    const prevZone = this.state.activeZone;
    this.state.activeZone = zone;

    const pose = opts.forcePose || this._getZonePose(zone);
    if (animate) {
      this._camAnim = {
        elapsed: 0,
        duration: 0.42,
        fromYaw: pose.yaw + Math.atan2(Math.sin(this.camYaw - pose.yaw), Math.cos(this.camYaw - pose.yaw)),
        fromPitch: this.camPitch,
        fromDist: this.camDist,
        fromTarget: this.camTarget.clone(),
        toYaw: pose.yaw,
        toPitch: pose.pitch,
        toDist: pose.dist,
        toTarget: pose.target.clone(),
      };
    } else {
      this._camAnim = null;
      this.camYaw = pose.yaw;
      this.camPitch = pose.pitch;
      this.camDist = pose.dist;
      this.camTarget.copy(pose.target);
      this._updateCamera();
    }

    if (this.lastHit && this.lastHitNormal) {
      if (zone === 'face') {
        const s = this.face?.ready ? this.face.getFaceSurface(-0.06, -8.35) : null;
        if (s && s.valid) {
          this.lastHit.set(s.x, s.y, s.z);
          this.lastHitNormal.copy(s.normal);
        } else {
          this.lastHit.set(-0.06, -8.35, 8.8);
          this.lastHitNormal.set(0, 0, 1);
        }
        this.lastHitZone = 'face';
      } else {
        this.lastHit.set(0, getScalpHeight(0, 0), 0);
        this.lastHitNormal.copy(getScalpNormal(0, 0));
        this.lastHitZone = 'scalp';
      }
    }

    if (prevZone !== zone) {
      this._onZoneChanged(zone);
    }
    this._syncZoneUI();
    this._updateCounters();
  }

  _onZoneChanged(zone) {
    if (this.state.phase === 'extract') {
      const tId = this.state.activeTool;
      if (zone === 'face' && (tId === 'comb' || tId === 'brush')) {
        this.selectTool('extractor');
      } else if (zone === 'scalp' && (tId === 'extractor' || tId === 'tissue')) {
        this.selectTool('comb');
      } else if (tId === 'strip') {
        this._applyNewStrip();
      }
    } else if (this.state.phase === 'care') {
      this.care.setStep(this.state.careStep, zone);
    }
  }

  _syncZoneUI() {
    const z = this.state.activeZone;
    document.getElementById('btn-view-face')?.classList.toggle('active', z === 'face');
    document.getElementById('btn-view-scalp')?.classList.toggle('active', z === 'scalp');
    const tag = document.getElementById('cnt-zone-tag');
    if (tag) {
      tag.textContent = t(this.state.lang, z === 'face' ? 'zoneFaceShort' : 'zoneScalpShort');
    }
  }

  _onResize() {
    if (this.contextLost) return;
    const vp = window.visualViewport;
    const useVisual = vp && Math.abs(vp.scale - 1) < 0.01;
    const w = Math.round(useVisual ? vp.width : window.innerWidth);
    const h = Math.round(useVisual ? vp.height : window.innerHeight);
    if (!w || !h) return;
    if (w !== this._viewWidth || h !== this._viewHeight) {
      this._viewWidth = w;
      this._viewHeight = h;
      document.documentElement.style.setProperty('--view-h', h + 'px');
      this.renderer.setSize(w, h);
    }
    this._canvasRect = this.canvas.getBoundingClientRect();
    this._updateCameraProjection();
    if (this.inspect.active) {
      this.inspect.resize();
    } else if (this._camAnim) {
      this._camAnim.toDist = this._getDefaultCamDist();
    } else if (!this.state.orbitMode) {
      this.camDist = this._getDefaultCamDist();
      this._updateCamera();
    }
    this._fitStripView();
    this._needsStaticRender = true;
    this._awakeUntil = performance.now() + 300;
  }

  _pausePage() {
    this._endActiveGesture();
    this.sound.stopAllLoops();
  }

  _resumePage() {
    if (document.hidden || this.contextLost) return;
    this._onResize();
    this._lastFrame = performance.now();
    this._awakeUntil = this._lastFrame + 2300;
    if (this.state.phase === 'steam' && !this.towel.removing) this.sound.startSteam();
    else if (this.sound.ctx) this.sound.unlock();
  }

  _bindUI() {
    // Language switch on start screen
    document.querySelectorAll('.lang-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        this.applyLanguage(btn.dataset.lang);
      });
    });

    // Start zone focus chips
    document.querySelectorAll('#zone-grid .choice-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        document.querySelectorAll('#zone-grid .choice-chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        this.state.startZone = chip.dataset.zone;
        this.focusZone(this.state.startZone, { animate: true });
      });
    });

    // Preset chips
    document.querySelectorAll('#preset-grid .choice-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        document.querySelectorAll('#preset-grid .choice-chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        this.state.presetId = chip.dataset.preset;
        const p = CLIENT_PRESETS[this.state.presetId];
        Object.assign(this.state.settings, {
          oilSheen: p.oilSheen,
          redness: p.redness,
          flakeColor: p.flakeColor,
          flakeSize: p.flakeSize,
          hardness: p.hardness,
        });
        this._buildPreviewWorld();
      });
    });

    // Amount chips
    document.querySelectorAll('#amount-grid .choice-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        document.querySelectorAll('#amount-grid .choice-chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        this.state.amountId = chip.dataset.amount;
        this._buildPreviewWorld();
      });
    });

    // Start button
    document.getElementById('btn-start').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.startSession();
    });

    // Quick view switchers in HUD
    document.getElementById('btn-view-face').addEventListener('click', () => {
      this.sound.playClick();
      this.state.orbitMode = false;
      this._syncOrbitUI();
      this.focusZone('face', { animate: true });
    });
    document.getElementById('btn-view-scalp').addEventListener('click', () => {
      this.sound.playClick();
      this.state.orbitMode = false;
      this._syncOrbitUI();
      this.focusZone('scalp', { animate: true });
    });

    // Album open/close
    document.getElementById('btn-start-album').addEventListener('click', () => this.openAlbum());
    document.getElementById('btn-sum-album').addEventListener('click', () => this.openAlbum());
    document.getElementById('btn-close-album').addEventListener('click', () => {
      document.getElementById('album-modal').classList.add('hidden');
      this._closeAlbumPhoto();
      document.getElementById('album-grid').replaceChildren();
    });
    document.getElementById('btn-album-zoom-close').addEventListener('click', () => this._closeAlbumPhoto());
    const updateAlbum = (ok) => {
      if (!ok) {
        document.getElementById('album-status').textContent = t(this.state.lang, 'albumWriteFailed');
        return;
      }
      this._closeAlbumPhoto();
      this.renderAlbumGrid();
    };
    document.getElementById('btn-album-delete').addEventListener('click', () => {
      if (this._albumItemId) updateAlbum(this.album.remove(this._albumItemId));
    });
    document.getElementById('btn-album-clear').addEventListener('click', () => updateAlbum(this.album.clear()));

    // Phase 1 Remove Towel
    document.getElementById('btn-remove-towel').addEventListener('click', () => {
      this.sound.playClick();
      this.finishSteamPhase();
    });

    // Orbit toggle & Reset cam
    document.getElementById('btn-orbit').addEventListener('click', () => {
      this.sound.playClick();
      this._endActiveGesture();
      this.state.orbitMode = !this.state.orbitMode;
      this._syncOrbitUI();
    });
    document.getElementById('btn-reset-cam').addEventListener('click', () => {
      this.sound.playClick();
      this._resetCamera(this.state.activeZone, true);
    });

    // Tool drawer
    document.getElementById('btn-swap').addEventListener('click', () => {
      this.sound.playClick();
      this._endActiveGesture();
      this._dismissHint();
      document.getElementById('tool-drawer').classList.toggle('hidden');
    });
    document.getElementById('btn-close-drawer').addEventListener('click', () => {
      document.getElementById('tool-drawer').classList.add('hidden');
    });

    // Bottom bar
    document.getElementById('btn-hide-hud').addEventListener('click', () => {
      this.state.hudHidden = true;
      document.getElementById('hud').classList.add('hidden');
      document.getElementById('btn-show-hud').classList.remove('hidden');
    });
    document.getElementById('btn-show-hud').addEventListener('click', () => {
      this.state.hudHidden = false;
      document.getElementById('hud').classList.remove('hidden');
      document.getElementById('btn-show-hud').classList.add('hidden');
    });

    document.getElementById('btn-sound').addEventListener('click', () => {
      this.sound.unlock();
      this.state.soundEnabled = !this.state.soundEnabled;
      this.sound.setConfig({ enabled: this.state.soundEnabled });
      this._syncSoundButton();
    });

    // Settings modal
    document.getElementById('btn-settings').addEventListener('click', () => {
      this.sound.playClick();
      this._endActiveGesture();
      this.renderSettingsBody();
      document.getElementById('settings-modal').classList.remove('hidden');
    });
    document.getElementById('btn-close-settings').addEventListener('click', () => {
      document.getElementById('settings-modal').classList.add('hidden');
    });
    document.querySelectorAll('#settings-tabs .tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#settings-tabs .tab-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.activeSettingsTab = btn.dataset.tab;
        this.renderSettingsBody();
      });
    });
    document.getElementById('btn-refill').addEventListener('click', () => {
      this.sound.playClick();
      this._refillAll();
      document.getElementById('settings-modal').classList.add('hidden');
    });
    document.getElementById('btn-reset-settings').addEventListener('click', () => {
      this.sound.playClick();
      this.state.settings = { ...DEFAULT_SETTINGS };
      const p = CLIENT_PRESETS[this.state.presetId];
      this.state.settings.oilSheen = p.oilSheen;
      this.state.settings.redness = p.redness;
      this.state.settings.flakeColor = p.flakeColor;
      this.state.settings.flakeSize = p.flakeSize;
      this.state.settings.hardness = p.hardness;
      this.sound.setConfig({ volume: this.state.settings.volume, style: this.state.settings.soundStyle });
      this.scalp.applyVisualSettings(this.state.settings);
      this.face.applyVisualSettings(this.state.settings);
      this._applyQualityRuntime(this.state.settings.quality);
      this.renderSettingsBody();
    });

    // To Care (double-tap confirmation)
    const toCareBtn = document.getElementById('btn-to-care');
    toCareBtn.addEventListener('click', () => {
      this.sound.playClick();
      if (!this.careConfirming) {
        this.careConfirming = true;
        toCareBtn.classList.add('confirming');
        toCareBtn.textContent = t(this.state.lang, 'tapAgain');
        clearTimeout(this.careConfirmTimer);
        this.careConfirmTimer = setTimeout(() => {
          this.careConfirming = false;
          toCareBtn.classList.remove('confirming');
          toCareBtn.textContent = t(this.state.lang, 'toCare');
        }, 2500);
      } else {
        this.careConfirming = false;
        clearTimeout(this.careConfirmTimer);
        toCareBtn.classList.remove('confirming');
        toCareBtn.textContent = t(this.state.lang, 'toCare');
        this.startCarePhase();
      }
    });

    // Phase 3 Care buttons
    document.getElementById('btn-care-next').addEventListener('click', () => {
      this.sound.playClick();
      this._endActiveGesture();
      this.state.careStep = this.state.careStep === 'dropper' ? 'massager' : 'dropper';
      this.care.setStep(this.state.careStep, this.state.activeZone);
      this._syncCareUI();
    });
    document.getElementById('btn-care-done').addEventListener('click', () => {
      this.sound.playClick();
      this.finishSession();
    });

    // Inspect close
    document.getElementById('btn-inspect-close').addEventListener('click', () => {
      this.sound.playClick();
      this.closeInspection();
    });

    // Summary zone switcher
    document.querySelectorAll('#sum-zone-switch .choice-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sound.playClick();
        this.state.snapshots.summaryZone = btn.dataset.sumZone;
        refreshSummaryZoneImages(this.state);
      });
    });

    // Summary actions
    const saveCard = document.getElementById('btn-save-card');
    saveCard.addEventListener('click', async () => {
      this.sound.playClick();
      const rem = this.flakes.getRemainingCount() + this.plugs.getRemainingCount();
      saveCard.disabled = true;
      try {
        await downloadSummaryImage(this.state, rem);
      } finally {
        saveCard.disabled = false;
      }
    });
    document.getElementById('btn-play-again').addEventListener('click', () => {
      this.sound.playClick();
      this.returnToStart();
    });
    document.getElementById('btn-close-save-preview').addEventListener('click', () => {
      document.getElementById('save-preview-modal').classList.add('hidden');
      document.getElementById('save-preview-img').removeAttribute('src');
      document.getElementById('btn-share-card').onclick = null;
    });
  }

  _endActiveGesture(keepPointers = false, keepPeel = false) {
    if (!keepPointers) this.pointers?.clear();
    if (!keepPeel) this._pendingPeel = 0;
    if (this.gestureMode === 'orbit' && !this.contextLost) {
      // A single drag can travel from the nose to the parting. Leave
      // the tool on the visible surface when returning to treatment.
      const center = this._raycastHead(this._canvasRect.left + this._canvasRect.width / 2, this._canvasRect.top + this._canvasRect.height / 2);
      if (center) {
        this.lastHit.copy(center.point);
        this.lastHitNormal.copy(center.normal);
        this.lastHitZone = center.zone;
      }
    }
    this.gestureMode = 'idle';
    this.activePointerId = null;
    this._activeHit = false;
    this._sampleDistance = 0;
    this._touchStart = null;
    this._snapTarget = null;
    this._pointerIsTouch = false;
    this.aim?.classList.add('hidden');
    this.grabbedPlaque = null;
    this.grabbedPlug = null;
    this.stripDragArmed = false;
    this.prevHit = null;
    this._pendingToolMove = null;
    this._lastPinchDist = 0;
    this.hair?.setDeflection(null, false);
    this.face?.setPress(null, null, false);
    if (!this.contextLost && !document.hidden) {
      const now = performance.now();
      this.face?.flush(now, true);
      this.scalp?.flush(now, true);
    }
    this.sound.setVacuumActive(false);
  }

  _effectiveToolCoords(clientX, clientY, pointerType) {
    const offset = pointerType === 'touch' ? (this.state.settings.touchOffsetPx || 0) : 0;
    this._coords.x = clientX;
    this._coords.y = Math.max(this._canvasRect.top + 8, clientY - offset);
    return this._coords;
  }

  _bindCanvas() {
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('touchstart', () => this.sound.unlock(), { passive: true });
    this.canvas.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1 && (this.inspect.active || this.state.phase === 'extract' || this.state.phase === 'care')) {
        const x = e.touches[0].clientX;
        if (x < 28 || x > window.innerWidth - 28) e.preventDefault();
      }
    }, { passive: false });

    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.contextLost || document.hidden) return;
      if (!this.inspect.active && this.state.phase !== 'extract' && this.state.phase !== 'care') return;
      this._dismissHint();
      if (this._resizeRAF) this._onResize();
      const drawer = document.getElementById('tool-drawer');
      if (!drawer.classList.contains('hidden')) {
        drawer.classList.add('hidden');
        return;
      }
      this.sound.unlock();
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
      try { this.canvas.setPointerCapture(e.pointerId); } catch {}
      this.lastPtr.x = e.clientX;
      this.lastPtr.y = e.clientY;

      if (this.pointers.size >= 2) {
        this._endActiveGesture(true);
        this.gestureMode = 'pinch';
        const [a, b] = this.pointers.values();
        this._lastPinchDist = Math.hypot(a.x - b.x, a.y - b.y);
        return;
      }
      if (this.inspect.active) {
        this.gestureMode = 'inspect';
        this.activePointerId = e.pointerId;
        return;
      }
      if (e.button === 2 || this.state.orbitMode) {
        this._camAnim = null;
        this.gestureMode = 'orbit';
        this.activePointerId = e.pointerId;
        return;
      }

      if (this._camAnim) return;
      this.gestureMode = 'tool';
      this._pointerIsTouch = e.pointerType === 'touch';
      this.activePointerId = e.pointerId;
      this._lastMoveMs = performance.now();
      this._lastMoveSampleMs = this._lastMoveMs;
      this._dragSpeedPx = 0;
      this._pendingToolMove = null;
      this._touchDownPos.x = e.clientX;
      this._touchDownPos.y = e.clientY;
      const coords = this._effectiveToolCoords(e.clientX, e.clientY, e.pointerType);
      const hit = this._pickTool(coords, true);
      this._activeHit = !!hit;
      if (hit) {
        this.lastHit.copy(hit.point);
        this.lastHitNormal.copy(hit.normal);
        this.lastHitZone = hit.zone;
        this.prevHit = this._previous.copy(hit.point);
        this._sampleDistance = 0;
        this.stripDragStartY = coords.y;
        // Let a second finger join a pinch without applying serum, loosening a
        // plug or losing an item held in the tweezers. A quick tap still works.
        if (this._pointerIsTouch && (this.state.phase === 'care' ||
          ['extractor', 'vacuum', 'tweezers'].includes(this.state.activeTool))) {
          this._touchStart = { time: performance.now() };
        } else {
          this._handleToolDown(hit.point, hit.normal, hit.zone);
        }
      } else {
        this.prevHit = null;
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const prevPtr = this.pointers.get(e.pointerId);
      let stepPx = 0;
      if (prevPtr) {
        stepPx = Math.hypot(e.clientX - prevPtr.x, e.clientY - prevPtr.y);
        prevPtr.x = e.clientX;
        prevPtr.y = e.clientY;
      }

      if (this.inspect.active && this.gestureMode === 'inspect' && e.pointerId === this.activePointerId) {
        this.inspect.rotateBy(e.clientX - this.lastPtr.x, e.clientY - this.lastPtr.y);
        this.lastPtr.x = e.clientX;
        this.lastPtr.y = e.clientY;
        return;
      }

      if (this.gestureMode === 'pinch' && this.pointers.size >= 2 && prevPtr) {
        const pts = Array.from(this.pointers.values());
        const distNow = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (this._lastPinchDist) {
          this._zoomBy(distNow / this._lastPinchDist);
        }
        this._lastPinchDist = distNow;
        return;
      }

      if (this.gestureMode === 'orbit' && e.pointerId === this.activePointerId) {
        this._camAnim = null;
        const dx = e.clientX - this.lastPtr.x;
        const dy = e.clientY - this.lastPtr.y;
        this.camYaw -= dx * 0.008;
        this.camPitch = THREE.MathUtils.clamp(this.camPitch - dy * 0.007, 0.14, 1.72);

        // Smoothly pivot camTarget between Scalp crown and Face nose when rotating vertically
        const blend = THREE.MathUtils.smoothstep(this.camPitch, 0.88, 1.32);
        this.camTarget.lerpVectors(SCALP_TARGET, FACE_TARGET, blend);

        const inferredZone = this.camPitch > 1.12 ? 'face' : this.camPitch < 1.02 ? 'scalp' : this.state.activeZone;
        if (inferredZone !== this.state.activeZone) {
          this.state.activeZone = inferredZone;
          this._onZoneChanged(inferredZone);
          this._syncZoneUI();
          this._updateCounters();
        }

        this._updateCamera();
        this.lastPtr.x = e.clientX;
        this.lastPtr.y = e.clientY;
        return;
      }

      if (this.inspect.active || this._camAnim || this.state.orbitMode) return;
      if (this.state.phase !== 'extract' && this.state.phase !== 'care') return;
      const dragging = this.gestureMode === 'tool' && e.pointerId === this.activePointerId;
      if (!dragging && (this.gestureMode !== 'idle' || e.pointerType === 'touch')) return;

      const now = performance.now();
      const dtMove = Math.max(1, now - this._lastMoveSampleMs);
      const instSpeed = (stepPx * 1000) / dtMove;
      this._dragSpeedPx = THREE.MathUtils.lerp(this._dragSpeedPx, instSpeed, 0.45);
      this._lastMoveSampleMs = now;

      if (dragging && this.stripDragArmed) {
        const coords = this._effectiveToolCoords(e.clientX, e.clientY, e.pointerType);
        if (this.strip.state === 'ready' || this.strip.state === 'peeling') {
          this._pendingPeel += Math.max(0, this.stripDragStartY - coords.y);
        }
        this.stripDragStartY = coords.y;
        return;
      }

      const m = this._move;
      m.clientX = e.clientX;
      m.clientY = e.clientY;
      m.pointerType = e.pointerType;
      m.dragging = dragging;
      this._pendingToolMove = m;
    });

    const endPtr = (e) => {
      if (!this.pointers.delete(e.pointerId)) return;
      if (e.type !== 'pointerup') {
        this._endActiveGesture();
        return;
      }
      if (e.pointerId === this.activePointerId) {
        if (this._pendingToolMove) this._processPendingToolMove();
        this._startTouch();
      }
      if (this.pointers.size < 2 || e.pointerId === this.activePointerId) {
        // An up event may precede rAF. Keep the last pull, but never on cancel.
        this._endActiveGesture(false, this.stripDragArmed);
      }
    };
    this.canvas.addEventListener('pointerup', endPtr);
    this.canvas.addEventListener('pointercancel', endPtr);
    this.canvas.addEventListener('lostpointercapture', endPtr);
    window.addEventListener('blur', () => this._pausePage());
    window.addEventListener('pagehide', () => this._pausePage());
    window.addEventListener('focus', () => this._resumePage());
    window.addEventListener('pageshow', () => this._resumePage());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this._pausePage();
      else this._resumePage();
    });

    this.canvas.addEventListener('wheel', (e) => {
      if (this.state.phase === 'start' || this.state.phase === 'summary') return;
      e.preventDefault();
      this._zoomBy(Math.exp(-e.deltaY * 0.0015));
    }, { passive: false });
  }

  _processPendingToolMove() {
    const m = this._pendingToolMove;
    if (!m) return;
    this._pendingToolMove = null;
    if (this.inspect.active || this._camAnim || this.state.orbitMode) return;
    if (this.state.phase !== 'extract' && this.state.phase !== 'care') return;
    const dragging = m.dragging && this.gestureMode === 'tool';
    const coords = this._effectiveToolCoords(m.clientX, m.clientY, m.pointerType);
    if (dragging && this._touchStart) {
      if (Math.hypot(m.clientX - this._touchDownPos.x, m.clientY - this._touchDownPos.y) < 3) return;
      this._startTouch();
    }
    const hit = this._pickTool(coords);
    this._activeHit = dragging && !!hit;
    if (hit) {
      if (this.lastHitZone !== hit.zone) {
        this.prevHit = null;
        this._sampleDistance = 0;
      }
      this.lastHit.copy(hit.point);
      this.lastHitNormal.copy(hit.normal);
      this.lastHitZone = hit.zone;
      if (dragging) {
        this._handleToolMove(hit.point, hit.normal, hit.zone);
      }
      this.prevHit = this._previous.copy(hit.point);
    } else if (dragging) {
      this.prevHit = null;
      this._sampleDistance = 0;
      this.sound.setVacuumActive(false);
      this.hair.setDeflection(null, false);
      this.aim.classList.add('hidden');
    }
    this.lastPtr.x = m.clientX;
    this.lastPtr.y = m.clientY;
  }

  _startTouch() {
    if (!this._touchStart) return;
    this._touchStart = null;
    this._handleToolDown(this.lastHit, this.lastHitNormal, this.lastHitZone);
  }

  _zoomBy(factor) {
    if (this.inspect.active) return this.inspect.zoomBy(factor);
    this.camera.zoom = THREE.MathUtils.clamp(this.camera.zoom * factor, 0.55, 2.8);
    this.camera.updateProjectionMatrix();
  }

  _pickTool(coords, initial = false) {
    const hit = this._raycastHead(coords.x, coords.y);
    if (!hit) return null;
    if (this.state.phase !== 'extract') return hit;
    const tool = this.state.activeTool;
    if (hit.zone === 'face' && tool === 'extractor' && this._pointerIsTouch) {
      // Smooth 1:1 finger tracking while dragging; gentle micro-magnetism only when slow/hovering
      const limit = THREE.MathUtils.clamp(0.11 / this.camera.zoom, 0.045, 0.14);
      const nearest = this.plugs.findNearestTarget(hit.point, limit);
      this._snapTarget = nearest;
      if (nearest && (initial || this._dragSpeedPx < 140)) {
        const pull = initial ? 0.55 : 0.28 * (1 - this._dragSpeedPx / 140);
        hit.point.lerp(nearest, pull);
        hit.normal.lerp(nearest.normal, pull).normalize();
      }
    } else if (tool === 'tweezers' && initial) {
      const target = hit.zone === 'face'
        ? this.plugs.findNearestPullable(hit.point, 0.24)
        : this.flakes.findNearestPlaque(hit.point, 0.43);
      if (target) {
        this._grabOffset.copy(target).sub(hit.point);
        hit.point.copy(target);
        hit.normal.copy(target.normal);
      }
    } else if (tool === 'tweezers' && (this.grabbedPlug || this.grabbedPlaque)) {
      hit.point.add(this._grabOffset);
    }
    return hit;
  }

  _peelStrip() {
    const dy = this._pendingPeel;
    this._pendingPeel = 0;
    if (this.strip.state !== 'ready' && this.strip.state !== 'peeling') return;
    this.sound.playScrapeTick(Math.min(1, 0.38 + dy / 24), 'strip');
    this.strip.peelStep(dy / Math.min(235, this._canvasRect.height * 0.27),
      this.state.softness, this._stripCapture);
  }

  _raycastHead(clientX, clientY) {
    const rect = this._canvasRect || this.canvas.getBoundingClientRect();
    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const ray = this.raycaster.ray;
    const faceHit = this.face.raycastRay(ray, this._faceHit);
    const scalpHit = this.scalp.raycastRay(ray, this._scalpHit);
    let zone = null;
    let h = null;
    if (faceHit && scalpHit) {
      if (faceHit.distance <= scalpHit.distance) { zone = 'face'; h = faceHit; }
      else { zone = 'scalp'; h = scalpHit; }
    } else if (faceHit) {
      zone = 'face'; h = faceHit;
    } else if (scalpHit) {
      zone = 'scalp'; h = scalpHit;
    }
    if (!h) return null;
    if (zone === 'face' && (h.point.z < 0 || h.point.y > -1 || h.point.y < -14.6 || Math.abs(h.point.x) > 5.4)) {
      if (scalpHit) { zone = 'scalp'; h = scalpHit; }
      else return null;
    }
    if (zone === 'scalp') getScalpNormal(h.point.x, h.point.z, h.normal);
    h.zone = zone;
    return h;
  }

  _handleToolDown(point, normal, zone) {
    if (this.state.phase === 'care') {
      if (this.state.careStep === 'dropper') {
        this._dropSerum(point, normal, zone);
      } else {
        this._massageTick(point, zone, 0.25);
      }
      return;
    }

    const tool = this.state.activeTool;
    if (tool === 'extractor' && zone === 'face') {
      this._lastPressAt = performance.now();
      this._runExtractorAt(point, 0.50);
      this.sound.playScrapeTick(0.19, 'extractor');
    } else if (tool === 'tweezers') {
      this.tweezers.releaseHeld();
      this._pullSpeed = 0;
      if (zone === 'face') {
        this.grabbedPlug = this.plugs.findNearestPullable(point, 0.24);
        if (this.grabbedPlug) {
          this.grabStartPos.copy(point);
          this.sound.playScrapeTick(0.55, 'tweezers');
        }
      } else {
        this.grabbedPlaque = this.flakes.findNearestPlaque(point, 0.43);
        if (this.grabbedPlaque) {
          this.grabStartPos.copy(point);
          this.sound.playScrapeTick(0.55, 'tweezers');
        }
      }
    } else if (tool === 'vacuum') {
      const lvl = this.state.toolOpts.vacuumPower === 'high' ? 3 : this.state.toolOpts.vacuumPower === 'med' ? 2 : 1;
      this.sound.setVacuumActive(true, lvl);
      this._lastVacTickAt = performance.now();
      this._runVacuumAt(point, zone);
    } else if (tool === 'strip') {
      this.stripDragArmed = this.strip.state === 'peeling' || this.strip.isNearPullTab(point);
    }
  }

  _runExtractorAt(point, mult = 1.0) {
    const depth = this.state.toolOpts.extractorDepth === 'deep' ? 1.15 : 0.72;
    const power = this.state.settings.combPower * depth * mult;
    const res = this.plugs.squeezeArea(point, 0.22, power, this.state.softness, 'extractor', 0.82);
    if (res.captured.length > 0) this.extractor.addResidue(res.captured);
    if (res.poppedPimples > 0) {
      this.state.stats.pimplesPopped += res.poppedPimples;
      this.sound.playPop(true);
      this._vibrate(14);
      const popped = res.removed.find((r) => r.kind === 'pimple');
      if (popped) {
        this._showToast(t(this.state.lang, 'pimplePopToast', { mm: popped.sizeMm.toFixed(1) }));
      }
    }
    if (res.removed.length > 0) {
      this._recordRemovals('extractor', 'face', res.removed);
      if (res.poppedPimples === 0) {
        this.sound.playPop(true, 'extractor');
        this._vibrate(8);
      }
    }
  }

  _vibrate(pattern) {
    const now = performance.now();
    if (navigator.vibrate && this._pointerIsTouch && now - (this._lastVibration || 0) > 115) {
      this._lastVibration = now;
      navigator.vibrate(pattern);
    }
  }

  _runVacuumAt(point, zone) {
    const lvl = this.state.toolOpts.vacuumPower === 'high' ? 1.35 : this.state.toolOpts.vacuumPower === 'med' ? 0.95 : 0.6;
    const power = this.state.settings.vacuumPower * lvl;
    if (zone === 'face') {
      const { sucked, looseCleared } = this.plugs.vacuumArea(point, 0.43, power, this.state.softness);
      if (sucked.length > 0) {
        this.vacuum.spawnIntake(sucked);
        this._recordRemovals('vacuum', 'face', sucked);
        this.sound.playScrapeTick(0.65, 'vacuum');
      }
      if (looseCleared > 0) this.sound.playClick();
      return;
    }

    const { sucked, looseCleared } = this.flakes.vacuumArea(point, 0.92, power, this.state.softness);
    if (sucked.length > 0) {
      this.vacuum.spawnIntake(sucked);
      this._recordRemovals('vacuum', 'scalp', sucked);
      this.sound.playScrapeTick(0.7, 'vacuum');
    }
    if (looseCleared > 0) this.sound.playClick();
  }

  _massageTick(point, zone, distMoved) {
    if (zone === 'face' && (Math.abs(point.x) > 3.2 || Math.abs(point.y + 8.15) > 1.8)) return;
    this._lastCareAt = performance.now();
    if (zone === 'face') {
      this.face.hydrateAt(point.x, point.y, 1.35, 0.36);
    } else {
      this.scalp.hydrateAt(point.x, point.z, 1.35, 0.34);
    }
    this.state.usedMassager = true;
    this.state.massagerProgress = Math.min(45, this.state.massagerProgress + Math.min(3.4, distMoved * 4.0));
    this.state.hydration = Math.min(100, this.state.dropperProgress + this.state.massagerProgress);
    this.sound.playScrapeTick(0.32, zone === 'face' ? 'mask' : 'massager');
    this._syncCareUI();
  }

  _handleToolMove(point, normal, zone) {
    const now = performance.now();
    const realDt = THREE.MathUtils.clamp((now - this._lastMoveMs) / 1000, 0.008, 0.1);
    this._lastMoveMs = now;

    const distMoved = this.prevHit ? point.distanceTo(this.prevHit) : 0.06;
    const speed = Math.min(22, distMoved / realDt);
    const dragDir = this.prevHit ? this._dragDir.subVectors(point, this.prevHit) : null;
    if (this.state.phase === 'extract' && this.state.activeTool === 'strip') return;
    if (zone === 'scalp') {
      this.hair.setDeflection(point, true, 1.0);
    } else {
      this.hair.setDeflection(null, false);
    }

    if (this.state.phase === 'care') {
      if (this.state.careStep === 'dropper') {
        if (now - this._lastDropAt > 140) {
          this._dropSerum(point, normal, zone);
        }
      } else {
        this._massageTick(point, zone, distMoved);
      }
      return;
    }

    const tool = this.state.activeTool;

    if ((tool === 'extractor' || tool === 'tissue') && zone !== 'face') return;
    if ((tool === 'comb' || tool === 'brush') && zone !== 'scalp') return;
    if (tool === 'tweezers') {
      this._pullSpeed = THREE.MathUtils.lerp(this._pullSpeed, speed, 0.48);
      if (this.grabbedPlug && !this.grabbedPlug.removed) {
        const pullDist = point.distanceTo(this.grabStartPos);
        const res = this.plugs.pullPlugStep(this.grabbedPlug, pullDist, this._pullSpeed, this.state.softness, this._pullDir.subVectors(point, this.grabStartPos));
        if (res && res.status === 'intact') {
          this.tweezers.holdPlug(res.plug);
          this._recordRemovals('tweezers', 'face', [res.plug]);
          this.sound.playPop(true, 'tweezers');
          this._vibrate(12);
          this.grabbedPlug = null;
        } else if (res && res.status === 'shattered') {
          this.state.stats.brokeOff += 1;
          this._recordRemovals('tweezers', 'face', [res.plug]);
          this.sound.playPop(false, 'tweezers');
          this._vibrate([10, 20, 10]);
          this.grabbedPlug = null;
        }
      } else if (this.grabbedPlaque && !this.grabbedPlaque.removed) {
        const pullDist = point.distanceTo(this.grabStartPos);
        const pullDir = this._pullDir.subVectors(point, this.grabStartPos);
        const res = this.flakes.peelPlaqueStep(this.grabbedPlaque, pullDist, this._pullSpeed, this.state.softness, pullDir);
        if (res && res.status === 'intact') {
          this.tweezers.holdPlaque(res.plaque);
          this._recordRemovals('tweezers', 'scalp', [{ kind: 'plaque', sizeMm: res.plaque.sizeMm, intact: true, isHero: !!res.plaque.isHero }]);
          this.sound.playPop(true, 'tweezers');
          this._vibrate(12);
          this.grabbedPlaque = null;
        } else if (res && res.status === 'shattered') {
          this.state.stats.brokeOff += 1;
          this._recordRemovals('tweezers', 'scalp', [{ kind: 'plaque', intact: false }]);
          this.sound.playPop(false, 'tweezers');
          this._vibrate([10, 20, 10]);
          this.grabbedPlaque = null;
        }
      }
      return;
    }

    // Sample by distance, independently of event frequency. Keep time-based
    // pulses in the render loop for sustained pressure at a stationary point.
    const vacuum = tool === 'vacuum';
    const spacing = tool === 'extractor' ? 0.145 : vacuum && zone === 'face' ? 0.26 : 0.36;
    if (vacuum && !this.prevHit) {
      const level = this.state.toolOpts.vacuumPower;
      this.sound.setVacuumActive(true, level === 'high' ? 3 : level === 'med' ? 2 : 1);
    }
    if (tool === 'extractor' || vacuum) {
      this._sampleDistance += distMoved;
      if (this.prevHit && this._sampleDistance < spacing) return;
      this._sampleDistance %= spacing;
      if (vacuum) this._lastVacTickAt = now;
      else this._lastPressAt = now;
    }

    const steps = this.prevHit ? Math.min(8, Math.max(1, Math.ceil(distMoved / spacing))) : 1;
    for (let i = 1; i <= steps; i++) {
      let sample = point;
      if (i < steps) {
        sample = this._sample.lerpVectors(this.prevHit, point, i / steps);
        // A chord through the nose would miss pores on its curved surface.
        if (zone === 'face') {
          const surface = this.face.sampleSurfacePoint(sample.x, sample.y, this._surfaceSample);
          if (!surface) continue;
          sample.z = surface.point.z;
        } else sample.y = getScalpHeight(sample.x, sample.z);
      }
      this._applyToolSample(tool, sample, zone, dragDir, speed);
    }
    if (distMoved > 0.03 && !vacuum) this.sound.playScrapeTick(tool === 'scraper' ? 0.35 : 0.26, tool);
  }

  _applyToolSample(tool, point, zone, dragDir, speed) {
    if (tool === 'extractor') {
      this._runExtractorAt(point, 0.52);
    } else if (tool === 'vacuum') {
      this._runVacuumAt(point, zone);
    } else if (tool === 'tissue') {
      const res = this.plugs.wipeLooseArea(point, 0.95);
      this.face.cleanOilAt(point.x, point.y, 0.92, 0.28);
      if (res.captured.length) this.tissue.addResidue(res.captured);
      if (res.removed.length) this._recordRemovals(tool, zone, res.removed);
    } else if (tool === 'brush') {
      const { fineSwept, swept } = this.flakes.sweepLooseArea(point, 1.15);
      if (fineSwept) this._recordRemovals(tool, zone, [], fineSwept);
      if (swept || fineSwept) this.sound.playScrapeTick(0.35, tool);
    } else {
      const comb = tool === 'comb';
      const vibe = this.state.toolOpts.scraperVibe;
      const settings = this.state.settings;
      const power = comb
        ? settings.combPower * (this.state.toolOpts.combDepth === 'deep' ? 1.08 : 0.65)
        : settings.scraperEase * (vibe ? 1 + settings.vibeBoost * 0.55 : 0.9);
      let res;
      if (zone === 'face') {
        res = this.plugs.squeezeArea(point, 0.8, power * 0.85, this.state.softness, tool, 0.88);
        this.face.cleanOilAt(point.x, point.y, 0.85, vibe ? 0.34 : 0.2);
        if (res.poppedPimples) {
          this.state.stats.pimplesPopped += res.poppedPimples;
          this.sound.playPop(true);
        }
      } else {
        res = this.flakes.scrapeArea(point, comb ? 0.92 : 0.78, power, comb ? speed : speed * 0.5,
          this.state.softness, tool, comb ? 0.72 : 0.9, dragDir);
        if (!comb) this.scalp.cleanOilAt(point.x, point.z, 0.75, vibe ? 0.32 : 0.18);
        if (res.shattered) {
          this.state.stats.brokeOff += res.shattered;
          this.sound.playPop(false, tool);
        }
      }
      if (res.captured.length) this[tool].addResidue(res.captured);
      if (res.removed.length) {
        this._recordRemovals(tool, zone, res.removed);
        this.sound.playScrapeTick(comb ? 0.8 : 0.9, tool);
      }
    }
  }

  _dropSerum(point, normal, zone) {
    this._lastDropAt = performance.now();
    this.care.spawnDroplet(point, normal);
    if (zone === 'face') {
      this.face.hydrateAt(point.x, point.y, 1.15, 0.42);
    } else {
      this.scalp.hydrateAt(point.x, point.z, 1.15, 0.42);
    }
    this.state.usedDropper = true;
    this.state.dropperProgress = Math.min(55, this.state.dropperProgress + 5.5);
    this.state.hydration = Math.min(100, this.state.dropperProgress + this.state.massagerProgress);
    this.sound.playDroplet();
    this._syncCareUI();
  }

  _resetStats(faceInitial, scalpInitial) {
    this.state.stats = {
      ...createInitialState().stats,
      totalInitial: faceInitial + scalpInitial,
      faceInitial,
      scalpInitial,
      startTimeMs: Date.now(),
    };
    this._milestones = { face80: false, face100: false, scalp80: false, scalp100: false };
    clearTimeout(this.toastTimer);
    const toast = document.getElementById('longest-toast');
    toast.classList.add('hidden');
    toast.classList.remove('rare');
  }

  _recordRemovals(toolKey, zone, items, count = items.length) {
    this.state.stats[toolKey] += count;
    this.state.stats.removedTotal += count;
    if (zone === 'face') this.state.stats.faceRemoved += count;
    else this.state.stats.scalpRemoved += count;

    const now = performance.now();
    if (this._countersEl && now - this._lastPulseAt > 380) {
      this._lastPulseAt = now;
      this._countersEl.classList.add('pulse');
      clearTimeout(this._pulseTimer);
      this._pulseTimer = setTimeout(() => this._countersEl.classList.remove('pulse'), 240);
    }

    let newRecord = 0;
    let heroItem = null;
    for (const it of items) {
      if (it.isHero && it.intact && (!heroItem || it.sizeMm > heroItem.sizeMm)) {
        heroItem = it;
      }
      if (it.intact && it.sizeMm > this.state.stats.longestMm) {
        this.state.stats.longestMm = it.sizeMm;
        newRecord = it.sizeMm;
      }
    }

    if (heroItem) {
      this.sound.playRareChime();
      this._vibrate([12, 24, 18]);
      const key = zone === 'face' ? 'rarePlugToast' : 'rareFlakeToast';
      this._showToast(t(this.state.lang, key, { mm: heroItem.sizeMm.toFixed(1) }), true);
    } else if (newRecord > 0 && toolKey !== 'strip') {
      this._showToast(t(this.state.lang, 'longestToast', { mm: newRecord.toFixed(1) }));
    }

    const ms = this._milestones;
    if (ms && zone === 'face' && this.state.stats.faceInitial > 0) {
      const remFace = this.state.stats.faceInitial - this.state.stats.faceRemoved;
      const ratio = 1 - remFace / this.state.stats.faceInitial;
      if (remFace === 0 && !ms.face100) {
        ms.face100 = ms.face80 = true;
        this.sound.playMilestone();
        this._triggerCleanFlash();
        this._showToast(t(this.state.lang, 'milestone100Face'), true);
      } else if (ratio >= 0.8 && !ms.face80) {
        ms.face80 = true;
        this.sound.playMilestone();
        this._triggerCleanFlash();
        this._showToast(t(this.state.lang, 'milestone80Face'));
      }
    } else if (ms && zone === 'scalp' && this.state.stats.scalpInitial > 0) {
      const remScalp = this.state.stats.scalpInitial - this.state.stats.scalpRemoved;
      const ratio = 1 - remScalp / this.state.stats.scalpInitial;
      if (remScalp === 0 && !ms.scalp100) {
        ms.scalp100 = ms.scalp80 = true;
        this.sound.playMilestone();
        this._triggerCleanFlash();
        this._showToast(t(this.state.lang, 'milestone100Scalp'), true);
      } else if (ratio >= 0.8 && !ms.scalp80) {
        ms.scalp80 = true;
        this.sound.playMilestone();
        this._triggerCleanFlash();
        this._showToast(t(this.state.lang, 'milestone80Scalp'));
      }
    }
  }

  _triggerCleanFlash() {
    const el = document.getElementById('clean-flash');
    if (!el) return;
    el.classList.remove('active');
    requestAnimationFrame(() => el.classList.add('active'));
  }

  _dismissHint() {
    if (!this._hintTimer) return;
    clearTimeout(this._hintTimer);
    this._hintTimer = 0;
    document.getElementById('gesture-hint').classList.add('hidden');
  }

  _showToast(msg, rare = false) {
    this._dismissHint();
    const el = document.getElementById('longest-toast');
    el.textContent = msg;
    el.classList.toggle('rare', rare);
    el.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      el.classList.add('hidden');
      el.classList.remove('rare');
    }, rare ? 3000 : 2400);
  }

  async startSession() {
    if (!this.face.ready && this._faceLoadPromise) {
      await this._faceLoadPromise.catch(() => {});
    }
    this.state.phase = 'steam';
    this.state.hudHidden = false;
    document.getElementById('btn-show-hud').classList.add('hidden');
    this.state.activeZone = this.state.startZone;
    this.state.softness = 0;
    this.state.steamState = 'skipped';
    this.state.hydration = 0;
    this.state.dropperProgress = 0;
    this.state.massagerProgress = 0;
    this.state.usedDropper = false;
    this.state.usedMassager = false;
    this.state.careStep = 'dropper';
    this.state.orbitMode = false;
    this.state.snapshots = {
      beforeFace: null,
      beforeScalp: null,
      afterFace: null,
      afterScalp: null,
      summaryZone: this.state.startZone,
      trophy: null,
      trophyLabel: '',
    };
    this.steamElapsed = 0;
    this._endActiveGesture();

    this.extractor.clearResidue();
    this.tissue.clearResidue();
    this.comb.clearResidue();
    this.scraper.clearResidue();
    this.vacuum.clearResidue();
    this.tweezers.releaseHeld();
    this.strip.hide();
    this.care.hide();

    // Start with the same targets that were visible in the preview.
    this._resetStats(this.state.stats.faceInitial, this.state.stats.scalpInitial);
    this._lastDropAt = this._lastCareAt = this._lastVacTickAt = 0;

    this._resetCamera(this.state.startZone, false);
    this._syncOrbitUI();
    this._syncZoneUI();
    this._updateCounters();

    document.getElementById('start-screen').classList.remove('active');
    document.getElementById('summary-screen').classList.remove('active');
    document.getElementById('hud').classList.remove('hidden');
    document.getElementById('steam-panel').classList.remove('hidden');
    document.getElementById('care-panel').classList.add('hidden');
    document.getElementById('tool-controls').classList.add('hidden');
    document.getElementById('btn-to-care').classList.add('hidden');
    document.getElementById('tool-drawer').classList.add('hidden');
    document.getElementById('phase-badge').classList.add('hidden');

    this._hideAllExtractTools();
    this.towel.show();
    this.sound.startSteam();
  }

  finishSteamPhase() {
    if (this.state.phase !== 'steam') return;
    this.sound.stopSteam();
    this.sound.playScrapeTick(0.9, 'towel');

    if (this.state.softness >= 0.85) this.state.steamState = 'full';
    else if (this.state.softness >= 0.2) this.state.steamState = 'briefly';
    else this.state.steamState = 'skipped';

    document.getElementById('steam-panel').classList.add('hidden');
    this.towel.startRemove(() => {
      // Capture canonical Before snapshots for BOTH face & scalp once towels lift off
      this.state.snapshots.beforeFace = this._captureCanonicalSnapshot('face');
      this.state.snapshots.beforeScalp = this._captureCanonicalSnapshot('scalp');
      this.state.phase = 'extract';
      document.getElementById('tool-controls').classList.remove('hidden');
      document.getElementById('btn-to-care').classList.remove('hidden');
      this.selectTool(this.state.activeZone === 'face' ? 'extractor' : 'comb');
      if (!this._hintSeen && this.isMobileViewport) {
        this._hintSeen = true;
        document.getElementById('gesture-hint').classList.remove('hidden');
        this._hintTimer = setTimeout(() => this._dismissHint(), 4600);
      }
    });
  }

  startCarePhase() {
    this._endActiveGesture();
    this.plugs.pressUnderSheet(() => true);
    this.state.phase = 'care';
    this.state.careStep = 'dropper';
    this.state.orbitMode = false;
    this._syncOrbitUI();
    this._hideAllExtractTools();

    document.getElementById('tool-controls').classList.add('hidden');
    document.getElementById('tool-drawer').classList.add('hidden');
    document.getElementById('btn-to-care').classList.add('hidden');
    document.getElementById('care-panel').classList.remove('hidden');

    this.care.setStep('dropper', this.state.activeZone);
    this._syncCareUI();
  }

  finishSession() {
    this._endActiveGesture();
    this.state.phase = 'summary';
    this.state.stats.endTimeMs = Date.now();
    this.sound.playFinish();
    this.care.hide();
    this.contactRing.visible = false;
    this.sound.stopAllLoops();

    document.getElementById('hud').classList.add('hidden');
    document.getElementById('care-panel').classList.add('hidden');

    this.state.snapshots.afterFace = this._captureCanonicalSnapshot('face');
    this.state.snapshots.afterScalp = this._captureCanonicalSnapshot('scalp');

    const st = this.state.stats;
    this.state.snapshots.summaryZone =
      st.faceRemoved > st.scalpRemoved
        ? 'face'
        : st.scalpRemoved > st.faceRemoved
          ? 'scalp'
          : this.state.startZone;

    // Keep the player's chosen close-up, or frame the tool with the most residue.
    if (!this.state.snapshots.trophy) {
      const options = [
        ['extractor', 'inspect.extractor'], ['comb', 'inspect.comb'],
        ['scraper', 'inspect.scraper'], ['vacuum', 'inspect.vacuum'],
        ['tissue', 'inspect.tissue'], ['tweezers', 'tools.tweezers.name'],
      ];
      const count = (id) => id === 'tweezers' ? Number(!!this.tweezers.heldMesh) : this[id].getResidueCount();
      const [id, key] = options.sort(([a], [b]) => count(b) - count(a))[0];
      if (count(id)) this._captureOffscreenTrophy(this[id].createInspectClone(), t(this.state.lang, key), id);
    }

    const remTotal = this.flakes.getRemainingCount() + this.plugs.getRemainingCount();
    populateSummary(this.state, remTotal);
    document.getElementById('summary-screen').classList.add('active');
    this._needsStaticRender = true;
  }

  returnToStart() {
    this._endActiveGesture();
    this._hideAllExtractTools();
    this.care.hide();
    this.contactRing.visible = false;
    this.hair.force.value = 0;
    document.getElementById('summary-screen').classList.remove('active');
    document.getElementById('hud').classList.add('hidden');
    document.getElementById('start-screen').classList.add('active');
    this.state.phase = 'start';
    const initial = createInitialState();
    this.state.stats = initial.stats;
    this.state.snapshots = initial.snapshots;
    this.inspect.releaseCapture();
    for (const id of ['sum-before-img', 'sum-after-img', 'sum-trophy-img']) document.getElementById(id).removeAttribute('src');
    this._resetCamera(this.state.startZone, false);
    this._buildPreviewWorld();
    this._needsStaticRender = true;
  }

  _captureCanonicalSnapshot(zone = 'scalp') {
    const now = performance.now();
    this.scalp.flush(now, true);
    this.face.flush(now, true);
    const camera = this.camera.clone();
    camera.clearViewOffset();
    camera.zoom = 1;
    const savedRingVis = this.contactRing.visible;
    this.hair.setSheet(null);
    const savedVis = {
      extractor: this.extractor.group.visible,
      tissue: this.tissue.group.visible,
      comb: this.comb.group.visible,
      scraper: this.scraper.group.visible,
      tweezers: this.tweezers.group.visible,
      vacuum: this.vacuum.group.visible,
      strip: this.strip.group.visible,
      brush: this.brush.group.visible,
      care: this.care.group.visible,
    };
    // Temporarily hide tools without discarding a freshly applied strip.
    for (const id of Object.keys(savedVis)) this[id].group.visible = false;
    this.contactRing.visible = false;

    camera.fov = 40;
    camera.aspect = 4 / 3;
    camera.updateProjectionMatrix();
    if (zone === 'face') {
      camera.position.set(0.5, -8.1, 14.9);
      camera.lookAt(-0.05, -8.15, 7.6);
    } else {
      camera.position.set(0.25, 8.6, 3.7);
      camera.lookAt(0, 1.45, 0.05);
    }
    try {
      return this.inspect.captureJpeg(camera, 640, 480);
    } finally {
      for (const id of Object.keys(savedVis)) this[id].group.visible = savedVis[id];
      this.contactRing.visible = savedRingVis;
      this.hair.setSheet(this.strip);
    }
  }

  _captureOffscreenTrophy(object3D, label, tool) {
    this.worldGroup.visible = false;
    this.inspect.open(object3D, { rotX: 0.72, rotY: 0.35, tool });
    try {
      this.state.snapshots.trophy = this.inspect.captureSquareJpeg(512);
      this.state.snapshots.trophyLabel = label;
    } finally {
      this.inspect.close();
      this.worldGroup.visible = true;
    }
  }

  openInspection(object3D, titleText, count = 0, opts = {}) {
    this._endActiveGesture();
    this._dismissHint();
    this.worldGroup.visible = false;
    document.getElementById('hud').classList.add('hidden');
    document.getElementById('inspect-title').textContent = titleText;
    document.getElementById('inspect-overlay').classList.remove('hidden');

    this.inspect.open(object3D, {
      ...opts, count, tool: opts.tool ?? (opts.onAfterClose ? '' : this.state.activeTool),
      onClose: () => {
        this._endActiveGesture();
        this.worldGroup.visible = true;
        if (!this.state.hudHidden) {
          document.getElementById('hud').classList.remove('hidden');
        }
        document.getElementById('inspect-overlay').classList.add('hidden');
        if (opts.onAfterClose) opts.onAfterClose();
      },
    });

    if (!count) {
      document.getElementById('inspect-sub').textContent = t(this.state.lang, 'inspect.empty');
      return;
    }
    const dataUrl = this.inspect.captureSquareJpeg(512);
    this.state.snapshots.trophy = dataUrl;
    this.state.snapshots.trophyLabel = titleText;
    const saved = this.album.add({ dataUrl, caption: titleText, count });
    document.getElementById('inspect-sub').textContent = t(
      this.state.lang,
      saved ? 'inspect.sub' : 'inspect.subNotSaved'
    );
  }

  closeInspection() {
    this.inspect.close();
  }

  _hideAllExtractTools() {
    this._dismissHint();
    this.extractor.group.visible = false;
    this.tissue.group.visible = false;
    this.comb.group.visible = false;
    this.scraper.group.visible = false;
    this.tweezers.group.visible = false;
    this.vacuum.group.visible = false;
    this.brush.group.visible = false;
    this.strip.hide();
    this.hair.setSheet(null);
    this._restoreStripZoom();
    this._syncStripHint();
  }

  selectTool(toolId) {
    if (this.gestureMode !== 'orbit') this._endActiveGesture();
    this.state.activeTool = toolId;
    this._hideAllExtractTools();
    this.sound.setVacuumActive(false);

    if (toolId === 'extractor') {
      this.extractor.group.visible = true;
      if (this.state.activeZone !== 'face') this.focusZone('face', { animate: true });
    } else if (toolId === 'tissue') {
      this.tissue.group.visible = true;
      if (this.state.activeZone !== 'face') this.focusZone('face', { animate: true });
    } else if (toolId === 'comb') {
      this.comb.group.visible = true;
      if (this.state.activeZone !== 'scalp') this.focusZone('scalp', { animate: true });
    } else if (toolId === 'scraper') {
      this.scraper.group.visible = true;
    } else if (toolId === 'tweezers') {
      this.tweezers.group.visible = true;
    } else if (toolId === 'vacuum') {
      this.vacuum.group.visible = true;
    } else if (toolId === 'brush') {
      this.brush.group.visible = true;
      if (this.state.activeZone !== 'scalp') this.focusZone('scalp', { animate: true });
    } else if (toolId === 'strip') {
      if (Math.abs(this.camYaw) > 0.5 ||
          Math.abs(this.camPitch - (this.state.activeZone === 'face' ? 1.535 : 0.36)) > 0.32) {
        this._resetCamera();
      }
      this._applyNewStrip();
    }

    document.getElementById('active-tool-name').textContent = t(this.state.lang, `tools.${toolId}.name`);
    document.getElementById('tool-drawer').classList.add('hidden');
    this._renderToolDrawer();
    this._renderSubControls();
  }

  _applyNewStrip() {
    this._pendingPeel = 0;
    this.stripDragArmed = false;
    const zone = this.state.activeZone;
    this.strip.apply(this.state.toolOpts.stripSize, zone, (captured) => {
      this.sound.playPop(true, 'strip');
      this._vibrate(14);
      const trophy = this.strip.createTrophyMesh();
      const titleKey = zone === 'face' ? 'inspect.noseStrip' : 'inspect.strip';
      this.openInspection(trophy, t(this.state.lang, titleKey), captured.length, {
        tool: zone === 'face' ? 'noseStrip' : 'strip',
        onAfterClose: () => {
          this.strip.hide();
          this.hair.setSheet(null);
          this._restoreStripZoom();
        },
      });
    });
    this.hair.setSheet(this.strip);
    this._fitStripView();
  }

  _restoreStripZoom() {
    if (this.camera.zoom === this._stripZoom && this._priorZoom) {
      this.camera.zoom = this._priorZoom;
      this.camera.updateProjectionMatrix();
    }
    this._stripZoom = this._priorZoom = null;
  }

  _fitStripView() {
    if (this._camAnim || this.inspect.active || this.state.orbitMode ||
        !this.strip.group.visible || this.strip.peelProgress > 0) return;
    // Fit the actual rest pose, including the tab, before the first pull.
    // Keep a band free for the finger offset, progress and bottom safe area.
    this._restoreStripZoom();
    const p = this._aimPoint;
    const pos = this.strip.geo.attributes.position;
    const zoom = this.camera.zoom;
    let extent = 0;
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).project(this.camera);
      extent = Math.max(extent, Math.abs(p.x));
    }
    p.copy(this.strip.tabGroup.position).project(this.camera);
    const h = this._canvasRect.height;
    const bottom = Math.min(0.36 * h, Math.max(162, this.state.settings.touchOffsetPx + 126));
    const fitted = Math.min(zoom, 0.91 * zoom / Math.max(0.01, extent),
      (1 - 2 * bottom / h) * zoom / Math.max(0.01, -p.y));
    this._priorZoom = zoom;
    this._stripZoom = this.camera.zoom = Math.max(0.45, fitted);
    this.camera.updateProjectionMatrix();
  }

  _syncStripHint() {
    const badge = document.getElementById('phase-badge');
    const strip = this.strip;
    const visible = strip.group.visible && strip.state !== 'done';
    if (visible !== this._stripHintVisible) {
      this._stripHintVisible = visible;
      badge.classList.toggle('hidden', !visible);
      document.getElementById('longest-toast').classList.toggle('with-strip', visible);
    }
    if (!visible) return;
    const bonding = strip.state === 'bonding';
    const p = bonding ? strip.bondTimer / strip.bondDuration : strip.peelProgress;
    const label = t(this.state.lang, bonding ? 'sub.drying' : 'sub.peelHint');
    const text = label + '  ' + Math.min(100, Math.round(p * 100)) + '%';
    if (badge.textContent !== text) badge.textContent = text;
  }

  _renderToolDrawer() {
    const grid = document.getElementById('tool-grid');
    grid.innerHTML = '';
    for (const id of TOOL_ORDER) {
      const btn = document.createElement('button');
      btn.className = `tool-item ${this.state.activeTool === id ? 'active' : ''}`;
      btn.innerHTML = `
        <span class="tool-item-name">${t(this.state.lang, `tools.${id}.name`)}</span>
        <span class="tool-item-desc">${t(this.state.lang, `tools.${id}.desc`)}</span>
      `;
      btn.addEventListener('click', () => {
        this.sound.playClick();
        this.state.orbitMode = false;
        this._syncOrbitUI();
        this.selectTool(id);
      });
      grid.appendChild(btn);
    }
  }

  _renderSubControls() {
    const box = document.getElementById('sub-controls');
    box.innerHTML = '';
    const lang = this.state.lang;
    const tool = this.state.activeTool;

    const addBtn = (label, active, onClick) => {
      const b = document.createElement('button');
      b.className = `pill-btn small ${active ? 'active' : ''}`;
      b.textContent = label;
      b.addEventListener('click', () => {
        this.sound.playClick();
        onClick();
      });
      box.appendChild(b);
    };

    if (tool === 'extractor') {
      addBtn(t(lang, 'sub.lightPress'), this.state.toolOpts.extractorDepth === 'light', () => {
        this.state.toolOpts.extractorDepth = 'light';
        this._renderSubControls();
      });
      addBtn(t(lang, 'sub.deepPress'), this.state.toolOpts.extractorDepth === 'deep', () => {
        this.state.toolOpts.extractorDepth = 'deep';
        this._renderSubControls();
      });
      addBtn(t(lang, 'sub.look'), false, () => {
        this.openInspection(this.extractor.createInspectClone(), t(lang, 'inspect.extractor'), this.extractor.getResidueCount(), {
          rotX: 0.35,
          rotY: 0.45,
          distance: 4.0,
        });
      });
      addBtn(t(lang, 'sub.wipe'), false, () => {
        const cloth = this.extractor.createWipeTrophy();
        const cnt = this.extractor.getResidueCount();
        this.openInspection(cloth, t(lang, 'inspect.extractorWipe'), cnt, {
          rotX: 0.85,
          rotY: 0.25,
          distance: 4.5,
          onAfterClose: () => this.extractor.clearResidue(),
        });
      });
    } else if (tool === 'tissue') {
      const hint = document.createElement('span');
      hint.className = 'pill-btn subtle small';
      hint.textContent = t(lang, 'sub.tissueHint');
      box.appendChild(hint);
      addBtn(t(lang, 'sub.look'), false, () => {
        this.openInspection(this.tissue.createInspectClone(), t(lang, 'inspect.tissue'), this.tissue.getResidueCount(), {
          rotX: 0.25,
          rotY: 0.35,
          distance: 3.6,
        });
      });
      addBtn(t(lang, 'sub.freshTissue'), false, () => {
        this.tissue.clearResidue();
      });
    } else if (tool === 'comb') {
      addBtn(t(lang, 'sub.lightScrape'), this.state.toolOpts.combDepth === 'light', () => {
        this.state.toolOpts.combDepth = 'light';
        this._renderSubControls();
      });
      addBtn(t(lang, 'sub.deepScrape'), this.state.toolOpts.combDepth === 'deep', () => {
        this.state.toolOpts.combDepth = 'deep';
        this._renderSubControls();
      });
      addBtn(t(lang, 'sub.look'), false, () => {
        this.openInspection(this.comb.createInspectClone(), t(lang, 'inspect.comb'), this.comb.getResidueCount(), {
          rotX: 0.35,
          rotY: 0.4,
          distance: 4.4,
        });
      });
      addBtn(t(lang, 'sub.tapOff'), false, () => {
        const cloth = this.comb.createClothTrophy();
        const cnt = this.comb.getResidueCount();
        this.openInspection(cloth, t(lang, 'inspect.cloth'), cnt, {
          rotX: 0.85,
          rotY: 0.25,
          distance: 4.8,
          onAfterClose: () => this.comb.clearResidue(),
        });
      });
    } else if (tool === 'scraper') {
      addBtn(t(lang, 'sub.noVibe'), !this.state.toolOpts.scraperVibe, () => {
        this.state.toolOpts.scraperVibe = false;
        this._renderSubControls();
      });
      addBtn(t(lang, 'sub.vibe'), this.state.toolOpts.scraperVibe, () => {
        this.state.toolOpts.scraperVibe = true;
        this._renderSubControls();
      });
      addBtn(t(lang, 'sub.look'), false, () => {
        this.openInspection(this.scraper.createInspectClone(), t(lang, 'inspect.scraper'), this.scraper.getResidueCount(), {
          rotX: 0.35,
          rotY: 0.35,
          distance: 4.2,
        });
      });
      addBtn(t(lang, 'sub.wipe'), false, () => {
        const wipe = this.scraper.createWipeTrophy();
        const cnt = this.scraper.getResidueCount();
        this.openInspection(wipe, t(lang, 'inspect.wipe'), cnt, {
          rotX: 0.85,
          rotY: 0.2,
          distance: 4.5,
          onAfterClose: () => this.scraper.clearResidue(),
        });
      });
    } else if (tool === 'tweezers') {
      const hint = document.createElement('span');
      hint.className = 'pill-btn subtle small';
      hint.textContent = t(lang, 'sub.tweezerHint');
      box.appendChild(hint);
      addBtn(t(lang, 'sub.look'), false, () => {
        this.openInspection(this.tweezers.createInspectClone(), t(lang, 'tools.tweezers.name'), Number(!!this.tweezers.heldMesh), {
          rotX: 0.35,
          rotY: 0.5,
          distance: 3.8,
        });
      });
    } else if (tool === 'vacuum') {
      for (const lvl of ['low', 'med', 'high']) {
        addBtn(t(lang, `sub.${lvl}`), this.state.toolOpts.vacuumPower === lvl, () => {
          this.state.toolOpts.vacuumPower = lvl;
          this._renderSubControls();
        });
      }
      addBtn(t(lang, 'sub.look'), false, () => {
        this.openInspection(this.vacuum.createInspectClone(), t(lang, 'inspect.vacuum'), this.vacuum.getResidueCount(), {
          rotX: 0.25,
          rotY: 0.5,
          distance: 4.6,
        });
      });
      addBtn(t(lang, 'sub.empty'), false, () => {
        this.vacuum.clearResidue();
      });
    } else if (tool === 'strip') {
      addBtn(t(lang, 'sub.regular'), this.state.toolOpts.stripSize === 'regular', () => {
        this.state.toolOpts.stripSize = 'regular';
        this._applyNewStrip();
        this._renderSubControls();
      });
      addBtn(t(lang, 'sub.large'), this.state.toolOpts.stripSize === 'large', () => {
        this.state.toolOpts.stripSize = 'large';
        this._applyNewStrip();
        this._renderSubControls();
      });
      addBtn(t(lang, 'sub.reapply'), false, () => {
        this._applyNewStrip();
      });
    } else if (tool === 'brush') {
      const hint = document.createElement('span');
      hint.className = 'pill-btn subtle small';
      hint.textContent = t(lang, 'sub.brushHint');
      box.appendChild(hint);
    }
  }

  _syncOrbitUI() {
    const btn = document.getElementById('btn-orbit');
    const reset = document.getElementById('btn-reset-cam');
    btn.classList.toggle('active', this.state.orbitMode);
    btn.textContent = this.state.orbitMode ? t(this.state.lang, 'orbiting') : t(this.state.lang, 'turnHead');
    reset.classList.toggle('hidden', !this.state.orbitMode);
  }

  _syncSoundButton() {
    document.getElementById('btn-sound').textContent = this.state.soundEnabled
      ? t(this.state.lang, 'soundOn')
      : t(this.state.lang, 'soundOff');
  }

  _syncCareUI() {
    const pct = Math.round(this.state.hydration);
    document.getElementById('care-pct').textContent = `${pct}%`;
    document.getElementById('care-fill').style.width = `${pct}%`;
    document.getElementById('care-step-label').textContent =
      this.state.careStep === 'dropper' ? t(this.state.lang, 'careStep1') : t(this.state.lang, 'careStep2');
    document.getElementById('btn-care-next').textContent =
      this.state.careStep === 'dropper' ? t(this.state.lang, 'toMassager') : t(this.state.lang, 'toDropper');
    document.getElementById('btn-care-done').classList.toggle('hidden', !(this.state.usedDropper || this.state.usedMassager || pct >= 15));
  }

  _refillAll() {
    this._endActiveGesture();
    this.extractor.clearResidue();
    this.tissue.clearResidue();
    this.comb.clearResidue();
    this.scraper.clearResidue();
    this.vacuum.clearResidue();
    this.tweezers.releaseHeld();
    const preset = CLIENT_PRESETS[this.state.presetId];
    this.scalp.reset(preset, this.state.settings);
    this.face.reset(preset, this.state.settings);
    const scalpTotal = this.flakes.generate(preset, this.state.amountId, this.state.settings);
    const faceTotal = this.plugs.generate(preset, this.state.amountId, this.state.settings);

    this._resetStats(faceTotal, scalpTotal);
    if (this.state.phase === 'care') {
      this.care.clearDroplets();
      this.state.hydration = this.state.massagerProgress = this.state.dropperProgress = 0;
      this.state.usedMassager = this.state.usedDropper = false;
      this.state.careStep = 'dropper';
      this.care.setStep('dropper', this.state.activeZone);
      this._syncCareUI();
    }
    this.state.snapshots.beforeFace = this._captureCanonicalSnapshot('face');
    this.state.snapshots.beforeScalp = this._captureCanonicalSnapshot('scalp');
    this.state.snapshots.afterFace = null;
    this.state.snapshots.afterScalp = null;
    this.state.snapshots.trophy = null;
    this.state.snapshots.trophyLabel = '';
    if (this.state.phase === 'extract' && this.state.activeTool === 'strip') this._applyNewStrip();
    this._updateCounters();
  }

  renderSettingsBody() {
    const body = document.getElementById('settings-body');
    body.innerHTML = '';
    const lang = this.state.lang;
    const s = this.state.settings;

    const addSlider = (labelKey, key, min, max, step, fmt = (v) => `${Math.round(v * 100)}%`, onChange = null) => {
      const row = document.createElement('div');
      row.className = 'setting-row';
      row.innerHTML = `
        <div class="setting-head">
          <span>${t(lang, `settingsLabels.${labelKey}`)}</span>
          <span class="setting-val">${fmt(s[key])}</span>
        </div>
        <input type="range" min="${min}" max="${max}" step="${step}" value="${s[key]}" />
      `;
      const input = row.querySelector('input');
      const valEl = row.querySelector('.setting-val');
      input.addEventListener('input', () => {
        s[key] = Number(input.value);
        valEl.textContent = fmt(s[key]);
        if (onChange) onChange(s[key]);
      });
      body.appendChild(row);
    };

    const addSeg = (labelKey, options, currentVal, onPick) => {
      const row = document.createElement('div');
      row.className = 'setting-row';
      row.innerHTML = `<div class="setting-head"><span>${t(lang, `settingsLabels.${labelKey}`)}</span></div><div class="seg-row"></div>`;
      const seg = row.querySelector('.seg-row');
      for (const [val, text] of options) {
        const b = document.createElement('button');
        b.className = `choice-chip ${currentVal === val ? 'active' : ''}`;
        b.textContent = text;
        b.addEventListener('click', () => {
          onPick(val);
          this.renderSettingsBody();
        });
        seg.appendChild(b);
      }
      body.appendChild(row);
    };

    const tab = this.activeSettingsTab;
    if (tab === 'tools') {
      addSlider('combPower', 'combPower', 0.3, 1.4, 0.05);
      addSlider('scraperEase', 'scraperEase', 0.3, 1.4, 0.05);
      addSlider('vibeBoost', 'vibeBoost', 0.1, 1.3, 0.05);
      addSlider('vacuumPower', 'vacuumPower', 0.3, 1.4, 0.05);
      addSlider('touchOffset', 'touchOffsetPx', 0, 90, 2, (v) => `${Math.round(v)} px`);
    } else if (tab === 'visuals') {
      addSlider('oilSheen', 'oilSheen', 0, 1, 0.05, undefined, () => {
        this.scalp.applyVisualSettings(s);
        this.face.applyVisualSettings(s);
      });
      addSlider('redness', 'redness', 0, 1, 0.05);
      addSlider('flakeColor', 'flakeColor', 0, 1, 0.05);
    } else if (tab === 'scalp') {
      addSlider('flakeSize', 'flakeSize', 0.2, 1.2, 0.05);
      addSlider('hardness', 'hardness', 0.15, 1.0, 0.05);
      addSlider('amount', 'amountMultiplier', 0.4, 1.6, 0.1, (v) => `${v.toFixed(1)}x`);
    } else if (tab === 'sound') {
      addSlider('volume', 'volume', 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => this.sound.setConfig({ volume: v }));
      addSeg('soundStyle', [
        ['classic', t(lang, 'settingsLabels.styleClassic')],
        ['soft', t(lang, 'settingsLabels.styleSoft')],
      ], s.soundStyle, (val) => {
        s.soundStyle = val;
        this.sound.setConfig({ style: val });
      });
    } else if (tab === 'display') {
      addSeg('quality', [
        ['regular', t(lang, 'settingsLabels.qualRegular')],
        ['light', t(lang, 'settingsLabels.qualLight')],
      ], s.quality, (val) => {
        s.quality = val;
        this._applyQualityRuntime(val);
      });
      addSeg('language', [
        ['zh', '简体中文'],
        ['ja', '日本語'],
        ['en', 'English'],
      ], this.state.lang, (val) => {
        this.applyLanguage(val);
      });
    }
  }

  _applyQualityRuntime(val) {
    const isMobile = this.isMobileViewport;
    const dprCap = val === 'light' ? 1.15 : isMobile ? 1.35 : 2.0;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
    this._onResize();
    if (this.keyLight) {
      const res = val === 'light' || isMobile ? 512 : 2048;
      if (this.keyLight.shadow.mapSize.x !== res) {
        this.keyLight.shadow.mapSize.set(res, res);
        this.keyLight.shadow.map?.dispose();
        this.keyLight.shadow.map = null;
      }
    }
    if (this._hairQuality !== val) {
      this.hair.build(val, isMobile);
      this._hairQuality = val;
    }
  }

  _closeAlbumPhoto() {
    this._albumItemId = null;
    document.getElementById('album-zoom').classList.add('hidden');
    document.getElementById('album-zoom-img').removeAttribute('src');
    document.getElementById('album-status').textContent = '';
  }

  openAlbum() {
    this._closeAlbumPhoto();
    this.sound.playClick();
    this._endActiveGesture();
    this.renderAlbumGrid();
    document.getElementById('album-modal').classList.remove('hidden');
  }

  renderAlbumGrid() {
    const grid = document.getElementById('album-grid');
    grid.innerHTML = '';
    const items = this.album.getAll(this.state.lang);
    if (items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'album-empty';
      empty.textContent = t(this.state.lang, 'albumEmpty');
      grid.appendChild(empty);
      return;
    }
    for (const item of items) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'album-item';

      const img = document.createElement('img');
      img.src = item.dataUrl;
      img.alt = item.caption || t(this.state.lang, 'trophyLabel');

      const cap = document.createElement('div');
      cap.className = 'album-item-cap';
      cap.textContent = `${item.caption} (${item.count})`;

      card.append(img, cap);
      card.addEventListener('click', () => {
        this._albumItemId = item.id;
        document.getElementById('album-status').textContent = '';
        document.getElementById('album-zoom-img').src = item.dataUrl;
        document.getElementById('album-zoom-caption').textContent = `${item.caption} · ${item.count}`;
        document.getElementById('album-zoom').classList.remove('hidden');
      });
      grid.appendChild(card);
    }
  }

  applyLanguage(lang) {
    this.state.lang = lang;
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;
    document.querySelectorAll('.lang-btn').forEach((b) => b.classList.toggle('active', b.dataset.lang === lang));

    document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
      el.setAttribute('aria-label', t(lang, el.dataset.i18nAria));
    });
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.dataset.i18n;
      el.textContent = t(lang, key);
    });
    const startBtn = document.getElementById('btn-start');
    if (startBtn && !this.face?.ready) {
      startBtn.textContent = t(lang, 'loadingModel');
    }

    this._syncOrbitUI();
    this._syncSoundButton();
    this._syncZoneUI();
    if (this.state.phase === 'extract') {
      document.getElementById('active-tool-name').textContent = t(lang, `tools.${this.state.activeTool}.name`);
      this._renderToolDrawer();
      this._renderSubControls();
    } else if (this.state.phase === 'care') {
      this._syncCareUI();
    }
  }

  _updateCounters() {
    const isFace = this.state.activeZone === 'face';
    const out = isFace ? this.state.stats.faceRemoved : this.state.stats.scalpRemoved;
    const rem = (isFace ? this.state.stats.faceInitial : this.state.stats.scalpInitial) - out;
    if (this._shownRemaining === rem && this._shownRemoved === out) return;
    this._shownRemaining = rem;
    this._shownRemoved = out;
    document.getElementById('cnt-left').textContent = String(rem);
    document.getElementById('cnt-out').textContent = String(out);
  }

  _loop(now) {
    requestAnimationFrame(this._loop);
    if (this.contextLost || document.hidden || !this.face.ready) return;
    const phase = this.state.phase;
    const idle = !this._camAnim && this.gestureMode === 'idle' && now > this._awakeUntil;
    if (idle && phase !== 'steam' && phase !== 'summary') {
      const interval = phase === 'start' || (phase === 'extract' && this.strip.group.visible)
        ? 1000 / 30 : 1000 / 8;
      if (now - this._lastPaint < interval - 1) return;
    }
    this._lastPaint = now;
    const dt = Math.min(0.05, Math.max(0.001, (now - this._lastFrame) / 1000));
    this._lastFrame = now;
    if (this.inspect.active) {
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (this.state.phase === 'summary') {
      this.contactRing.visible = false;
      if (this._needsStaticRender) {
        this.renderer.render(this.scene, this.camera);
        this._needsStaticRender = false;
      }
      return;
    }

    if (this._camAnim) {
      const a = this._camAnim;
      a.elapsed += dt;
      const u = Math.min(1, a.elapsed / a.duration);
      const ease = u * u * (3 - 2 * u);
      this.camYaw = THREE.MathUtils.lerp(a.fromYaw, a.toYaw, ease);
      this.camPitch = THREE.MathUtils.lerp(a.fromPitch, a.toPitch, ease);
      this.camDist = THREE.MathUtils.lerp(a.fromDist, a.toDist, ease);
      this.camTarget.lerpVectors(a.fromTarget, a.toTarget, ease);
      this._updateCamera();
      if (u >= 1) {
        this._camAnim = null;
        this._fitStripView();
      }
    }

    if (this._touchStart && now - this._touchStart.time >= 42) this._startTouch();

    if (this.state.phase === 'start') {
      this.contactRing.visible = false;
      if (!this._camAnim) {
        const baseYaw = this.state.startZone === 'face' ? 0.095 : 0.08;
        this.camYaw = baseYaw + Math.sin(now * 0.0003) * 0.105;
        this._updateCamera();
      }
    } else if (this.state.phase === 'steam') {
      this.contactRing.visible = false;
      if (!this.towel.removing) {
        this.steamElapsed += dt;
        this.state.softness = Math.min(1.0, this.steamElapsed / 5.0);
        const pct = Math.round(this.state.softness * 100);
        document.getElementById('sfill').style.width = `${pct}%`;
        document.getElementById('steam-pct').textContent = `${pct}%`;
      }
      this.towel.update(dt);
    } else if (this.state.phase === 'extract' && !this.inspect.active) {
      if (this._pendingPeel) {
        this._peelStrip();
        this.hair.setSheet(this.strip);
        if (this.inspect.active) {
          this.renderer.render(this.scene, this.camera);
          return;
        }
      }
      this._processPendingToolMove();
      this.flakes.updateLoose(dt);
      this.plugs.update(dt);
      this.hair.update(dt);
      this.face.update(dt);
      this.vacuum.update(dt);
      this.strip.update(dt);
      this.scalp.flush(now);
      this.face.flush(now);

      const tId = this.state.activeTool;
      const activePress = this.gestureMode === 'tool' && this._activeHit && !this._touchStart;
      if (activePress && this.lastHitZone === 'face' && (tId === 'extractor' || tId === 'scraper')) {
        const depth = tId === 'extractor'
          ? (this.state.toolOpts.extractorDepth === 'deep' ? 0.088 : 0.055)
          : 0.048;
        const rad = tId === 'extractor' ? (this.state.toolOpts.extractorDepth === 'deep' ? 0.30 : 0.28) : 0.45;
        this.face.setPress(this.lastHit, this.lastHitNormal, true, depth, rad);
      } else {
        this.face.setPress(null, null, false);
      }
      if (tId === 'strip') this._syncStripHint();
      else this[tId].group.visible = !this.state.orbitMode && !this._camAnim;
      if (tId === 'extractor') {
        if (activePress && this.lastHitZone === 'face' && now - this._lastPressAt >= 55) {
          this._lastPressAt = now;
          this._runExtractorAt(this.lastHit, 0.76);
        }
        this.extractor.setAt(this.lastHit, this.lastHitNormal, activePress, this.state.toolOpts.extractorDepth, dt);
      } else if (tId === 'tissue') {
        this.tissue.setAt(this.lastHit, this.lastHitNormal, activePress);
      } else if (tId === 'comb') {
        this.comb.setAt(this.lastHit, this.lastHitNormal, activePress, this.state.toolOpts.combDepth, dt);
      } else if (tId === 'scraper') {
        this.scraper.setAt(this.lastHit, this.lastHitNormal, activePress, this.state.toolOpts.scraperVibe, dt);
      } else if (tId === 'tweezers') {
        this.tweezers.setAt(this.lastHit, this.lastHitNormal, activePress, this.grabbedPlug || this.grabbedPlaque, dt);
      } else if (tId === 'vacuum') {
        this.vacuum.setAt(this.lastHit, this.lastHitNormal, activePress, dt);
        if (activePress && now - this._lastVacTickAt > 90) {
          this._lastVacTickAt = now;
          this._runVacuumAt(this.lastHit, this.lastHitZone);
        }
      } else if (tId === 'brush') {
        this.brush.setAt(this.lastHit, this.lastHitNormal, activePress, dt);
      }

      if (tId === 'strip' || this.state.orbitMode || this._camAnim || this._pointerIsTouch || tId === 'extractor') {
        this.contactRing.visible = false;
      } else {
        this.contactRing.visible = true;
        this.contactRing.position.copy(this.lastHit).addScaledVector(this.lastHitNormal, 0.028);
        this.contactRing.quaternion.setFromUnitVectors(this._up, this.lastHitNormal);
      }

      if (now - this._lastHudCounterAt > 120) {
        this._updateCounters();
        this._lastHudCounterAt = now;
      }
    } else if (this.state.phase === 'care' && !this.inspect.active) {
      this._processPendingToolMove();
      this.plugs.update(dt);
      this.hair.update(dt);
      this.face.update(dt);
      this.care.update(dt);
      const touching = this.gestureMode === 'tool' && this._activeHit && !this._touchStart;
      if (touching && this.state.careStep === 'massager' && this.lastHitZone === 'face') {
        this.face.setPress(this.lastHit, this.lastHitNormal, true, 0.032, 0.55);
      } else {
        this.face.setPress(null, null, false);
      }
      if (touching && this.state.careStep === 'massager' && this.lastHitZone === 'face' && now - this._lastCareAt > 90) {
        this._massageTick(this.lastHit, 'face', 0.34);
      }
      this.scalp.flush(now);
      this.face.flush(now);
      this.care.setAt(
        this.state.careStep,
        this.lastHit,
        this.lastHitNormal,
        touching,
        this.state.activeZone,
        this.state.hydration
      );
      this.contactRing.visible = !this.state.orbitMode && !this._pointerIsTouch && !this._camAnim;
      if (this.contactRing.visible) {
        this.contactRing.position.copy(this.lastHit).addScaledVector(this.lastHitNormal, 0.028);
        this.contactRing.quaternion.setFromUnitVectors(this._up, this.lastHitNormal);
      }
    } else {
      this.contactRing.visible = false;
    }

    const showAim = this._pointerIsTouch && this._activeHit && !this.stripDragArmed &&
      (this.state.phase === 'care' || this.state.activeTool !== 'strip');
    this.aim.classList.toggle('hidden', !showAim);
    if (showAim) {
      const p = this._aimPoint.copy(this.lastHit).project(this.camera);
      const cw = this._canvasRect ? this._canvasRect.width : this.canvas.clientWidth;
      const ch = this._canvasRect ? this._canvasRect.height : this.canvas.clientHeight;
      this.aim.style.transform = `translate3d(${this._canvasRect.left + (p.x + 1) * cw / 2}px,${this._canvasRect.top + (1 - p.y) * ch / 2}px,0)`;
      this.aim.classList.toggle('locked', !!(this._snapTarget || this.grabbedPlug || this.grabbedPlaque));
    }
    this.renderer.render(this.scene, this.camera);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__scalpApp = new ScalpApp();
});
