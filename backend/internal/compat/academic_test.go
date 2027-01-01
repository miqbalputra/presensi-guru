package compat

import "testing"

func TestAcademicYear(t *testing.T) {
	key := "academic_year_2026"
	if !validAcademicYear(key, `["2026-07-01","2026-12-31","2027-01-04","2027-06-30"]`) {
		t.Fatal("valid calendar rejected")
	}
	for _, dates := range []string{`["2026-07-01","2027-01-04","2027-01-04","2027-06-30"]`, `["2026-07-01","2026-12-31","2027-01-04","2027-07-01"]`, "[]"} {
		if validAcademicYear(key, dates) {
			t.Fatal(dates)
		}
	}
}
