-- Retour arrière de sql/notifications_triggers.sql
-- Remet l'insertion ouverte d'avant (à éviter durablement : voir la spec).
begin;

drop trigger if exists trg_notify_recipe_like on public.recipe_likes;
drop trigger if exists trg_notify_recipe_comment on public.recipe_comments;
drop trigger if exists trg_notify_friendship on public.friendships;
drop trigger if exists trg_notify_friend_post on public.recipes;

drop function if exists public.notify_recipe_like();
drop function if exists public.notify_recipe_comment();
drop function if exists public.notify_friendship();
drop function if exists public.notify_friend_post();
drop function if exists public.notif_actor_name(uuid);

drop index if exists public.notifications_like_once;
drop policy if exists "Users delete own notifications" on public.notifications;

drop policy if exists "Service role inserts notifications" on public.notifications;
create policy "Service role inserts notifications"
  on public.notifications for insert with check (true);

commit;
