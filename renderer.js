// renderer.js - logika UI Zin MuseHub (vanilla, tanpa framework).
// Semua akses ke main process lewat window.hubAPI dari preload.js.

const accountListEl = document.getElementById('accountList');
const activeNameEl = document.getElementById('activeName');
const activeRoleEl = document.getElementById('activeRole');
const viewHostEl = document.getElementById('viewHost');
const groupPanelEl = document.getElementById('groupPanel');
const groupAccountsEl = document.getElementById('groupAccounts');
const groupTextEl = document.getElementById('groupText');
const groupLogEl = document.getElementById('groupLog');
const modalEl = document.getElementById('modal');
const inputNameEl = document.getElementById('inputName');
const inputRoleEl = document.getElementById('inputRole');
const relayRoundsEl = document.getElementById('relayRounds');
const relayLogEl = document.getElementById('relayLog');
const btnRelayStart = document.getElementById('btnRelayStart');
const btnRelayStop = document.getElementById('btnRelayStop');

let accounts = [];
let activeId = null;

// ---------- Bounds view: laporkan posisi viewHost ke main ----------

function reportBounds() {
  const r = viewHostEl.getBoundingClientRect();
  window.hubAPI.sendViewBounds({ x: r.x, y: r.y, width: r.width, height: r.height });
}

window.addEventListener('resize', reportBounds);

// ---------- Badge peran ----------

function badgeClass(role) {
  const clean = (role || '').trim();
  if (clean === 'Istri Utama') return 'badge gold';
  if (clean.startsWith('Selir')) return 'badge pink';
  if (clean === 'Kepala Pelayan') return 'badge gray';
  return 'badge';
}

// ---------- Render daftar akun ----------

function renderAccounts() {
  accountListEl.innerHTML = '';
  for (const account of accounts) {
    const card = document.createElement('div');
    card.className = 'account-card' + (account.id === activeId ? ' active' : '');

    const top = document.createElement('div');
    top.className = 'account-top';
    const dot = document.createElement('span');
    dot.className = 'status-dot' + (account.id === activeId ? ' on' : '');
    const name = document.createElement('span');
    name.className = 'account-name';
    name.textContent = account.name;
    top.appendChild(dot);
    top.appendChild(name);

    const meta = document.createElement('div');
    meta.className = 'account-meta';
    const badge = document.createElement('span');
    badge.className = badgeClass(account.role);
    badge.textContent = account.role || 'Anggota';
    const del = document.createElement('button');
    del.className = 'btn-delete';
    del.textContent = 'Hapus';
    del.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      if (!confirm('Hapus akun ' + account.name + '? Sesi login akun ini juga ikut dihapus.')) return;
      const res = await window.hubAPI.removeAccount(account.id);
      if (res && res.ok) {
        if (activeId === account.id) {
          activeId = null;
          activeNameEl.textContent = 'Belum ada akun dibuka';
          activeRoleEl.classList.add('hidden');
        }
        accounts = res.accounts;
        renderAccounts();
        renderGroupAccounts();
      } else {
        alert((res && res.pesan) || 'Gagal menghapus akun.');
      }
    });
    meta.appendChild(badge);
    meta.appendChild(del);

    card.appendChild(top);
    card.appendChild(meta);
    card.addEventListener('click', () => openAccount(account.id));
    accountListEl.appendChild(card);
  }
}

function renderGroupAccounts() {
  groupAccountsEl.innerHTML = '';
  for (const account of accounts) {
    const label = document.createElement('label');
    label.className = 'check';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = true;
    cb.value = account.id;
    cb.className = 'group-check';
    label.appendChild(cb);
    label.appendChild(document.createTextNode(account.name));
    groupAccountsEl.appendChild(label);
  }
}

// ---------- Buka tab akun ----------

async function openAccount(id) {
  const account = accounts.find((a) => a.id === id);
  if (!account) return;
  activeId = id;
  activeNameEl.textContent = account.name;
  activeRoleEl.textContent = account.role || 'Anggota';
  activeRoleEl.className = badgeClass(account.role);
  renderAccounts();
  reportBounds();
  const res = await window.hubAPI.openTab(id);
  if (res && !res.ok) {
    logLine('fail', account.name + ': ' + res.pesan);
  }
  reportBounds();
}

// ---------- Log Group Room ----------

function nowTime() {
  return new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function logLine(kind, text) {
  const span = document.createElement('span');
  span.className = kind === 'fail' ? 'fail' : 'ok';
  span.textContent = '[' + nowTime() + '] ' + text + '\n';
  groupLogEl.appendChild(span);
  groupLogEl.scrollTop = groupLogEl.scrollHeight;
}

// ---------- Toolbar ----------

document.getElementById('btnReload').addEventListener('click', async () => {
  const res = await window.hubAPI.reloadTab();
  if (res && !res.ok) alert(res.pesan);
});

document.getElementById('btnHome').addEventListener('click', async () => {
  if (!activeId) {
    alert('Pilih akun dulu di sebelah kiri.');
    return;
  }
  const res = await window.hubAPI.goHome();
  if (res && !res.ok) alert(res.pesan);
});

document.getElementById('btnGroup').addEventListener('click', () => {
  groupPanelEl.classList.toggle('hidden');
  // Bounds view berubah saat panel dibuka / ditutup: laporkan ulang
  // sesudah layout selesai.
  requestAnimationFrame(reportBounds);
  setTimeout(reportBounds, 60);
});

// ---------- Group Room: kirim / broadcast ----------

document.getElementById('btnBroadcast').addEventListener('click', async (ev) => {
  const text = groupTextEl.value;
  if (!text.trim()) {
    alert('Tulis perintahnya dulu.');
    return;
  }
  const ids = Array.from(document.querySelectorAll('.group-check'))
    .filter((cb) => cb.checked)
    .map((cb) => cb.value);
  if (ids.length === 0) {
    alert('Centang minimal satu akun.');
    return;
  }
  const mode = document.querySelector('input[name="groupMode"]:checked').value;

  const btn = ev.currentTarget;
  btn.disabled = true;
  btn.textContent = 'Mengirim...';
  logLine('ok', 'Mengirim ke ' + ids.length + ' akun (mode: ' + (mode === 'send' ? 'Isi + Kirim' : 'Isi Saja') + ')...');
  try {
    // Satu akun terpilih saja: pakai jalur sendPrompt langsung.
    // Lebih dari satu: broadcast yang membuka tiap akun bergantian di latar.
    if (ids.length === 1) {
      const r = await window.hubAPI.sendPrompt(ids[0], text, mode);
      logLine(r && r.ok ? 'ok' : 'fail', (r ? r.name + ': ' : '') + ((r && r.pesan) || 'Tidak ada laporan.'));
    } else {
      const res = await window.hubAPI.broadcast(ids, text, mode);
      if (res && Array.isArray(res.results)) {
        for (const r of res.results) {
          logLine(r.ok ? 'ok' : 'fail', r.name + ': ' + r.pesan);
        }
      } else {
        logLine('fail', (res && res.pesan) || 'Broadcast gagal tanpa laporan.');
      }
    }
  } finally {
    btn.disabled = false;
    btn.textContent = 'Kirim ke Akun Terpilih';
    reportBounds();
  }
});

// ---------- Mode Estafet ----------

let relayRunning = false;

function setRelayButtons() {
  btnRelayStart.disabled = relayRunning;
  btnRelayStop.disabled = !relayRunning;
}

function addRelayEntry(data) {
  const entry = document.createElement('div');
  entry.className = 'relay-entry';

  const head = document.createElement('div');
  head.className = 'relay-entry-head';
  const name = document.createElement('span');
  name.className = 'relay-name';
  name.textContent = data.from || '?';
  head.appendChild(name);
  if (data.role) head.appendChild(document.createTextNode(' (' + data.role + ')'));
  if (data.to) {
    const to = document.createElement('span');
    to.className = 'relay-to';
    to.textContent = ' -> ' + data.to;
    head.appendChild(to);
  }
  head.appendChild(document.createTextNode(
    ' - Putaran ' + (data.round || '-') + ', ' + (data.time || nowTime())
  ));

  const body = document.createElement('div');
  body.className = 'relay-entry-body';
  body.textContent = data.text || '';

  entry.appendChild(head);
  entry.appendChild(body);
  relayLogEl.appendChild(entry);
  relayLogEl.scrollTop = relayLogEl.scrollHeight;
  // Panel group room ikut scroll supaya entri terbaru kelihatan.
  groupPanelEl.scrollTop = groupPanelEl.scrollHeight;
}

function addRelayDone(data) {
  const line = document.createElement('div');
  line.className = 'relay-done ' + (data.ok ? 'ok' : 'fail');
  let text = '[' + nowTime() + '] ' + (data.pesan || 'Estafet selesai.');
  if (data.file) text += '\nTranskrip tersimpan: ' + data.file;
  line.textContent = text;
  relayLogEl.appendChild(line);
  relayLogEl.scrollTop = relayLogEl.scrollHeight;
  groupPanelEl.scrollTop = groupPanelEl.scrollHeight;
}

btnRelayStart.addEventListener('click', async () => {
  if (relayRunning) return;
  const topic = groupTextEl.value.trim();
  if (!topic) {
    alert('Tulis topik awalnya dulu di kotak perintah Group Room.');
    return;
  }
  // Urutan akun = urutan centang, mengikuti urutan daftar di sidebar.
  const ids = Array.from(document.querySelectorAll('.group-check'))
    .filter((cb) => cb.checked)
    .map((cb) => cb.value);
  if (ids.length < 2) {
    alert('Mode Estafet butuh minimal 2 akun tercentang.');
    return;
  }
  let rounds = parseInt(relayRoundsEl.value, 10);
  if (!Number.isFinite(rounds)) rounds = 2;
  rounds = Math.min(5, Math.max(1, rounds));
  relayRoundsEl.value = rounds;

  const res = await window.hubAPI.startRelay({ ids, topic, rounds });
  if (res && !res.ok) {
    alert(res.pesan || 'Estafet gagal dimulai.');
    return;
  }
  relayRunning = true;
  setRelayButtons();
  logLine('ok', 'Mode Estafet dimulai: ' + ids.length + ' akun, ' + rounds + ' putaran.');
});

btnRelayStop.addEventListener('click', async () => {
  const res = await window.hubAPI.stopRelay();
  if (res && !res.ok) {
    alert(res.pesan || 'Tidak ada estafet yang berjalan.');
  }
});

// Aliran transkrip dari main process.
window.hubAPI.onRelayLog((data) => {
  if (!data) return;
  if (data.type === 'turn') {
    addRelayEntry(data);
  } else if (data.type === 'done') {
    relayRunning = false;
    setRelayButtons();
    addRelayDone(data);
    logLine(data.ok ? 'ok' : 'fail', data.pesan || 'Estafet selesai.');
  }
});

// ---------- Modal tambah akun ----------

document.getElementById('btnAdd').addEventListener('click', () => {
  inputNameEl.value = '';
  inputRoleEl.value = '';
  modalEl.classList.remove('hidden');
  inputNameEl.focus();
});

document.getElementById('btnCancelAdd').addEventListener('click', () => {
  modalEl.classList.add('hidden');
});

document.getElementById('btnSaveAdd').addEventListener('click', async () => {
  const name = inputNameEl.value.trim();
  const role = inputRoleEl.value.trim();
  if (!name) {
    alert('Nama akun tidak boleh kosong.');
    return;
  }
  const res = await window.hubAPI.addAccount(name, role);
  if (res && res.ok) {
    accounts = res.accounts;
    modalEl.classList.add('hidden');
    renderAccounts();
    renderGroupAccounts();
  } else {
    alert((res && res.pesan) || 'Gagal menambah akun.');
  }
});

// ---------- Mulai ----------

(async function init() {
  accounts = await window.hubAPI.listAccounts();
  renderAccounts();
  renderGroupAccounts();
  reportBounds();
  // Bounds awal kadang belum stabil sebelum layout pertama selesai.
  requestAnimationFrame(reportBounds);
  setTimeout(reportBounds, 150);
})();
