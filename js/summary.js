import { t, trophyCaption } from './i18n.js';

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
    trophyEl.alt = trophyCaption(lang, state.snapshots.trophyLabel);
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

// Use platform fonts at the final export resolution, including embedded WebViews.
const CARD_FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", sans-serif';

export async function downloadSummaryImage(state, remainingTotal) {
  const { lang, snapshots, presetId, stats } = state;
  const rows = buildSummaryRows(state, remainingTotal);
  const face = snapshots.summaryZone !== 'scalp';
  const caption = trophyCaption(lang, snapshots.trophyLabel);
  const total = String(stats.removedTotal);
  const [before, after, trophy] = await Promise.all([
    loadImg(face ? snapshots.beforeFace : snapshots.beforeScalp),
    loadImg(face ? snapshots.afterFace : snapshots.afterScalp),
    loadImg(snapshots.trophy),
  ]);
  // A retry or zone change can finish before the previous images decode.
  if (state.snapshots !== snapshots || face !== (snapshots.summaryZone !== 'scalp')) return;

  const c = document.createElement('canvas');
  const detailRows = rows.slice(2);
  const lineCount = Math.ceil(detailRows.length / 2);
  const detailTop = trophy ? 972 : 810;
  c.width = 1080;
  c.height = detailTop + 54 * lineCount + 58;
  const ctx = c.getContext('2d');
  const ink = '#392821', subtle = '#73594a', trim = '#d6c7b8';
  // Measure the selected fallback and resize the type itself. Canvas maxWidth
  // alone can horizontally compress the glyphs on some WebKit versions.
  const text = (str, x, y, width, size, weight = 400, color = ink, align = 'left') => {
    ctx.font = weight + ' ' + size + 'px ' + CARD_FONT;
    const measured = ctx.measureText(str).width;
    if (measured > width) {
      const fitted = Math.floor(size * width / measured);
      ctx.font = weight + ' ' + fitted + 'px ' + CARD_FONT;
    }
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(str, x, y, width);
  };
  const rule = (x, y, w) => {
    ctx.fillStyle = trim;
    ctx.fillRect(x, y, w, 2);
  };
  const photo = (img, x, y, w, h) => {
    if (img) {
      ctx.drawImage(img, x, y, w, h);
    } else {
      ctx.fillStyle = trim;
      ctx.fillRect(x, y, w, h);
    }
  };

  ctx.fillStyle = '#faf6ed';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = trim;
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, c.width - 48, c.height - 48);
  text(t(lang, 'title'), 60, 93, 528, 40, 600);
  text(getClientLabel(lang, presetId), 1020, 91, 400, 25, 400, subtle, 'right');
  rule(60, 122, 960);

  const zone = t(lang, face ? 'zoneFaceShort' : 'zoneScalpShort');
  photo(before, 60, 150, 468, 351);
  photo(after, 552, 150, 468, 351);
  text(zone + ' · ' + t(lang, 'before'), 60, 546, 468, 28, 500, subtle);
  text(zone + ' · ' + t(lang, 'after'), 552, 546, 468, 28, 500, subtle);
  rule(60, 574, 960);

  if (trophy) {
    photo(trophy, 60, 604, 288, 288);
    text(caption, 60, 929, 960, 26, 500, subtle);
  }
  const left = trophy ? 404 : 60;
  text(t(lang, 'allRemoved'), left, 644, trophy ? 600 : 452, 29, 500, subtle);
  text(total, left, 748, 420, 93, 600);
  for (let i = 0; i < 2; i++) {
    const [label, value] = rows[i];
    const x = trophy ? left : 536;
    const y = (trophy ? 812 : 653) + i * 62;
    text(label, x, y, 245, 29, 400, subtle);
    text(value, 1020, y, 215, 30, 600, ink, 'right');
  }
  rule(60, detailTop - 18, 960);

  detailRows.forEach(([label, value], i) => {
    const x = i < lineCount ? 60 : 564;
    const y = detailTop + 25 + (i % lineCount) * 54;
    ctx.font = '500 26px ' + CARD_FONT;
    const valueWidth = Math.min(250, Math.ceil(ctx.measureText(value).width) + 3);
    text(label, x, y, 436 - valueWidth, 26, 400, subtle);
    text(value, x + 456, y, valueWidth, 26, 500, ink, 'right');
  });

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
    if (navigator.share && navigator.canShare && window.File && c.toBlob) {
      try {
        const blob = await new Promise(resolve => c.toBlob(resolve, 'image/png'));
        if (!blob || modal.classList.contains('hidden') || state.snapshots !== snapshots) return;
        const file = new File([blob], `head-spa-${Date.now()}.png`, { type: 'image/png' });
        const files = [file];
        if (navigator.canShare({ files })) {
          share.onclick = async () => {
            try { await navigator.share({ files, title: t(lang, 'title') }); }
            catch { /* Cancelled or unavailable. The preview stays open. */ }
          };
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
