import { api } from './api.js';
import { toast } from './ui.js';
import { player } from './player.js';

export async function startTrackRadio(track) {
  if (!track || !track.title) return;
  toast('Собираем радио по треку…', 'info', 1400);
  try {
    const data = await api.radio(track);
    const tracks = data && data.tracks;
    if (!tracks || !tracks.length) {
      toast('Похожие треки не найдены', 'info');
      return;
    }
    const started = player.setQueue(tracks, 0, {
      title: `Радио: ${track.title}`,
      type: 'radio',
      seed: track.id
    });
    if (started) toast(`Радио по треку: ${tracks.length} ${tracks.length === 1 ? 'трек' : 'треков'}`, 'success');
  } catch (err) {
    toast(err.message || 'Не удалось собрать радио', 'error');
  }
}
