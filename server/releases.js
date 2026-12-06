'use strict';

const fs = require('fs');
const path = require('path');

const UPDATES_DIR = path.join(__dirname, '..', 'updates');

function readNotes() {
  let files = [];
  try {
    files = fs.readdirSync(UPDATES_DIR).filter((name) => /\.json$/i.test(name)).sort().reverse();
  } catch {
    return [];
  }
  const notes = [];
  for (const name of files) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(UPDATES_DIR, name), 'utf8'));
      notes.push({
        id: data.id || name.replace(/\.json$/i, ''),
        version: String(data.version || name.replace(/\.json$/i, '')),
        title: String(data.title || 'Обновление'),
        text: String(data.text || ''),
        items: Array.isArray(data.items) ? data.items.map(String) : [],
        date: data.date || ''
      });
    } catch {
      // битый файл заметок пропускаем
    }
  }
  return notes;
}

module.exports = { readNotes };
