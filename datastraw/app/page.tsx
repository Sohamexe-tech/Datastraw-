'use client'
import { useEffect, useMemo, useState } from 'react'
import { sample, podNames, brandNames, uid } from '@/data/sample'
import { generateRoster, validate, coveragePct, markUnavailable, applyResolution, isOpen, required, monthDays, type Input, type Entry, type Conflict, type Status, type Cal } from '@/lib/engine'

type Proposal = ReturnType<typeof markUnavailable> & { label: string; employeeId: string; date: string }
const CODE: Record<string, string> = { WORK: 'W', OFF: '·', WEEKLY_OFF: 'WO', LEAVE: 'L', COMP_OFF: 'C', UNAVAILABLE: 'X' }
const STORE = 'datastraw-roster-v1'
const TABS: Record<string, string> = { roster: '📅 Schedule', coverage: '✅ Coverage check', conflicts: '⚠️ Problems & changes', setup: '⚙️ Settings' }
const HELP: Record<string, string> = {
  roster: 'Each row is a person and each column a day. Green = working; other colours = days off. Click any cell to change it, or click a date to see who is working that day.',
  coverage: 'Each row is a service we must staff (e.g. Customer Support for a brand). Numbers show people working / people needed. Red = not enough people that day. “closed” = the service is not running.',
  conflicts: 'This page lists everything that needs attention, and lets you test “what if someone cannot come in?”. Nothing changes until you approve a fix.',
  setup: 'Change who works on what, which days a service runs and how many people it needs. No coding needed. After changes, press “Generate roster” on any page.' }
const HUMAN: Record<string, string> = { MISSING_COVERAGE: 'Nobody working', INSUFFICIENT_STAFFING: 'Not enough people', LEAVE_CONFLICT: 'Scheduled during leave', UNAVAILABLE_CONFLICT: 'Scheduled while unavailable', OVERLAP: 'Double-booked', INVALID_ASSIGNMENT: 'Not assigned to this work', CLOSED_PROCESS_STAFFED: 'Staffed on a closed day', WEEKLY_OFF_WORKED: 'Working on preferred day off' }
const SEV: Record<string, string> = { CRITICAL: '🔴 Must fix', WARNING: '🟡 Review', INFO: '🔵 FYI' }
const init = () => { const r = generateRoster(sample); return { inp: sample as Input, entries: r.entries, published: false, audit: [] as any[] } }

export default function Page() {
  const [s, setS] = useState(init), [tab, setTab] = useState('roster'), [view, setView] = useState('company'), [filter, setFilter] = useState('')
  const [sel, setSel] = useState<{ e: string; d: string } | null>(null), [prop, setProp] = useState<Proposal | null>(null), [msg, setMsg] = useState(''), [q, setQ] = useState(''), [day, setDay] = useState(''), [intro, setIntro] = useState(true)
  useEffect(() => { try { const x = localStorage.getItem(STORE); if (x) setS(JSON.parse(x)) } catch {} }, [])
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(''), 5000); return () => clearTimeout(t) }, [msg])
  const save = (n: typeof s) => { setS(n); try { localStorage.setItem(STORE, JSON.stringify(n)) } catch {} }
  const { inp, entries, published } = s
  const conflicts = useMemo(() => validate(inp, entries), [inp, entries])
  const days = monthDays(inp.year, inp.month), hol = new Set(inp.holidays)
  const nm = (id?: string) => inp.employees.find(e => e.id === id)?.name ?? id ?? ''
  const brandName = (id?: string) => brandNames[Number(id?.slice(-12))] ?? (s.inp as any).brandNames?.[id!] ?? id ?? ''
  const brands = [...new Set(inp.processes.map(p => p.brandId))]
  const pname = (id: string) => { const p = inp.processes.find(x => x.id === id); return p ? `${brandName(p.brandId)} / ${p.name}` : id }
  const pods = [...new Set(inp.employees.map(e => e.podId))]
  const podName = (id: string) => podNames[Number(id.slice(-12))] ?? id
  const crit = conflicts.filter(c => c.severity === 'CRITICAL'), cov = coveragePct(inp, entries)
  const today = days.includes(new Date().toISOString().slice(0, 10)) ? new Date().toISOString().slice(0, 10) : days[8]
  const cnt = (st: Status) => entries.filter(e => e.date === today && e.status === st).length
  const bad = new Set(conflicts.filter(c => c.employeeId).map(c => c.employeeId! + c.date))
  const upd = (patch: Partial<typeof s>, text?: string) => { save({ ...s, ...patch }); if (text) setMsg(text) }
  const log = (a: any) => [...s.audit, a]

  const visEmps = inp.employees.filter(e => {
    if (q && !e.name.toLowerCase().includes(q.toLowerCase())) return false
    if (view === 'pod') return !filter || e.podId === filter
    if (view === 'brand') return !filter || inp.assignments.some(a => a.employeeId === e.id && inp.processes.find(p => p.id === a.processId)?.brandId === filter)
    if (view === 'process') return !filter || inp.assignments.some(a => a.employeeId === e.id && a.processId === filter)
    if (view === 'employee') return !filter || e.id === filter
    return true
  })
  const opts = view === 'pod' ? pods.map(p => [p, podName(p)]) : view === 'brand' ? brands.map(b => [b, brandName(b)]) : view === 'process' ? inp.processes.map(p => [p.id, pname(p.id)]) : view === 'employee' ? inp.employees.map(e => [e.id, e.name]) : []

  const regenerate = () => { if (published) return setMsg('Published roster is locked. Unpublish before regenerating.'); const r = generateRoster(inp); upd({ entries: r.entries, audit: log({ at: new Date().toISOString(), action: 'REGENERATE' }) }, `Regenerated: ${r.conflicts.filter(c => c.severity === 'CRITICAL').length} critical conflicts.`) }
  const setCell = (e: string, d: string, st: Status, brandId?: string) => {
    const open = inp.processes.filter(p => p.brandId === brandId && isOpen(p, d, hol) && inp.assignments.some(a => a.employeeId === e && a.processId === p.id))
    const before = entries.find(x => x.employeeId === e && x.date === d)!
    const after: Entry = { ...before, status: st, brandId: st === 'WORK' ? brandId : undefined, processIds: st === 'WORK' ? open.map(p => p.id) : [] }
    upd({ entries: entries.map(x => x === before ? after : x), audit: log({ at: new Date().toISOString(), action: 'MANUAL_EDIT', before, after }) }, 'Edit applied and revalidated.')
  }
  const propose = (employeeId: string, date: string, label: string) => { setProp({ ...markUnavailable(inp, entries, employeeId, date), label, employeeId, date }); setTab('conflicts') }
  const approve = (backup?: string) => {
    if (!prop) return
    let e = prop.proposed; const g = prop.gaps[0]
    if (backup && g) e = applyResolution(prop.input, e, { employeeId: backup, date: prop.date, brandId: g.brandId! }).entries
    upd({ inp: prop.input, entries: e, audit: log({ at: new Date().toISOString(), action: 'UNAVAILABILITY_APPROVED', employee: nm(prop.employeeId), date: prop.date, backup: backup ? nm(backup) : 'none' }) }, 'Resolution approved; roster revalidated.'); setProp(null)
  }
  const cfg = (f: (i: Input) => Input, text: string) => upd({ inp: f(inp), audit: log({ at: new Date().toISOString(), action: 'CONFIG', text }) }, text + ' (roster revalidated; regenerate to re-plan).')

  return <>
    <header><h1>Datastraw Smart Roster</h1>
      <nav style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{['roster', 'coverage', 'conflicts', 'setup'].map(t => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{TABS[t]}{t === 'conflicts' && crit.length ? ` (${crit.length})` : ''}</button>)}</nav>
      <span style={{ marginLeft: 'auto' }}>{published ? '🔒 Published' : 'Draft'} · {inp.month}/{inp.year}</span></header>
    <main>
      {msg && <div className="toast" role="status">{msg} <button className="btn" onClick={() => setMsg('')}>×</button></div>}
      {intro && <div className="card welcome"><b>👋 New here? Use it in 3 steps</b><ol><li><b>Generate</b>: press “Generate roster” to plan the whole month automatically.</li><li><b>Check</b>: red chips, red cells or the Coverage check page show where a brand has too few people.</li><li><b>Fix</b>: open “Problems & changes” to try “what if someone is absent?”, then approve a suggested replacement.</li></ol><div className="row"><button className="btn pri" onClick={() => { setIntro(false); propose(uid(2, 4), '2026-12-09', 'Example: the only person on a brand is absent') }}>▶ Show me a guided example</button><button className="btn" onClick={() => setIntro(false)}>Got it, hide this</button></div></div>}
      <div className="kpis">{[['👥 Employees', inp.employees.length], ['🏷️ Brands', brands.length], ['⚙️ Processes', inp.processes.length], [`✅ Working ${today.slice(5)}`, cnt('WORK')], ['🌴 On leave', cnt('LEAVE')], ['🛌 Weekly off', cnt('WEEKLY_OFF')], ['📊 Coverage', (cov * 100).toFixed(1) + '%'], ['🚨 Critical', crit.length]].map(([k, v]) => <div className="card kpi" key={k as string}><span>{k}</span><b>{v}</b></div>)}</div>
      <div className="card"><b>Brand coverage</b> <small>(click a brand to open its roster)</small><div className="chips">{brands.map(b => { const ps = inp.processes.filter(p => p.brandId === b); let n = 0, m = 0; for (const d of days) for (const p of ps) if (isOpen(p, d, hol)) { const rq = required(p, d); n += rq; m += Math.min(rq, new Set(entries.filter(e => e.status === 'WORK' && e.date === d && e.processIds.includes(p.id)).map(e => e.employeeId)).size) } const pc = n ? m / n : 1
          return <button key={b} className={`chip ${pc < 1 ? 'chipbad' : ''}`} title={`${(pc * 100).toFixed(0)}% of required coverage met`} onClick={() => { setView('brand'); setFilter(b); setTab('roster') }}><i style={{ width: pc * 100 + '%' }} /><span>{brandName(b)} {(pc * 100).toFixed(0)}%</span></button> })}</div></div>
      <div className="row"><button className="btn pri" onClick={regenerate} disabled={published} title="Automatically plans everyone's working days for the month">▶ Generate roster</button>
        <button className="btn" disabled={!published && crit.length > 0} title={crit.length ? 'Resolve critical conflicts first' : ''} onClick={() => upd({ published: !published, audit: log({ at: new Date().toISOString(), action: published ? 'UNPUBLISH' : 'PUBLISH' }) }, published ? 'Unpublished.' : 'Published (validated).')}>{published ? '🔓 Unpublish to edit' : '✔ Publish roster'}</button>{!published && crit.length > 0 && <small>🔒 Publishing unlocks once the {crit.length} must-fix problem(s) are resolved.</small>}
        <button className="btn" onClick={() => { try { localStorage.removeItem(STORE) } catch {} ; setS(init()); setProp(null); setMsg('Reset to sample data.') }}>↺ Reset demo data</button></div>

      <p className="help">💡 {HELP[tab]}</p>
      {tab === 'roster' && <div className="card"><div className="row">
        <select value={view} onChange={e => { setView(e.target.value); setFilter('') }} aria-label="View">{[['company', 'Whole company'], ['pod', 'By pod (team)'], ['brand', 'By brand'], ['process', 'By service'], ['employee', 'By person']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        {view !== 'company' && <select value={filter} onChange={e => setFilter(e.target.value)} aria-label="Filter"><option value="">All</option>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}
        <input placeholder="🔍 Search employee…" value={q} onChange={e => setQ(e.target.value)} />
        <span className="legend"><b className="W">W</b>Working<b className="WEEKLY_OFF">WO</b>Weekly off<b className="LEAVE">L</b>Leave<b className="COMP_OFF">C</b>Comp-off<b className="UNAVAILABLE">X</b>Unavailable<b className="O">·</b>Free<b className="bad">▢</b>Problem</span></div>
        <div className="scroll"><table><thead><tr><th className="n">Employee</th>{days.map(d => <th key={d} title={d} onClick={() => setDay(d)} style={{ cursor: 'pointer', ...(hol.has(d) ? { background: '#fde68a' } : {}), ...(day === d ? { background: '#c7d2fe' } : {}) }}>{d.slice(8)}</th>)}</tr></thead>
          <tbody>{visEmps.map(e => <tr key={e.id}><td className="n">{e.name} <small>{podName(e.podId)}</small></td>{entries.filter(x => x.employeeId === e.id).map(x => <td key={x.date} className={`${x.status === 'WORK' ? 'W' : x.status === 'OFF' ? 'O' : x.status} ${bad.has(e.id + x.date) ? 'bad' : ''}`} style={{ cursor: 'pointer' }} title={x.status === 'WORK' ? `${brandName(x.brandId)}: ${x.processIds.map(p => pname(p)).join(', ')}` : x.status} onClick={() => setSel({ e: e.id, d: x.date })}>{CODE[x.status]}</td>)}</tr>)}</tbody></table></div>
        {day && <div className="card"><div className="row"><b>{day} {hol.has(day) ? '· Public holiday' : ''}</b><button className="btn" onClick={() => setDay('')}>Close</button></div><div className="chips">{brands.map(b => { const w = entries.filter(e => e.date === day && e.status === 'WORK' && e.brandId === b); return <span key={b} className={`chip ${w.length ? '' : 'chipbad'}`}><i style={{ width: w.length ? '100%' : '0' }} /><span>{brandName(b)}: {w.length ? w.map(e => nm(e.employeeId)).join(', ') : 'no one working'}</span></span> })}</div></div>}
        {sel && (() => { const myBrands = [...new Set(inp.assignments.filter(a => a.employeeId === sel.e).map(a => inp.processes.find(p => p.id === a.processId)!.brandId))]
          return <div className="row card"><b>Change {nm(sel.e)} on {sel.d}:</b>{myBrands.map(b => <button className="btn" key={b} onClick={() => { setCell(sel.e, sel.d, 'WORK', b); setSel(null) }}>✅ Work on {brandName(b)}</button>)}
            {(['OFF', 'WEEKLY_OFF', 'LEAVE', 'COMP_OFF'] as Status[]).map(st => <button className="btn" key={st} onClick={() => { setCell(sel.e, sel.d, st); setSel(null) }}>{({ OFF: 'Day off', WEEKLY_OFF: 'Weekly off', LEAVE: 'On leave', COMP_OFF: 'Comp-off' } as any)[st]}</button>)}<button className="btn" onClick={() => setSel(null)}>Cancel</button></div> })()}</div>}

      {tab === 'coverage' && <div className="card"><div className="row"><select value={view === 'company' || view === 'pod' || view === 'employee' ? 'brand' : view} onChange={e => { setView(e.target.value); setFilter('') }}><option>brand</option><option>process</option></select>
        <select value={filter} onChange={e => setFilter(e.target.value)}><option value="">All</option>{(view === 'process' ? inp.processes.map(p => [p.id, pname(p.id)]) : brands.map(b => [b, brandName(b)])).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <div className="scroll"><table><thead><tr><th className="n">Process (have/need)</th>{days.map(d => <th key={d}>{d.slice(8)}</th>)}</tr></thead>
          <tbody>{inp.processes.filter(p => !filter || (view === 'process' ? p.id === filter : p.brandId === filter)).map(p => <tr key={p.id}><td className="n">{pname(p.id)} <small>{p.calendar}</small></td>{days.map(d => {
            if (!isOpen(p, d, hol)) return <td key={d} className="closed">closed</td>
            const have = new Set(entries.filter(e => e.status === 'WORK' && e.date === d && e.processIds.includes(p.id)).map(e => e.employeeId)).size, need = required(p, d)
            return <td key={d} className={have >= need ? 'ok' : 'gap'}>{have}/{need}</td> })}</tr>)}</tbody></table></div></div>}

      {tab === 'conflicts' && <>
        <div className="card"><b>🧪 What if someone can't come in?</b> <small>Pick an example or choose a person and date. Nothing changes until you approve.</small><div className="row">
          <button className="btn" onClick={() => propose(uid(2, 4), '2026-12-09', 'Single-resource brand: Aqua… owner unavailable')}>Example 1: the only person on a brand is absent (9 Dec)</button>
          <button className="btn" onClick={() => propose(uid(2, 12), '2026-12-12', 'Multi-resource brand: 1 of 3 unavailable on min-2 Saturday')}>Example 2: one of three team members is absent (12 Dec)</button>
          <select id="ue">{inp.employees.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}</select><input id="ud" type="date" defaultValue={days[10]} />
          <button className="btn" onClick={() => propose((document.getElementById('ue') as HTMLSelectElement).value, (document.getElementById('ud') as HTMLInputElement).value, 'Custom unavailability')}>Check impact</button></div>
          {prop && <div className="card"><b>{prop.label}</b><p>{nm(prop.employeeId)} unavailable on {prop.date}. Affected entries: {prop.affected.length}. {prop.gaps.length ? 'Coverage gap detected.' : 'Remaining staff maintain required coverage.'} <i>Nothing is changed until you approve.</i></p>
            {prop.suggestions.map((sg, i) => <div key={i}><span className="sev-CRITICAL">{sg.gap.description}</span> — {pname(sg.gap.processId!)}<div className="row">{sg.backups.length ? sg.backups.map(b => <button key={b.employeeId} className="btn pri" onClick={() => approve(b.employeeId)}>Approve backup: {nm(b.employeeId)} ({b.note})</button>) : <span>No eligible backup.</span>}</div></div>)}
            <div className="row"><button className="btn" onClick={() => approve()}>Accept the absence, leave the gap open</button><button className="btn" onClick={() => setProp(null)}>Cancel</button></div></div>}</div>
        <div className="card"><b>⚠️ Problems found: {crit.length} must fix · {conflicts.length - crit.length} to review</b>{conflicts.length === 0 && ' 🎉 None, the roster looks good!'}<div className="scroll"><table><thead><tr>{['Priority', 'Problem', 'Date', 'Who / which service', 'Details', 'Suggested fix'].map(h => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{conflicts.slice(0, 300).map((c: Conflict, i) => <tr key={i}><td className={`sev-${c.severity}`}>{SEV[c.severity]}</td><td>{HUMAN[c.type] ?? c.type}</td><td>{c.date}</td><td>{c.processId ? pname(c.processId) : nm(c.employeeId)}</td><td style={{ textAlign: 'left' }}>{c.description}</td><td style={{ textAlign: 'left' }}>{c.resolution}</td></tr>)}</tbody></table></div></div>
        <div className="card"><b>Audit history</b><ul>{s.audit.slice().reverse().map((a, i) => <li key={i}>{a.at.slice(11, 19)} {a.action} {a.employee ?? ''} {a.date ?? ''} {a.text ?? ''} {a.backup ? `backup: ${a.backup}` : ''}</li>)}</ul></div></>}

      {tab === 'setup' && <Setup {...{ inp, cfg, brands, brandName, pname, nm, podName, pods }} />}
    </main></>
}

function Setup({ inp, cfg, brands, brandName, pname, nm, podName, pods }: any) {
  const [pid, setPid] = useState(inp.processes[0].id), [f, setF] = useState<Record<string, string>>({})
  const set = (k: string, v: string) => setF({ ...f, [k]: v })
  const p = inp.processes.find((x: any) => x.id === pid), rid = () => crypto.randomUUID()
  const asg = inp.assignments.filter((a: any) => a.processId === pid)
  return <div className="card"><h3>1. Pick a service and set its rules</h3><p className="help">A “service” is one piece of work for a brand, such as Customer Support. Choose when it runs and the minimum people needed.</p>
    <div className="row"><select value={pid} onChange={e => setPid(e.target.value)}>{inp.processes.map((x: any) => <option key={x.id} value={x.id}>{pname(x.id)}</option>)}</select>
      <label>Runs on <select value={p.calendar} onChange={e => cfg((i: Input) => ({ ...i, processes: i.processes.map(x => x.id === pid ? { ...x, calendar: e.target.value as Cal } : x) }), 'Calendar updated')}><option value="ALWAYS">Every day (365)</option><option value="NO_HOLIDAYS">Every day except public holidays</option><option value="NO_SUN_HOLIDAYS">Not on Sundays &amp; public holidays</option></select></label>
      <label>Minimum people needed <input type="number" min={0} style={{ width: 60 }} value={p.minCoverage} onChange={e => cfg((i: Input) => ({ ...i, processes: i.processes.map(x => x.id === pid ? { ...x, minCoverage: +e.target.value } : x) }), 'Min coverage updated')} /></label>
      <label>Different minimum on one weekday <select value={f.wd ?? '6'} onChange={e => set('wd', e.target.value)}>{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => <option key={d} value={i}>{d}</option>)}</select><input type="number" min={0} style={{ width: 60 }} value={f.wv ?? ''} onChange={e => set('wv', e.target.value)} /><button className="btn" onClick={() => cfg((i: Input) => ({ ...i, processes: i.processes.map(x => x.id === pid ? { ...x, minByWeekday: { ...x.minByWeekday, [f.wd ?? '6']: +(f.wv || 0) } } : x) }), 'Weekday minimum set')}>Set</button></label></div>
    <div>People on this service: {asg.map((a: any) => <span key={a.employeeId} className="btn" style={{ margin: 2 }}>{nm(a.employeeId)} ({a.role === 'BACKUP' ? 'backup' : 'main'}) <a onClick={() => cfg((i: Input) => ({ ...i, assignments: i.assignments.filter(x => !(x.employeeId === a.employeeId && x.processId === pid)) }), 'Assignment removed')}>✕</a></span>)}</div>
    <div className="row"><select value={f.ae ?? inp.employees[0].id} onChange={e => set('ae', e.target.value)}>{inp.employees.map((e: any) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
      <select value={f.ar ?? 'PRIMARY'} onChange={e => set('ar', e.target.value)}><option value="PRIMARY">Main person</option><option value="BACKUP">Backup only</option></select>
      <button className="btn pri" onClick={() => cfg((i: Input) => ({ ...i, assignments: [...i.assignments.filter(x => !(x.employeeId === (f.ae ?? inp.employees[0].id) && x.processId === pid)), { employeeId: f.ae ?? inp.employees[0].id, processId: pid, role: (f.ar ?? 'PRIMARY') as any }] }), 'Assignment added')}>+ Add person to this service</button></div>
    <h3>2. Add new people or brands</h3>
    <div className="row"><input placeholder="Employee name" value={f.en ?? ''} onChange={e => set('en', e.target.value)} /><select value={f.ep ?? pods[0]} onChange={e => set('ep', e.target.value)}>{pods.map((x: string) => <option key={x} value={x}>{podName(x)}</option>)}</select>
      <button className="btn" onClick={() => f.en && cfg((i: Input) => ({ ...i, employees: [...i.employees, { id: rid(), name: f.en, podId: f.ep ?? pods[0], preferredOff: [0] }] }), 'Employee added')}>Add employee</button></div>
    <div className="row"><input placeholder="Brand name" value={f.bn ?? ''} onChange={e => set('bn', e.target.value)} /><input placeholder="First process (e.g. CS)" value={f.pn ?? ''} onChange={e => set('pn', e.target.value)} />
      <select value={f.pc ?? 'ALWAYS'} onChange={e => set('pc', e.target.value)}><option value="ALWAYS">Every day (365)</option><option value="NO_HOLIDAYS">Every day except public holidays</option><option value="NO_SUN_HOLIDAYS">Not on Sundays &amp; public holidays</option></select>
      <button className="btn" onClick={() => { if (!f.bn || !f.pn) return; const b = rid(); brandNames.push(f.bn); (inp as any).__b = b; cfg((i: Input) => ({ ...i, processes: [...i.processes, { id: rid(), brandId: uid(3, brandNames.length - 1), name: f.pn, calendar: (f.pc ?? 'ALWAYS') as Cal, minCoverage: 1 }] }), 'Brand + process added') }}>Add brand &amp; process</button></div>
    <h3>3. Record time off and holidays</h3>
    <div className="row"><select value={f.le ?? inp.employees[0].id} onChange={e => set('le', e.target.value)}>{inp.employees.map((e: any) => <option key={e.id} value={e.id}>{e.name}</option>)}</select><input type="date" value={f.ld ?? ''} onChange={e => set('ld', e.target.value)} />
      <button className="btn" onClick={() => f.ld && cfg((i: Input) => ({ ...i, leaves: [...i.leaves, { employeeId: f.le ?? inp.employees[0].id, date: f.ld }] }), 'Approved leave added')}>Add approved leave</button>
      <button className="btn" onClick={() => f.ld && cfg((i: Input) => ({ ...i, compOffs: [...i.compOffs, { employeeId: f.le ?? inp.employees[0].id, date: f.ld }] }), 'Comp-off added')}>Add comp-off</button>
      <button className="btn" onClick={() => f.ld && cfg((i: Input) => ({ ...i, holidays: [...i.holidays, f.ld] }), 'Holiday added')}>Add public holiday</button></div>
    <small>Holidays: {inp.holidays.join(', ')} · Leaves: {inp.leaves.length} · Comp-offs: {inp.compOffs.length}</small></div>
}
