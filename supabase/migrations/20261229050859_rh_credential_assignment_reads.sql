-- RH already has access to employee dossiers. Only active assignments of active
-- promoters are necessary for generating credentials; no write permissions change.
CREATE POLICY "Active RH can read promoter credential assignments"
ON public.employee_store_assignments FOR SELECT TO authenticated
USING (
  active IS TRUE
  AND (SELECT private.current_active_role()) = 'RH'
  AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = employee_store_assignments.employee_id
      AND p.active IS TRUE AND p.role = 'PROMOTOR'
  )
);
NOTIFY pgrst, 'reload schema';
