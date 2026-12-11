export const CLIENT_PRESETS = {
  coder: {
    id: 'coder',
    skinTint: '#DFC5B1',
    oilSheen: 0.68,
    redness: 0.48,
    flakeColor: 0.56,
    flakeSize: 0.62,
    hardness: 0.58,
    fineRatio: 0.48,
    clumpRatio: 0.34,
    plaqueRatio: 0.14,
    sleeveRatio: 0.04,
    blackheadRatio: 0.44,
    pimpleRatio: 0.16,
    plugDarkness: 0.64,
  },
  dry: {
    id: 'dry',
    skinTint: '#E8D4C5',
    oilSheen: 0.24,
    redness: 0.35,
    flakeColor: 0.14,
    flakeSize: 0.35,
    hardness: 0.34,
    fineRatio: 0.72,
    clumpRatio: 0.12,
    plaqueRatio: 0.13,
    sleeveRatio: 0.03,
    blackheadRatio: 0.28,
    pimpleRatio: 0.08,
    plugDarkness: 0.38,
  },
  oily3d: {
    id: 'oily3d',
    skinTint: '#D8B9A1',
    oilSheen: 0.88,
    redness: 0.58,
    flakeColor: 0.76,
    flakeSize: 0.74,
    hardness: 0.66,
    fineRatio: 0.34,
    clumpRatio: 0.44,
    plaqueRatio: 0.17,
    sleeveRatio: 0.05,
    blackheadRatio: 0.54,
    pimpleRatio: 0.18,
    plugDarkness: 0.82,
  },
  extreme: {
    id: 'extreme',
    skinTint: '#D6B69E',
    oilSheen: 0.78,
    redness: 0.72,
    flakeColor: 0.72,
    flakeSize: 0.88,
    hardness: 0.78,
    fineRatio: 0.36,
    clumpRatio: 0.32,
    plaqueRatio: 0.25,
    sleeveRatio: 0.07,
    blackheadRatio: 0.52,
    pimpleRatio: 0.22,
    plugDarkness: 0.88,
  },
};

export const AMOUNT_COUNTS = {
  few: 580,
  regular: 960,
  many: 1320,
  dense: 1680,
};

export const FACE_AMOUNT_COUNTS = {
  few: 130,
  regular: 220,
  many: 310,
  dense: 420,
};

export const DEFAULT_SETTINGS = {
  combPower: 0.72,
  scraperEase: 0.74,
  vibeBoost: 0.75,
  vacuumPower: 0.75,
  touchOffsetPx: 48,
  oilSheen: 0.68,
  redness: 0.48,
  flakeColor: 0.56,
  flakeSize: 0.62,
  hardness: 0.58,
  amountMultiplier: 1.0,
  volume: 70,
  soundStyle: 'classic',
  quality: 'regular',
};

export function createInitialState() {
  return {
    lang: 'zh',
    phase: 'start', // start | steam | extract | care | summary
    startZone: 'face', // face | scalp
    activeZone: 'face', // face | scalp
    presetId: 'coder',
    amountId: 'regular',
    activeTool: 'extractor', // extractor | comb | scraper | tweezers | vacuum | strip | tissue | brush
    orbitMode: false,
    hudHidden: false,
    inspecting: false,
    soundEnabled: true,
    softness: 0.0,
    steamState: 'skipped', // full | briefly | skipped
    careStep: 'dropper', // dropper | massager
    hydration: 0,
    dropperProgress: 0,
    massagerProgress: 0,
    usedDropper: false,
    usedMassager: false,
    toolOpts: {
      extractorDepth: 'deep', // light | deep
      combDepth: 'deep', // light | deep
      scraperVibe: true,
      vacuumPower: 'med', // low | med | high
      stripSize: 'regular', // regular | large
    },
    settings: { ...DEFAULT_SETTINGS },
    stats: {
      totalInitial: 0,
      faceInitial: 0,
      scalpInitial: 0,
      removedTotal: 0,
      faceRemoved: 0,
      scalpRemoved: 0,
      pimplesPopped: 0,
      longestMm: 0,
      extractor: 0,
      tissue: 0,
      comb: 0,
      scraper: 0,
      strip: 0,
      vacuum: 0,
      tweezers: 0,
      brush: 0,
      brokeOff: 0,
      startTimeMs: 0,
      endTimeMs: 0,
    },
    snapshots: {
      beforeFace: null,
      beforeScalp: null,
      afterFace: null,
      afterScalp: null,
      summaryZone: 'face',
      trophy: null,
      trophyLabel: '',
    },
  };
}
