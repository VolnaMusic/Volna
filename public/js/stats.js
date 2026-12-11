const KEY = 'nothing.listenStats';
const MAX_DAYS = 240;
const MAX_TRACKS_PER_DAY = 400;

function dayKey(date = new Date()) {
  const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 10);
}

function emptyDay() {
  return { seconds: 0, plays: 0, tracks: {} };
}

function emptyStore() {
  return { version: 1, days: {} };
}

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!raw || typeof raw !== 'object' || typeof raw.days !== 'object' || !raw.days) return emptyStore();
    return { version: 1, days: raw.days };
  } catch {
    return emptyStore();
  }
}

function save(store) {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    // Storage full or unavailable — статистика не критична.
  }
}

function trim(store) {
  const days = Object.keys(store.days).sort();
  if (days.length <= MAX_DAYS) return;
  for (const day of days.slice(0, days.length - MAX_DAYS)) delete store.days[day];
}

function trackKey(track) {
  return String((track && (track.id || track.title)) || '').slice(0, 120);
}

function trackSeed(track) {
  return {
    id: trackKey(track),
    title: String((track && track.title) || 'Без названия').slice(0, 160),
    artist: String((track && track.artist) || '').slice(0, 160),
    cover: String((track && track.cover) || '').slice(0, 600),
    source: String((track && track.source) || '').slice(0, 24),
    plays: 0,
    seconds: 0
  };
}

function day(store, key = dayKey()) {
  if (!store.days[key]) store.days[key] = emptyDay();
  return store.days[key];
}

function addToTrack(bucket, track, seconds, countPlay) {
  if (!track) return;
  const key = trackKey(track);
  if (!key) return;
  if (!bucket.tracks[key]) {
    if (Object.keys(bucket.tracks).length >= MAX_TRACKS_PER_DAY) return;
    bucket.tracks[key] = trackSeed(track);
  }
  const entry = bucket.tracks[key];
  if (countPlay) entry.plays += 1;
  entry.seconds += Math.max(0, Math.round(seconds));
  if (track.title) entry.title = String(track.title).slice(0, 160);
  if (track.artist) entry.artist = String(track.artist).slice(0, 160);
  if (track.cover) entry.cover = String(track.cover).slice(0, 600);
}

export const listenStats = {
  recordPlay(track) {
    if (!track) return;
    const store = load();
    const bucket = day(store);
    bucket.plays += 1;
    addToTrack(bucket, track, 0, true);
    trim(store);
    save(store);
  },

  addSeconds(track, seconds) {
    const delta = Number(seconds);
    if (!Number.isFinite(delta) || delta <= 0 || delta > 30) return;
    const store = load();
    const bucket = day(store);
    bucket.seconds += delta;
    addToTrack(bucket, track, delta, false);
    save(store);
  },

  hasData() {
    const store = load();
    return Object.values(store.days).some((entry) => entry && (entry.plays > 0 || entry.seconds > 0));
  },

  reset() {
    try {
      localStorage.removeItem(KEY);
    } catch {
      // ignore
    }
  },

  summary(days = 7) {
    const store = load();
    const span = Math.max(1, Math.min(MAX_DAYS, Number(days) || 7));
    const today = new Date();
    const series = [];
    const artists = new Map();
    const tracks = new Map();
    let seconds = 0;
    let plays = 0;

    for (let offset = span - 1; offset >= 0; offset -= 1) {
      const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
      const key = dayKey(date);
      const bucket = store.days[key] || emptyDay();
      series.push({
        day: key,
        label: date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }),
        weekday: date.toLocaleDateString('ru-RU', { weekday: 'short' }),
        seconds: Math.round(bucket.seconds || 0),
        plays: bucket.plays || 0
      });
      seconds += bucket.seconds || 0;
      plays += bucket.plays || 0;
      for (const entry of Object.values(bucket.tracks || {})) {
        if (!entry || !entry.id) continue;
        const artistName = String(entry.artist || 'Неизвестный исполнитель');
        const artist = artists.get(artistName) || { name: artistName, seconds: 0, plays: 0 };
        artist.seconds += entry.seconds || 0;
        artist.plays += entry.plays || 0;
        artists.set(artistName, artist);

        const track = tracks.get(entry.id) || { ...entry, seconds: 0, plays: 0 };
        track.seconds += entry.seconds || 0;
        track.plays += entry.plays || 0;
        if (entry.cover) track.cover = entry.cover;
        tracks.set(entry.id, track);
      }
    }

    const allTime = Object.values(store.days).reduce(
      (acc, bucket) => {
        acc.seconds += bucket.seconds || 0;
        acc.plays += bucket.plays || 0;
        return acc;
      },
      { seconds: 0, plays: 0 }
    );

    return {
      span,
      series,
      seconds: Math.round(seconds),
      plays,
      artistCount: artists.size,
      trackCount: tracks.size,
      topArtists: Array.from(artists.values()).sort((a, b) => b.seconds - a.seconds || b.plays - a.plays).slice(0, 8),
      topTracks: Array.from(tracks.values()).sort((a, b) => b.seconds - a.seconds || b.plays - a.plays).slice(0, 10),
      allTimeSeconds: Math.round(allTime.seconds),
      allTimePlays: allTime.plays,
      streak: this.streak(store)
    };
  },

  streak(store = load()) {
    let streak = 0;
    const cursor = new Date();
    // Разрешаем серии, начатые вчера: сегодня ещё можно слушать.
    for (let i = 0; i < MAX_DAYS; i += 1) {
      const key = dayKey(cursor);
      const bucket = store.days[key];
      const active = bucket && (bucket.seconds > 30 || bucket.plays > 0);
      if (active) {
        streak += 1;
      } else if (i > 0) {
        break;
      }
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  }
};

export { dayKey };
