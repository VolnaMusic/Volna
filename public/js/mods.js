import { applySettings, state, emit } from './state.js';
import { toast } from './ui.js';

const STORAGE_KEY = 'nothing.mods';
const STYLE_ID = 'nothing-mod-styles';

function loadList() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveList(list) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

function ensureStyleHost() {
  let el = document.getElementById(STYLE_ID);
  if (!el) {
    el = document.createElement('style');
    el.id = STYLE_ID;
    document.head.appendChild(el);
  }
  return el;
}

function cssId(id) {
  return String(id).replace(/[^a-z0-9-]+/gi, '-').toLowerCase();
}

function normalizeMod(input) {
  const mod = input && typeof input === 'object' ? input : null;
  if (!mod) throw new Error('Файл мода повреждён');
  const format = String(mod.format || '').toLowerCase();
  // `volna-mod` — формат модов прежней сборки, оставлен для совместимости.
  if (format !== 'volna-mod' && format !== 'nothing-mod') throw new Error('Это не файл мода Nothing (.vmod)');
  const id = String(mod.id || '').trim().replace(/[^a-z0-9._-]+/gi, '-').toLowerCase();
  if (!id) throw new Error('В моде нет id');
  const name = String(mod.name || id).trim().slice(0, 80);
  const version = String(mod.version || '1.0.0').trim().slice(0, 32);
  const author = String(mod.author || 'Nothing').trim().slice(0, 80);
  const description = String(mod.description || '').trim().slice(0, 500);
  const css = typeof mod.css === 'string' ? mod.css.slice(0, 200000) : '';
  const theme = mod.theme && typeof mod.theme === 'object' ? mod.theme : null;
  const cursor = typeof mod.cursor === 'string' ? mod.cursor.slice(0, 20000) : '';
  const settings = mod.settings && typeof mod.settings === 'object' ? mod.settings : null;
  const features = mod.features && typeof mod.features === 'object' ? mod.features : {};
  return { format: 'nothing-mod', id, name, version, author, description, css, theme, cursor, settings, features, enabled: mod.enabled !== false };
}

export const mods = {
  list: loadList(),
  save() { saveList(this.list); },
  get(id) { return this.list.find((m) => m.id === id) || null; },
  active() { return this.list.filter((m) => m && m.enabled); },
  hasFeature(name) { return this.active().some((m) => m.features && m.features[name]); },

  install(raw) {
    const mod = normalizeMod(raw);
    const existing = this.get(mod.id);
    if (existing) {
      const enabled = existing.enabled;
      Object.assign(existing, mod, { enabled });
      this.save();
      this.applyAll();
      emit('mods', this.list);
      return { mod: existing, updated: true };
    }
    this.list.push(mod);
    this.save();
    this.applyAll();
    emit('mods', this.list);
    return { mod, updated: false };
  },

  remove(id) {
    this.list = this.list.filter((m) => m.id !== id);
    this.save();
    this.applyAll();
    emit('mods', this.list);
  },

  toggle(id, enabled) {
    const mod = this.get(id);
    if (!mod) return;
    mod.enabled = typeof enabled === 'boolean' ? enabled : !mod.enabled;
    this.save();
    this.applyAll();
    emit('mods', this.list);
  },

  applyAll() {
    const active = this.active();
    const chunks = [];
    for (const mod of active) {
      if (mod.css) chunks.push(`/* mod:${mod.id} */\n${mod.css}`);
      if (mod.cursor) {
        const safeCursor = String(mod.cursor).replace(/[\n\r;{}]/g, ' ').trim();
        chunks.push(`/* mod:${mod.id}:cursor */\n:root { --nothing-mod-cursor: ${safeCursor}; }\nbody, body * { cursor: var(--nothing-mod-cursor), auto !important; }\na, button, [role="button"], input, select, textarea, label, summary, .card, .track { cursor: var(--nothing-mod-cursor), pointer !important; }`);
      }
      if (mod.theme && mod.theme.vars && typeof mod.theme.vars === 'object') {
        const vars = Object.entries(mod.theme.vars)
          .filter(([k, v]) => /^--[a-z0-9-]+$/i.test(k) && typeof v === 'string')
          .map(([k, v]) => `${k}: ${String(v).replace(/[;{}]/g, '')};`)
          .join(' ');
        if (vars) chunks.push(`/* mod:${mod.id}:theme */\nbody.mod-theme-${cssId(mod.id)} { ${vars} }`);
      }
    }
    ensureStyleHost().textContent = chunks.join('\n\n');

    Array.from(document.body.classList).forEach((cls) => {
      if (cls.startsWith('mod-theme-')) document.body.classList.remove(cls);
    });
    for (const mod of active) {
      if (mod.theme) document.body.classList.add(`mod-theme-${cssId(mod.id)}`);
    }
    emit('mods-applied', active.map((m) => m.id));
  }
};

export async function installModFile(file) {
  const text = await file.text();
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Не удалось прочитать .vmod (ожидается JSON)');
  }
  const result = mods.install(raw);
  toast(result.updated ? `Мод обновлён: ${result.mod.name}` : `Мод установлен: ${result.mod.name}`, 'success');
  return result.mod;
}

export async function fetchModCatalog() {
  const { api } = await import('./api.js');
  const data = await api.request('/mods/catalog');
  return data && Array.isArray(data.mods) ? data.mods : [];
}

export async function installCatalogMod(item) {
  if (!item || !item.id) throw new Error('Мод не найден в каталоге');
  const url = item.localUrl || item.remoteUrl;
  if (!url) throw new Error('Файл мода недоступен');
  // Моды обновляются чаще, чем истекает кэш статики, — всегда тянем свежий файл.
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Не удалось скачать мод (${response.status})`);
  let raw;
  try {
    raw = await response.json();
  } catch {
    throw new Error('Каталог вернул повреждённый файл мода');
  }
  const result = mods.install(raw);
  return result;
}

export function exportModFile(mod) {
  const blob = new Blob([JSON.stringify(mod, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${mod.id || 'mod'}.vmod`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function initMods() {
  mods.applyAll();
  const modApi = {
    hasFeature: (name) => mods.hasFeature(name),
    trackMenuItems(track) {
      if (!mods.hasFeature('download-track')) return [];
      return [{
        key: 'download-track',
        label: 'Скачать трек',
        icon: 'download',
        action: () => downloadTrack(track)
      }];
    }
  };
  window.__nothingMods = modApi;
  // Старое имя оставлено, чтобы не ломать моды, написанные для Volna.
  window.__volnaMods = modApi;
}

async function downloadTrack(track) {
  const { api } = await import('./api.js');
  const src = api.streamUrl(track);
  if (!src) { toast('Нет ссылки для скачивания этого трека', 'error'); return; }
  try {
    toast('Скачивание началось…', 'info');
    const res = await fetch(src);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const ext = guessExt(blob.type, src);
    const name = sanitizeName(`${track.artist || 'Artist'} - ${track.title || 'track'}`) + ext;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } catch (e) {
    window.open(src, '_blank');
  }
}

function guessExt(type, src) {
  const t = String(type || '').toLowerCase();
  if (t.includes('mpeg') || t.includes('mp3')) return '.mp3';
  if (t.includes('flac')) return '.flac';
  if (t.includes('ogg')) return '.ogg';
  if (t.includes('wav')) return '.wav';
  if (t.includes('mp4') || t.includes('m4a') || t.includes('aac')) return '.m4a';
  const m = String(src || '').split('?')[0].match(/\.([a-z0-9]{2,5})$/i);
  if (m) return '.' + m[1].toLowerCase();
  return '.audio';
}

function sanitizeName(name) {
  return String(name).replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 120) || 'track';
}
