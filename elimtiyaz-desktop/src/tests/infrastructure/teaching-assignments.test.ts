import { expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SupabaseSubjectRepository } from "../../infrastructure/supabase/repositories/supabase-academic-repository";
import { MockSubjectRepository } from "../../infrastructure/mock/repositories/academic-repository";
import { store } from "../../infrastructure/mock/repositories/mock-store";

const tenant = "11111111-1111-4111-8111-111111111111";
const teacherId = "22222222-2222-4222-8222-222222222222";
const previous = {id:"link",classId:"group",subjectId:"science",teacherId:null,teacherName:null,
  coefficient:4,weeklyHours:5,consecutivePeriods:2,requiredRoomType:"laboratory"};
const resources = {teacherId,teacherName:"أمينة",requiredRoomType:"laboratory"};

it("local assignments reject duplicate inserts and stale replacements and publish the preserved course",async()=>{
  const before = store.classSubjects;
  try {
    store.classSubjects = [previous];
    store.notifyClassSubjects();
    const repo = new MockSubjectRepository();
    const observed = repo.observeByClass(previous.classId);
    expect((await repo.assignSubjectToClass(previous)).ok).toBe(false);
    expect((await repo.updateAssignmentResources(previous,resources)).ok).toBe(true);
    expect((await repo.updateAssignmentResources(previous,resources)).ok).toBe(false);
    expect(observed.get()).toEqual([{...previous,...resources}]);
    expect(repo.observeAllClassSubjects().get()).toEqual(observed.get());
  } finally {
    store.classSubjects = before;
    store.notifyClassSubjects();
  }
});

it.each([false,true])("Supabase assignment uses tenant and previous values, conflict %s",async(conflict)=>{
  localStorage.setItem("el-imtiyaz.session",JSON.stringify({tenantId:tenant,userId:"test"}));
  try {
    const filters:Record<string,unknown> = {};
    let patch:Record<string,unknown> = {};
    const row = {id:"link",class_id:"group",subject_id:"science",weekly_hours:5,coefficient:4,consecutive_periods:2};
    const client = {from(table:string) {
      let writing=false;
      const q = {
        select:()=>q, update:(p:typeof patch)=>{writing=true;patch=p;return q;},
        eq:(k:string,v:unknown)=>{if(writing) filters[k]=v;return q;},
        is:(k:string,v:unknown)=>q.eq(k,v),
        order:async()=>({data:table==="class_subjects"?[{...row,...(conflict?{}:patch)}]:[]}),
        maybeSingle:async()=>({data:conflict?null:{...row,...patch},error:null}),
      };
      return q;
    }};
    const repo = new SupabaseSubjectRepository(client as unknown as SupabaseClient);
    const result = await repo.updateAssignmentResources(previous,resources);
    expect(result.ok).toBe(!conflict);
    expect(filters).toEqual({tenant_id:tenant,id:"link",class_id:"group",subject_id:"science",is_active:true,
      teacher_id:null,required_room_type:"laboratory"});
    expect(patch).toEqual({teacher_id:teacherId,teacher_name:"أمينة",required_room_type:"laboratory"});
    if (!conflict) expect(repo.observeAllClassSubjects().get()).toEqual([{...previous,...resources}]);
  } finally {localStorage.removeItem("el-imtiyaz.session");}
});
