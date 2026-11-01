-- Remove current zone definitions and technician-zone mappings.
-- Existing jobs are preserved; their zone_id is set to NULL by the foreign key.
begin;

delete from public.zone_technicians;
delete from public.zones;

commit;
