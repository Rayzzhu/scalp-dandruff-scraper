import { trophyCaption } from './i18n.js';

const STORAGE_KEY = 'scalp_scraper_album_v1';
const MAX_ITEMS = 12;

export class AlbumStore {
  constructor() {
    this.items = this._load();
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      const items = [];
      const ids = new Set();
      for (const item of arr) {
        if (!item || typeof item.caption !== 'string' ||
            typeof item.dataUrl !== 'string' || !item.dataUrl.startsWith('data:image/')) continue;
        // Even a legacy photo without an ID must be individually removable.
        let id = item.id;
        if (typeof id !== 'string' || !id || ids.has(id)) {
          id = 'legacy-' + items.length;
          while (ids.has(id)) id += '-';
        }
        ids.add(id);
        items.push({ ...item, id, count: Number(item.count) || 0 });
        if (items.length === MAX_ITEMS) break;
      }
      return items;
    } catch {
      return [];
    }
  }

  _save(next) {
    // Publish the staged array only after the single atomic storage write.
    // Full or disabled storage must leave both copies of the album untouched.
    try {
      if (next.length) localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      else localStorage.removeItem(STORAGE_KEY);
      this.items = next;
      return true;
    } catch {
      return false;
    }
  }

  add({ dataUrl, caption, count }) {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return false;
    const entry = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      dataUrl,
      caption: String(caption || ''),
      count: Number(count) || 0,
      createdAt: Date.now(),
    };
    return this._save([entry, ...this.items.slice(0, MAX_ITEMS - 1)]);
  }

  getAll(lang) {
    if (!lang) return this.items.slice();
    return this.items.map(item => ({ ...item, caption: trophyCaption(lang, item.caption) }));
  }

  remove(id) {
    const index = this.items.findIndex(item => item.id === id);
    if (index < 0) return false;
    const next = this.items.slice();
    next.splice(index, 1);
    return this._save(next);
  }

  clear() {
    return this._save([]);
  }
}
