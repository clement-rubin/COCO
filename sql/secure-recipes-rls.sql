-- =====================================================================
-- Sécurisation de la table public.recipes (projet Supabase "coco")
--
-- État constaté le 2026-11-29 : RLS activée, mais 4 règles ouvertes à TOUT
-- le monde (rôle public, using = true) :
--   "Permettre insertion publique"    INSERT
--   "Permettre lecture publique"      SELECT
--   "Permettre mise à jour publique"  UPDATE
--   "Permettre suppression publique"  DELETE
-- => n'importe quel visiteur pouvait créer, modifier ou supprimer n'importe
--    quelle recette, directement en base.
--
-- ORDRE : déployer d'abord le code de la PR (l'API écrit désormais avec le
-- jeton de l'utilisateur connecté), PUIS exécuter ce script.
-- Idempotent : peut être relancé.
-- =====================================================================

begin;

-- 1. Retirer les règles d'écriture ouvertes à tous
drop policy if exists "Permettre insertion publique" on public.recipes;
drop policy if exists "Permettre mise à jour publique" on public.recipes;
drop policy if exists "Permettre suppression publique" on public.recipes;

-- 2. Lecture : inchangée, tout le monde peut lire les recettes
--    ("Permettre lecture publique" est conservée telle quelle).

-- 3. Écriture : uniquement un utilisateur connecté, uniquement sur ses recettes
drop policy if exists "recipes: insert own" on public.recipes;
create policy "recipes: insert own"
on public.recipes for insert
to authenticated
with check (user_id = auth.uid());

drop policy if exists "recipes: update own" on public.recipes;
create policy "recipes: update own"
on public.recipes for update
to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

drop policy if exists "recipes: delete own" on public.recipes;
create policy "recipes: delete own"
on public.recipes for delete
to authenticated
using (user_id = auth.uid());

-- 4. Compteurs : les triggers qui mettent à jour recipes.likes_count et
--    recipes.comments_count quand quelqu'un like / commente la recette d'un
--    AUTRE utilisateur. Sans SECURITY DEFINER ils s'exécutent avec les droits
--    de celui qui like ; avec la règle "update own" ci-dessus, leur UPDATE ne
--    toucherait plus aucune ligne et les compteurs resteraient figés.
--    On les fait s'exécuter avec les droits du propriétaire de la fonction,
--    avec un search_path fixé (bonne pratique pour SECURITY DEFINER).
alter function public.update_recipe_likes_count() security definer set search_path = public;
alter function public.update_recipe_comments_count() security definer set search_path = public;

-- 5. Likes comptés deux fois : DEUX triggers (recipe_likes_count_trigger et
--    trigger_update_recipe_likes_count) appellent la même fonction, qui fait
--    +1 / -1 à chaque fois. Constaté le 2026-11-29 : les 200 recettes likées
--    vérifiées avaient likes_count = 2 x le nombre réel de likes.
--    On n'en garde qu'un, puis on recalcule les compteurs depuis recipe_likes.
drop trigger if exists recipe_likes_count_trigger on public.recipe_likes;
drop trigger if exists trigger_update_recipe_likes_count on public.recipe_likes;
create trigger trigger_update_recipe_likes_count
  after insert or delete on public.recipe_likes
  for each row execute function public.update_recipe_likes_count();

update public.recipes r
set likes_count = coalesce(l.n, 0)
from (
  select rr.id, (select count(*) from public.recipe_likes x where x.recipe_id = rr.id) as n
  from public.recipes rr
) l
where l.id = r.id
  and r.likes_count is distinct from coalesce(l.n, 0);

commit;

-- 6. Vérification (lecture seule)
--    a) plus aucun écart entre likes_count et les likes réels (attendu : 0)
select count(*) as recettes_avec_ecart_de_likes
from public.recipes r
where r.likes_count <> (select count(*) from public.recipe_likes x where x.recipe_id = r.id);

--    b) un seul trigger de likes
select tgname from pg_trigger
where tgrelid = 'public.recipe_likes'::regclass and not tgisinternal;

--    c) règles et fonctions
select policyname, cmd, array_to_string(roles, ',') as roles,
       coalesce(qual, '-') as using_expr, coalesce(with_check, '-') as check_expr
from pg_policies
where schemaname = 'public' and tablename = 'recipes'
order by cmd, policyname;

select p.proname, p.prosecdef as security_definer, p.proconfig
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('update_recipe_likes_count', 'update_recipe_comments_count');

-- =====================================================================
-- RETOUR ARRIÈRE (seulement en cas de problème bloquant en prod) :
-- remet les anciennes règles ouvertes. À éviter : cela rouvre la faille.
--
-- begin;
-- drop policy if exists "recipes: insert own" on public.recipes;
-- drop policy if exists "recipes: update own" on public.recipes;
-- drop policy if exists "recipes: delete own" on public.recipes;
-- create policy "Permettre insertion publique" on public.recipes for insert to public with check (true);
-- create policy "Permettre mise à jour publique" on public.recipes for update to public using (true);
-- create policy "Permettre suppression publique" on public.recipes for delete to public using (true);
-- commit;
-- =====================================================================
