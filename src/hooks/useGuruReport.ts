import { useState, useEffect, useCallback } from 'react'
import { formatDateForInput, getWorkdayDates, holidayAppliesToGender } from '../utils/dateUtils'
import {
  presensiAPI,
  holidaysAPI,
  settingsAPI,
  weekendOverridesAPI,
  optionalWorkdaysAPI,
  teacherWorkdaysAPI,
  teachersWorkdaysAPI,
} from '../services/api'

/**
 * useGuruReport — shared report logic used by both Admin "Download Laporan"
 * and Guru "Statistik" so they always show identical data.
 *
 * Given a teacher (guru) id + date range, it loads all supporting data
 * (holidays, settings, weekend overrides, optional workdays, backend workdays)
 * and computes the same report rows & summary as the admin report. In the
 * guru context, the server-calculated workday endpoint supplies the restricted
 * operational calendar data for that teacher.
 *
 * @param {Object}   guru        - guru object ({ id, jenisKelamin, ... }) or null
 * @param {string}   startDate   - yyyy-mm-dd
 * @param {string}   endDate     - yyyy-mm-dd
 * @param {Object}   [options]
 * @param {boolean}  [options.allGuru=false] - when true, load ALL presensi logs
 *                                   (admin context); when false, only the guru's
 *                                   own logs are fetched (lighter for teachers).
 */
export function useGuruReport(guru, startDate, endDate, options: { allGuru?: boolean } = {}) {
  const { allGuru = false } = options

  const [attendanceLogs, setAttendanceLogs] = useState<any[]>([])
  const [holidays, setHolidays] = useState<any[]>([])
  const [settings, setSettings] = useState<Record<string, any>>({
    weekend_workday_enabled: '0',
    saturday_male_workday_enabled: '0',
    saturday_female_workday_enabled: '0',
    sunday_male_workday_enabled: '0',
    sunday_female_workday_enabled: '0',
  })
  const [overrides, setOverrides] = useState<any[]>([])
  const [optionalWorkdays, setOptionalWorkdays] = useState<any[]>([])
  const [workdaysCache, setWorkdaysCache] = useState<Record<string, any>>({})
  const [leaveDatesCache, setLeaveDatesCache] = useState<Record<string, string[]>>({})
  const [baseLoading, setLoading] = useState(true)
  const [periodLoading, setPeriodLoading] = useState(true)
  const [baseError, setBaseError] = useState('')
  const [periodError, setPeriodError] = useState('')
  const [revision, setRevision] = useState(0)
  const retry = useCallback(() => setRevision((value) => value + 1), [])

  // ── Load base data (holidays, settings, presensi) ──────────────────────────
  useEffect(() => {
    let cancelled = false
    async function loadBase() {
      try {
        setLoading(true)
        setBaseError('')
        const presFilters = allGuru ? {} : { user_id: guru?.id }
        const [presensiResponse, holidaysResponse, settingsResponse] = await Promise.all([
          presensiAPI.getAll(presFilters),
          holidaysAPI.getAll(),
          settingsAPI.getAll(),
        ])
        if (cancelled) return
        setAttendanceLogs(presensiResponse.data || [])
        setHolidays(holidaysResponse.data || [])
        setSettings((prev) => ({ ...prev, ...(settingsResponse.data || {}) }))
      } catch (error) {
        if (!cancelled) setBaseError(error.message || 'Data laporan belum dapat dimuat.')
        console.error('useGuruReport: failed to load base data:', error)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    loadBase()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guru?.id, allGuru, revision])

  // ── Load period-dependent data (overrides, optional workdays, workdays) ───
  // Untuk guru (allGuru=false): gunakan teacherWorkdaysAPI (singular) yang
  // dapat diakses guru. Untuk admin (allGuru=true): gunakan teachersWorkdaysAPI
  // (bulk) yang butuh auth admin.
  useEffect(() => {
    let cancelled = false
    async function loadPeriod() {
      if (!startDate || !endDate) { setPeriodLoading(false); return }
      setPeriodError('')
      if (startDate > endDate) { setPeriodError('Tanggal awal tidak boleh melewati tanggal akhir.'); setPeriodLoading(false); return }
      setPeriodLoading(true)
      try {
        if (allGuru) {
          // Admin context: bulk API untuk semua guru + override admin.
          const [overridesResponse, optionalResponse, allResponse] = await Promise.all([
            weekendOverridesAPI.getAll({ start_date: startDate, end_date: endDate }),
            optionalWorkdaysAPI.getAll({ start_date: startDate, end_date: endDate }),
            teachersWorkdaysAPI.getAll(startDate, endDate),
          ])
          if (cancelled) return
          setOverrides(overridesResponse.data || [])

          const optionalDates = (optionalResponse.data || []).map((o) => String(o.tanggal || o).slice(0, 10))
          setOptionalWorkdays(
            optionalDates.length > 0 ? optionalDates : allResponse.data?.optional_dates || []
          )

          const newCache: Record<string, any> = {}
          const newLeaveCache: Record<string, string[]> = {}
          if (allResponse.data?.teachers) {
            Object.values(allResponse.data.teachers as Record<string, any>).forEach((t: any) => {
              newCache[`${t.user_id}_${startDate}_${endDate}`] = t.workday_dates || []
              newLeaveCache[`${t.user_id}_${startDate}_${endDate}`] = t.leave_dates || []
            })
          }
          setWorkdaysCache(newCache)
          setLeaveDatesCache(newLeaveCache)
        } else {
          // Guru context hanya memakai kalender hasil perhitungan server untuk
          // dirinya sendiri. Endpoint optional-workdays dan weekend-overrides
          // memang dibatasi untuk admin/kepala sekolah.
          const userId = guru?.id
          if (!userId) return
          const workdaysResponse = await teacherWorkdaysAPI.getWorkdays(userId, startDate, endDate)
          if (cancelled) return

          const userOverrides = (workdaysResponse.data?.breakdown || [])
            .filter((d) => d.override)
            .map((d) => ({ ...d.override, tanggal: d.tanggal, user_id: userId }))
          setOverrides(userOverrides)

          setOptionalWorkdays(workdaysResponse.data?.optional_dates || [])

          const newCache: Record<string, any> = {}
          newCache[`${userId}_${startDate}_${endDate}`] = workdaysResponse.data?.workday_dates || []
          setLeaveDatesCache({ [`${userId}_${startDate}_${endDate}`]: workdaysResponse.data?.leave_dates || [] })
          setWorkdaysCache(newCache)
        }
      } catch (error) {
        if (!cancelled) setPeriodError(error.message || 'Hari kerja untuk periode ini belum dapat dimuat.')
        console.error('useGuruReport: failed to load period data:', error)
      } finally {
        if (!cancelled) setPeriodLoading(false)
      }
    }
    loadPeriod()
    return () => {
      cancelled = true
    }
  }, [startDate, endDate, allGuru, guru?.id, revision])

  const getGender = useCallback((g) => g?.jenisKelamin || g?.jenis_kelamin || '', [])

  const getOptionalDates = useCallback((g) => {
    const leaveDates = new Set(leaveDatesCache[`${g.id}_${startDate}_${endDate}`] || [])
    const holidayDates = new Set(holidays.filter(h => Number(h.is_workday) !== 1 && holidayAppliesToGender(h, getGender(g))).map(h => h.tanggal))
    return optionalWorkdays.filter(date => !leaveDates.has(date) && !holidayDates.has(date))
  }, [optionalWorkdays, holidays, getGender, leaveDatesCache, startDate, endDate])

  const getRangeWorkdays = useCallback(
    (g = null) => {
      if (g?.id) {
        const cached = workdaysCache[`${g.id}_${startDate}_${endDate}`]
        if (cached) return cached
      }
      return getWorkdayDates(startDate, endDate, holidays, {
        weekendWorkdayEnabled: settings.weekend_workday_enabled,
        saturday_male_workday_enabled: settings.saturday_male_workday_enabled,
        saturday_female_workday_enabled: settings.saturday_female_workday_enabled,
        sunday_male_workday_enabled: settings.sunday_male_workday_enabled,
        sunday_female_workday_enabled: settings.sunday_female_workday_enabled,
        gender: getGender(g),
      })
    },
    [workdaysCache, startDate, endDate, holidays, settings, getGender]
  )

  const getUserOverrides = useCallback((guruId) => {
    return new Map(
      (overrides || [])
        .filter((o) => {
          const overrideUserId = o.user_id || o.userId
          return String(overrideUserId) === String(guruId)
        })
        .map((o) => [o.tanggal, o.is_workday == 1])
    )
  }, [overrides])

  const getGuruLogsInRange = useCallback(
    (guruId) => {
      return attendanceLogs.filter((log) => {
        if (String(log.userId) !== String(guruId)) return false
        return log.tanggal >= startDate && log.tanggal <= endDate
      })
    },
    [attendanceLogs, startDate, endDate]
  )

  // Hari kerja yang dihitung sebagai riwayat/statistik hanya sampai hari ini.
  // Jika periode laporan melewati tanggal hari ini, tanggal kerja masa depan
  // tidak boleh muncul sebagai Alfa.
  const getRelevantDates = useCallback((g) => {
    const todayStr = formatDateForInput(new Date())
    const optional = new Set(getOptionalDates(g))
    return getRangeWorkdays(g).filter((date) => date <= todayStr && !optional.has(date))
  }, [getRangeWorkdays, getOptionalDates])

  const getGuruSummary = useCallback(
    (guruId, guruObj = null) => {
      const sourceGuru = guruObj || guru
      const g = sourceGuru && String(sourceGuru.id) === String(guruId) ? sourceGuru : { id: guruId, jenisKelamin: getGender(sourceGuru) }
      const relevantDates = getRelevantDates(g)
      const workdaySet = new Set(relevantDates)
      const optionalSet = new Set(getOptionalDates(g))
      const guruLogs = getGuruLogsInRange(guruId)

      const workdayLogs = guruLogs.filter((l) => workdaySet.has(l.tanggal))
      const optionalLogs = guruLogs.filter((l) => optionalSet.has(l.tanggal))
      const optionalHadir = optionalLogs.filter(
        (l) => l.status === 'hadir' || l.status === 'hadir_terlambat' || l.status === 'hadir_izin_terlambat'
      ).length

      const totalHari = relevantDates.length + optionalHadir
      const hadir =
        workdayLogs.filter(
          (l) => l.status === 'hadir' || l.status === 'hadir_terlambat' || l.status === 'hadir_izin_terlambat'
        ).length + optionalHadir
      const izin = workdayLogs.filter((l) => l.status === 'izin').length
      const sakit = workdayLogs.filter((l) => l.status === 'sakit').length
      const alfa = Math.max(relevantDates.length - workdayLogs.length, 0)
      const persentase = totalHari > 0 ? ((hadir / totalHari) * 100).toFixed(1) : 0

      return { guruLogs: [...workdayLogs, ...optionalLogs], totalHari, hadir, izin, sakit, alfa, persentase }
    },
    [guru, getRelevantDates, getOptionalDates, getGuruLogsInRange, getGender]
  )

  const getGuruReportRows = useCallback(
    (guruId, guruObj = null) => {
      const sourceGuru = guruObj || guru
      const g = sourceGuru && String(sourceGuru.id) === String(guruId) ? sourceGuru : { id: guruId, jenisKelamin: getGender(sourceGuru) }
      const logsByDate = new Map(getGuruLogsInRange(guruId).map((log) => [log.tanggal, log]))
      const userOverrides = getUserOverrides(g.id)
      const optionalDates = getOptionalDates(g)
      const optionalSet = new Set(optionalDates)

      // Bangun map hari libur (non-workday) untuk ditampilkan sebagai 'Libur'
      const holidayByDate = new Map()
      holidays.forEach((h) => {
        const isWorkdayHoliday = Number(h.is_workday) === 1
        if (!isWorkdayHoliday && holidayAppliesToGender(h, getGender(g)) && h.tanggal >= startDate && h.tanggal <= endDate) {
          holidayByDate.set(h.tanggal, h)
        }
      })

      const workdayDates = getRelevantDates(g)
      const leaveDates = (leaveDatesCache[`${guruId}_${startDate}_${endDate}`] || []).filter(date => date <= formatDateForInput(new Date()))
      const leaveSet = new Set(leaveDates)
      const pastOptionalDates = optionalDates.filter((d) => d <= formatDateForInput(new Date()) && d >= startDate && d <= endDate)
      const holidayDates = Array.from(holidayByDate.keys())
      const allDates = Array.from(new Set([...workdayDates, ...leaveDates, ...pastOptionalDates, ...holidayDates])).sort()

      return allDates.map((date) => {
        if (leaveSet.has(date)) return { id: `cuti-${guruId}-${date}`, userId: guruId, tanggal: date, jamMasuk: "-", jamPulang: "-", status: "cuti", keterangan: "Cuti — tidak wajib presensi" }
        const log = logsByDate.get(date)
        const isOverrideOff = userOverrides.has(date) && !userOverrides.get(date)
        const holiday = holidayByDate.get(date)
        if (holiday?.target_gender) {
          return { id: `libur-${guruId}-${date}`, userId: guruId, tanggal: date, jamMasuk: '-', jamPulang: '-', status: 'libur', keterangan: `${holiday.nama || 'Libur'} — tidak presensi` }
        }
        if (log && optionalSet.has(date) && log.status.startsWith('hadir')) {
          return { ...log, status: 'hadir', keterangan: 'Lembur hari opsional · tanpa penalti terlambat atau lupa pulang' }
        }
        if (log && !(optionalSet.has(date) && log.status === 'alfa')) return log
        if (optionalSet.has(date)) {
          return {
            id: `opsional-${guruId}-${date}`,
            tanggal: date,
            jamMasuk: '-',
            jamPulang: '-',
            status: 'libur',
            keterangan: 'Hari kerja opsional (tidak hadir)',
          }
        }
        // Hari libur (non-workday holiday) — tampilkan sebagai Libur
        if (holiday) {
          const namaLibur = holiday.nama || 'Libur'
          return {
            id: `libur-${guruId}-${date}`,
            tanggal: date,
            jamMasuk: '-',
            jamPulang: '-',
            status: 'libur',
            keterangan: `${namaLibur} — tidak presensi`,
          }
        }
        return {
          id: `alfa-${guruId}-${date}`,
          tanggal: date,
          jamMasuk: '-',
          jamPulang: '-',
          status: isOverrideOff ? 'libur_override' : 'alfa',
          keterangan: isOverrideOff ? 'Libur khusus (override admin)' : 'Tidak presensi',
        }
      })
    },
    [guru, getGuruLogsInRange, getUserOverrides, getOptionalDates, getRelevantDates, getGender, holidays, startDate, endDate, leaveDatesCache]
  )

  return {
    loading: baseLoading || periodLoading,
    error: baseError || periodError,
    retry,
    attendanceLogs,
    holidays,
    settings,
    overrides,
    optionalWorkdays,
    getRangeWorkdays,
    getUserOverrides,
    getGuruLogsInRange,
    getGuruSummary,
    getGuruReportRows,
  }
}

export default useGuruReport
