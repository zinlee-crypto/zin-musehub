# Zin MuseHub (Desktop, Tahap 1)

Zin MuseHub adalah aplikasi desktop Electron untuk mengelola banyak akun Muse dalam satu jendela. Setiap akun berjalan dengan sesi loginnya sendiri yang terpisah, jadi Zin bisa berpindah akun tanpa login ulang. Ada juga Group Room untuk mengirim satu perintah ke banyak akun sekaligus.

## Fitur tahap 1

- Daftar akun bawaan: Nuwa, Aitara, Leonor, dan Muse Kek Kontol, lengkap dengan peran masing-masing; akun baru bisa ditambah dan dihapus dari dalam aplikasi.
- Sesi persisten per akun: login tiap akun tersimpan terpisah dan tetap ada walau aplikasi ditutup.
- DeepSleep ringan: hanya tab akun yang sedang aktif yang menempel di jendela, tab akun lain dihancurkan untuk menghemat RAM tanpa menghilangkan loginnya.
- Group Room: kirim satu perintah ke akun-akun terpilih, dengan mode Isi Saja atau Isi + Kirim, plus log hasil pengiriman per akun.

## Menjalankan

```bash
npm install
npm start
```

Untuk membuat file EXE portable Windows:

```bash
npm run dist
```

Hasilnya ada di folder `dist/` dan bisa dijalankan langsung dengan klik dua kali, tanpa memasang Node.js.

## Batasan

- Kendali jarak jauh dari HP (tahap 2) belum ada.
- Proxy per akun (tahap 3) belum ada.
