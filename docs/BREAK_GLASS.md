# Prosedur Akun Darurat (*Break-Glass Admin*) — DEM v3.2.0

Dokumen ini mengatur tata kelola akun darurat (*break-glass*) pada aplikasi **Diva Enviro Monitor (DEM)** — PT Diva Kencana Borneo (project Firebase `dkb-emms`).

## 1. Tujuan
Menyediakan jalur pemulihan apabila seluruh dokumen peran admin pada koleksi `/roles/{email}` terhapus, rusak, atau kehilangan sinkronisasi Custom Claims sehingga tidak ada akun lain yang dapat memulihkan matriks peran.

## 2. Akun Terisolasi (`firestore.rules` & `storage.rules`)
Helper `isBreakGlassAdmin()` di `firestore.rules` dibatasi hanya untuk dua email pemulihan resmi:
- `environmentdivakencanaborneo@gmail.com`
- `admin@divaborneo.co.id`

> **Larangan Keras:** Jangan menambahkan email staf harian ke dalam `isBreakGlassAdmin()`. Pengelolaan peran harian wajib dilakukan melalui koleksi `/roles/{email}` dan menu **Manajemen Pengguna / Rekonsiliasi Peran**.

## 3. Pengamanan Wajib Kredensial Break-Glass
1. **MFA / 2FA Wajib Aktif:** Kedua akun Google/Firebase tersebut wajib mengaktifkan *Multi-Factor Authentication* berbasis hardware key atau authenticator aplikasi (bukan SMS saja).
2. **Pemisahan Tugas Harian:** Akun *break-glass* **tidak dipakai** untuk input operasional harian (air limbah, LB3, GRK, atau penerbitan Evidence). Operator/Superintendent/Manager wajib menggunakan akun kerja masing-masing.
3. **Penyimpanan Kredensial Offline:** Kata sandi dan kode pemulihan disimpan terenkripsi/tersegel oleh Manajer Lingkungan & IT Security (prinsip dual-custody).
4. **Pembaruan Password Berkala:** Lakukan rotasi kata sandi setiap 90 hari atau segera setelah akun dipakai untuk insiden pemulihan.

## 4. Prosedur Pemakaian Darurat
1. Catat tiket insiden / berita acara alasan penggunaan akses darurat sebelum login.
2. Masuk menggunakan salah satu akun break-glass melalui Firebase Authentication (Google Sign-In / email terverifikasi + status akun di `/users/{uid}` aktif).
3. Buka menu **Administrasi Sistem -> Rekonsiliasi Peran** untuk memulihkan atau memperbaiki dokumen `/roles/{email}` milik administrator reguler dan memastikan sinkronisasi Custom Claims berjalan (`syncRoleClaim`).
4. Verifikasi log di **Audit Trail Sistem** (`/audit_logs`) bahwa perubahan tercatat dengan lengkap.
5. Logout dari akun break-glass, lakukan rotasi password bila diperlukan, dan tutup tiket pemulihan dengan pengesahan Environment Manager / Direktur Operasional.

## 5. Peninjauan Log Login Bulanan
1. Setiap awal bulan (paling lambat tanggal 5), Environment Manager dan IT Security meninjau aktivitas login akun *break-glass* di Firebase Authentication Console dan koleksi `/audit_logs`.
2. Pastikan tidak ada login akun *break-glass* di luar tiket insiden darurat yang disetujui. Setiap login tanpa tiket insiden wajib diperlakukan sebagai insiden keamanan (rotasi kredensial segera dan cabut sesi aktif).

## 6. Rencana Migrasi ke Akun Domain Perusahaan & Custom Claims
1. Seluruh administrator harian wajib bermigrasi dari akun email publik ke akun Google Workspace domain perusahaan (`@divaborneo.co.id`).
2. Aktifkan flag `roleClaims: true` di `app_meta/feature_flags` agar peran admin diotorisasi melalui Firebase Auth Custom Claims + `/roles/{email}` di domain perusahaan.
3. Setelah minimal 2 administrator reguler di `@divaborneo.co.id` terverifikasi aktif dengan MFA dan `roleClaims`, hapus email non-domain perusahaan (`environmentdivakencanaborneo@gmail.com`) dari `isBreakGlassAdmin()` pada revisi `firestore.rules` dan `storage.rules` berikutnya sehingga akun pemulihan tunggal berada penuh di domain perusahaan yang terkendali IT PT DKB.
