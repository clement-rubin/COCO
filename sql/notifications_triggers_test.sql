-- Scénarios des triggers de notifications.
-- À lancer dans Supabase > SQL Editor APRÈS sql/notifications_triggers.sql.
-- Tout est annulé à la fin (ROLLBACK) : aucune donnée réelle n'est touchée.
-- Résultat attendu : "NOTICE: OK : 9 scénarios passent". Toute erreur commence par "FAIL".

begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'alice@notif-test.local'),
  ('00000000-0000-0000-0000-0000000000b2', 'bob@notif-test.local');

insert into public.profiles (user_id, display_name) values
  ('00000000-0000-0000-0000-0000000000a1', 'Alice Test'),
  ('00000000-0000-0000-0000-0000000000b2', 'Bob Test')
on conflict (user_id) do update set display_name = excluded.display_name;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c3', 'carol@notif-test.local'),
  ('00000000-0000-0000-0000-0000000000d4', 'dave@notif-test.local');

insert into public.profiles (user_id, display_name) values
  ('00000000-0000-0000-0000-0000000000c3', 'Carol Test'),
  ('00000000-0000-0000-0000-0000000000d4', 'Dave Test')
on conflict (user_id) do update set display_name = excluded.display_name;

insert into public.recipes (id, title, author, user_id) values
  ('00000000-0000-0000-0000-00000000aa01', 'Gratin de test', 'Alice Test', '00000000-0000-0000-0000-0000000000a1');

do $$
declare
  alice constant uuid := '00000000-0000-0000-0000-0000000000a1';
  bob   constant uuid := '00000000-0000-0000-0000-0000000000b2';
  plat  constant uuid := '00000000-0000-0000-0000-00000000aa01';
  carol constant uuid := '00000000-0000-0000-0000-0000000000c3';
  dave  constant uuid := '00000000-0000-0000-0000-0000000000d4';
  n int;
begin
  -- 0. Publier sans ami ne notifie personne
  select count(*) into n from public.notifications where target_user_id in (alice, bob);
  if n <> 0 then raise exception 'FAIL 0: % notification(s) inattendue(s) après publication sans ami', n; end if;

  -- 1. Bob aime le plat d'Alice : Alice reçoit 1 notification
  insert into public.recipe_likes (recipe_id, user_id) values (plat, bob);
  select count(*) into n from public.notifications where target_user_id = alice and type = 'recipe_liked';
  if n <> 1 then raise exception 'FAIL 1: attendu 1 notification de like, obtenu %', n; end if;

  -- 2. Alice aime son propre plat : rien de plus
  insert into public.recipe_likes (recipe_id, user_id) values (plat, alice);
  select count(*) into n from public.notifications where target_user_id = alice and type = 'recipe_liked';
  if n <> 1 then raise exception 'FAIL 2: un like sur son propre plat a notifié (total %)', n; end if;

  -- 3. Bob retire puis remet son like : toujours 1
  delete from public.recipe_likes where recipe_id = plat and user_id = bob;
  insert into public.recipe_likes (recipe_id, user_id) values (plat, bob);
  select count(*) into n from public.notifications where target_user_id = alice and type = 'recipe_liked';
  if n <> 1 then raise exception 'FAIL 3: like remis = doublon (total %)', n; end if;

  -- 4. Bob commente : Alice reçoit 1 notification de commentaire
  insert into public.recipe_comments (recipe_id, user_id, text) values (plat, bob, 'Délicieux');
  select count(*) into n from public.notifications where target_user_id = alice and type = 'recipe_commented';
  if n <> 1 then raise exception 'FAIL 4: attendu 1 notification de commentaire, obtenu %', n; end if;

  -- 5. Alice commente son propre plat : rien de plus
  insert into public.recipe_comments (recipe_id, user_id, text) values (plat, alice, 'Merci');
  select count(*) into n from public.notifications where target_user_id = alice and type = 'recipe_commented';
  if n <> 1 then raise exception 'FAIL 5: un commentaire sur son propre plat a notifié (total %)', n; end if;

  -- 6. Bob demande Alice en ami : Alice reçoit la demande
  insert into public.friendships (user_id, friend_id, status) values (bob, alice, 'pending');
  select count(*) into n from public.notifications where target_user_id = alice and type = 'friend_request';
  if n <> 1 then raise exception 'FAIL 6: attendu 1 demande d''ami, obtenu %', n; end if;

  -- 7. Alice accepte : Bob reçoit l'acceptation
  update public.friendships set status = 'accepted' where user_id = bob and friend_id = alice;
  select count(*) into n from public.notifications where target_user_id = bob and type = 'friend_accepted';
  if n <> 1 then raise exception 'FAIL 7: attendu 1 acceptation, obtenu %', n; end if;

  -- 8. Alice publie un plat : Bob (son ami) est prévenu, pas Alice
  insert into public.recipes (id, title, author, user_id) values
    ('00000000-0000-0000-0000-00000000aa02', 'Tarte de test', 'Alice Test', alice);
  select count(*) into n from public.notifications where target_user_id = bob and type = 'friend_posted';
  if n <> 1 then raise exception 'FAIL 8: attendu 1 notification de plat d''ami pour Bob, obtenu %', n; end if;
  select count(*) into n from public.notifications where target_user_id = alice and type = 'friend_posted';
  if n <> 0 then raise exception 'FAIL 8b: Alice a été notifiée de son propre plat'; end if;

  -- 9. Demande renvoyée (rejected -> pending) : une seule notification tant qu'elle n'est pas lue
  insert into public.friendships (user_id, friend_id, status) values (carol, dave, 'rejected');
  update public.friendships set status = 'pending' where user_id = carol and friend_id = dave;
  select count(*) into n from public.notifications where target_user_id = dave and type = 'friend_request';
  if n <> 1 then raise exception 'FAIL 9: attendu 1 demande d''ami après renvoi, obtenu %', n; end if;

  update public.friendships set status = 'rejected' where user_id = carol and friend_id = dave;
  update public.friendships set status = 'pending' where user_id = carol and friend_id = dave;
  select count(*) into n from public.notifications where target_user_id = dave and type = 'friend_request';
  if n <> 1 then raise exception 'FAIL 9b: demande renvoyée = doublon (total %)', n; end if;

  raise notice 'OK : 9 scénarios passent';
end;
$$;

rollback;
