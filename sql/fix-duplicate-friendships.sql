-- =====================================================================
-- Amitiés en double (A -> B ET B -> A) — projet Supabase "coco"
-- (bokfmtmbngwifgliliqc), PAS le projet ALEX.
--
-- Constat (2026-11-29) : la contrainte existante unique_friendship porte sur
-- (user_id, friend_id) dans un seul sens. Rien n'empêche donc une deuxième
-- amitié dans l'autre sens. Exemple trouvé : deux amitiés « acceptées » entre
-- les mêmes comptes (créées le 2025-06-23 et le 2026-03-07), d'où un ami
-- affiché deux fois et un compteur d'amis gonflé.
--
-- 1. APERÇU (lecture seule) : lancez d'abord cette requête seule pour voir
--    ce qui sera supprimé (rang > 1).
--
-- select id, user_id, friend_id, status, created_at, rang
-- from (
--   select f.*, row_number() over (
--     partition by least(user_id, friend_id), greatest(user_id, friend_id)
--     order by (status = 'blocked') desc, (status = 'accepted') desc, created_at asc, id
--   ) as rang
--   from public.friendships f
-- ) x
-- where rang > 1 or user_id = friend_id;
-- =====================================================================

begin;

-- 2. Une seule amitié par paire : on garde un blocage s'il y en a un, sinon
--    une amitié acceptée, sinon la plus ancienne.
with ranked as (
  select id,
         row_number() over (
           partition by least(user_id, friend_id), greatest(user_id, friend_id)
           order by (status = 'blocked') desc, (status = 'accepted') desc, created_at asc, id
         ) as rang
  from public.friendships
)
delete from public.friendships f
using ranked r
where r.id = f.id and r.rang > 1;

-- Amitié avec soi-même (ne devrait pas exister)
delete from public.friendships where user_id = friend_id;

-- 3. Empêcher que ça se reproduise, quel que soit le sens
create unique index if not exists friendships_unique_pair
  on public.friendships (least(user_id, friend_id), greatest(user_id, friend_id));

commit;

-- 4. Vérification (lecture seule) : doit renvoyer 0
select count(*) as paires_en_double
from (
  select least(user_id, friend_id) a, greatest(user_id, friend_id) b
  from public.friendships
  group by 1, 2
  having count(*) > 1
) d;
