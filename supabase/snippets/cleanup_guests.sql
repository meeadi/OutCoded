-- Delete guest accounts that haven't played for 30 days (their answers go with them).
delete from auth.users u
where u.is_anonymous
  and u.created_at < now() - interval '30 days'
  and not exists (
      select 1 from public.attempts a
      where a.user_id = u.id and a.shown_at > now() - interval '30 days'
  );