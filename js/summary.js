import { t } from './i18n.js';

export function formatDuration(ms) {
  const sec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

function getClientLabel(lang, presetId) {
  const map = {
    coder: t(lang, 'presetCoder'),
    dry: t(lang, 'presetDry'),
    oily3d: t(lang, 'presetOily'),
    extreme: t(lang, 'presetExtreme'),
  };
  return `${map[presetId] || presetId}${t(lang, 'clientScalpSuffix')}`;
}

export function buildSummaryRows(state, remainingCount) {
  const lang = state.lang;
  const st = state.stats;
  const elapsed = Math.max(1000, (st.endTimeMs || Date.now()) - (st.startTimeMs || Date.now()));
  const careText = state.usedDropper && state.usedMassager
    ? t(lang, 'careDoneYes')
    : state.usedDropper
      ? t(lang, 'careDonePart')
      : state.usedMassager
        ? t(lang, 'careDoneMassager')
        : t(lang, 'careDoneNo');

  return [
    [t(lang, 'statLabels.longest'), st.longestMm > 0 ? `${st.longestMm.toFixed(1)} mm` : '—'],
    [t(lang, 'statLabels.comb'), String(st.comb)],
    [t(lang, 'statLabels.scraper'), String(st.scraper)],
    [t(lang, 'statLabels.strip'), String(st.strip)],
    [t(lang, 'statLabels.vacuum'), String(st.vacuum)],
    [t(lang, 'statLabels.tweezers'), String(st.tweezers)],
    [t(lang, 'statLabels.brush'), String(st.brush)],
    [t(lang, 'statLabels.brokeOff'), String(st.brokeOff)],
    [t(lang, 'statLabels.left'), `${remainingCount} / ${st.totalInitial}`],
    [t(lang, 'statLabels.time'), formatDuration(elapsed)],
    [t(lang, 'statLabels.steam'), t(lang, `steamQuality.${state.steamState}`)],
    [t(lang, 'statLabels.care'), careText],
  ];
}

export function populateSummary(state, remainingCount) {
  const lang = state.lang;
  document.getElementById('sum-client').textContent = getClientLabel(lang, state.presetId);
  document.getElementById('sum-total-out').textContent = String(state.stats.removedTotal);

  const beforeEl = document.getElementById('sum-before-img');
  const afterEl = document.getElementById('sum-after-img');
  const trophyEl = document.getElementById('sum-trophy-img');

  if (state.snapshots.before) beforeEl.src = state.snapshots.before;
  if (state.snapshots.after) afterEl.src = state.snapshots.after;
  if (state.snapshots.trophy) {
    trophyEl.src = state.snapshots.trophy;
  } else if (state.snapshots.after) {
    trophyEl.src = state.snapshots.after;
  }
  document.getElementById('sum-trophy-label').textContent =
    state.snapshots.trophyLabel || t(lang, 'trophyLabel');

  const list = document.getElementById('sum-stats-list');
  list.innerHTML = '';
  for (const [label, val] of buildSummaryRows(state, remainingCount)) {
    const row = document.createElement('div');
    row.className = 'stat-row';
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = val;
    row.append(dt, dd);
    list.appendChild(row);
  }
}

function loadImg(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function downloadSummaryImage(state, remainingCount) {
  const lang = state.lang;
  const W = 960;
  const H = 1220;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');

  // Warm paper background
  ctx.fillStyle = '#D6D0C6';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#ECE8E1';
  ctx.strokeStyle = 'rgba(42,37,33,0.22)';
  ctx.lineWidth = 2;
  ctx.fillRect(42, 42, W - 84, H - 84);
  ctx.strokeRect(42, 42, W - 84, H - 84);

  // Header
  ctx.fillStyle = '#2A2521';
  ctx.font = '500 32px "Noto Sans SC", "Zen Kaku Gothic New", sans-serif';
  ctx.fillText(t(lang, 'title'), 76, 108);

  ctx.fillStyle = 'rgba(42,37,33,0.68)';
  ctx.font = '400 20px "Noto Sans SC", "Zen Kaku Gothic New", sans-serif';
  const clientText = getClientLabel(lang, state.presetId);
  const cw = ctx.measureText(clientText).width;
  ctx.fillText(clientText, W - 76 - cw, 108);

  ctx.strokeStyle = 'rgba(42,37,33,0.16)';
  ctx.beginPath();
  ctx.moveTo(76, 128);
  ctx.lineTo(W - 76, 128);
  ctx.stroke();

  const [bImg, aImg, tImg] = await Promise.all([
    loadImg(state.snapshots.before),
    loadImg(state.snapshots.after),
    loadImg(state.snapshots.trophy || state.snapshots.after),
  ]);

  const drawCropped = (img, x, y, w, h) => {
    if (!img) {
      ctx.fillStyle = '#C8C0B4';
      ctx.fillRect(x, y, w, h);
      return;
    }
    const ir = img.width / img.height;
    const tr = w / h;
    let sx = 0, sy = 0, sw = img.width, sh = img.height;
    if (ir > tr) {
      sw = img.height * tr;
      sx = (img.width - sw) * 0.5;
    } else {
      sh = img.width / tr;
      sy = (img.height - sh) * 0.5;
    }
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
    ctx.strokeStyle = 'rgba(42,37,33,0.18)';
    ctx.strokeRect(x, y, w, h);
  };

  drawCropped(bImg, 76, 152, 392, 294);
  drawCropped(aImg, 492, 152, 392, 294);

  ctx.fillStyle = 'rgba(42,37,33,0.72)';
  ctx.font = '400 18px "Noto Sans SC", sans-serif';
  ctx.fillText(t(lang, 'before'), 76, 472);
  ctx.fillText(t(lang, 'after'), 492, 472);

  // Trophy left, hero stats right
  drawCropped(tImg, 76, 514, 380, 380);
  ctx.fillStyle = 'rgba(42,37,33,0.68)';
  ctx.font = '400 17px "Noto Sans SC", sans-serif';
  ctx.fillText(state.snapshots.trophyLabel || t(lang, 'trophyLabel'), 76, 922);

  ctx.fillStyle = 'rgba(42,37,33,0.68)';
  ctx.font = '400 19px "Noto Sans SC", sans-serif';
  ctx.fillText(t(lang, 'flakesRemoved'), 492, 540);

  ctx.fillStyle = '#2A2521';
  ctx.font = '300 84px "Noto Sans SC", sans-serif';
  ctx.fillText(String(state.stats.removedTotal), 492, 628);

  const rows = buildSummaryRows(state, remainingCount);
  let ry = 674;
  ctx.font = '400 18px "Noto Sans SC", sans-serif';
  for (const [label, val] of rows) {
    ctx.fillStyle = 'rgba(42,37,33,0.68)';
    ctx.fillText(label, 492, ry);
    ctx.fillStyle = '#2A2521';
    const vw = ctx.measureText(val).width;
    ctx.fillText(val, W - 76 - vw, ry);

    ctx.strokeStyle = 'rgba(42,37,33,0.12)';
    ctx.beginPath();
    ctx.moveTo(492, ry + 10);
    ctx.lineTo(W - 76, ry + 10);
    ctx.stroke();
    ry += 38;
  }

  const url = c.toDataURL('image/png');
  const isTouchDevice = (navigator.maxTouchPoints || 0) > 0 || window.innerWidth < 768;

  if (isTouchDevice && navigator.share && navigator.canShare) {
    try {
      const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
      if (blob) {
        const file = new File([blob], `scalp-scraper-${Date.now()}.png`, { type: 'image/png' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: t(lang, 'title') });
          return;
        }
      }
    } catch {
      // Fall back to long-press modal if share was dismissed or unsupported
    }
  }

  if (isTouchDevice) {
    const imgEl = document.getElementById('save-preview-img');
    const modal = document.getElementById('save-preview-modal');
    if (imgEl && modal) {
      imgEl.src = url;
      modal.classList.remove('hidden');
      return;
    }
  }

  const a = document.createElement('a');
  a.href = url;
  a.download = `scalp-scraper-${Date.now()}.png`;
  a.click();
}
