import { api } from './api.js';
import { toast } from './ui.js';
import { refreshLibrary } from './state.js';

function readDuration(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      resolve(value);
    };
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => finish(Number.isFinite(audio.duration) ? audio.duration : 0);
    audio.onerror = () => finish(0);
    setTimeout(() => finish(Number.isFinite(audio.duration) ? audio.duration : 0), 8000);
    audio.src = url;
  });
}

export async function uploadFiles(fileList, options = {}) {
  const files = [...fileList].filter(
    (file) => file && (String(file.type).startsWith('audio/') || /\.(mp3|wav|flac|ogg|m4a|aac|opus|webm)$/i.test(file.name))
  );
  if (!files.length) {
    toast('Выберите аудиофайлы (mp3, flac, wav, m4a…)', 'error');
    return [];
  }
  const uploaded = [];
  for (const file of files) {
    if (file.size > 1024 * 1024 * 1024) {
      toast(`«${file.name}» больше 1 ГБ`, 'error');
      continue;
    }
    toast(`Загружаю «${file.name}»…`, 'info', 2400);
    try {
      const base = file.name.replace(/\.[^.]+$/, '');
      const parts = base.split(/\s+-\s+/);
      const artist = parts.length > 1 ? parts[0] : 'Мой загруз';
      const title = parts.length > 1 ? parts.slice(1).join(' - ') : base;
      const duration = await readDuration(file);
      const track = await api.upload(file, { title, artist, duration });
      uploaded.push(track);
      toast(`«${title}» добавлен в загрузки`, 'success');
    } catch (err) {
      toast(err.message || 'Не удалось загрузить файл', 'error');
    }
  }
  if (uploaded.length) {
    await refreshLibrary(true);
    if (options.onUploaded) options.onUploaded(uploaded);
  }
  return uploaded;
}

export function openFilePicker(onUploaded) {
  const input = document.getElementById('fileInput');
  if (!input) return;
  input.value = '';
  input.onchange = () => {
    if (input.files && input.files.length) {
      uploadFiles(input.files, { onUploaded });
    }
  };
  input.click();
}
