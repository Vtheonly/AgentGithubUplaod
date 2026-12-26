-- Isolated, synthetic school from the portal fixture. One gap in 136 periods.
insert into personnel(tenant_id,personnel_code,first_name,last_name,staff_category)
select :'tenant','TT'||n,'Test','Test','teaching' from generate_series(1,17) n;
insert into rooms(tenant_id,code,name,capacity)
select :'tenant','TT'||n,'Test '||n,50 from generate_series(1,17) n;
insert into classes(tenant_id,academic_year_id,academic_level_id,section,code,capacity)
select y.tenant_id,y.id,l.id,'TT'||n,'TT'||n,25
from academic_years y join academic_levels l on l.tenant_id=y.tenant_id
cross join generate_series(1,17) n
where y.tenant_id=:'tenant' and l.grade_code='1ap' and y.code='2026-2027';
insert into class_subjects(tenant_id,class_id,subject_id,teacher_id,weekly_hours)
select c.tenant_id,c.id,s.id,p.id,8 from classes c
join subjects s on s.tenant_id=c.tenant_id and s.code='test'
join personnel p on p.tenant_id=c.tenant_id and p.personnel_code=c.code
where c.tenant_id=:'tenant' and c.code like 'TT%';
insert into timetable_configurations(tenant_id,academic_year_id,label,school_days,periods,max_periods_per_day)
select tenant_id,id,'Test',array['monday','tuesday'],(
  select jsonb_agg(jsonb_build_object('index',p,'startMinutes',420+p*60,'endMinutes',480+p*60) order by p)
  from generate_series(1,5) p
),5 from academic_years where tenant_id=:'tenant' and code='2026-2027';
insert into timetable_versions(tenant_id,academic_year_id,version_number,unplaced_count)
select tenant_id,id,1,1 from academic_years where tenant_id=:'tenant' and code='2026-2027';
insert into timetable_entries(tenant_id,academic_year_id,version_id,class_id,subject_id,teacher_id,room_id,
 day,period_index,start_minutes,end_minutes)
select c.tenant_id,c.academic_year_id,v.id,c.id,a.subject_id,a.teacher_id,r.id,
 d.name,p,420+p*60,480+p*60 from classes c
join class_subjects a on a.class_id=c.id
join timetable_versions v on v.academic_year_id=c.academic_year_id
join rooms r on r.tenant_id=c.tenant_id and r.code=c.code
cross join (values ('monday'),('tuesday')) as d(name)
cross join generate_series(1,4) p
where c.tenant_id=:'tenant' and c.code like 'TT%'
  and not (c.code='TT1' and d.name='tuesday' and p=4);
