import fs from 'node:fs';
import path from 'node:path';
import { defaultDisplayConfig, mergeDisplayConfig } from '../display-config.js';

export class DisplayConfigManager {
  constructor({ dataDir }) {
    this.dataDir = dataDir;
    this.file = path.join(dataDir, 'display-config.json');
    this.config = defaultDisplayConfig();
    this._load();
  }

  _load() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    if (fs.existsSync(this.file)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        this.config = mergeDisplayConfig(parsed);
      } catch {
        this.config = defaultDisplayConfig();
      }
    } else {
      this._save();
    }
  }

  _save() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.config, null, 2));
    fs.renameSync(tmp, this.file);
  }

  get() {
    return this.config;
  }

  update(patch) {
    this.config = mergeDisplayConfig(patch);
    this._save();
    return this.config;
  }

  reset() {
    this.config = defaultDisplayConfig();
    this._save();
    return this.config;
  }
}
