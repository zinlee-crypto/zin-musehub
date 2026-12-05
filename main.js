// main.js - Electron main process untuk Zin MuseHub (tahap 1).
// Tiap akun Muse = satu WebContentsView dengan session partition
// persisten "persist:hub-<id akun>". Cookie dan login tersimpan di disk
// per partisi, jadi tiap akun terpisah dan tetap login walau aplikasi
// ditutup. DeepSleep ringan: hanya view akun aktif yang menempel di
// jendela. View akun lain DIHANCURKAN saat pindah akun (hemat RAM),
// tapi partition-nya tetap hidup di disk, jadi saat akun dibuka lagi
// view dibuat ulang dari partition yang sama dan login TIDAK hilang.

const { app, BrowserWindow, WebContentsView, ipcMain, session } = require('electron');
const path = require('path');
const fs = require('fs');

const MUSE_URL = 'https://muse.ai';

let win = null;
let accounts = [];
let activeAccountId = null;
let activeView = null;
let lastBounds = { x: 0, y: 0, width: 0, height: 0 };

function accountsFile() {
  return path.join(app.getPath('userData'), 'accounts.json');
}

function defaultAccounts() {
  return [
    { id: 'nuwa', name: 'Nuwa', role: 'Istri Utama' },
    { id: 'aitara', name: 'Aitara', role: 'Selir 1' },
    { id: 'leonor', name: 'Leonor', role: 'Selir 2' },
    { id: 'pelayan', name: 'Muse Kek Kontol', role: 'Kepala Pelayan' },
  ];
}

function loadAccounts() {
  try {
    const raw = fs.readFileSync(accountsFile(), 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch (e) {
    // File belum ada atau rusak: pakai preload awal.
  }
  const fresh = defaultAccounts();
  saveAccounts(fresh);
  return fresh;
}

function saveAccounts(list) {
  try {
    fs.writeFileSync(accountsFile(), JSON.stringify(list, null, 2), 'utf8');
  } catch (e) {
    console.error('Gagal menyimpan accounts.json:', e.message);
  }
}

function findAccount(id) {
  return accounts.find((a) => a.id === id) || null;
}

function partitionFor(id) {
  return 'persist:hub-' + id;
}

function destroyActiveView() {
  if (activeView) {
    try {
      win.contentView.removeChildView(activeView);
    } catch (e) { /* sudah lepas */ }
    try {
      activeView.webContents.destroy();
    } catch (e) { /* sudah hancur */ }
    activeView = null;
  }
}

function applyBounds() {
  if (activeView && lastBounds.width > 0 && lastBounds.height > 0) {
    activeView.setBounds({
      x: Math.round(lastBounds.x),
      y: Math.round(lastBounds.y),
      width: Math.round(lastBounds.width),
      height: Math.round(lastBounds.height),
    });
  }
}

function createAccountView(account) {
  const ses = session.fromPartition(partitionFor(account.id));
  const view = new WebContentsView({
    webPreferences: {
      session: ses,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  view.webContents.setWindowOpenHandler(({ url }) => {
    if (url && url.startsWith('http')) {
      view.webContents.loadURL(url).catch((e) => {
        console.error('Gagal membuka link di view:', e.message);
      });
    }
    return { action: 'deny' };
  });
  return view;
}

async function openAccountTab(id) {
  const account = findAccount(id);
  if (!account) return { ok: false, pesan: 'Akun tidak ditemukan.' };

  if (activeAccountId === id && activeView) {
    return { ok: true, pesan: 'Tab akun ini sudah aktif.' };
  }

  destroyActiveView();

  activeAccountId = id;
  activeView = createAccountView(account);
  win.contentView.addChildView(activeView);
  applyBounds();

  try {
    await activeView.webContents.loadURL(MUSE_URL);
  } catch (e) {
    console.error('Gagal memuat muse.ai untuk akun', account.name, ':', e.message);
    return { ok: false, pesan: 'Gagal memuat muse.ai: ' + e.message };
  }
  return { ok: true, pesan: 'Tab ' + account.name + ' dibuka.' };
}

function buildFillScript(text, mode) {
  const payload = JSON.stringify({ text, mode });
  return `
(async () => {
  const { text, mode } = ${payload};
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function isVisible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const s = window.getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden';
  }

  function findInput() {
    const textareas = Array.from(document.querySelectorAll('textarea')).filter(isVisible);
    if (textareas.length) return { el: textareas[textareas.length - 1], kind: 'textarea' };
    const lexical = document.querySelector('div[data-lexical-editor="true"]');
    if (lexical && isVisible(lexical)) return { el: lexical, kind: 'editable' };
    const editables = Array.from(document.querySelectorAll('[contenteditable="true"]')).filter(isVisible);
    if (editables.length) return { el: editables[editables.length - 1], kind: 'editable' };
    const boxes = Array.from(document.querySelectorAll('[role="textbox"]')).filter(isVisible);
    if (boxes.length) return { el: boxes[boxes.length - 1], kind: 'editable' };
    return null;
  }

  const found = findInput();
  if (!found) {
    return { ok: false, tahap: 'input', pesan: 'Kotak chat tidak ketemu, mungkin belum login atau halaman belum selesai dimuat.' };
  }

  const el = found.el;
  el.focus();
  await sleep(100);

  if (found.kind === 'textarea') {
    const proto = el.constructor === HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value');
    if (setter && setter.set) setter.set.call(el, text);
    else el.value = text;
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  } else {
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand('selectAll', false, null);
    document.execCommand('insertText', false, text);
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
  }

  if (mode !== 'send') {
    return { ok: true, tahap: 'isi', pesan: 'Prompt terisi, belum dikirim (mode Isi Saja).' };
  }

  await sleep(300);

  function findSendButton() {
    const bySubmit = document.querySelector('button[type="submit"]:not([disabled])');
    if (bySubmit && isVisible(bySubmit)) return bySubmit;
    const labelled = Array.from(document.querySelectorAll(
      'button[aria-label*="Send" i], button[aria-label*="Kirim" i]'
    )).filter((b) => !b.disabled && isVisible(b));
    if (labelled.length) return labelled[labelled.length - 1];
    const form = el.closest('form') || el.parentElement;
    if (form) {
      const near = Array.from(form.querySelectorAll('button')).filter((b) => !b.disabled && isVisible(b));
      if (near.length) return near[near.length - 1];
    }
    return null;
  }

  const btn = findSendButton();
  if (!btn) {
    return { ok: true, tahap: 'kirim', pesan: 'Prompt terisi tapi tombol kirim tidak ketemu, tekan Enter manual di tab akun itu.' };
  }
  btn.click();
  return { ok: true, tahap: 'kirim', pesan: 'Terkirim.' };
})()
`;
}

async function fillPromptInView(view, text, mode) {
  try {
    const result = await view.webContents.executeJavaScript(buildFillScript(text, mode), true);
    if (result && typeof result === 'object') return result;
    return { ok: false, tahap: 'skrip', pesan: 'Skrip pengisian tidak mengembalikan hasil.' };
  } catch (e) {
    return { ok: false, tahap: 'skrip', pesan: 'Skrip pengisian gagal jalan: ' + e.message };
  }
}

async function sendToAccountInBackground(account, text, mode) {
  const view = createAccountView(account);
  try {
    await view.webContents.loadURL(MUSE_URL);
    await new Promise((r) => setTimeout(r, 1200));
    const result = await fillPromptInView(view, text, mode);
    return { id: account.id, name: account.name, ...result };
  } catch (e) {
    return {
      id: account.id, name: account.name, ok: false, tahap: 'muat',
      pesan: 'Gagal memuat muse.ai: ' + e.message,
    };
  } finally {
    try { view.webContents.destroy(); } catch (e) { /* abaikan */ }
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    backgroundColor: '#0E0E1A',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadFile('index.html').catch((e) => {
    console.error('Gagal memuat index.html:', e.message);
  });

  win.on('closed', () => {
    win = null;
    activeView = null;
    activeAccountId = null;
  });
}

app.whenReady().then(() => {
  accounts = loadAccounts();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.on('view:bounds', (_event, bounds) => {
  if (bounds && typeof bounds === 'object') {
    lastBounds = bounds;
    applyBounds();
  }
});

ipcMain.handle('accounts:list', () => accounts);

ipcMain.handle('accounts:add', (_event, { name, role }) => {
  const cleanName = String(name || '').trim();
  if (!cleanName) return { ok: false, pesan: 'Nama akun tidak boleh kosong.' };
  const id = 'akun-' + Date.now().toString(36);
  const account = { id, name: cleanName, role: String(role || '').trim() || 'Anggota' };
  accounts.push(account);
  saveAccounts(accounts);
  return { ok: true, account, accounts };
});

ipcMain.handle('accounts:remove', async (_event, id) => {
  const account = findAccount(id);
  if (!account) return { ok: false, pesan: 'Akun tidak ditemukan.' };
  if (activeAccountId === id) {
    destroyActiveView();
    activeAccountId = null;
  }
  try {
    await session.fromPartition(partitionFor(id)).clearStorageData();
  } catch (e) {
    console.error('Gagal membersihkan sesi akun', id, ':', e.message);
  }
  accounts = accounts.filter((a) => a.id !== id);
  saveAccounts(accounts);
  return { ok: true, accounts };
});

ipcMain.handle('tab:open', async (_event, id) => openAccountTab(id));

ipcMain.handle('tab:reload', async () => {
  if (!activeView) return { ok: false, pesan: 'Belum ada tab akun yang aktif.' };
  try {
    await activeView.webContents.reload();
    return { ok: true, pesan: 'Tab dimuat ulang.' };
  } catch (e) {
    return { ok: false, pesan: 'Gagal memuat ulang: ' + e.message };
  }
});

ipcMain.handle('tab:home', async () => {
  if (!activeView) return { ok: false, pesan: 'Belum ada tab akun yang aktif.' };
  try {
    await activeView.webContents.loadURL(MUSE_URL);
    return { ok: true, pesan: 'Kembali ke muse.ai.' };
  } catch (e) {
    return { ok: false, pesan: 'Gagal memuat muse.ai: ' + e.message };
  }
});

ipcMain.handle('prompt:send', async (_event, { id, text, mode }) => {
  const account = findAccount(id);
  if (!account) return { ok: false, tahap: 'akun', pesan: 'Akun tidak ditemukan.' };
  const cleanText = String(text || '');
  if (!cleanText.trim()) return { ok: false, tahap: 'teks', pesan: 'Teks prompt kosong.' };

  if (activeAccountId === id && activeView) {
    const result = await fillPromptInView(activeView, cleanText, mode);
    return { id, name: account.name, ...result };
  }
  return sendToAccountInBackground(account, cleanText, mode);
});

ipcMain.handle('prompt:broadcast', async (_event, { ids, text, mode }) => {
  const cleanText = String(text || '');
  if (!cleanText.trim()) {
    return { ok: false, pesan: 'Teks prompt kosong.', results: [] };
  }
  const targets = (Array.isArray(ids) ? ids : [])
    .map((id) => findAccount(id))
    .filter(Boolean);
  if (targets.length === 0) {
    return { ok: false, pesan: 'Tidak ada akun terpilih.', results: [] };
  }

  const previousActiveId = activeAccountId;
  const results = [];

  for (const account of targets) {
    if (account.id === previousActiveId && activeView) {
      const result = await fillPromptInView(activeView, cleanText, mode);
      results.push({ id: account.id, name: account.name, ...result });
    } else {
      results.push(await sendToAccountInBackground(account, cleanText, mode));
    }
  }

  if (previousActiveId && !activeView) {
    await openAccountTab(previousActiveId);
  } else if (activeView) {
    applyBounds();
  }

  return { ok: true, results };
});
