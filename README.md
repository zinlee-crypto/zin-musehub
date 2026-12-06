# Zin MuseHub (Desktop, Tahap 1)

Aplikasi desktop untuk laptop Windows Zin, dibuat dengan **Electron**.
Ini adalah mesin multi akun Muse: banyak akun muse.ai dalam satu
jendela, masing-masing dengan sesi login terpisah, ditambah **Group
Room** untuk mengirim satu perintah ke banyak akun sekaligus.

Fungsinya terinspirasi MuseHub Pro dari video Facebook (multi akun +
group room), tapi ini karya sendiri dengan kode sendiri, dibuat
bertahap. Ini baru **tahap 1**.

## Kenapa bentuknya desktop, bukan APK HP

Di laptop, tiap akun memakai sesi browser Chromium beneran dengan
partisi terpisah (`persist:hub-<id akun>`). Login Google dan cookie
lompat domain jauh lebih jarang ditolak dibanding WebView di HP, dan
sesi tersimpan di disk, jadi menutup aplikasi tidak menghapus login.

## Fitur tahap 1

- **Daftar akun di sidebar kiri**, langsung terisi 4 akun awal:
  Nuwa (Istri Utama), Aitara (Selir 1), Leonor (Selir 2), dan
  Muse Kek Kontol (Kepala Pelayan). Bisa tambah akun (nama + peran)
  dan hapus akun.
- **Satu tab Muse per akun**: klik akun, tab muse.ai-nya terbuka di
  area kanan. Login manual sekali per akun lewat tabnya masing-masing.
- **Sesi terpisah dan persisten per akun** lewat session partition
  Electron. Akun tidak saling menendang.
- **Tab persisten seperti Chrome (sejak v1.2.0)**: view tiap akun
  dibuat sekali dan tetap hidup selama aplikasi jalan. Pindah akun
  hanya melepas dan menempel view, tanpa memuat ulang halaman, jadi
  obrolan terakhir tiap akun tetap di tempatnya dan pindah akun
  instan. Dulu (v1.0.0 sampai v1.1.0) memakai model DeepSleep: view
  dihancurkan tiap pindah akun demi hemat RAM, tapi akibatnya tab
  selalu mulai dari halaman awal dan pindah akun terasa lemot. Model
  itu sudah diganti; trade-off-nya RAM lebih besar, lihat batasan (d).
- **Toolbar**: nama akun aktif, tombol Muat Ulang, tombol Buka muse.ai.
- **Group Room**: tulis satu perintah, centang akun tujuannya, pilih
  mode **Isi Saja** atau **Isi + Kirim**, lalu kirim. Hasil per akun
  dilaporkan di kotak log dengan jam: terkirim, terisi tapi tombol
  kirim tidak ketemu, atau kotak chat tidak ketemu (mungkin belum
  login).
- Daftar akun disimpan di `accounts.json` di folder userData aplikasi.

## Mode Estafet (baru di v2 / versi 1.1.0)

Mode Estafet membuat akun-akun Muse **ngobrol sendiri**: balasan
satu akun diteruskan otomatis sebagai pesan ke akun berikutnya,
bergantian sampai jumlah putaran yang diatur habis.

### Cara pakai

1. **Login semua akun dulu** lewat tabnya masing-masing. Akun yang
   belum login akan membuat estafet berhenti dengan pesan gagal.
2. Buka panel **Group Room**, **centang minimal 2 akun** yang mau ikut
   ngobrol. Urutan ngobrolnya mengikuti urutan centang, yaitu urutan
   akun di sidebar.
3. **Tulis topik awal** di kotak perintah Group Room (kotak yang sama
   dengan broadcast).
4. Di bagian **Mode Estafet**, atur **Jumlah putaran** (1 sampai 5,
   bawaan 2).
5. Klik **Mulai Estafet**. Obrolan mengalir di area transkrip di bawah
   tombolnya: siapa bicara, ke siapa diteruskan, isi balasannya, dan
   jamnya. Klik **Berhenti** kapan saja untuk menghentikan di giliran
   yang sedang berjalan.
6. Sesudah selesai (atau berhenti / gagal), transkrip lengkap otomatis
   tersimpan sebagai file teks `estafet-<tanggal>-<jam>.txt` di folder
   userData aplikasi, dan nama filenya ditulis di baris penutup
   transkrip.

### Cara kerja

- Giliran pertama: akun pertama menerima topik dari Zin.
- Aplikasi mengirim pesan itu (mode Isi + Kirim), lalu **menunggu
  balasan selesai ditulis**: balasan dibaca berulang dari halaman, dan
  dianggap selesai bila teksnya tidak berubah lagi selama beberapa
  kali pembacaan berturut-turut (batas tunggu 150 detik per giliran).
- Balasan itu dibungkus menjadi pesan "Pesan dari <nama> (<peran>): ..."
  dan dikirim ke akun berikutnya, yang menanggapi dan
  meneruskan ke akun sesudahnya. Sesudah akun terakhir, giliran
  kembali ke akun pertama untuk putaran berikutnya.
- Semua akun dikerjakan lewat view persistennya masing-masing (view
  yang sama dengan tabnya, dibuat sekali dan tidak dihancurkan), jadi
  tiap giliran cepat dan obrolan estafet nyambung di halaman yang sama
  seperti ditinggalkan.

### Batasan jujur Mode Estafet

- **Pembacaan balasan adalah tebakan struktur halaman muse.ai.**
  Aplikasi mencoba beberapa strategi berurutan: atribut
  `data-role`/`data-author` pada pesan, kelas pesan assistant, lalu
  blok teks besar terakhir di area chat. Kalau muse.ai mengubah
  tampilannya, estafet bisa berhenti dengan pesan gagal baca, dan
  kegagalan itu dilaporkan apa adanya di transkrip, bukan ditutupi.
- **Satu akun gagal, estafet berhenti.** Belum login, kotak chat tidak
  ketemu, tombol kirim tidak ketemu, atau balasan timeout: giliran itu
  gagal dan estafet berhenti dengan pesan akun mana yang gagal dan
  kenapa. Meneruskan balasan kosong hanya akan merusak obrolan, jadi
  tidak diteruskan diam-diam.
- **Jangan tutup aplikasi selama estafet jalan.** Menutup jendela di
  tengah putaran menghentikan prosesnya, dan giliran yang sedang
  ditunggu balasannya akan hilang.
- Estafet berjalan satu giliran pada satu waktu secara berurutan,
  jadi makin banyak akun dan putaran, makin lama selesainya (tiap
  giliran bisa sampai 150 detik bila balasannya lama).

## Perbaikan v3 (versi 1.2.0): tab akun seperti tab Chrome

Keluhan nyata dari pemakaian v1: sesudah ngobrol di satu akun lalu
pindah ke akun lain dan kembali lagi, tab akun pertama **mulai dari
awal** (halaman awal muse.ai), bukan kembali ke obrolan terakhirnya,
dan pindah akun terasa **sangat lemot**. Penyebabnya model DeepSleep
lama: view akun dihancurkan setiap kali pindah akun, lalu dibuat dan
dimuat ulang dari nol.

Di v1.2.0 modelnya diganti:

- **Tab akun sekarang seperti tab Chrome.** View per akun dibuat
  sekali dan disimpan selama aplikasi jalan. Pindah akun hanya
  melepas view lama dari jendela dan menempel view akun tujuan, tanpa
  menghancurkan view dan tanpa memuat ulang halaman.
- **Obrolan terakhir tetap di tempatnya.** Kembali ke akun yang tadi
  ditinggalkan akan menampilkan halaman persis seperti terakhir
  dilihat, termasuk obrolan yang sedang dibuka, dan proses generate
  yang sedang berjalan di halaman itu tidak terpotong tampilannya.
- **Pindah akun jauh lebih cepat**, karena tidak ada lagi muat ulang
  halaman muse.ai dari nol setiap kali pindah; yang bekerja hanya
  lepas dan tempel view.
- Broadcast Group Room dan Mode Estafet juga memakai view persisten
  yang sama, jadi tidak ada lagi pembuatan view ulang tiap giliran:
  lebih cepat, dan obrolan tugas / estafet nyambung di halaman yang
  sama.
- **Harga yang dibayar: RAM.** View yang tetap hidup memakan RAM
  Chromium per tab yang pernah dibuka, lebih besar dari DeepSleep
  lama. Rinciannya dan saran jumlah akun untuk RAM 8 GB ada di
  batasan (d).

## Cara pakai

1. Pasang Node.js LTS dari nodejs.org (sekali saja).
2. Ekstrak ZIP proyek ini.
3. Klik dua kali `Jalankan.bat`. Pertama kali akan memasang bahan
   (`npm install`) lalu menjalankan aplikasi (`npm start`).
4. Klik akun di kiri, login muse.ai di tabnya. Ulangi per akun.
5. Buka panel **Group Room** dari toolbar untuk mengirim perintah ke
   banyak akun sekaligus.

Detail langkah ada di `INSTAL.txt`.

## Teknologi

- Electron 33 (Chromium + Node dalam satu aplikasi desktop)
- Tanpa framework UI: HTML + CSS + JavaScript vanilla di renderer
- Main process: `main.js`, jembatan aman: `preload.js`
  (`contextIsolation` aktif, `nodeIntegration` mati)

## Struktur file

```
package.json    -> nama proyek, skrip start, devDependency electron
main.js         -> main process: jendela, akun, view per akun, IPC,
                   skrip pengisian prompt, broadcast
preload.js      -> window.hubAPI untuk renderer
index.html      -> layout: sidebar akun, toolbar, Group Room, viewHost
renderer.js     -> logika UI dan pelaporan bounds view ke main
style.css       -> tema gelap Muse Holder (ungu #7B61FF ke biru #3D8BFF)
Jalankan.bat    -> menjalankan aplikasi di Windows
INSTAL.txt      -> panduan pasang bahasa Indonesia sederhana
README.md       -> file ini
```

## Batasan jujur tahap 1

**(a) Kirim prompt otomatis tergantung struktur halaman muse.ai.**
Pengisian prompt mencari kotak chat dengan beberapa fallback
(textarea, contenteditable, editor lexical, role textbox) dan tombol
kirim dari beberapa petunjuk. Kalau muse.ai mengubah struktur
halamannya, mode Isi + Kirim bisa gagal menemukan tombolnya. Mode
**Isi Saja** tetap bisa dipakai: prompt terisi, lalu tekan Enter
manual di tab akun itu.

**(b) HP jadi remote BELUM ada di tahap ini.**
Rencana tahap 2: API lokal di laptop + Tailscale, supaya aplikasi
Holder di HP Zin bisa mengendalikan MuseHub ini dari jauh. Di tahap
1 kendali hanya dari laptop langsung.

**(c) Proxy per akun BELUM ada, itu tahap 3.**
Di tahap 1 semua akun keluar dari IP yang sama, IP internet laptop /
rumah Zin. Proxy atau VPN berbeda per akun direncanakan tahap 3,
seperti fitur proxy per akun di aplikasi contohnya.

**(d) Laptop Celeron RAM 8 GB: jumlah tab yang dibuka menentukan RAM.**
Sejak v1.2.0 view tiap akun yang pernah dibuka tetap hidup selama
aplikasi jalan (model tab Chrome), dan tiap view adalah halaman
Chromium sungguhan yang memakan RAM sendiri-sendiri, sama seperti
tab Chrome. Trade-off-nya disengaja: RAM lebih besar dari model
DeepSleep lama, sebagai gantinya pindah akun instan dan posisi
obrolan tidak hilang. Untuk RAM 8 GB, buka tab akun seperlunya saja,
sekitar 4 sampai 6 akun yang aktif dipakai masih wajar; akun yang
belum pernah dibuka tabnya tidak memakan RAM view sama sekali.
Menutup dan membuka lagi aplikasi melepaskan semua view dari RAM
(sesi login tetap tersimpan di partisi, tidak perlu login ulang).
Jangan broadcast ke 30 akun sekaligus sambil membuka aplikasi berat
lain, karena broadcast akan membuat view semua akun itu hidup.

**(e) Memberi tugas dari Group Room bukan sulap.**
Group Room mengisi (dan bila dipilih, mengirim) teks yang sama ke
halaman chat muse.ai tiap akun. Akun yang belum login akan dilaporkan
gagal dengan pesan kotak chat tidak ketemu. Untuk balasan antar akun
yang saling meneruskan otomatis, pakai **Mode Estafet** di panel yang
sama (lihat bagian Mode Estafet di atas, dengan batasan jujurnya).
