INSERT INTO holidays (tanggal, nama, jenis, is_workday, target_gender, jam_masuk_khusus)
VALUES ('2026-12-31', 'Rapat Guru', 'sekolah', 1, '', NULL)
ON DUPLICATE KEY UPDATE nama = 'Rapat Guru', jenis = 'sekolah',
    is_workday = 1, target_gender = '', jam_masuk_khusus = NULL;

UPDATE holidays
SET jam_masuk_khusus = COALESCE(
    (SELECT NULLIF(TRIM(setting_value), '') FROM settings WHERE setting_key = 'jam_masuk_normal'),
    '07:20'
)
WHERE tanggal = '2026-12-31';
