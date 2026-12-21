-- =====================================================================
-- Notifications COCO : création automatique par triggers
--
-- À lancer dans Supabase > SQL Editor. Idempotent (peut être relancé).
-- Avant : sauvegarder la table `notifications` (voir docs/notifications-deploy.md).
-- Retour arrière : sql/notifications_rollback.sql
--
-- Types créés : recipe_liked, recipe_commented, friend_request,
-- friend_accepted, friend_posted.
-- =====================================================================

begin;

-- 1. Droits : la table n'est plus ouverte à l'insertion. Seuls les triggers
--    ci-dessous (SECURITY DEFINER) et le rôle service (qui ignore la RLS)
--    peuvent écrire. Chacun lit, marque comme lu et supprime ses propres lignes.
drop policy if exists "Service role inserts notifications" on public.notifications;
drop policy if exists "Users read own notifications" on public.notifications;
drop policy if exists "Users update own notifications" on public.notifications;
drop policy if exists "Users delete own notifications" on public.notifications;

create policy "Users read own notifications"
  on public.notifications for select using (target_user_id = auth.uid());
create policy "Users update own notifications"
  on public.notifications for update using (target_user_id = auth.uid());
create policy "Users delete own notifications"
  on public.notifications for delete using (target_user_id = auth.uid());

-- 2. Un même like ne notifie qu'une fois (like retiré puis remis : rien de neuf)
create unique index if not exists notifications_like_once
  on public.notifications (target_user_id, (data->>'recipeId'), (data->>'actorId'))
  where type = 'recipe_liked';

-- 3. Nom affiché de la personne qui agit
create or replace function public.notif_actor_name(p_user uuid)
returns text
language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select display_name from public.profiles where user_id = p_user),
    'Quelqu''un'
  );
$$;

-- 4. Like sur un plat
create or replace function public.notify_recipe_like()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  r record;
begin
  select user_id, title into r from public.recipes where id = new.recipe_id;
  if r.user_id is null or r.user_id = new.user_id then
    return new;
  end if;

  insert into public.notifications (target_user_id, type, title, body, data)
  values (
    r.user_id,
    'recipe_liked',
    public.notif_actor_name(new.user_id) || ' aime ton plat',
    coalesce(r.title, 'Ton plat'),
    jsonb_build_object('recipeId', new.recipe_id, 'actorId', new.user_id)
  )
  on conflict do nothing;

  return new;
exception when others then
  -- Une notification ratée ne doit jamais empêcher le like
  raise warning 'notify_recipe_like: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists trg_notify_recipe_like on public.recipe_likes;
create trigger trg_notify_recipe_like
  after insert on public.recipe_likes
  for each row execute function public.notify_recipe_like();

-- 5. Commentaire sur un plat
create or replace function public.notify_recipe_comment()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  r record;
begin
  select user_id into r from public.recipes where id = new.recipe_id;
  if r.user_id is null or r.user_id = new.user_id then
    return new;
  end if;

  insert into public.notifications (target_user_id, type, title, body, data)
  values (
    r.user_id,
    'recipe_commented',
    public.notif_actor_name(new.user_id) || ' a commenté ton plat',
    left(new.text, 120),
    jsonb_build_object('recipeId', new.recipe_id, 'actorId', new.user_id, 'commentId', new.id)
  );

  return new;
exception when others then
  raise warning 'notify_recipe_comment: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists trg_notify_recipe_comment on public.recipe_comments;
create trigger trg_notify_recipe_comment
  after insert on public.recipe_comments
  for each row execute function public.notify_recipe_comment();

-- 6. Amitiés : demande reçue, demande acceptée
--    Une demande renvoyée est un UPDATE rejected -> pending (voir pages/amis.js).
--    Tant qu'une demande de la même personne n'est pas lue, on n'en ajoute pas une autre.
create or replace function public.notify_friendship()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'pending' then
      insert into public.notifications (target_user_id, type, title, body, data)
      select
        new.friend_id,
        'friend_request',
        public.notif_actor_name(new.user_id) || ' veut devenir ton ami',
        null,
        jsonb_build_object('actorId', new.user_id, 'friendshipId', new.id)
      where not exists (
        select 1 from public.notifications n
        where n.target_user_id = new.friend_id
          and n.type = 'friend_request'
          and n.read = false
          and n.data->>'actorId' = new.user_id::text
      );
    end if;
  elsif new.status is distinct from old.status then
    if new.status = 'pending' then
      insert into public.notifications (target_user_id, type, title, body, data)
      select
        new.friend_id,
        'friend_request',
        public.notif_actor_name(new.user_id) || ' veut devenir ton ami',
        null,
        jsonb_build_object('actorId', new.user_id, 'friendshipId', new.id)
      where not exists (
        select 1 from public.notifications n
        where n.target_user_id = new.friend_id
          and n.type = 'friend_request'
          and n.read = false
          and n.data->>'actorId' = new.user_id::text
      );
    elsif new.status = 'accepted' and old.status = 'pending' then
      insert into public.notifications (target_user_id, type, title, body, data)
      values (
        new.user_id,
        'friend_accepted',
        public.notif_actor_name(new.friend_id) || ' a accepté ta demande',
        null,
        jsonb_build_object('actorId', new.friend_id, 'friendshipId', new.id)
      );
    end if;
  end if;

  return new;
exception when others then
  raise warning 'notify_friendship: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists trg_notify_friendship on public.friendships;
create trigger trg_notify_friendship
  after insert or update of status on public.friendships
  for each row execute function public.notify_friendship();

-- 7. Un ami publie un plat (une ligne par ami accepté, 200 au maximum)
--    "distinct" : la table peut contenir une amitié dans les deux sens pour la
--    même paire (voir sql/fix-duplicate-friendships.sql) ; un ami = une notification.
create or replace function public.notify_friend_post()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  actor text;
begin
  if new.user_id is null then
    return new;
  end if;

  actor := public.notif_actor_name(new.user_id);

  insert into public.notifications (target_user_id, type, title, body, data)
  select
    t.target_user_id,
    'friend_posted',
    actor || ' a publié un plat',
    coalesce(new.title, 'Un nouveau plat'),
    jsonb_build_object('recipeId', new.id, 'actorId', new.user_id)
  from (
    select distinct
      case when f.user_id = new.user_id then f.friend_id else f.user_id end as target_user_id
    from public.friendships f
    where f.status = 'accepted'
      and (f.user_id = new.user_id or f.friend_id = new.user_id)
    limit 200
  ) t;

  return new;
exception when others then
  raise warning 'notify_friend_post: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists trg_notify_friend_post on public.recipes;
create trigger trg_notify_friend_post
  after insert on public.recipes
  for each row execute function public.notify_friend_post();

-- 8. Verrouillage : ces fonctions ne se déclenchent que par les triggers.
--    Sans cela, tout utilisateur connecté pourrait les appeler via /rest/v1/rpc.
--    Les triggers continuent de tourner : ils s'exécutent avec les droits du propriétaire.
revoke execute on function public.notif_actor_name(uuid) from public, anon, authenticated;
revoke execute on function public.notify_recipe_like() from public, anon, authenticated;
revoke execute on function public.notify_recipe_comment() from public, anon, authenticated;
revoke execute on function public.notify_friendship() from public, anon, authenticated;
revoke execute on function public.notify_friend_post() from public, anon, authenticated;

-- 9. Temps réel : la cloche reçoit les nouvelles lignes sans attendre
do $$
begin
  alter publication supabase_realtime add table public.notifications;
exception when duplicate_object then
  null; -- déjà publiée
end;
$$;

commit;
