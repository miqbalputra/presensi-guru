package compat

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/griyaquran/geopresensi/backend/internal/auth"
	"github.com/griyaquran/geopresensi/backend/internal/models"
)

func TestGenderHolidayCalendarReportsAndReminders(t *testing.T) {
	for _, target := range []string{"Perempuan", "Laki-laki"} {
		t.Run(target, func(t *testing.T) {
			h := leaveTestHandler(t)
			if err := h.db.AutoMigrate(&models.PengaturanHarian{}, &models.AttendanceRevisionRequest{}); err != nil {
				t.Fatal(err)
			}
			date := dateOnly(time.Now().In(appLocation(h)))
			if err := h.db.Create(&models.Setting{Key: "weekend_workday_enabled", Value: "1"}).Error; err != nil {
				t.Fatal(err)
			}
			users := []models.User{
				{Username: "female", Nama: "Guru Perempuan", Role: "guru", JenisKelamin: pointerString("Perempuan"), Email: pointerString("female@gmail.com"), CreatedAt: date.AddDate(-1, 0, 0)},
				{Username: "male", Nama: "Guru Laki-laki", Role: "guru", JenisKelamin: pointerString("Laki-laki"), Email: pointerString("male@gmail.com"), CreatedAt: date.AddDate(-1, 0, 0)},
				{Username: "unknown", Nama: "Gender belum diisi", Role: "guru", CreatedAt: date.AddDate(-1, 0, 0)},
			}
			if err := h.db.Create(&users).Error; err != nil {
				t.Fatal(err)
			}
			holiday := models.Holiday{Tanggal: date, Nama: "Libur setelah rihlah", Jenis: "sekolah", TargetGender: target}
			if err := h.db.Create(&holiday).Error; err != nil {
				t.Fatal(err)
			}
			calendar, err := h.loadWorkdayCalendar(date, date.AddDate(0, 0, 1))
			if err != nil {
				t.Fatal(err)
			}
			app := fiber.New()
			app.Get("/users", h.n8nGuru)
			app.Get("/check", func(c *fiber.Ctx) error { return h.checkDate(c, date.Format("2006-01-02")) })
			var current models.User
			app.Use(func(c *fiber.Ctx) error {
				c.Locals("db", h.db)
				c.Locals("authClaims", &auth.Claims{UserID: current.ID, Role: "guru"})
				return c.Next()
			})
			app.Get("/home", h.guruHome)
			app.Get("/workdays", h.teacherWorkdays)
			app.Get("/colleagues", h.statusRekan)
			app.Post("/attendance", func(c *fiber.Ctx) error {
				return h.createAttendance(c, &auth.Claims{UserID: current.ID, Role: "guru"}, map[string]any{"status": "izin"})
			})
			request := func(path string) map[string]any {
				t.Helper()
				res, err := app.Test(httptest.NewRequest("GET", path, nil))
				if err != nil {
					t.Fatal(err)
				}
				defer res.Body.Close()
				var payload map[string]any
				if err := json.NewDecoder(res.Body).Decode(&payload); err != nil || res.StatusCode != 200 {
					t.Fatalf("%s: %d, %+v, %v", path, res.StatusCode, payload, err)
				}
				return payload
			}
			for _, user := range users {
				current = user
				onHoliday := holiday.AppliesTo(user)
				workday, optional, err := h.isWorkday(user, date)
				if err != nil || workday == onHoliday || optional {
					t.Fatalf("live workday for %s: %v/%v/%v", user.Username, workday, optional, err)
				}
				cachedWorkday, _ := calendar.isWorkday(user, date)
				if cachedWorkday != workday {
					t.Fatal("cached and live calendars disagree")
				}
				if nextWorkday, _ := calendar.isWorkday(user, date.AddDate(0, 0, 1)); !nextWorkday {
					t.Fatal("one-day holiday continued into the next date")
				}
				report, err := h.buildTeacherAttendanceReport(user, date, date)
				if err != nil {
					t.Fatal(err)
				}
				wantCount, wantStatus := 1, "alfa"
				if onHoliday {
					wantCount, wantStatus = 0, "libur"
				}
				summary := report["summary"].(fiber.Map)
				rows := report["rows"].([]fiber.Map)
				if summary["total_hari"] != wantCount || summary["alfa"] != wantCount || len(rows) != 1 || rows[0]["status"] != wantStatus {
					t.Fatalf("wrong report for %s: %+v", user.Username, report)
				}
				for _, path := range []string{"/home", "/check?jenis_kelamin=" + url.QueryEscape(stringPointerValue(user.JenisKelamin))} {
					data := request(path)["data"].(map[string]any)
					if path == "/home" {
						data = data["holiday"].(map[string]any)
					}
					if data["isHoliday"] != onHoliday || data["isWorkday"] == onHoliday || (!onHoliday && data["holidayName"] != "") {
						t.Fatalf("%s applies holiday to wrong teacher: %+v", path, data)
					}
				}
				workdays := request("/workdays?start_date=" + date.Format("2006-01-02") + "&end_date=" + date.Format("2006-01-02"))["data"].(map[string]any)
				if workdays["total_workdays"] != float64(wantCount) {
					t.Fatalf("holiday counted as workday: %+v", workdays)
				}
				if onHoliday {
					res, err := app.Test(httptest.NewRequest("POST", "/attendance", nil))
					if err != nil {
						t.Fatal(err)
					}
					res.Body.Close()
					if res.StatusCode != 409 {
						t.Fatalf("attendance on holiday accepted: %d", res.StatusCode)
					}
				}
			}
			missing, err := h.missingTeachers(date.Format("2006-01-02"))
			if err != nil || len(missing) != 2 {
				t.Fatalf("daily reminder count: %+v / %v", missing, err)
			}
			aggregate, err := h.analyticsPeriod(users, date, date, date)
			if err != nil || aggregate.Summary.TotalHariKerja != 2 || aggregate.Summary.Alfa != 2 {
				t.Fatalf("holiday counted in analytics workdays/Alfa: %+v / %v", aggregate.Summary, err)
			}
			for _, recipient := range missing {
				for _, user := range users {
					if holiday.AppliesTo(user) && recipient["id"] == user.ID {
						t.Fatalf("teacher on holiday still receives reminder: %+v", recipient)
					}
				}
			}
			directory := request("/users")["data"].([]any)
			if len(directory) != 2 {
				t.Fatalf("directory reminder recipients: %+v", directory)
			}
			for _, entry := range directory {
				if entry.(map[string]any)["jenisKelamin"] == target {
					t.Fatal("directory includes teacher on holiday")
				}
			}
			colleagues := request("/colleagues")["data"].(map[string]any)["items"].([]any)
			for _, entry := range colleagues {
				item := entry.(map[string]any)
				want := "belum"
				if item["nama"] == "Guru "+target {
					want = "libur"
				}
				if item["statusFinal"] != want {
					t.Fatalf("wrong colleague holiday status: %+v", item)
				}
			}
			// A holiday remains non-workday even if an optional day, weekend
			// override, or attendance log already exists on that date.
			var holidayUser models.User
			for _, user := range users {
				if holiday.AppliesTo(user) {
					holidayUser = user
				}
			}
			for _, row := range []any{
				&models.OptionalWorkday{Tanggal: date, Nama: "Opsional"},
				&models.WeekendOverride{UserID: holidayUser.ID, Tanggal: date, IsWorkday: true},
				&models.AttendanceLog{UserID: holidayUser.ID, Tanggal: date, Status: "hadir"},
			} {
				if err := h.db.Create(row).Error; err != nil {
					t.Fatal(err)
				}
			}
			calendar, err = h.loadWorkdayCalendar(date, date)
			if err != nil {
				t.Fatal(err)
			}
			if workday, optional, err := h.isWorkday(holidayUser, date); err != nil || workday || optional {
				t.Fatalf("holiday became optional/workday: %v/%v/%v", workday, optional, err)
			}
			if workday, optional, _ := journalReportDayType(calendar, holidayUser, date, map[string]models.WeekendOverride{date.Format("2006-01-02"): {IsWorkday: true}}); workday || optional {
				t.Fatal("report classified holiday as optional/workday")
			}
			report, err := h.buildTeacherAttendanceReport(holidayUser, date, date)
			if err != nil || report["summary"].(fiber.Map)["total_hari"] != 0 || report["summary"].(fiber.Map)["hadir"] != 0 {
				t.Fatalf("holiday attendance inflated workdays: %+v / %v", report, err)
			}
			if report["rows"].([]fiber.Map)[0]["status"] != "libur" {
				t.Fatal("holiday snapshot could still count attendance as work")
			}
			snapshotRows := []map[string]any{map[string]any(report["rows"].([]fiber.Map)[0])}
			performance, err := h.monthlyPerformanceSummary(holidayUser, snapshotRows)
			if err != nil || performance.Summary["hariKerja"] != 0 || performance.Summary["hadir"] != 0 {
				t.Fatalf("holiday counted in monthly performance: %+v / %v", performance.Summary, err)
			}
			var logCount int64
			h.db.Model(&models.AttendanceLog{}).Where("user_id = ?", holidayUser.ID).Count(&logCount)
			if logCount != 1 {
				t.Fatal("original attendance was deleted by holiday")
			}
		})
	}
}

func TestGenderHolidayMonthlyReminderExclusion(t *testing.T) {
	h := leaveTestHandler(t)
	if err := h.db.AutoMigrate(&models.MonthlyAttendanceConfirmation{}); err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, time.November, 1, 9, 0, 0, 0, appLocation(h))
	previousClock := monthlyConfirmationNow
	monthlyConfirmationNow = func() time.Time { return now }
	t.Cleanup(func() { monthlyConfirmationNow = previousClock })
	for _, gender := range []string{"Laki-laki", "Perempuan"} {
		user := models.User{Username: gender, Nama: gender, Role: "guru", JenisKelamin: pointerString(gender), Email: pointerString("guru@gmail.com"), CreatedAt: now.AddDate(-1, 0, 0)}
		if err := h.db.Create(&user).Error; err != nil {
			t.Fatal(err)
		}
	}
	holiday := models.Holiday{Tanggal: dateOnly(now), Nama: "Rihlah", Jenis: "sekolah", TargetGender: "Perempuan"}
	if err := h.db.Create(&holiday).Error; err != nil {
		t.Fatal(err)
	}
	app := fiber.New()
	app.Get("/reminders", h.n8nMonthlyConfirmationReminders)
	check := func(want int) {
		t.Helper()
		res, err := app.Test(httptest.NewRequest("GET", "/reminders", nil))
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var payload struct {
			Data struct {
				Total int
				Data  []struct{ Nama string }
			}
		}
		if err := json.NewDecoder(res.Body).Decode(&payload); err != nil || res.StatusCode != 200 || payload.Data.Total != want || len(payload.Data.Data) != want {
			t.Fatalf("monthly reminders: %d %+v / %v", res.StatusCode, payload, err)
		}
		if want == 1 && payload.Data.Data[0].Nama != "Laki-laki" {
			t.Fatal("female teacher received monthly reminder on holiday")
		}
	}
	check(1)
	if err := h.db.Model(&holiday).Update("target_gender", "").Error; err != nil {
		t.Fatal(err)
	}
	check(0)
	if err := h.db.Delete(&holiday).Error; err != nil {
		t.Fatal(err)
	}
	check(2)
}

func TestGenderHolidayAdminValidationAndScopeUpdates(t *testing.T) {
	h := leaveTestHandler(t)
	app := fiber.New()
	app.All("/calendar", func(c *fiber.Ctx) error {
		c.Locals("authClaims", &auth.Claims{UserID: 1, Role: c.Get("X-Test-Role", "admin")})
		return h.holidays(c)
	})
	request := func(method, body, role string, want int) map[string]any {
		t.Helper()
		r := httptest.NewRequest(method, "/calendar", strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("X-Test-Role", role)
		res, err := app.Test(r)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var payload map[string]any
		raw, err := io.ReadAll(res.Body)
		if err != nil || res.StatusCode != want {
			t.Fatalf("%s: %d, %s / %v", method, res.StatusCode, raw, err)
		}
		if want < 400 {
			if err := json.Unmarshal(raw, &payload); err != nil {
				t.Fatal(err)
			}
		}
		return payload
	}
	base := `"tanggal":"2026-11-12","nama":"Rihlah","jenis":"sekolah"`
	request("POST", `{`+base+`,"target_gender":"Perempuan"}`, "guru", 403)
	for _, scope := range []string{`"female"`, `false`, `null`} {
		request("POST", `{`+base+`,"target_gender":`+scope+`}`, "admin", 400)
	}
	request("POST", `{`+base+`,"target_gender":"Perempuan","isWorkday":1,"jamMasukKhusus":"07:00"}`, "admin", 400)
	request("POST", `{`+base+`,"target_gender":"Perempuan"}`, "admin", 200)
	rows := request("GET", "", "admin", 200)["data"].([]any)
	row := rows[0].(map[string]any)
	if row["target_gender"] != "Perempuan" || row["is_workday"] != false || row["tanggal"] != "2026-11-12" {
		t.Fatalf("scope missing from calendar JSON: %+v", row)
	}
	id := int(row["id"].(float64))
	// Old clients omitting the field must not broaden an existing scoped day.
	request("PUT", fmt.Sprintf(`{"id":%d,%s}`, id, base), "admin", 200)
	var saved models.Holiday
	if err := h.db.First(&saved, id).Error; err != nil || saved.TargetGender != "Perempuan" {
		t.Fatalf("scope lost on update: %+v / %v", saved, err)
	}
	request("PUT", fmt.Sprintf(`{"id":%d,%s,"targetGender":"Laki-laki"}`, id, base), "admin", 200)
	request("PUT", fmt.Sprintf(`{"id":%d,%s,"target_gender":""}`, id, base), "admin", 200)
	if err := h.db.First(&saved, id).Error; err != nil || saved.TargetGender != "" || !saved.AppliesTo(models.User{}) {
		t.Fatalf("could not restore all-teacher scope: %+v / %v", saved, err)
	}
	request("POST", `{"start_date":"2026-11-16","end_date":"2026-11-17","nama":"Rihlah","jenis":"sekolah","target_gender":"Perempuan"}`, "admin", 200)
	var count int64
	h.db.Model(&models.Holiday{}).Where("target_gender = ?", "Perempuan").Count(&count)
	if count != 2 {
		t.Fatalf("range scope count = %d, want 2", count)
	}
}
