import { writeFileSync } from 'fs'
import { sample, podNames, brandNames, uid } from '../src/data/sample'
const q = (s: string) => `'${s.replace(/'/g, "''")}'`, o: string[] = []
podNames.forEach((n, i) => o.push(`insert into pods(id,name) values('${uid(1, i)}',${q(n)});`))
sample.employees.forEach((e, i) => o.push(`insert into employees(id,employee_code,name,email,designation,pod_id,preferred_off) values('${e.id}','DS${1000 + i}',${q(e.name)},'emp${i}@datastraw.example','${i < 4 ? 'Pod Lead' : 'Executive'}','${e.podId}','{${e.preferredOff}}');`))
podNames.forEach((_, i) => o.push(`update pods set lead_employee_id='${uid(2, i)}' where id='${uid(1, i)}';`))
brandNames.forEach((n, i) => o.push(`insert into brands(id,name) values('${uid(3, i)}',${q(n)});`))
sample.processes.forEach(p => o.push(`insert into processes(id,brand_id,name,calendar,min_coverage,min_by_weekday) values('${p.id}','${p.brandId}',${q(p.name)},'${p.calendar}',${p.minCoverage},'${JSON.stringify(p.minByWeekday ?? {})}');`))
sample.assignments.forEach(a => o.push(`insert into employee_process_assignments(employee_id,process_id,role) values('${a.employeeId}','${a.processId}','${a.role}');`))
o.push(`insert into employee_brand_assignments(employee_id,brand_id) select distinct a.employee_id,p.brand_id from employee_process_assignments a join processes p on p.id=a.process_id;`)
sample.holidays.forEach(h => o.push(`insert into public_holidays(date,name) values('${h}','Christmas');`))
sample.leaves.forEach(l => o.push(`insert into leave_requests(employee_id,date,status) values('${l.employeeId}','${l.date}','APPROVED');`))
sample.compOffs.forEach(l => o.push(`insert into comp_offs(employee_id,date,status) values('${l.employeeId}','${l.date}','APPROVED');`))
writeFileSync('supabase/seed.sql', o.join('\n') + '\n')
