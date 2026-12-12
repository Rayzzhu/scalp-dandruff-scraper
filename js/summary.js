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

export function buildSummaryRows(state, remainingTotal) {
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

  const rows = [
    [t(lang, 'statLabels.faceRemoved'), `${st.faceRemoved} / ${st.faceInitial}`],
    [t(lang, 'statLabels.scalpRemoved'), `${st.scalpRemoved} / ${st.scalpInitial}`],
    [t(lang, 'statLabels.pimples'), String(st.pimplesPopped)],
    [t(lang, 'statLabels.longest'), st.longestMm > 0 ? `${st.longestMm.toFixed(1)} mm` : '—'],
  ];

  const toolKeys = ['extractor', 'tissue', 'comb', 'scraper', 'strip', 'vacuum', 'tweezers', 'brush'];
  for (const k of toolKeys) {
    if (st[k] > 0) {
      rows.push([t(lang, `statLabels.${k}`), String(st[k])]);
    }
  }

  rows.push(
    [t(lang, 'statLabels.brokeOff'), String(st.brokeOff)],
    [t(lang, 'statLabels.left'), `${remainingTotal} / ${st.totalInitial}`],
    [t(lang, 'statLabels.time'), formatDuration(elapsed)],
    [t(lang, 'statLabels.steam'), t(lang, `steamQuality.${state.steamState}`)],
    [t(lang, 'statLabels.care'), careText]
  );

  return rows;
}

export function refreshSummaryZoneImages(state) {
  const zone = state.snapshots.summaryZone === 'scalp' ? 'scalp' : 'face';
  const beforeSrc = zone === 'scalp' ? state.snapshots.beforeScalp : state.snapshots.beforeFace;
  const afterSrc = zone === 'scalp' ? state.snapshots.afterScalp : state.snapshots.afterFace;

  const beforeEl = document.getElementById('sum-before-img');
  const afterEl = document.getElementById('sum-after-img');
  if (beforeSrc) beforeEl.src = beforeSrc;
  else beforeEl.removeAttribute('src');
  if (afterSrc) afterEl.src = afterSrc;
  else afterEl.removeAttribute('src');
  beforeEl.alt = t(state.lang, 'before');
  afterEl.alt = t(state.lang, 'after');
  const slider = document.getElementById('sum-split');
  const frame = document.getElementById('sum-compare');
  slider.oninput = () => {
    frame.style.setProperty('--split', slider.value + '%');
    frame.querySelector('.ba-before').hidden = slider.valueAsNumber < 24;
    frame.querySelector('.ba-after').hidden = slider.valueAsNumber > 76;
    slider.setAttribute('aria-valuetext', beforeEl.alt + ' ' + slider.value + '%, ' + afterEl.alt + ' ' + (100 - slider.valueAsNumber) + '%');
  };
  slider.value = 50;
  slider.oninput();

  document.querySelectorAll('#sum-zone-switch .choice-chip').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.sumZone === zone);
    btn.setAttribute('aria-pressed', String(btn.dataset.sumZone === zone));
  });
}

export function populateSummary(state, remainingTotal) {
  const lang = state.lang;
  document.getElementById('summary-screen').scrollTop = 0;
  document.getElementById('sum-details').open = false;
  document.getElementById('sum-client').textContent = getClientLabel(lang, state.presetId);
  document.getElementById('sum-total-out').textContent = String(state.stats.removedTotal);

  refreshSummaryZoneImages(state);

  const trophyEl = document.getElementById('sum-trophy-img');
  trophyEl.closest('.summary-main').classList.toggle('no-trophy', !state.snapshots.trophy);
  trophyEl.closest('.trophy-box').classList.toggle('hidden', !state.snapshots.trophy);
  if (state.snapshots.trophy) {
    trophyEl.src = state.snapshots.trophy;
    trophyEl.alt = state.snapshots.trophyLabel || t(lang, 'trophyLabel');
    document.getElementById('sum-trophy-label').textContent = trophyEl.alt;
  } else {
    trophyEl.removeAttribute('src');
  }

  const zones = document.getElementById('sum-zones');
  zones.textContent = '';
  for (const zone of ['face', 'scalp']) {
    const row = document.createElement('div');
    const label = document.createElement('p');
    const count = document.createElement('strong');
    const meter = document.createElement('meter');
    const name = t(lang, zone === 'face' ? 'zoneFaceShort' : 'zoneScalpShort');
    const removed = state.stats[zone + 'Removed'];
    const initial = state.stats[zone + 'Initial'];
    label.textContent = name;
    count.textContent = removed + ' / ' + initial;
    label.appendChild(count);
    meter.setAttribute('aria-label', name);
    meter.max = Math.max(1, initial);
    meter.value = removed;
    row.append(label, meter);
    zones.appendChild(row);
  }

  const list = document.getElementById('sum-stats-list');
  list.innerHTML = '';
  for (const [label, val] of buildSummaryRows(state, remainingTotal).slice(2)) {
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

export async function downloadSummaryImage(state, remainingTotal) {
  const lang = state.lang;
  const rows = buildSummaryRows(state, remainingTotal);
  const W = 960;
  const H = Math.max(1100, 732 + rows.length * 37);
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
  ctx.font = '500 30px "Noto Sans SC", "Zen Kaku Gothic New", sans-serif';
  ctx.fillText(t(lang, 'title'), 76, 106, 450);

  ctx.fillStyle = 'rgba(42,37,33,0.68)';
  ctx.font = '400 19px "Noto Sans SC", "Zen Kaku Gothic New", sans-serif';
  const clientText = getClientLabel(lang, state.presetId);
  const cw = Math.min(ctx.measureText(clientText).width, 332);
  ctx.fillText(clientText, W - 76 - cw, 106, 332);

  ctx.strokeStyle = 'rgba(42,37,33,0.16)';
  ctx.beginPath();
  ctx.moveTo(76, 126);
  ctx.lineTo(W - 76, 126);
  ctx.stroke();

  const zone = state.snapshots.summaryZone === 'scalp' ? 'scalp' : 'face';
  const beforeSrc = zone === 'scalp' ? state.snapshots.beforeScalp : state.snapshots.beforeFace;
  const afterSrc = zone === 'scalp' ? state.snapshots.afterScalp : state.snapshots.afterFace;

  const [bImg, aImg, tImg] = await Promise.all([
    loadImg(beforeSrc),
    loadImg(afterSrc),
    loadImg(state.snapshots.trophy),
  ]);

  const drawCropped = (img, x, y, w, h) => {
    if (!img) {
      ctx.fillStyle = '#C8C0B4';
      ctx.fillRect(x, y, w, h);
      return;
    }
    const ir = img.width / img.height;
    const tr = w / h;
    let sx = 0;
    let sy = 0;
    let sw = img.width;
    let sh = img.height;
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

  drawCropped(bImg, 76, 148, 392, 294);
  drawCropped(aImg, 492, 148, 392, 294);

  ctx.fillStyle = 'rgba(42,37,33,0.72)';
  ctx.font = '400 18px "Noto Sans SC", sans-serif';
  const zoneLabel = t(lang, zone === 'face' ? 'zoneFaceShort' : 'zoneScalpShort');
  ctx.fillText(zoneLabel + ' · ' + t(lang, 'before'), 76, 468);
  ctx.fillText(zoneLabel + ' · ' + t(lang, 'after'), 492, 468);

  // Trophy left, hero stats right
  // If no tool was inspected, feature the full final view instead of an empty cloth.
  drawCropped(tImg || aImg, 76, 506, 380, tImg ? 380 : 285);
  ctx.fillStyle = 'rgba(42,37,33,0.68)';
  ctx.font = '400 17px "Noto Sans SC", sans-serif';
  const caption = tImg ? state.snapshots.trophyLabel || t(lang, 'trophyLabel') : zoneLabel + ' · ' + t(lang, 'after');
  ctx.fillText(caption, 76, tImg ? 914 : 820, 380);

  ctx.fillStyle = 'rgba(42,37,33,0.68)';
  ctx.font = '400 18px "Noto Sans SC", sans-serif';
  ctx.fillText(t(lang, 'allRemoved'), 492, 532, 392);

  ctx.fillStyle = '#2A2521';
  ctx.font = '300 78px "Noto Sans SC", sans-serif';
  ctx.fillText(String(state.stats.removedTotal), 492, 616);

  let ry = 662;
  ctx.font = '400 17px "Noto Sans SC", sans-serif';
  for (const [label, val] of rows) {
    ctx.fillStyle = 'rgba(42,37,33,0.68)';
    ctx.fillText(label, 492, ry, 185);
    ctx.fillStyle = '#2A2521';
    const vw = Math.min(ctx.measureText(val).width, 190);
    ctx.fillText(val, W - 76 - vw, ry, 190);

    ctx.strokeStyle = 'rgba(42,37,33,0.12)';
    ctx.beginPath();
    ctx.moveTo(492, ry + 10);
    ctx.lineTo(W - 76, ry + 10);
    ctx.stroke();
    ry += 37;
  }

  const isTouchDevice = (navigator.maxTouchPoints || 0) > 0 || window.innerWidth < 768;

  // Always provide a long-pressable local copy. Sharing is a separate,
  // explicit tap with a fresh user activation on iOS and Android.
  if (isTouchDevice) {
    const modal = document.getElementById('save-preview-modal');
    const img = document.getElementById('save-preview-img');
    const share = document.getElementById('btn-share-card');
    img.src = c.toDataURL('image/png');
    img.alt = t(lang, 'saveImage');
    share.classList.add('hidden');
    share.onclick = null;
    modal.classList.remove('hidden');
    if (navigator.share && navigator.canShare && window.File) {
      const blob = await new Promise(resolve => c.toBlob(resolve, 'image/png'));
      if (!blob || modal.classList.contains('hidden')) return;
      const file = new File([blob], `head-spa-${Date.now()}.png`, { type: 'image/png' });
      const files = [file];
      try {
        if (navigator.canShare({ files })) {
          share.onclick = () => navigator.share({ files, title: t(lang, 'title') }).catch(() => {});
          share.classList.remove('hidden');
        }
      } catch { /* The local image remains available in restricted WebViews. */ }
    }
    return;
  }

  const url = c.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = `head-spa-${Date.now()}.png`;
  a.click();
}
