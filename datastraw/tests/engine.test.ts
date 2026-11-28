import { describe, it, expect } from 'vitest'
import { generateRoster, validate, markUnavailable, applyResolution, coveragePct, type Input } from '../src/lib/engine'
import { sample, employees, processes, assignments } from '../src/data/sample'
const mk = (o: Partial<Input> = {}): Input => ({ year: 2026, month: 12, holidays: [], leaves: [], compOffs: [], unavailability: [],
  employees: [{ id: 'a', name: 'A', podId: 'p', preferredOff: [0] }, { id: 'b', name: 'B', podId: 'p', preferredOff: [1] }],
  processes: [{ id: 'cs', brandId: 'x', name: 'CS', calendar: 'ALWAYS', minCoverage: 1 }], assignments: [{ employeeId: 'a', processId: 'cs', role: 'PRIMARY' }], ...o })
describe('engine', () => {
  it('sample: 30+ employees, 80% single-resource brands', () => {
    expect(employees.length).toBeGreaterThanOrEqual(30)
    const brands = [...new Set(processes.map(p => p.brandId))]
    const single = brands.filter(b => new Set(assignments.filter(a => a.role === 'PRIMARY' && processes.find(p => p.id === a.processId)!.brandId === b).map(a => a.employeeId)).size === 1)
    expect(single.length / brands.length).toBe(0.8)
  })
  it('never schedules leave/comp-off; reports gaps for single resource', () => {
    const i = mk({ leaves: [{ employeeId: 'a', date: '2026-12-10' }], compOffs: [{ employeeId: 'a', date: '2026-12-11' }] })
    const { entries, conflicts } = generateRoster(i)
    expect(entries.find(e => e.employeeId === 'a' && e.date === '2026-12-10')!.status).toBe('LEAVE')
    expect(conflicts.filter(c => c.type === 'MISSING_COVERAGE').map(c => c.date)).toEqual(['2026-12-10', '2026-12-11'])
  })
  it('weekly off on 365 single-resource process is flagged, not hidden', () => {
    expect(generateRoster(mk()).conflicts.some(c => c.type === 'WEEKLY_OFF_WORKED')).toBe(true)
  })
  it('backup covers leave with no critical conflicts', () => {
    const i = mk({ assignments: [{ employeeId: 'a', processId: 'cs', role: 'PRIMARY' }, { employeeId: 'b', processId: 'cs', role: 'BACKUP' }], leaves: [{ employeeId: 'a', date: '2026-12-10' }] })
    expect(generateRoster(i).conflicts.filter(c => c.severity === 'CRITICAL')).toEqual([])
  })
  it('holidays and Sundays close NO_SUN_HOLIDAYS process', () => {
    const i = mk({ holidays: ['2026-12-25'], processes: [{ id: 'cs', brandId: 'x', name: 'CS', calendar: 'NO_SUN_HOLIDAYS', minCoverage: 1 }] })
    const { entries } = generateRoster(i)
    expect(entries.filter(e => (e.date === '2026-12-25' || e.date === '2026-12-06') && e.status === 'WORK')).toHaveLength(0)
  })
  it('weekday-specific minimum coverage on multi-resource brand', () => {
    const i = mk({ processes: [{ id: 'cs', brandId: 'x', name: 'CS', calendar: 'ALWAYS', minCoverage: 1, minByWeekday: { 6: 2 } }],
      assignments: [{ employeeId: 'a', processId: 'cs' }, { employeeId: 'b', processId: 'cs' }],
      employees: [{ id: 'a', name: 'A', podId: 'p', preferredOff: [2] }, { id: 'b', name: 'B', podId: 'p', preferredOff: [3] }] })
    expect(generateRoster(i).conflicts.filter(c => c.severity === 'CRITICAL')).toEqual([])
  })
  it('detects overlap, invalid assignment and leave conflict on manual edits', () => {
    const i = mk(); const { entries } = generateRoster(i), w = entries.find(e => e.status === 'WORK')!
    const t = validate(i, [...entries, { ...w, brandId: 'y', processIds: ['nope'] }]).map(c => c.type)
    expect(t).toContain('OVERLAP'); expect(t).toContain('INVALID_ASSIGNMENT')
    expect(validate({ ...i, leaves: [{ employeeId: 'a', date: w.date }] }, entries).some(c => c.type === 'LEAVE_CONFLICT')).toBe(true)
  })
  it('unavailability after generation: impact, backups, approval, revalidation, audit', () => {
    const i = mk({ assignments: [{ employeeId: 'a', processId: 'cs', role: 'PRIMARY' }, { employeeId: 'b', processId: 'cs', role: 'BACKUP' }], employees: [{ id: 'a', name: 'A', podId: 'p', preferredOff: [0] }, { id: 'b', name: 'B', podId: 'p', preferredOff: [0] }] })
    const g = generateRoster(i), day = '2026-12-09', r = markUnavailable(i, g.entries, 'a', day)
    expect(r.affected).toHaveLength(1); expect(r.gaps).toHaveLength(1)
    expect(r.suggestions[0].backups[0].employeeId).toBe('b')
    expect(g.entries.find(e => e.employeeId === 'a' && e.date === day)!.status).toBe('WORK')
    const done = applyResolution(r.input, r.proposed, { employeeId: 'b', date: day, brandId: 'x' })
    expect(done.conflicts.filter(c => c.date === day)).toEqual([]); expect(done.audit.action).toBe('MANUAL_EDIT')
  })
  it('sample: deterministic, has an unresolved gap (15 Dec) and >90% coverage', () => {
    const a = generateRoster(sample)
    expect(JSON.stringify(a)).toBe(JSON.stringify(generateRoster(sample)))
    expect(a.conflicts.some(c => c.severity === 'CRITICAL' && c.date === '2026-12-15')).toBe(true)
    expect(coveragePct(sample, a.entries)).toBeGreaterThan(0.9)
  })
})
