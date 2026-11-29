-- =====================================================================
-- Commentaires : rapatrier les anciens commentaires et réparer le compteur
-- Projet Supabase "coco" (bokfmtmbngwifgliliqc) — PAS le projet ALEX.
--
-- Constat (2026-11-29) :
--  * l'app (API /api/comments) lit et écrit dans public.recipe_comments,
--    qui était vide ;
--  * les 9 commentaires existants sont dans l'ancienne table public.comments
--    (colonne "content") : ils n'apparaissaient nulle part ;
--  * le trigger du compteur (update_recipe_comments_count) est posé sur
--    recipe_comments : recipes.comments_count restait donc à 0.
--
-- Ce script COPIE les anciens commentaires dans recipe_comments (la table
-- public.comments n'est ni modifiée ni supprimée), puis recalcule
-- recipes.comments_count. Rejouable : un commentaire déjà copié n'est pas
-- recopié.
-- =====================================================================

begin;

insert into public.recipe_comments (recipe_id, user_id, text, likes_count, created_at, updated_at)
select c.recipe_id,
       c.user_id,
       c.content,
       coalesce(c.likes, 0),
       c.created_at,
       coalesce(c.updated_at, c.created_at)
from public.comments c
where c.content is not null
  and btrim(c.content) <> ''
  and exists (select 1 from public.recipes r where r.id = c.recipe_id)
  and not exists (
    select 1 from public.recipe_comments k
    where k.recipe_id = c.recipe_id
      and k.user_id = c.user_id
      and k.text = c.content
      and k.created_at = c.created_at
  );

-- Recalcul du compteur depuis la table réellement utilisée
update public.recipes r
set comments_count = coalesce(x.n, 0)
from (
  select rr.id, (select count(*) from public.recipe_comments k where k.recipe_id = rr.id) as n
  from public.recipes rr
) x
where x.id = r.id
  and r.comments_count is distinct from coalesce(x.n, 0);

commit;

-- Vérification (lecture seule) : les deux nombres doivent être égaux,
-- et il ne doit rester aucun écart.
select
  (select count(*) from public.comments where content is not null and btrim(content) <> '') as anciens_commentaires,
  (select count(*) from public.recipe_comments) as commentaires_dans_l_app,
  (select count(*) from public.recipes r
     where r.comments_count <> (select count(*) from public.recipe_comments k where k.recipe_id = r.id)
  ) as recettes_avec_ecart;
