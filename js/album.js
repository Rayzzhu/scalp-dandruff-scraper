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
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  _save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.items));
    } catch {
      // Trim oldest if storage quota exceeded
      while (this.items.length > 1) {
        this.items.pop();
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(this.items));
          break;
        } catch {}
      }
    }
  }

  add({ dataUrl, caption, count }) {
    this.items.unshift({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      dataUrl,
      caption,
      count: count || 0,
      createdAt: Date.now(),
    });
    if (this.items.length > MAX_ITEMS) {
      this.items.length = MAX_ITEMS;
    }
    this._save();
  }

  getAll() {
    return this.items;
  }

  clear() {
    this.items = [];
    this._save();
  }
}
