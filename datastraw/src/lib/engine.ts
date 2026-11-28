import { eachDayOfInterval, endOfMonth, format, getDay } from 'date-fns'

export type Cal = 'ALWAYS' | 'NO_HOLIDAYS' | 'NO_SUN_HOLIDAYS'
export interface Proc { id: string; brandId: string; name: string; calendar: Cal; minCoverage: number; minByWeekday?: Record<number, number> }
export interface Emp { id: string; name: string; podId: string; preferredOff?: number[] }
export interface Asg { employeeId: string; processId: string; role?: 'PRIMARY' | 'BACKUP' }
export interface DayRef { employeeId: string; date: string }
export interface Input {
  year: number; month: number; employees: Emp[]; processes: Proc[]; assignments: Asg[]
  holidays: string[]; leaves: DayRef[]; compOffs: DayRef[]; unavailability: DayRef[]
}
export type Status = 'WORK' | 'OFF' | 'WEEKLY_OFF' | 'LEAVE' | 'COMP_OFF' | 'UNAVAILABLE'
export interface Entry { employeeId: string; date: string; status: Status; brandId?: string; processIds: string[]; podId: string; shift?: string }
export type Severity = 'CRITICAL' | 'WARNING' | 'INFO'
export interface Conflict { type: string; severity: Severity; date: string; employeeId?: string; brandId?: string; processId?: string; description: string; resolution: string }

const key = (d: Date) => format(d, 'yyyy-MM-dd')
const dow = (s: string) => getDay(new Date(s + 'T00:00:00'))

export function isOpen(p: Proc, date: string, holidays: Set<string>): boolean {
  const h = holidays.has(date)
  if (p.calendar === 'ALWAYS') return true
  if (p.calendar === 'NO_HOLIDAYS') return !h
  return !h && dow(date) !== 0
}
export const required = (p: Proc, date: string) => p.minByWeekday?.[dow(date)] ?? p.minCoverage
export const weeklyOffDays = (e: Emp, idx: number) => e.preferredOff?.length ? e.preferredOff : [idx % 7]
export const monthDays = (y: number, m: number) =>
  eachDayOfInterval({ start: new Date(y, m - 1, 1), end: endOfMonth(new Date(y, m - 1, 1)) }).map(key)

export function hardBlock(inp: Input, employeeId: string, date: string): Status | undefined {
  if (inp.leaves.some(x => x.employeeId === employeeId && x.date === date)) return 'LEAVE'
  if (inp.compOffs.some(x => x.employeeId === employeeId && x.date === date)) return 'COMP_OFF'
  if (inp.unavailability.some(x => x.employeeId === employeeId && x.date === date)) return 'UNAVAILABLE'
}

/** Deterministic greedy generator. Mandatory rules are never relaxed; weekly-off preferences may be overridden (flagged by validate). */
export function generateRoster(inp: Input): { entries: Entry[]; conflicts: Conflict[] } {
  const hol = new Set(inp.holidays), entries: Entry[] = [], load = new Map<string, number>()
  const asgOf = (pid: string) => inp.assignments.filter(a => a.processId === pid)
  const empIdx = new Map(inp.employees.map((e, i) => [e.id, i]))
  const emp = new Map(inp.employees.map(e => [e.id, e]))
  for (const date of monthDays(inp.year, inp.month)) {
    const open = inp.processes.filter(p => isOpen(p, date, hol))
    const used = new Map<string, string>() // employee -> brand (one brand per day: no overlap)
    const wo = (id: string) => weeklyOffDays(emp.get(id)!, empIdx.get(id)!).includes(dow(date))
    const covered = (p: Proc) => asgOf(p.id).filter(a => used.get(a.employeeId) === p.brandId).length
    const order = [...open].sort((a, b) => asgOf(a.id).length - asgOf(b.id).length || a.id.localeCompare(b.id))
    for (const pass of [{ bk: false, off: false }, { bk: true, off: false }, { bk: true, off: true }]) {
      for (const p of order) {
        while (covered(p) < required(p, date)) {
          const c = asgOf(p.id)
            .filter(a => !hardBlock(inp, a.employeeId, date) && (!used.has(a.employeeId) || used.get(a.employeeId) === p.brandId)
              && !(used.get(a.employeeId) === p.brandId) && (pass.bk || a.role !== 'BACKUP') && (pass.off || !wo(a.employeeId)))
            .sort((a, b) => Number(a.role === 'BACKUP') - Number(b.role === 'BACKUP') || (load.get(a.employeeId) ?? 0) - (load.get(b.employeeId) ?? 0) || a.employeeId.localeCompare(b.employeeId))[0]
          if (!c) break
          used.set(c.employeeId, p.brandId); load.set(c.employeeId, (load.get(c.employeeId) ?? 0) + 1)
        }
      }
    }
    for (const e of inp.employees) { // surplus: free primaries not on weekly off work their open brand
      if (used.has(e.id) || hardBlock(inp, e.id, date) || wo(e.id)) continue
      const a = inp.assignments.find(x => x.employeeId === e.id && x.role !== 'BACKUP' && open.some(p => p.id === x.processId))
      if (a) { used.set(e.id, inp.processes.find(p => p.id === a.processId)!.brandId); load.set(e.id, (load.get(e.id) ?? 0) + 1) }
    }
    for (const e of inp.employees) {
      const brandId = used.get(e.id)
      if (brandId) entries.push({ employeeId: e.id, date, status: 'WORK', brandId, podId: e.podId, shift: 'GENERAL',
        processIds: open.filter(p => p.brandId === brandId && inp.assignments.some(a => a.employeeId === e.id && a.processId === p.id)).map(p => p.id) })
      else entries.push({ employeeId: e.id, date, status: hardBlock(inp, e.id, date) ?? (wo(e.id) ? 'WEEKLY_OFF' : 'OFF'), processIds: [], podId: e.podId })
    }
  }
  return { entries, conflicts: validate(inp, entries) }
}

/** Central validation engine: run after generation, manual edits, leave/availability/assignment changes and before publish. */
export function validate(inp: Input, entries: Entry[]): Conflict[] {
  const out: Conflict[] = [], hol = new Set(inp.holidays)
  const emp = new Map(inp.employees.map((e, i) => [e.id, { e, i }]))
  const work = entries.filter(e => e.status === 'WORK')
  const byEmpDay = new Map<string, Entry[]>()
  for (const e of work) byEmpDay.set(e.employeeId + e.date, [...(byEmpDay.get(e.employeeId + e.date) ?? []), e])
  for (const [, es] of byEmpDay) if (es.length > 1)
    out.push({ type: 'OVERLAP', severity: 'CRITICAL', date: es[0].date, employeeId: es[0].employeeId, description: `Employee assigned to ${es.length} simultaneous responsibilities`, resolution: 'Keep one assignment and reassign the other to another eligible employee' })
  for (const e of work) {
    const b = hardBlock(inp, e.employeeId, e.date)
    if (b) out.push({ type: b === 'LEAVE' ? 'LEAVE_CONFLICT' : 'UNAVAILABLE_CONFLICT', severity: 'CRITICAL', date: e.date, employeeId: e.employeeId, brandId: e.brandId, description: `Scheduled while on ${b}`, resolution: 'Remove the assignment and find a backup' })
    for (const pid of e.processIds) {
      const p = inp.processes.find(x => x.id === pid)
      if (!inp.assignments.some(a => a.employeeId === e.employeeId && a.processId === pid) || !p || p.brandId !== e.brandId)
        out.push({ type: 'INVALID_ASSIGNMENT', severity: 'CRITICAL', date: e.date, employeeId: e.employeeId, processId: pid, description: 'Employee not assigned to this process/brand', resolution: 'Create the assignment or remove the entry' })
      else if (!isOpen(p, e.date, hol))
        out.push({ type: 'CLOSED_PROCESS_STAFFED', severity: 'WARNING', date: e.date, employeeId: e.employeeId, processId: pid, description: 'Staffing a closed process', resolution: 'Mark the employee off' })
    }
    const x = emp.get(e.employeeId)
    if (x && weeklyOffDays(x.e, x.i).includes(dow(e.date)))
      out.push({ type: 'WEEKLY_OFF_WORKED', severity: 'WARNING', date: e.date, employeeId: e.employeeId, description: 'Working on preferred weekly off (soft rule)', resolution: 'Grant a comp-off or swap with a backup' })
  }
  for (const date of new Set(entries.map(e => e.date))) for (const p of inp.processes) {
    if (!isOpen(p, date, hol)) continue
    const need = required(p, date), have = new Set(work.filter(e => e.date === date && e.processIds.includes(p.id)).map(e => e.employeeId)).size
    if (have < need) out.push({ type: have === 0 ? 'MISSING_COVERAGE' : 'INSUFFICIENT_STAFFING', severity: 'CRITICAL', date, brandId: p.brandId, processId: p.id,
      description: `${p.name} needs ${need}, has ${have}`, resolution: 'Assign an eligible backup or approve a coverage exception' })
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

export const coveragePct = (inp: Input, entries: Entry[]) => {
  const hol = new Set(inp.holidays); let need = 0, met = 0
  for (const d of new Set(entries.map(e => e.date))) for (const p of inp.processes) if (isOpen(p, d, hol)) {
    const n = required(p, d); need += n
    met += Math.min(n, new Set(entries.filter(e => e.status === 'WORK' && e.date === d && e.processIds.includes(p.id)).map(e => e.employeeId)).size)
  }
  return need ? met / need : 1
}

export function suggestBackups(inp: Input, entries: Entry[], c: Conflict) {
  return inp.assignments.filter(a => a.processId === c.processId && !hardBlock(inp, a.employeeId, c.date))
    .map(a => ({ a, e: entries.find(x => x.employeeId === a.employeeId && x.date === c.date) }))
    .filter(({ e }) => e && e.status !== 'WORK')
    .map(({ a, e }) => ({ employeeId: a.employeeId, rank: e!.status === 'OFF' ? 0 : 1, note: e!.status === 'WEEKLY_OFF' ? 'On weekly off; comp-off owed' : 'Free' }))
    .sort((x, y) => x.rank - y.rank || x.employeeId.localeCompare(y.employeeId))
}

/** Change management: records unavailability and shows impact. Never mutates the roster; the manager approves via applyResolution. */
export function markUnavailable(inp: Input, entries: Entry[], employeeId: string, date: string) {
  const next: Input = { ...inp, unavailability: [...inp.unavailability, { employeeId, date }] }
  const affected = entries.filter(e => e.employeeId === employeeId && e.date === date && e.status === 'WORK')
  const proposed = entries.map(e => affected.includes(e) ? { ...e, status: 'UNAVAILABLE' as Status, processIds: [], brandId: undefined } : e)
  const conflicts = validate(next, proposed)
  const gaps = conflicts.filter(c => c.date === date && /COVERAGE|STAFFING/.test(c.type))
  return { input: next, affected, proposed, conflicts, gaps, suggestions: gaps.map(g => ({ gap: g, backups: suggestBackups(next, proposed, g) })) }
}

export function applyResolution(inp: Input, entries: Entry[], r: { employeeId: string; date: string; brandId: string }, actor = 'manager') {
  const open = inp.processes.filter(p => p.brandId === r.brandId && isOpen(p, r.date, new Set(inp.holidays)) && inp.assignments.some(a => a.employeeId === r.employeeId && a.processId === p.id))
  const before = entries.find(e => e.employeeId === r.employeeId && e.date === r.date)
  const updated = entries.map(e => e === before ? { ...e, status: 'WORK' as Status, brandId: r.brandId, processIds: open.map(p => p.id) } : e)
  return { entries: updated, conflicts: validate(inp, updated), audit: { actor, at: new Date().toISOString(), action: 'MANUAL_EDIT', before, after: updated.find(e => e.employeeId === r.employeeId && e.date === r.date) } }
}
