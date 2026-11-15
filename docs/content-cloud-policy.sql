alter policy content_select on public.content_workspace using (owner = (select auth.uid()));
