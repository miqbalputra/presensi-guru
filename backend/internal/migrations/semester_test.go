package migrations

import (
	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	"testing"
)

func TestSemesterPreservesHistory(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	conn, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	conn.SetMaxOpenConns(1)
	migrate := func() {
		t.Helper()
		if err := Run(db); err != nil {
			t.Fatal(err)
		}
	}
	migrate()
	exec := func(q string) {
		t.Helper()
		if err := db.Exec(q).Error; err != nil {
			t.Fatal(err)
		}
	}
	exec("DELETE FROM schema_migrations WHERE version='012_january_2027_break'")
	exec("DELETE FROM holidays WHERE substr(tanggal,1,10) BETWEEN '2027-01-01' AND '2027-01-03'")
	exec("INSERT INTO holidays(tanggal,nama,is_workday) VALUES ('2027-01-01','Rapat',1)")
	exec("INSERT INTO attendance_logs(user_id,tanggal,status) VALUES (7,'2026-12-31','hadir'),(7,'2027-01-02','izin')")
	exec("INSERT INTO monthly_attendance_confirmations(user_id,period_start,period_end,status,snapshot) VALUES(7,'2026-12-01','2026-12-31','confirmed','{}')")
	migrate()
	migrate()
	for _, q := range []string{
		"SELECT count(*) FROM holidays WHERE nama='Rapat' AND is_workday=1 AND tanggal='2027-01-01'",
		"SELECT count(*) FROM holidays WHERE nama='Libur semester' AND substr(tanggal,1,10)='2027-01-03'",
		"SELECT count(*) FROM attendance_logs WHERE user_id=7 AND tanggal='2026-12-31' AND status='hadir'",
		"SELECT count(*) FROM attendance_logs a LEFT JOIN holidays h ON substr(h.tanggal,1,10)=a.tanggal WHERE a.user_id=7 AND a.tanggal='2027-01-02' AND a.status='izin' AND h.id IS NULL",
		"SELECT count(*) FROM monthly_attendance_confirmations WHERE user_id=7 AND status='confirmed' AND snapshot='{}' AND period_start='2026-12-01'",
	} {
		var n int
		if err := db.Raw(q).Scan(&n).Error; err != nil || n != 1 {
			t.Fatalf("%s got %d: %v", q, n, err)
		}
	}
}
