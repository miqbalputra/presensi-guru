# Libur menurut gender

Di **Admin → Hari Libur → Tambah Hari Libur**, pilih tanggal, nama libur, jenis, lalu **Berlaku untuk**: Semua guru, Guru laki-laki saja, atau Guru perempuan saja. Pilihan ini juga tersedia saat mengedit dan menambahkan rentang tanggal. Contoh: pilih Perempuan dan isi nama “Libur setelah rihlah”. Libur berakhir otomatis setelah tanggal/rentang tersebut.

Untuk gender yang dipilih, tanggal itu menjadi **hari libur, bukan hari kerja**: tidak masuk jumlah hari wajib presensi atau pembagi persentase kehadiran, tidak menjadi Alfa, dan presensi guru dinonaktifkan. Kalender/laporan menampilkan Libur. Gender lainnya mengikuti kalender kerja biasa. Guru yang gendernya belum diisi tidak termasuk libur khusus gender; lengkapi data gender terlebih dahulu bila perlu.

Pengingat presensi melalui endpoint `missing-attendance`, webhook, serta GOWA direct mengecualikan guru tersebut. Direktori penerima n8n dan pengingat konfirmasi bulanan juga mengecualikan guru yang libur pada hari pengiriman. Workflow yang disertakan tidak perlu diubah. Pesan yang sudah terkirim atau masuk antrean sebelum perubahan tidak dapat ditarik kembali.

Libur lebih diprioritaskan daripada hari kerja opsional dan override akhir pekan. Laporan dan rekap untuk gender terpilih menampilkan Libur meskipun presensi pernah tersimpan pada tanggal itu, sehingga tidak menambah hari kerja/statistik kehadiran. Data asli tidak dihapus dan tetap tersedia di Edit Presensi. Perubahan tanggal lampau menghitung ulang laporan yang dibuka; snapshot rekap bulanan yang sudah dikonfirmasi tetap menjadi arsip.

Kalender menyimpan satu pengaturan per tanggal. Jika tanggal sudah terdaftar, edit pengaturan tersebut; penyimpanan rentang memperbarui tanggal yang sudah ada. Agenda **Guru Tetap Masuk (Event/Rapat)** berlaku untuk semua guru dan tidak dapat digabungkan dengan libur khusus gender.

Deploy frontend dan backend bersama. Migrasi backend `010_gender_holidays.sql` menambahkan kolom `holidays.target_gender` dengan nilai kosong untuk semua guru; data hari libur lama tetap berlaku bagi semua guru. Migrasi berjalan saat backend dimulai. Implementasi menggunakan backend Go/REST v1; source PHP lama untuk rollback tidak mendapat fitur baru ini.
