-- 123_schedule_activity_band_guard.sql
-- ป้องกันไม่ให้กิจกรรมพัฒนาผู้เรียนแยกตามช่วงชั้น (education_band = '1'..'4')
-- ไปสร้างแถวซ้ำในตารางสอน (class_schedule_activities) โดยให้ตารางสอนใช้เฉพาะรายการกลาง (education_band = '0')

begin;

create or replace function public.add_class_learner_development() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into class_schedule_activities(classroom_id, academic_year_id, evaluation_setting_id, teacher_id, weekly_periods)
  select new.id, new.academic_year_id, e.id, null, 0
  from evaluation_settings e
  where e.school_id = new.school_id
    and e.kind = 'activities'
    and e.education_band = '0'
    and e.is_active
  on conflict(classroom_id, academic_year_id, activity_key) do nothing;
  return new;
end;
$$;

create or replace function public.sync_manual_schedule_activity() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'activities' and new.education_band = '0' and new.is_active then
    insert into class_schedule_activities(classroom_id, academic_year_id, evaluation_setting_id, teacher_id, weekly_periods)
    select c.id, c.academic_year_id, new.id, null, 0
    from classrooms c
    join academic_years y on y.id = c.academic_year_id and y.school_id = c.school_id
    where c.school_id = new.school_id
    on conflict(classroom_id, academic_year_id, activity_key) do nothing;
  end if;
  return new;
end;
$$;

-- ลบแถว class_schedule_activities ที่ถูกสร้างซ้ำจากช่วงชั้น 1-4 (เฉพาะที่ยังไม่ได้ลงตารางจริง)
delete from public.class_schedule_activities a
using public.evaluation_settings e
where a.evaluation_setting_id = e.id
  and e.kind = 'activities'
  and e.education_band <> '0'
  and not exists (
    select 1 from public.class_schedule_slots s where s.activity_id = a.id
  );

commit;
