package compat

import (
	"errors"
	"time"

	"github.com/griyaquran/geopresensi/backend/internal/models"
	"gorm.io/gorm"
)

// Directory and monthly reminders also respect dated holidays. Daily attendance
// reminders use isWorkday, which additionally checks weekends and teacher leave.
func (h *Handler) reminderHoliday(date time.Time) (models.Holiday, error) {
	date = dateOnly(date)
	var holiday models.Holiday
	err := h.db.Where("tanggal >= ? AND tanggal < ? AND is_workday = ?", date, date.AddDate(0, 0, 1), false).First(&holiday).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return models.Holiday{}, nil
	}
	return holiday, err
}
