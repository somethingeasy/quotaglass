import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { migrateSettings, type LegacySettings } from '../shared/catalog';
import type { Settings } from '../shared/types';
import type { AlertTrackMap } from '../shared/alerts';
import type { HistoryPoint, HistoryStore } from './providers/types';

const dir = () => app.getPath('userData');

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir(), file), 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJson(file: string, data: unknown, mode = 0o600) {
  const full = path.join(dir(), file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const tmp = `${full}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), { mode });
  fs.renameSync(tmp, full);
}

export function loadSettings(): Settings {
  return migrateSettings(readJson<LegacySettings>('settings.json', {}));
}

export function saveSettings(s: Settings) {
  writeJson('settings.json', s, 0o644);
}

export type SecureBackend = 'keychain' | 'basic_text' | 'none';

export function secureBackend(): SecureBackend {
  if (safeStorage.isEncryptionAvailable()) {
    if (process.platform === 'linux') {
      const b = (safeStorage as unknown as { getSelectedStorageBackend?: () => string }).getSelectedStorageBackend?.();
      if (b === 'basic_text' || b === 'unknown') return 'basic_text';
    }
    return 'keychain';
  }
  return process.platform === 'linux' ? 'basic_text' : 'none';
}

/**
 * Linux without a keyring (no libsecret / kwallet): safeStorage is unavailable, so fall back to
 * AES-256-GCM with a key derived from machine-id + user name. This is obfuscation only and the UI says so.
 */
function fallbackKey(): Buffer {
  let id = '';
  for (const f of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
    try {
      id = fs.readFileSync(f, 'utf8').trim();
      break;
    } catch {
      /* try next */
    }
  }
  return crypto.scryptSync(`${id}|${os.userInfo().username}`, 'quotaglass-v1', 32);
}

function encrypt(value: string): string {
  if (safeStorage.isEncryptionAvailable()) return 'k:' + safeStorage.encryptString(value).toString('base64');
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', fallbackKey(), iv);
  const body = Buffer.concat([c.update(value, 'utf8'), c.final()]);
  return 'f:' + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}

function decrypt(stored: string): string {
  if (stored.startsWith('k:')) return safeStorage.decryptString(Buffer.from(stored.slice(2), 'base64'));
  const raw = Buffer.from(stored.slice(2), 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', fallbackKey(), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
}

/** Secrets of providers that no longer exist (Google One OAuth) are dropped on startup. */
const LEGACY_SECRET_PREFIXES = ['google.'];

/** Secrets live only in the main process and are never sent to the renderer. */
export class SecretStore {
  private data: Record<string, string>;
  constructor() {
    this.data = readJson<Record<string, string>>('secrets.bin.json', {});
    const removed = Object.keys(this.data).filter((k) => LEGACY_SECRET_PREFIXES.some((p) => k.startsWith(p)));
    if (removed.length) {
      for (const k of removed) delete this.data[k];
      writeJson('secrets.bin.json', this.data);
    }
  }
  get(name: string): string | null {
    const enc = this.data[name];
    if (!enc) return null;
    try {
      return decrypt(enc);
    } catch {
      return null;
    }
  }
  has(name: string): boolean {
    return !!this.data[name];
  }
  set(name: string, value: string | null) {
    if (value === null || value === '') delete this.data[name];
    else {
      if (secureBackend() === 'none') throw new Error('OS encryption unavailable');
      this.data[name] = encrypt(value);
    }
    writeJson('secrets.bin.json', this.data);
  }
}

const DAY = 86_400_000;
const KEEP = 90 * DAY;

export class History implements HistoryStore {
  private data: Record<string, HistoryPoint[]>;
  private timer: NodeJS.Timeout | null = null;
  constructor() {
    this.data = readJson('history.json', {});
  }
  record(key: string, value: number) {
    const arr = (this.data[key] ??= []);
    const now = Date.now();
    const last = arr[arr.length - 1];
    if (last && last.v === value && now - last.t < 30 * 60_000) last.t = now;
    else arr.push({ t: now, v: value });
    this.data[key] = arr.filter((p) => now - p.t < KEEP);
    this.flush();
  }
  get(key: string) {
    return this.data[key] ?? [];
  }
  seed(key: string, points: HistoryPoint[]) {
    this.data[key] = points;
  }
  private flush() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const persistable = Object.fromEntries(Object.entries(this.data).filter(([k]) => !k.startsWith('mock.')));
      writeJson('history.json', persistable, 0o600);
    }, 1000);
  }
}

/** Per-rule alert bookkeeping, persisted so a restart does not repeat a notification that was already sent. */
export class AlertTrackStore {
  load(): AlertTrackMap {
    return readJson<AlertTrackMap>('alerts.json', {});
  }
  save(t: AlertTrackMap) {
    writeJson('alerts.json', t, 0o600);
  }
}
