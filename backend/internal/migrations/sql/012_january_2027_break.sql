INSERT INTO holidays (tanggal, nama, jenis, is_workday, target_gender)
SELECT days_to_add.dt, 'Libur semester', 'sekolah', 0, ''
FROM (
    SELECT '2027-01-01' AS dt
    UNION ALL SELECT '2027-01-02'
    UNION ALL SELECT '2027-01-03'
) AS days_to_add
LEFT JOIN holidays h ON h.tanggal = days_to_add.dt
WHERE h.id IS NULL
  AND NOT EXISTS (SELECT 1 FROM attendance_logs a WHERE a.tanggal = days_to_add.dt);
