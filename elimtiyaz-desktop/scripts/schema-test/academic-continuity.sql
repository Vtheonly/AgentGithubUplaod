-- Local fixture. Always execute in a rollback transaction.
set local request.jwt.claims = '{"role":"service_role"}';
do $test$
declare
  school uuid := (select tenant_id from public.academic_levels limit 1);
  family uuid; child uuid; source uuid; target uuid; section_id uuid; cycle uuid; candidate uuid;
  decisions jsonb; first_teacher uuid; second_teacher uuid; course uuid;
begin
  insert into public.academic_years(tenant_id,label,code,start_date,end_date,term_structure)
    values(school,'2095-2096','2095-2096','2095-09-01','2096-06-30','trimester') returning id into source;
  insert into public.academic_years(tenant_id,label,code,start_date,end_date,term_structure)
    values(school,'2096-2097','2096-2097','2096-09-01','2097-06-30','trimester') returning id into target;
  insert into public.classes(tenant_id,academic_year_id,academic_level_id,code,name,grade_code,section)
    select school,source,id,'CHECK5','5 AP A','5ap','A' from public.academic_levels
    where tenant_id=school and grade_code='5ap' returning id into strict section_id;
  insert into public.personnel(tenant_id,personnel_code,first_name,last_name,staff_category)
    values(school,'CHECK-T1','أمينة','Test','teaching') returning id into first_teacher;
  insert into public.personnel(tenant_id,personnel_code,first_name,last_name,staff_category)
    values(school,'CHECK-T2','Samir','Test','teaching') returning id into second_teacher;
  update public.classes set homeroom_teacher_id=first_teacher where id=section_id;
  select id into strict course from public.subjects where tenant_id=school and is_active limit 1;
  insert into public.class_subjects(tenant_id,class_id,subject_id,teacher_id,weekly_hours,coefficient,consecutive_periods)
    values(school,section_id,course,first_teacher,5,4,2);
  begin
    insert into public.class_subjects(tenant_id,class_id,subject_id,teacher_id)
      values(school,section_id,course,second_teacher);
    raise exception 'Duplicate course accepted';
  exception when unique_violation then null;
  end;
  update public.class_subjects set teacher_id=second_teacher
    where tenant_id=school and class_id=section_id and subject_id=course and teacher_id=first_teacher;
  update public.class_subjects set teacher_id=null
    where tenant_id=school and class_id=section_id and subject_id=course and teacher_id=first_teacher;
  if found then raise exception 'Stale assignment overwrote the replacement'; end if;
  insert into public.parents(tenant_id,parent_code,first_name,last_name,primary_phone)
    values(school,'CHECK-P','Parent','Test','0000000000') returning id into family;
  insert into public.students(tenant_id,parent_id,student_code,first_name,last_name,date_of_birth,grade_level_code,class_id,enrollment_status,is_active)
    values(school,family,'CHECK-S','Élève','Test','2085-01-01','5ap',section_id,'active',true) returning id into child;
  perform public.fn_create_promotion_cycle('2095-2096','2096-2097',null,'Test',school);
  select id into strict cycle from public.promotion_cycles where tenant_id=school and source_academic_year='2095-2096';
  decisions := jsonb_build_array(jsonb_build_object('student_id',child,'academic_year','2095-2096',
    'cycle','primaire','class_id',section_id,'class_name','5 AP A','grade_code','5ap','grade_year',5,
    'decision','promoted','next_grade_code','1am','gpa',null));
  begin
    perform public.fn_confirm_promotion_cycle_class(cycle,section_id,decisions||decisions,true,null,'Test',school);
    raise exception 'Duplicate not rejected';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.fn_confirm_promotion_cycle_class(cycle,section_id,decisions,false,null,'Test',school);
    raise exception 'Missing marks not acknowledged';
  exception when sqlstate 'P0001' then
    if position('[NOTES_INCOMPLETES]' in sqlerrm)=0 then raise; end if;
  end;
  perform public.fn_confirm_promotion_cycle_class(cycle,section_id,decisions,true,null,'Test',school);
  begin
    perform public.fn_generate_re_enrollment_candidates(target,source,null,'Test',school);
    raise exception 'Reverse year order accepted';
  exception when sqlstate '22023' then null;
  end;
  perform public.fn_generate_re_enrollment_candidates(source,target,null,'Test',school);
  select id into strict candidate from public.re_enrollments where student_id=child and target_academic_year_id=target
    and final_average is null and final_decision='promoted' and expected_grade_level_code='1am'
    and source_grade_level_code='5ap' and source_class_id=section_id;
  perform public.fn_re_enroll_student(candidate,'1am',p_tenant_id=>school);
  if not exists (select 1 from public.student_academic_histories h
      join public.classes c on c.id=h.class_id join public.class_subjects a on a.class_id=c.id
      where h.student_id=child and c.academic_year_id=source and c.homeroom_teacher_id=first_teacher
        and a.subject_id=course and a.teacher_id=second_teacher and a.weekly_hours=5
        and a.coefficient=4 and a.consecutive_periods=2) then
    raise exception 'Historical teachers or course settings lost';
  end if;
  if not exists (select 1 from public.students s join public.student_academic_histories h on h.student_id=s.id
      where s.id=child and s.parent_id=family and s.grade_level_code='1am' and h.academic_year='2095-2096'
        and h.grade_code='5ap' and h.gpa is null and h.class_id=section_id) then
    raise exception 'Student history or family link lost';
  end if;
end
$test$;
