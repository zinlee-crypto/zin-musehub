// main.js - Electron main process untuk Zin MuseHub.
//
// Ide inti:
// - Tiap akun Muse = satu WebContentsView dengan session partition
//   persisten "persist:hub-<id akun>". Cookie dan login tersimpan di disk
//   per partisi, jadi tiap akun terpisah dan tetap login walau aplikasi
//   ditutup.
// - Sejak v1.2.0, view per akun dibuat SEKALI lalu disimpan di Map
//   accountViews selama aplikasi jalan, meniru tab Chrome: pindah akun
//   hanya MELEPAS view lama dari jendela (removeChildView) dan menempel
//   view akun tujuan, TANPA menghancurkan view dan TANPA memuat ulang
//   halaman. Posisi obrolan terakhir tiap akun tetap persis seperti
//   ditinggalkan, proses generate yang sedang jalan tidak terpotong
//   tampilannya, dan pindah akun jadi instan.
// - Trade-off jujur: view yang tetap hidup memakan RAM Chromium per tab
//   yang pernah dibuka, lebih besar dari model DeepSleep lama (view
//   dihancurkan tiap pindah akun, tapi halaman selalu dimuat ulang dari
//   awal dan obrolan kembali ke halaman awal). Yang dihemat sekarang
//   adalah waktu muat ulang dan posisi obrolan, bukan RAM.

const { app, BrowserWindow, WebContentsView, ipcMain, session } = require('electron');
const path = require('path');
const fs = require('fs');

const MUSE_URL = 'https://muse.ai';

let win = null;
let accounts = [];
let activeAccountId = null;
let activeView = null; // WebContentsView yang sedang menempel
let lastBounds = { x: 0, y: 0, width: 0, height: 0 };

// Map view persisten per akun: id akun -> { view, loaded }.
// View dibuat sekali, lalu dipakai ulang selama aplikasi jalan (model
// tab Chrome). "loaded" menandai halaman muse.ai sudah pernah dimuat,
// supaya tidak ada loadURL ulang saat akun dibuka lagi.
const accountViews = new Map();

// ---------- Penyimpanan daftar akun (JSON di userData) ----------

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

// ---------- Pengelolaan view akun ----------

// Lepas view aktif dari jendela TANPA menghancurkannya. View tetap
// hidup di Map accountViews dengan halaman dan posisi obrolan terakhir
// persis seperti ditinggalkan, siap ditempel lagi kapan pun.
function detachActiveView() {
  if (activeView) {
    try {
      win.contentView.removeChildView(activeView);
    } catch (e) { /* sudah lepas */ }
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
    // Link yang membuka jendela baru diarahkan tetap di view yang sama,
    // supaya alur login (popup Google dsb) tidak hilang.
    if (url && url.startsWith('http')) {
      view.webContents.loadURL(url).catch((e) => {
        console.error('Gagal membuka link di view:', e.message);
      });
    }
    return { action: 'deny' };
  });
  return view;
}

// Ambil entri view persisten akun dari Map; buat view-nya bila belum
// pernah dibuat (atau sudah hancur, misal karena akun dihapus lalu
// ditambah lagi). View TIDAK dimuat di sini, pemuatan diatur pemanggil
// lewat flag "loaded".
function getAccountViewEntry(account) {
  let entry = accountViews.get(account.id);
  if (!entry || !entry.view || entry.view.webContents.isDestroyed()) {
    entry = { view: createAccountView(account), loaded: false };
    accountViews.set(account.id, entry);
  }
  return entry;
}

async function openAccountTab(id) {
  const account = findAccount(id);
  if (!account) return { ok: false, pesan: 'Akun tidak ditemukan.' };

  if (activeAccountId === id && activeView) {
    return { ok: true, pesan: 'Tab akun ini sudah aktif.' };
  }

  // Lepas view akun sebelumnya TANPA menghancurkannya: halamannya tetap
  // hidup di Map, jadi kembali ke akun itu nanti instan dan obrolannya
  // tetap di posisi terakhir, seperti tab Chrome.
  detachActiveView();

  activeAccountId = id;
  const entry = getAccountViewEntry(account);
  activeView = entry.view;
  win.contentView.addChildView(activeView);
  applyBounds();

  // Halaman hanya dimuat pada pembukaan PERTAMA. Pembukaan berikutnya
  // menempelkan view yang sama persis seperti ditinggalkan, tanpa
  // loadURL ulang, jadi tidak mulai dari awal dan tidak lemot.
  if (!entry.loaded) {
    try {
      await activeView.webContents.loadURL(MUSE_URL);
      entry.loaded = true;
    } catch (e) {
      console.error('Gagal memuat muse.ai untuk akun', account.name, ':', e.message);
      return { ok: false, pesan: 'Gagal memuat muse.ai: ' + e.message };
    }
  }
  return { ok: true, pesan: 'Tab ' + account.name + ' dibuka.' };
}

// ---------- Skrip pengisian prompt di halaman muse.ai ----------

// Mengembalikan string JavaScript yang dijalankan di halaman chat.
// Skrip mengembalikan objek {ok, tahap, pesan}.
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
    // 1) textarea yang terlihat
    const textareas = Array.from(document.querySelectorAll('textarea')).filter(isVisible);
    if (textareas.length) return { el: textareas[textareas.length - 1], kind: 'textarea' };
    // 2) editor lexical (dipakai banyak chat modern)
    const lexical = document.querySelector('div[data-lexical-editor="true"]');
    if (lexical && isVisible(lexical)) return { el: lexical, kind: 'editable' };
    // 3) contenteditable apa pun yang terlihat
    const editables = Array.from(document.querySelectorAll('[contenteditable="true"]')).filter(isVisible);
    if (editables.length) return { el: editables[editables.length - 1], kind: 'editable' };
    // 4) role textbox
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
    // Cara React: pakai native value setter lalu tembak InputEvent,
    // supaya state di halaman ikut berubah (bukan cuma tampilan).
    const proto = el.constructor === HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value');
    if (setter && setter.set) setter.set.call(el, text);
    else el.value = text;
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  } else {
    // contenteditable / lexical: pilih semua isi lama lalu insertText.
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
    // Tombol di dekat form / kotak chat yang aktif dan tidak disabled.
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

// Kirim prompt ke satu akun secara latar memakai view persistennya
// dari Map, TANPA menempelkannya ke jendela. View dimuat hanya bila
// belum pernah dimuat, dan TIDAK dihancurkan sesudah selesai: giliran
// berikutnya langsung memakai halaman yang sama, jadi lebih cepat dan
// obrolannya nyambung seperti ditinggalkan.
async function sendToAccountInBackground(account, text, mode) {
  const entry = getAccountViewEntry(account);
  const view = entry.view;
  try {
    if (!entry.loaded) {
      await view.webContents.loadURL(MUSE_URL);
      entry.loaded = true;
      // Beri waktu halaman chat selesai dirender sesudah loadURL resolve.
      await new Promise((r) => setTimeout(r, 1200));
    }
    const result = await fillPromptInView(view, text, mode);
    return { id: account.id, name: account.name, ...result };
  } catch (e) {
    return {
      id: account.id, name: account.name, ok: false, tahap: 'muat',
      pesan: 'Gagal memuat muse.ai: ' + e.message,
    };
  }
}

// ---------- Mode Estafet: akun saling meneruskan balasan ----------
//
// Alur: akun pertama menerima topik dari Zin, balasannya dibaca dari
// halaman, lalu diteruskan sebagai pesan ke akun berikutnya, begitu
// seterusnya sampai jumlah putaran habis. Satu giliran gagal = estafet
// berhenti dengan pesan jujur (meneruskan balasan kosong akan merusak
// obrolan, jadi tidak ditutup-tutupi).

let relayRunning = false;
let relayStopRequested = false;

const sleepMain = (ms) => new Promise((r) => setTimeout(r, ms));

function relayNow() {
  return new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function relayFileStamp(d) {
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' +
    p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}

function sendRelayEvent(obj) {
  if (win && !win.isDestroyed()) {
    win.webContents.send('relay:log', obj);
  }
}

// Skrip pembaca balasan assistant TERAKHIR di halaman muse.ai.
// Strategi fallback berurutan: atribut data-role/data-author, lalu
// kelas pesan assistant, lalu blok teks besar terakhir di area chat.
// excludeText = teks pesan yang baru dikirim, supaya gelembung pesan
// pengguna sendiri tidak salah dibaca sebagai balasan.
function buildReadReplyScript(excludeText) {
  const payload = JSON.stringify({ exclude: excludeText || '' });
  return `
(() => {
  const { exclude } = ${payload};
  const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim();
  const ex = norm(exclude);

  function isVisible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const s = window.getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden';
  }

  function textOf(el) {
    return (el.innerText || el.textContent || '').trim();
  }

  function pickLast(els) {
    const texts = els.filter(isVisible).map(textOf)
      .filter((t) => t.length > 0 && norm(t) !== ex);
    return texts.length ? texts[texts.length - 1] : '';
  }

  // Strategi 1: atribut data-role / data-author bernilai assistant/ai/muse.
  const byAttr = Array.from(document.querySelectorAll(
    '[data-role="assistant"], [data-role="ai"], [data-role="muse"], ' +
    '[data-author="assistant"], [data-author="ai"], [data-author="muse"]'
  ));
  let t = pickLast(byAttr);
  if (t) return { ok: true, text: t, strategi: 'atribut data-role/data-author' };

  // Strategi 2: kelas mengandung assistant / ai-message / message-content.
  const byClass = Array.from(document.querySelectorAll(
    '[class*="assistant"], [class*="ai-message"], [class*="message-content"]'
  ));
  t = pickLast(byClass);
  if (t) return { ok: true, text: t, strategi: 'kelas assistant/ai-message/message-content' };

  // Strategi 3: blok teks besar terakhir di area chat utama yang bukan
  // teks pengguna yang baru dikirim.
  const main = document.querySelector('main') || document.querySelector('[role="main"]');
  if (main) {
    const blocks = Array.from(main.querySelectorAll('article, section, li, div, p'))
      .filter(isVisible)
      .filter((el) => !el.querySelector('textarea, [contenteditable="true"]'))
      .filter((el) => el.childElementCount <= 4)
      .map(textOf)
      .filter((x) => {
        const n = norm(x);
        if (n.length < 40) return false;
        if (n === ex) return false;
        if (ex && n.includes(ex)) return false; // blok pesan pengguna sendiri
        return true;
      });
    if (blocks.length) {
      return { ok: true, text: blocks[blocks.length - 1], strategi: 'blok teks terakhir di area chat' };
    }
  }

  return { ok: false, pesan: 'Balasan assistant tidak ketemu di halaman (semua strategi baca gagal).' };
})()
`;
}

async function readLastReply(view, excludeText) {
  try {
    const result = await view.webContents.executeJavaScript(buildReadReplyScript(excludeText || ''), true);
    if (result && typeof result === 'object') return result;
    return { ok: false, pesan: 'Skrip pembaca balasan tidak mengembalikan hasil.' };
  } catch (e) {
    return { ok: false, pesan: 'Skrip pembaca balasan gagal jalan: ' + e.message };
  }
}

// Tunggu balasan SELESAI ditulis: polling tiap 1500ms, balasan dianggap
// selesai bila teksnya sama selama 3 polling berturut-turut, tidak
// kosong, dan berbeda dari balasan sebelum pesan dikirim (previousText).
// Kembalikan teks final, atau null bila timeout / diminta berhenti.
async function waitForReply(view, previousText, timeoutMs = 150000, sentText = '') {
  const prev = (previousText || '').trim();
  const startedAt = Date.now();
  let lastText = null;
  let stableCount = 0;

  while (Date.now() - startedAt < timeoutMs) {
    if (relayStopRequested) return null;
    const r = await readLastReply(view, sentText);
    const current = r && r.ok ? (r.text || '').trim() : '';
    if (current && current !== prev) {
      if (current === lastText) {
        stableCount += 1;
      } else {
        lastText = current;
        stableCount = 1;
      }
      if (stableCount >= 3) return current;
    } else {
      // Belum ada balasan baru (yang terbaca masih balasan lama / kosong).
      lastText = null;
      stableCount = 0;
    }
    await sleepMain(1500);
  }
  return null;
}

// Kirim pesan ke satu akun lalu tunggu dan baca balasannya.
// Memakai view persisten akun itu dari Map (itu juga view yang sedang
// menempel bila akunnya sedang aktif). View TIDAK dibuat ulang dan
// TIDAK dihancurkan: halaman hanya dimuat bila belum pernah dimuat,
// jadi tiap giliran cepat dan obrolan estafet nyambung di halaman yang
// sama seperti ditinggalkan. Perilaku menunggu dan membaca balasan
// sama seperti sebelumnya.
async function sendAndReadReply(account, text) {
  const entry = getAccountViewEntry(account);
  const view = entry.view;
  try {
    if (!entry.loaded) {
      await view.webContents.loadURL(MUSE_URL);
      entry.loaded = true;
      // Beri waktu halaman chat selesai dirender sesudah loadURL resolve.
      await sleepMain(1500);
    }
    // Catat balasan terakhir SAAT INI, untuk membedakan balasan baru.
    const before = await readLastReply(view, '');
    const previousText = before && before.ok ? before.text : '';

    const fill = await fillPromptInView(view, text, 'send');
    if (!fill || !fill.ok || fill.tahap === 'input') {
      return { ok: false, pesan: (fill && fill.pesan) || 'Gagal mengisi prompt.' };
    }
    if (fill.tahap === 'kirim' && /tombol kirim tidak ketemu/i.test(fill.pesan || '')) {
      return { ok: false, pesan: fill.pesan };
    }

    const reply = await waitForReply(view, previousText, 150000, text);
    if (relayStopRequested) {
      return { ok: false, stopped: true, pesan: 'Dihentikan Zin.' };
    }
    if (!reply) {
      return {
        ok: false,
        pesan: 'Timeout: balasan ' + account.name + ' tidak selesai dalam 150 detik, atau balasannya tidak terbaca dari halaman.',
      };
    }
    return { ok: true, reply };
  } catch (e) {
    return { ok: false, pesan: 'Gagal membuka/mengirim ke ' + account.name + ': ' + e.message };
  }
}

// Simpan transkrip estafet ke file teks di userData.
// entries: [{from, role, to, text, round, time}]
function saveRelayTranscript(entries, topic, rounds) {
  const now = new Date();
  const file = 'estafet-' + relayFileStamp(now) + '.txt';
  const lines = [];
  lines.push('Transkrip Mode Estafet - Zin MuseHub');
  lines.push('Waktu: ' + now.toLocaleString('id-ID'));
  lines.push('Topik awal: ' + topic);
  lines.push('Jumlah putaran: ' + rounds);
  lines.push('==================================================');
  lines.push('');
  for (const e of entries) {
    lines.push('[' + e.time + '] Putaran ' + e.round + ' - ' + e.from + ' (' + e.role + ')' +
      (e.to ? ' -> ' + e.to : '') + ':');
    lines.push(e.text);
    lines.push('');
    lines.push('--------------------------------------------------');
    lines.push('');
  }
  fs.writeFileSync(path.join(app.getPath('userData'), file), lines.join('\n'), 'utf8');
  return file;
}

// Loop utama estafet. Dijalankan async dari IPC relay:start, tidak
// memblokir jendela. Berhenti total pada kegagalan pertama, dengan
// pesan jujur akun mana yang gagal dan kenapa.
async function runRelay({ targets, topic, rounds }) {
  const entries = [];
  let lastSender = null;
  let lastReply = '';
  let doneOk = true;
  let donePesan = '';

  try {
    // Pembuka: topik dari Zin untuk akun pertama, masuk transkrip juga.
    const opening = {
      from: 'Zin', role: 'Pemilik', to: targets[0].name,
      text: topic, round: 1, time: relayNow(),
    };
    entries.push(opening);
    sendRelayEvent({
      type: 'turn', from: opening.from, role: opening.role, to: opening.to,
      text: opening.text, round: opening.round, time: opening.time,
    });

    outer:
    for (let round = 1; round <= rounds; round++) {
      for (let i = 0; i < targets.length; i++) {
        if (relayStopRequested) {
          doneOk = false;
          donePesan = 'Estafet dihentikan Zin.';
          break outer;
        }
        const account = targets[i];
        let message;
        if (round === 1 && i === 0) {
          message = 'Pesan dari Zin:\n\n' + topic;
        } else {
          message = 'Pesan dari ' + lastSender.name + ' (' + (lastSender.role || 'Anggota') + '):\n\n' +
            lastReply + '\n\n' +
            'Tanggapi pesan di atas dan lanjutkan diskusinya. Sampaikan pendapatmu dengan jelas.';
        }

        const res = await sendAndReadReply(account, message);
        if (!res.ok) {
          doneOk = false;
          donePesan = res.stopped
            ? 'Estafet dihentikan Zin.'
            : 'Estafet berhenti: akun ' + account.name + ' gagal - ' + res.pesan;
          break outer;
        }

        lastSender = account;
        lastReply = res.reply;
        const next = i + 1 < targets.length
          ? targets[i + 1]
          : (round < rounds ? targets[0] : null);
        const entry = {
          from: account.name, role: account.role || 'Anggota',
          to: next ? next.name : null,
          text: res.reply, round, time: relayNow(),
        };
        entries.push(entry);
        sendRelayEvent({
          type: 'turn', from: entry.from, role: entry.role, to: entry.to,
          text: entry.text, round: entry.round, time: entry.time,
        });
      }
    }
    if (doneOk) {
      donePesan = 'Estafet selesai: ' + rounds + ' putaran untuk ' + targets.length + ' akun.';
    }
  } catch (e) {
    doneOk = false;
    donePesan = 'Estafet berhenti karena error: ' + e.message;
  } finally {
    relayRunning = false;
    let file = null;
    try {
      file = saveRelayTranscript(entries, topic, rounds);
    } catch (e) {
      console.error('Gagal menyimpan transkrip estafet:', e.message);
    }
    sendRelayEvent({ type: 'done', ok: doneOk, pesan: donePesan, file });
  }
}

// ---------- Jendela utama ----------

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
    // Semua view per akun ikut dihancurkan Electron saat jendela tutup;
    // kosongkan Map supaya tidak ada sisa referensi.
    accountViews.clear();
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

// ---------- IPC ----------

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
    detachActiveView();
    activeAccountId = null;
  }
  // Akun dihapus permanen: view-nya di Map ikut DIHANCURKAN (ini satu
  // dari dua tempat view boleh dihancurkan, selain aplikasi ditutup).
  const entry = accountViews.get(id);
  if (entry) {
    try { entry.view.webContents.destroy(); } catch (e) { /* abaikan */ }
    accountViews.delete(id);
  }
  // Hapus juga partition sesi akun ini dari disk, biar bersih total.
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

  // Bila akun itu yang sedang aktif, isi langsung di view yang terlihat.
  if (activeAccountId === id && activeView) {
    const result = await fillPromptInView(activeView, cleanText, mode);
    return { id, name: account.name, ...result };
  }
  // Selain itu buka secara latar.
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

  // View akun aktif tidak pernah dilepas atau dihancurkan oleh proses
  // latar (semua view persisten di Map dan proses latar memakai view
  // akunnya masing-masing), jadi tab aktif tetap persis seperti semula;
  // cukup pastikan bounds-nya masih pas. Cabang buka ulang hanya untuk
  // berjaga-jaga bila view aktif entah kenapa hilang.
  if (previousActiveId && !activeView) {
    await openAccountTab(previousActiveId);
  } else if (activeView) {
    applyBounds();
  }

  return { ok: true, results };
});

// ---------- IPC Mode Estafet ----------

ipcMain.handle('relay:start', (_event, payload) => {
  if (relayRunning) {
    return { ok: false, pesan: 'Estafet sedang berjalan. Berhentikan dulu sebelum mulai lagi.' };
  }
  const ids = payload && Array.isArray(payload.ids) ? payload.ids : [];
  const targets = ids.map((id) => findAccount(id)).filter(Boolean);
  if (targets.length < 2) {
    return { ok: false, pesan: 'Mode Estafet butuh minimal 2 akun tercentang.' };
  }
  const topic = String((payload && payload.topic) || '').trim();
  if (!topic) {
    return { ok: false, pesan: 'Topik awal tidak boleh kosong. Tulis topiknya di kotak perintah Group Room.' };
  }
  const rounds = Math.floor(Number(payload && payload.rounds));
  if (!Number.isFinite(rounds) || rounds < 1 || rounds > 5) {
    return { ok: false, pesan: 'Jumlah putaran harus antara 1 sampai 5.' };
  }

  relayStopRequested = false;
  relayRunning = true;
  // Jalan async di latar, hasil mengalir ke renderer lewat event relay:log.
  runRelay({ targets, topic, rounds }).catch((e) => {
    relayRunning = false;
    sendRelayEvent({
      type: 'done', ok: false,
      pesan: 'Estafet berhenti karena error: ' + e.message, file: null,
    });
  });
  return { ok: true, pesan: 'Estafet dimulai.' };
});

ipcMain.handle('relay:stop', () => {
  if (!relayRunning) {
    return { ok: false, pesan: 'Tidak ada estafet yang sedang berjalan.' };
  }
  relayStopRequested = true;
  return { ok: true, pesan: 'Permintaan berhenti diterima. Estafet berhenti sesudah giliran yang sedang jalan selesai / dibatalkan.' };
});
