begin;
create or replace function public.save_substitute_document_with_note(
 p_school uuid,p_document uuid,p_actor uuid,p_expected jsonb,p_rows jsonb,p_expected_note text,p_note text
) returns void language plpgsql security definer set search_path=public as $$
declare d public.substitute_documents%rowtype;
begin
 select * into d from public.substitute_documents where id=p_document and school_id=p_school for update;
 if not found then raise exception 'ไม่พบเอกสารของโรงเรียนนี้'; end if;
 if d.note is distinct from p_expected_note then raise exception 'หมายเหตุถูกแก้ไขแล้ว กรุณาโหลดข้อมูลล่าสุด'; end if;
 if length(coalesce(p_note,''))>2000 then raise exception 'หมายเหตุท้ายเอกสารต้องไม่เกิน 2,000 ตัวอักษร'; end if;
 perform public.save_substitute_document(p_school,p_document,p_actor,p_expected,p_rows);
 update public.substitute_documents set note=nullif(btrim(p_note),''),updated_at=now() where id=p_document and school_id=p_school;
end $$;
revoke all on function public.save_substitute_document_with_note(uuid,uuid,uuid,jsonb,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.save_substitute_document_with_note(uuid,uuid,uuid,jsonb,jsonb,text,text) to service_role;
notify pgrst, 'reload schema';
commit;
