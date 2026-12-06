/**
 * Shared Display Field Configuration & Template Formatter.
 * Controls which match fields are visible and how they are formatted
 * independently for each display target (TV Court, YouTube OBS, LiveScore, Idle Queue).
 */

export const DISPLAY_TARGETS = [
  { id: 'display_court', label: '📺 Layar Lapangan (TV Arena)' },
  { id: 'display_obs', label: '🎥 Overlay YouTube / OBS' },
  { id: 'livescore', label: '🏟️ LiveScore Multi-Court (/livescore)' },
  { id: 'display_idle', label: '⏳ Layar Antrean Lapangan (Idle)' },
];

export const DISPLAY_FIELD_DEFS = [
  { key: 'tournament_name', label: 'Nama Turnamen', defaultTemplate: '{value}', sample: 'Sirnas PBSI 2026' },
  { key: 'match_number', label: 'Nomor Partai', defaultTemplate: '{value}', sample: 'M-101' },
  { key: 'category_name', label: 'Kategori / Babak', defaultTemplate: '{value}', sample: 'Ganda Putra - QF' },
  { key: 'discipline', label: 'Disiplin (MS/MD/dll)', defaultTemplate: '{value}', sample: 'MD' },
  { key: 'club', label: 'Nama Tim / Klub', defaultTemplate: '{value}', sample: 'PB Djarum' },
  { key: 'details', label: 'Detail / Seed / Urutan', defaultTemplate: 'Seed {value}', sample: '5' },
  { key: 'schedule_time', label: 'Jam Pertandingan', defaultTemplate: '{value}', sample: '14:30 WIB' },
  { key: 'duration', label: 'Durasi Pertandingan', defaultTemplate: '{value}', sample: '24:15' },
  { key: 'cards', label: 'Kartu Peringatan (BWF)', defaultTemplate: '{value}', sample: '🟨' },
];

export function defaultDisplayConfig() {
  const targets = {};
  for (const t of DISPLAY_TARGETS) {
    const fields = {};
    for (const f of DISPLAY_FIELD_DEFS) {
      let visible = true;
      if (t.id === 'display_idle') {
        visible = ['discipline', 'club', 'details', 'schedule_time'].includes(f.key);
      } else if (t.id === 'display_obs') {
        visible = !['schedule_time', 'duration'].includes(f.key);
      }
      fields[f.key] = {
        visible,
        template: f.defaultTemplate,
      };
    }
    targets[t.id] = fields;
  }
  return targets;
}

export function mergeDisplayConfig(saved) {
  const base = defaultDisplayConfig();
  if (!saved || typeof saved !== 'object') return base;
  for (const t of DISPLAY_TARGETS) {
    const srcTarget = saved[t.id];
    if (!srcTarget || typeof srcTarget !== 'object') continue;
    for (const f of DISPLAY_FIELD_DEFS) {
      const srcField = srcTarget[f.key];
      if (!srcField || typeof srcField !== 'object') continue;
      base[t.id][f.key] = {
        visible: srcField.visible !== undefined ? Boolean(srcField.visible) : base[t.id][f.key].visible,
        template: typeof srcField.template === 'string' && srcField.template.trim() !== ''
          ? srcField.template
          : base[t.id][f.key].template,
      };
    }
  }
  return base;
}

export function isFieldVisible(displayConfig, targetId, fieldKey) {
  const cfg = displayConfig?.[targetId]?.[fieldKey];
  if (!cfg) return true;
  return cfg.visible !== false;
}

export function formatDisplayField(value, displayConfig, targetId, fieldKey) {
  if (value === undefined || value === null || value === '') return '';
  const strVal = String(value).trim();
  if (!strVal) return '';
  const tpl = displayConfig?.[targetId]?.[fieldKey]?.template || '{value}';
  return tpl.includes('{value}') ? tpl.replace(/\{value\}/g, strVal) : `${tpl} ${strVal}`.trim();
}
