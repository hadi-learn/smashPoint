import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { StoreError } from './store.js';

export const DEFAULT_BRANDING_TEXT =
  'SmashPoint - Scoring Digital Badminton - Developed by: Mas Hadi - Hubungi: WA 081908198538';

export const SPONSOR_TIERS = ['Sponsor Utama', 'Sponsor', 'Donatur'];

export class SponsorManager {
  constructor({ dataDir }) {
    this.dataDir = dataDir;
    this.file = path.join(dataDir, 'sponsors.json');
    this.data = {
      sponsors: [],
      display_rotation_sec: 12,
      show_on_idle: true,
      show_on_livescore: true,
      default_branding: {
        text: DEFAULT_BRANDING_TEXT,
        logo_url: '',
      },
    };
    this._load();
  }

  _load() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    if (fs.existsSync(this.file)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          this.data = {
            sponsors: Array.isArray(parsed.sponsors) ? parsed.sponsors : [],
            display_rotation_sec: Number(parsed.display_rotation_sec) >= 0 ? Number(parsed.display_rotation_sec) : 12,
            show_on_idle: parsed.show_on_idle !== false,
            show_on_livescore: parsed.show_on_livescore !== false,
            default_branding: {
              text:
                parsed.default_branding && typeof parsed.default_branding.text === 'string' && parsed.default_branding.text.trim()
                  ? parsed.default_branding.text.trim()
                  : DEFAULT_BRANDING_TEXT,
              logo_url: String(parsed.default_branding?.logo_url || '').trim(),
            },
          };
        }
      } catch {
        // Keep defaults if file is corrupted
      }
    } else {
      this._save();
    }
  }

  _save() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  getAll() {
    return {
      sponsors: [...this.data.sponsors].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
      display_rotation_sec: this.data.display_rotation_sec,
      show_on_idle: this.data.show_on_idle,
      show_on_livescore: this.data.show_on_livescore,
      default_branding: { ...this.data.default_branding },
    };
  }

  publicConfig() {
    const activeSponsors = [...this.data.sponsors]
      .filter((s) => s.active !== false)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    return {
      sponsors: activeSponsors,
      display_rotation_sec: this.data.display_rotation_sec,
      show_on_idle: this.data.show_on_idle,
      show_on_livescore: this.data.show_on_livescore,
      default_branding: { ...this.data.default_branding },
    };
  }

  addSponsor({ name, logo_url = '', tier = 'Sponsor', tagline = '', active = true }) {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new StoreError('Nama sponsor / perusahaan wajib diisi', 'invalid_sponsor', 400);
    const cleanTier = SPONSOR_TIERS.includes(tier) ? tier : 'Sponsor';
    const item = {
      id: `sp_${crypto.randomBytes(4).toString('hex')}`,
      name: cleanName,
      logo_url: String(logo_url || '').trim(),
      tier: cleanTier,
      tagline: String(tagline || '').trim(),
      active: active !== false,
      order: this.data.sponsors.length + 1,
      created_at: new Date().toISOString(),
    };
    this.data.sponsors.push(item);
    this._save();
    return item;
  }

  updateSponsor(id, patch = {}) {
    const idx = this.data.sponsors.findIndex((s) => s.id === id);
    if (idx === -1) throw new StoreError('Sponsor tidak ditemukan', 'not_found', 404);
    const cur = this.data.sponsors[idx];
    if (patch.name !== undefined) {
      const clean = String(patch.name || '').trim();
      if (!clean) throw new StoreError('Nama sponsor tidak boleh kosong', 'invalid_sponsor', 400);
      cur.name = clean;
    }
    if (patch.logo_url !== undefined) cur.logo_url = String(patch.logo_url || '').trim();
    if (patch.tier !== undefined && SPONSOR_TIERS.includes(patch.tier)) cur.tier = patch.tier;
    if (patch.tagline !== undefined) cur.tagline = String(patch.tagline || '').trim();
    if (patch.active !== undefined) cur.active = Boolean(patch.active);
    if (patch.order !== undefined && Number.isFinite(Number(patch.order))) cur.order = Number(patch.order);
    cur.updated_at = new Date().toISOString();
    this._save();
    return cur;
  }

  deleteSponsor(id) {
    const idx = this.data.sponsors.findIndex((s) => s.id === id);
    if (idx === -1) throw new StoreError('Sponsor tidak ditemukan', 'not_found', 404);
    this.data.sponsors.splice(idx, 1);
    this.data.sponsors.forEach((s, i) => {
      s.order = i + 1;
    });
    this._save();
    return true;
  }

  updateDisplaySettings({ display_rotation_sec, show_on_idle, show_on_livescore }) {
    if (display_rotation_sec !== undefined) {
      const sec = parseInt(display_rotation_sec, 10);
      if (!Number.isInteger(sec) || sec < 0 || sec > 300) {
        throw new StoreError('Durasi rotasi harus antara 0 - 300 detik', 'invalid_settings', 400);
      }
      this.data.display_rotation_sec = sec;
    }
    if (show_on_idle !== undefined) {
      this.data.show_on_idle = Boolean(show_on_idle);
    }
    if (show_on_livescore !== undefined) {
      this.data.show_on_livescore = Boolean(show_on_livescore);
    }
    this._save();
    return this.getAll();
  }

  /** Super Admin only: update default app branding text/logo shown when no active sponsors exist. */
  updateDefaultBranding(actor, { text, logo_url }) {
    if (!actor || actor.role !== 'super_admin') {
      throw new StoreError('Hanya Super Admin yang berhak mengubah tulisan default aplikasi', 'forbidden', 403);
    }
    if (text !== undefined) {
      const cleanText = String(text || '').trim();
      if (!cleanText) throw new StoreError('Teks informasi default tidak boleh kosong', 'invalid_branding', 400);
      this.data.default_branding.text = cleanText;
    }
    if (logo_url !== undefined) {
      this.data.default_branding.logo_url = String(logo_url || '').trim();
    }
    this._save();
    return { ...this.data.default_branding };
  }
}
