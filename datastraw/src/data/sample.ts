import type { Input, Proc, Asg } from '../lib/engine'
export const uid = (ns: number, n: number) => `${ns.toString(16).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`
const first = ['Aarav','Diya','Kabir','Meera','Rohan','Sana','Vikram','Ishita','Arjun','Neha','Karan','Priya','Rahul','Tanvi','Yash','Zoya','Dev','Anika','Manav','Riya','Sahil','Tara','Uday','Veda','Nikhil','Pooja','Omkar','Kriti','Harsh','Leela','Mohit','Naina','Ojas']
export const podNames = ['Pod Alpha', 'Pod Beta', 'Pod Gamma', 'Pod Delta']
export const brandNames = ['Kurkure Kitchen','Zenith Wear','Bloom Skincare','Urban Brew','PawPerfect','Glow Co','Nomad Gear','Spice Route','Luna Lingerie','TechNest','Fit Fuel','Craft Candles','Aqua Pure','Vogue Vault','Green Grocer','Little Lark','Bold Barber','Home Haven','Silk & Sage','Pixel Play']
export const employees = first.map((n, i) => ({ id: uid(2, i), name: `${n} ${['Sharma','Iyer','Khan','Patel','Nair'][i % 5]}`, podId: uid(1, i % 4), preferredOff: [i % 7] }))
export const processes: Proc[] = []
brandNames.forEach((_, i) => {
  const b = uid(3, i), cal = (['ALWAYS', 'NO_HOLIDAYS', 'NO_SUN_HOLIDAYS'] as const)[i % 3]
  processes.push({ id: uid(4, i * 4), brandId: b, name: 'CS', calendar: cal, minCoverage: 1, ...(i === 16 ? { minByWeekday: { 6: 2, 0: 2 } } : {}) })
  if (i % 2 === 0) processes.push({ id: uid(4, i * 4 + 1), brandId: b, name: 'ACC', calendar: 'NO_SUN_HOLIDAYS', minCoverage: 1 })
  if (i % 4 === 0) processes.push({ id: uid(4, i * 4 + 2), brandId: b, name: 'Retention', calendar: 'NO_HOLIDAYS', minCoverage: 1 })
  if (i % 5 === 0) processes.push({ id: uid(4, i * 4 + 3), brandId: b, name: 'NDR', calendar: 'ALWAYS', minCoverage: 1 })
})
/** Brands 0-15 single-resource (one PRIMARY; 12 people cover 16 brands). Brands 16-19 have 2-3 PRIMARY staff. Employees 21-32 are BACKUP pool. */
const staff: Record<number, number[]> = { 16: [12, 13, 14], 17: [15, 16], 18: [17, 18], 19: [19, 20] }
export const assignments: Asg[] = []
brandNames.forEach((_, i) => {
  const prim = staff[i] ?? [i % 12]
  processes.filter(p => p.brandId === uid(3, i)).forEach(p => {
    prim.forEach(e => assignments.push({ employeeId: uid(2, e), processId: p.id, role: 'PRIMARY' }))
    for (let k = 0; k < 12; k++) if ([(k * 2) % 20, (k * 2 + 1) % 20].includes(i)) assignments.push({ employeeId: uid(2, 21 + k), processId: p.id, role: 'BACKUP' })
  })
})
export const sample: Input = {
  year: 2026, month: 12, employees, processes, assignments, holidays: ['2026-12-25'],
  leaves: [{ employeeId: uid(2, 0), date: '2026-12-10' }, { employeeId: uid(2, 7), date: '2026-12-15' }, { employeeId: uid(2, 24), date: '2026-12-15' }],
  compOffs: [{ employeeId: uid(2, 3), date: '2026-12-14' }], unavailability: [],
}
