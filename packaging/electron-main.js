// Issa car game - PC (Windows) wrapper, Electron.
// Dev: `npm run pc`. Release: `npm run pc:dist` -> one portable .exe
// (electron-builder config in package.json; game files ship in resources/game).
const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('path'), fs = require('fs');

const gameDir = app.isPackaged
  ? path.join(process.resourcesPath, 'game')
  : path.join(__dirname, '..');

function createWindow() {
  const icon = path.join(gameDir, 'icons', 'icon-512.png');
  const win = new BrowserWindow({
    width: 1280, height: 720, backgroundColor: '#0b1020',
    title: 'لعبة عيسى للسيارات',
    icon: fs.existsSync(icon) ? icon : undefined,
    autoHideMenuBar: true, show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  Menu.setApplicationMenu(null);
  win.maximize(); win.show();
  win.loadFile(path.join(gameDir, 'index.html'));
  win.webContents.on('before-input-event', (e, input) => {
    if (input.key === 'F11') win.setFullScreen(!win.isFullScreen());
  });
  // external links open in the real browser, never replace the game
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    const w = BrowserWindow.getAllWindows()[0];
    if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
  });
  app.whenReady().then(createWindow);
  app.on('window-all-closed', () => app.quit());
}
