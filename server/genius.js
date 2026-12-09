'use strict';

const { fetchExternal, fetchExternalJson } = require('./util');

const GENIUS_BASE = 'https://genius.com';
const GENIUS_TIMEOUT = 12000;
const GENIUS_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function clean(value, max) {
  return String(value == null ? '' : value)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .trim()
    .slice(0, max);
}

function normalize(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^\da-zа-яё]+/gi, ' ')
    .trim();
}

function findMatchingDivClose(html, start) {
  let depth = 1;
  const re = /<div\b|<\/div\s*>/gi;
  re.lastIndex = start;
  let m;
  while ((m = re.exec(html))) {
    if (m[0][1] === '/') {
      depth -= 1;
      if (depth === 0) return m.index;
    } else {
      depth += 1;
    }
  }
  return -1;
}

function stripExcludedBlocks(inner) {
  let text = inner;
  const marker = 'data-exclude-from-selection="true"';
  let from = 0;
  for (let guard = 0; guard < 12; guard += 1) {
    const at = text.indexOf(marker, from);
    if (at < 0) break;
    const openStart = text.lastIndexOf('<', at);
    const openEnd = text.indexOf('>', at);
    if (openStart < 0 || openEnd < 0) break;
    const close = findMatchingDivClose(text, openEnd + 1);
    if (close < 0) break;
    text = text.slice(0, openStart) + text.slice(close + 6);
    from = openStart;
  }
  return text;
}

function decodeEntities(text) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return text
    .replace(/&#x([0-9a-f]+);/gi, (m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    })
    .replace(/&#(\d+);/g, (m, num) => {
      const code = parseInt(num, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    })
    .replace(/&([a-z]+);/gi, (m, name) => named[name.toLowerCase()] || m);
}

function htmlToLyrics(inner) {
  const text = decodeEntities(
    stripExcludedBlocks(inner)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text;
}

function extractGeniusLyrics(html) {
  const blocks = [];
  const marker = 'data-lyrics-container="true"';
  let from = 0;
  while (true) {
    const at = html.indexOf(marker, from);
    if (at < 0) break;
    const openEnd = html.indexOf('>', at);
    if (openEnd < 0) break;
    const close = findMatchingDivClose(html, openEnd + 1);
    if (close < 0) break;
    blocks.push(html.slice(openEnd + 1, close));
    from = close + 6;
  }
  return blocks
    .map(htmlToLyrics)
    .filter((block) => block.length > 4 && /[a-zа-яё0-9]/i.test(block));
}

async function fetchGeniusPage(url) {
  const response = await fetchExternal(url, {
    headers: {
      'user-agent': GENIUS_UA,
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'accept-language': 'en-US,en;q=0.8,ru;q=0.6'
    },
    timeout: GENIUS_TIMEOUT
  });
  const html = response.text;
  return html;
}

async function searchGenius(artist, title) {
  const query = encodeURIComponent(`${artist || ''} ${title || ''}`.replace(/\s+/g, ' ').trim());
  const data = await fetchExternalJson(`https://genius.com/api/search/multi?q=${query}&per_page=5`, {
    headers: {
      'user-agent': GENIUS_UA,
      accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
      'accept-language': 'en-US,en;q=0.8,ru;q=0.6'
    },
    timeout: GENIUS_TIMEOUT
  });
  const songs = [];
  const seenUrls = new Set();
  const sections = (data && data.response && data.response.sections) || [];
  for (const section of sections) {
    if (!['song', 'top_hit'].includes(section.type)) continue;
    for (const hit of section.hits || []) {
      const result = hit && hit.result;
      if (!result || !result.url || !result.title) continue;
      if (seenUrls.has(result.url)) continue;
      seenUrls.add(result.url);
      songs.push({
        title: String(result.title || ''),
        artist: String((result.primary_artist || {}).name || ''),
        url: String(result.url || '')
      });
    }
  }
  return songs;
}

function scoreGeniusSong(song, artist, title) {
  const wantedTitle = normalize(title);
  const wantedArtist = normalize(artist);
  let score = 0;
  if (song.title) {
    const songTitle = normalize(song.title);
    if (songTitle === wantedTitle) score += 6;
    else if (wantedTitle && (songTitle.includes(wantedTitle) || wantedTitle.includes(songTitle))) score += 3;
  }
  if (song.artist) {
    const songArtist = normalize(song.artist);
    if (songArtist === wantedArtist) score += 5;
    else if (wantedArtist && (songArtist.includes(wantedArtist) || wantedArtist.includes(songArtist))) score += 2;
  }
  if (/\b(remix|radio|acoustic|instagram|live|instrumental|cover)\b/i.test(String(song.title))) score -= 2;
  return score;
}

function normalizeParagraph(paragraph) {
  return String(paragraph || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\s+/g, ' ')
    .trim();
}

const LATIN_TRANSLIT = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', и: 'i', т: 't', л: 'l', м: 'm', н: 'n', в: 'v', г: 'g', д: 'd', ц: 'ts', к: 'k', ш: 'sh', щ: 'shch', з: 'z', ж: 'zh', є: 'e', і: 'i', ї: 'i', ґ: 'g' };
const CYRILLIC_PATTERN = /[\u0410-\u044F\u0401\u0451]/;

function transliterateLatinLine(line) {
  if (/[А-Яа-яЁё]/.test(line)) return line;
  let out = '';
  for (const ch of line) out += LATIN_TRANSLIT[ch] || ch;
  return out;
}

function cleanLyricsBlocks(blocks) {
  const sections = [];
  for (const block of blocks || []) {
    const text = String(block || '').replace(/\r\n?/g, '\n').trim();
    if (text.length < 40) continue;
    const lines = text
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter((line) => line && !/^\[(?:Текст песни|Lyrics|Text)/i.test(line));
    const processedLines = lines.map((line) => (CYRILLIC_PATTERN.test(line) ? line : transliterateLatinLine(line)));
    let current = [];
    const flush = () => {
      if (current.length) sections.push(current.join('\n'));
      current = [];
    };
    for (const line of processedLines) {
      if (/^\[[^\]]+\]$/.test(line)) {
        flush();
        current.push(line);
        continue;
      }
      const lastLine = current[current.length - 1];
      if (lastLine && lastLine.toLowerCase() === line.toLowerCase()) continue;
      current.push(line);
    }
    flush();
  }
  const paragraphs = [];
  for (const section of sections) {
    const normalized = normalizeParagraph(section);
    if (normalized.length < 40) continue;
    const previous = paragraphs[paragraphs.length - 1];
    if (previous && normalizeParagraph(previous).toLowerCase() === normalized.toLowerCase()) continue;
    paragraphs.push(section.trim());
  }
  return paragraphs.join('\n\n').trim();
}

async function fetchGeniusLyrics(artist, title) {
  const songs = await searchGenius(artist, title);
  let best = null;
  let bestScore = -1;
  for (const song of songs) {
    const score = scoreGeniusSong(song, artist, title);
    if (score > bestScore) {
      bestScore = score;
      best = song;
    }
  }
  if (!best || bestScore <= 0) return null;
  const html = await fetchGeniusPage(best.url);
  const blocks = extractGeniusLyrics(html);
  const text = cleanLyricsBlocks(blocks);
  if (text.length < 40) return null;
  return {
    plainLyrics: clean(text, 24000),
    source: 'genius',
    title: best.title,
    artist: best.artist,
    url: best.url
  };
}

module.exports = {
  GENIUS_BASE,
  cleanLyricsBlocks,
  fetchGeniusLyrics,
  fetchGeniusPage,
  extractGeniusLyrics,
  searchGenius
};
