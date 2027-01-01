package compat

import (
	"encoding/json"
	"strconv"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/griyaquran/geopresensi/backend/internal/httpx"
	"github.com/griyaquran/geopresensi/backend/internal/models"
)

func validAcademicYear(key, value string) bool {
	year, err := strconv.Atoi(strings.TrimPrefix(key, "academic_year_"))
	if err != nil || year < 2000 || year > 2099 || key != "academic_year_"+strconv.Itoa(year) {
		return false
	}
	var dates []string
	if json.Unmarshal([]byte(value), &dates) != nil || len(dates) != 4 {
		return false
	}
	for i, date := range dates {
		if _, err := time.Parse("2006-01-02", date); err != nil {
			return false
		}
		if i > 0 && (date < dates[i-1] || i == 2 && date == dates[i-1]) {
			return false
		}
	}
	return dates[0] >= strconv.Itoa(year)+"-07-01" && dates[3] <= strconv.Itoa(year+1)+"-06-30"
}

func (h *Handler) ihsanArchive(c *fiber.Ctx) error {
	now := monthlyConfirmationNow().In(appLocation(h))
	start, err := time.ParseInLocation("2006-01", c.Query("month"), now.Location())
	if err != nil || start.AddDate(0, 1, 0).After(now) {
		return invalid(c, "Pilih bulan yang sudah selesai")
	}
	var records []models.MonthlyAttendanceConfirmation
	if err := monthlyConfirmationPeriodScope(h.db, start).Order("user_id").Find(&records).Error; err != nil {
		return err
	}
	result := []fiber.Map{}
	for _, r := range records {
		if !monthlyConfirmationIsConfirmed(r.Status) || supersededConfirmation(r, now) {
			continue
		}
		var data struct {
			Teacher fiber.Map
			Summary fiber.Map
			Rows    []fiber.Map
		}
		if r.Snapshot == nil || json.Unmarshal([]byte(*r.Snapshot), &data) != nil || data.Teacher == nil || data.Summary == nil || len(data.Rows) != start.AddDate(0, 1, -1).Day() {
			return httpx.Error(c, 409, "INCOMPLETE_ARCHIVE", "Arsip konfirmasi tidak lengkap. Periksa rekap sebelum ekspor.")
		}
		result = append(result, fiber.Map{"teacher": data.Teacher, "summary": data.Summary, "rows": data.Rows, "confirmedAt": r.ConfirmedAt, "status": r.Status})
	}
	return httpx.Success(c, "Rekap terkonfirmasi", result)
}
