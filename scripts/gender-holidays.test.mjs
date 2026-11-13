import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

const source = readFileSync(new URL('../src/utils/dateUtils.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } })
const { getWorkdayDates, holidayAppliesToGender } = await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'))

test('gender holiday is excluded from workdays only for the selected gender and date', () => {
  const holidays = [{ tanggal: '2026-11-12', is_workday: false, target_gender: 'Perempuan' }]
  const range = ['2026-11-11', '2026-11-13', holidays]
  assert.deepEqual(getWorkdayDates(...range, { gender: 'Perempuan' }), ['2026-11-11', '2026-11-13'])
  assert.deepEqual(getWorkdayDates(...range, { gender: 'female' }), ['2026-11-11', '2026-11-13'])
  assert.deepEqual(getWorkdayDates(...range, { gender: 'Laki-laki' }), ['2026-11-11', '2026-11-12', '2026-11-13'])
  assert.deepEqual(getWorkdayDates(...range), ['2026-11-11', '2026-11-12', '2026-11-13'])
  holidays[0].target_gender = 'Laki-laki'
  assert.deepEqual(getWorkdayDates(...range, { gender: 'Laki-laki' }), ['2026-11-11', '2026-11-13'])
})

test('global holidays stay global and gender holiday overrides enabled weekend workday', () => {
  assert.deepEqual(getWorkdayDates('2026-11-12', '2026-11-12', [{ tanggal: '2026-11-12', is_workday: 0 }], { gender: 'Perempuan' }), [])
  const holidays = [{ tanggal: '2026-11-14', is_workday: 0, target_gender: 'Perempuan' }]
  const options = { saturday_female_workday_enabled: '1', saturday_male_workday_enabled: '1' }
  assert.deepEqual(getWorkdayDates('2026-11-14', '2026-11-14', holidays, { ...options, gender: 'Perempuan' }), [])
  assert.deepEqual(getWorkdayDates('2026-11-14', '2026-11-14', holidays, { ...options, gender: 'Laki-laki' }), ['2026-11-14'])
  assert.equal(holidayAppliesToGender(holidays[0], ''), false)
  assert.equal(holidayAppliesToGender({ tanggal: '2026-11-12' }, ''), true)
})
