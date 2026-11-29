-- =====================================================================
-- Stockage des photos de recettes dans Supabase Storage (bucket recipe-images)
--
-- À exécuter dans Supabase > SQL Editor, APRÈS avoir déployé le code qui
-- déclare l'hôte Supabase dans next.config.js (sinon next/image refuse les URL).
-- Le script est idempotent : on peut le relancer sans risque.
-- Voir docs/MIGRATION-IMAGES.md pour l'ordre complet des étapes.
-- =====================================================================

-- 0. État actuel (lecture seule) : politiques déjà présentes sur storage.objects
select policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'storage' and tablename = 'objects'
order by policyname;

-- 1. Bucket public en lecture, 5 Mo max par fichier, images uniquement.
--    Le bucket existe déjà (vide) : on aligne juste ses réglages.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'recipe-images',
  'recipe-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- 2. Écriture : uniquement un utilisateur CONNECTÉ, uniquement dans son dossier
--    recipe-images/{auth.uid()}/...
--    (Pas d'accès anonyme : pages/api/recipes.js tente un upload anonyme à la
--    racine du bucket ; il doit continuer d'échouer et retomber sur l'ancien
--    comportement plutôt que d'écrire n'importe où.)
drop policy if exists "recipe-images: insert own folder" on storage.objects;
create policy "recipe-images: insert own folder"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'recipe-images'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "recipe-images: update own folder" on storage.objects;
create policy "recipe-images: update own folder"
on storage.objects for update
to authenticated
using (
  bucket_id = 'recipe-images'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "recipe-images: delete own folder" on storage.objects;
create policy "recipe-images: delete own folder"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'recipe-images'
  and (storage.foldername(name))[1] = auth.uid()::text
);

-- Lecture : le bucket est public, les images sont servies par
-- /storage/v1/object/public/recipe-images/... sans politique SELECT.

-- 3. Vérification
select id, public, file_size_limit, allowed_mime_types
from storage.buckets where id = 'recipe-images';

select policyname, cmd, roles
from pg_policies
where schemaname = 'storage' and tablename = 'objects' and policyname like 'recipe-images:%';
