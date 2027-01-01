import { useEffect, useState } from 'react'
import { adminAnalyticsAPI, settingsAPI } from '../../services/api'
import { formatDateForInput } from '../../utils/dateUtils'
import { downloadJsonWorkbook } from '../../utils/excelExport'
import { Button } from '../ui/button'
import { Card } from '../ui/card'

function defaults(year: number) {
  return [year+'-07-01', year+'-12-31', (year+1)+(year === 2026 ? '-01-04' : '-01-01'), (year+1)+'-06-30']
}

type Archive = {
  teacher: { id_guru: string; nama: string }
  summary: Record<string, number>
  rows: Record<string, unknown>[]
  confirmedAt: string
  status: string
}

export default function AcademicFilters({canManage, apply}: {
  canManage: boolean
  apply: (start: string, end: string) => void
}) {
  const now = new Date()
  const today = formatDateForInput(now)
  const current = now.getFullYear() - Number(now.getMonth() < 6)
  const lastMonth = formatDateForInput(new Date(now.getFullYear(), now.getMonth()-1, 1)).slice(0,7)
  const [year,setYear] = useState(current)
  const [term,setTerm] = useState(now.getMonth() < 6 ? 'Genap' : 'Ganjil')
  const [month,setMonth] = useState(lastMonth)
  const [calendar,setCalendar] = useState<Record<string,string[]> | null>(null)
  const [draft,setDraft] = useState<string[] | null>(null)
  const [message,setMessage] = useState('')
  const [busy,setBusy] = useState(false)
  const key = 'academic_year_'+year
  const dates = calendar?.[key] ?? defaults(year)
  const start = dates[term === 'Genap' ? 2 : 0]
  const end = dates[term === 'Ganjil' ? 1 : 3]
  useEffect(()=>{
    settingsAPI.getAll().then(({data})=>{
      const saved: Record<string,string[]> = {}
      for (const [name,value] of Object.entries(data)) {
        if (/^academic_year_\d{4}$/.test(name)) saved[name] = JSON.parse(String(value))
      }
      setCalendar(saved)
    }).catch(()=>setMessage('Kalender gagal dimuat. Muat ulang halaman.'))
  },[])

  async function save() {
    if (!draft) return
    setBusy(true)
    try {
      await settingsAPI.update(key,JSON.stringify(draft))
      setCalendar({...calendar,[key]:draft})
      setDraft(null)
      setMessage('Tanggal tersimpan. Terapkan semester untuk memperbarui laporan.')
    } catch { setMessage('Gagal menyimpan. Pastikan tanggal berurutan dalam tahun ajaran Juli hingga Juni.') }
    finally { setBusy(false) }
  }

  async function download() {
    setBusy(true)
    try {
      const records: Archive[] = (await adminAnalyticsAPI.archive(month)).data
      if (!records.length) return setMessage('Belum ada rekap terkonfirmasi untuk '+month+'.')
      const summary = records.map(r=>({...r.teacher,...r.summary, konfirmasi:r.confirmedAt, oleh:r.status === 'confirmed_by_admin' ? 'Admin' : 'Guru'}))
      const detail = records.flatMap(r=>r.rows.map(row=>({...r.teacher,...row})))
      await downloadJsonWorkbook([{name:'Rekap '+month,rows:summary},{name:'Harian',rows:detail}], 'Ihsan-'+month+'-terkonfirmasi.xlsx')
      setMessage(month+' • '+records.length+' guru terkonfirmasi. Periksa guru yang belum konfirmasi di dasbor.')
    } catch { setMessage('Ekspor gagal. Periksa kelengkapan arsip dan koneksi.') }
    finally { setBusy(false) }
  }

  return <Card className="gap-4 p-4 sm:p-5">
    <div className="flex flex-wrap items-end gap-3 text-sm">
      <label className="grid gap-1">Tahun ajaran
        <select className="academy-input min-h-11 px-3" value={year} disabled={busy} onChange={e=>{setYear(Number(e.target.value));setDraft(null);setMessage('')}}>
          {Array.from({length:current-1998},(_,i)=>current+1-i).map(y=><option key={y} value={y}>{y}/{y+1}</option>)}
        </select>
      </label>
      <label className="grid gap-1">Semester
        <select className="academy-input min-h-11 px-3" value={term} onChange={e=>setTerm(e.target.value)}>
          <option>Ganjil</option><option>Genap</option><option>Semua</option>
        </select>
      </label>
      <Button disabled={!calendar || !!draft || start>today} onClick={()=>{apply(start,end>today?today:end);setMessage('')}}>Terapkan semester</Button>
      {canManage && <Button variant="outline" disabled={!calendar || busy} onClick={()=>setDraft(draft ? null : dates)}>{draft?'Batal':'Atur tanggal'}</Button>}
    </div>
    {calendar && <p className="text-sm text-muted-foreground">{start} – {end} · {start>today?'Periode belum dimulai':end>today?'Analitik sampai hari ini':'Periode selesai'}</p>}
    {draft && <div className="flex flex-wrap items-end gap-3 text-sm">
      {['Awal ganjil','Akhir ganjil','Awal genap','Akhir genap'].map((label,i)=><label className="grid gap-1" key={label}>{label}
        <input className="academy-input min-h-11 px-2" type="date" disabled={busy} min={year+'-07-01'} max={(year+1)+'-06-30'} value={draft[i]} onChange={e=>setDraft(draft.map((d,j)=>i===j?e.target.value:d))}/>
      </label>)}
      <Button disabled={busy} onClick={save}>Simpan</Button>
      <p className="w-full">Tanggal ini hanya untuk analitik. Atur hari nonkerja di menu Hari Libur.</p>
    </div>}
    <div className="flex flex-wrap items-end gap-3 border-t pt-3 text-sm">
      <label className="grid gap-1">Rekap ihsan bulanan
        <input type="month" className="academy-input min-h-11 px-2" min="2026-09" max={lastMonth} value={month} disabled={busy} onChange={e=>{setMonth(e.target.value);setMessage('')}}/>
      </label>
      <Button variant="outline" disabled={busy || month<'2026-09' || month>lastMonth} onClick={download}>Unduh Excel ihsan</Button>
      <p className="w-full text-muted-foreground">Hanya guru yang sudah dikonfirmasi. Data sesuai saat konfirmasi, terpisah dari filter analitik.</p>
    </div>
    {message && <p role="status" className="text-sm">{message}</p>}
  </Card>
}
