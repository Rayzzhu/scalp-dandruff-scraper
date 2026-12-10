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
      return arr.filter(
        (it) =>
          it &&
          typeof it.dataUrl === 'string' &&
          it.dataUrl.startsWith('data:image/') &&
          typeof it.caption === 'string'
      );
    } catch {
      return [];
    }
  }

  _save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.items));
      return true;
    } catch {
      while (this.items.length > 1) {
        this.items.pop();
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(this.items));
          return true;
        } catch {}
      }
      return false;
    }
  }

  add({ dataUrl, caption, count }) {
    const entry = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      dataUrl,
      caption: String(caption || ''),
      count: Number(count) || 0,
      createdAt: Date.now(),
    };
    const prev = this.items.slice();
    this.items.unshift(entry);
    if (this.items.length > MAX_ITEMS) {
      this.items.length = MAX_ITEMS;
    }
    const ok = this._save();
    if (!ok) {
      this.items = prev;
    }
    return ok;
  }

  getAll() {
    return this.items;
  }

  clear() {
    this.items = [];
    this._save();
  }
}
