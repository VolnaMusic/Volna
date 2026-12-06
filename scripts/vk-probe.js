// Temporary probe: check whether VK web performs anonymous audio.search calls.
const { app, BrowserWindow, session } = require('electron');

app.whenReady().then(() => {
  const ses = session.defaultSession;
  ses.webRequest.onCompleted({ urls: ['*://*/*'] }, (details) => {
    if (/audio|search/i.test(details.url) && /api\.vk\.com|web\.api\.vk\.com|al_audio/i.test(details.url)) {
      console.log('REQ', details.statusCode, details.url.slice(0, 260));
    }
  });
  const win = new BrowserWindow({ show: false, width: 1200, height: 800 });
  win.webContents.on('did-finish-load', async () => {
    setTimeout(async () => {
      try {
        const text = await win.webContents.executeJavaScript('document.body.innerText.slice(0, 1200)');
        console.log('TEXT:', text.replace(/\s+/g, ' '));
      } catch (err) {
        console.log('TEXT ERR', err.message);
      }
      app.quit();
    }, 6000);
  });
  win.loadURL('https://vk.com/audio?q=phonk');
});
