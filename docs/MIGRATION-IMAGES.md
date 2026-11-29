# Migration des photos vers Supabase Storage

## Pourquoi

Les photos de recettes sont stockées en base64 dans la colonne `recipes.image`
(mesuré le 2026-11-29 : 1 248 photos, **~129 Mo dans la base**).

- La page d'accueil envoie ~1,4 Mo de données à chaque visite (photos incluses dans le HTML, sans cache).
- Les photos remplissent le quota **base de données** (le plus petit), au lieu du quota **Storage**.

Après migration : `recipes.image` contient une URL publique
`…/storage/v1/object/public/recipe-images/…`, les photos sont mises en cache par
le navigateur et le CDN, et la base ne garde que du texte.

## Ce qui est en place dans le code

| Élément | Fichier |
|---|---|
| Hôte Supabase autorisé pour `next/image` (chemin public du bucket uniquement) | `next.config.js` |
| Nouvel upload : compression (800 px, JPEG) puis envoi dans `recipe-images/{id utilisateur}/…` ; **repli sur l'ancien base64** si l'upload échoue | `utils/imageUtils.js` (`uploadImageToSupabaseAndGetUrl`) |
| Bucket + politiques d'accès | `sql/storage-recipe-images.sql` |
| Migration des photos existantes (simulation par défaut) | `scripts/migrate-images-to-storage.mjs` |

Tant que l'étape 2 n'est pas faite, rien ne change pour les utilisateurs : l'upload
vers Storage est refusé, et l'app retombe sur le base64 comme avant.

## Étapes, dans cet ordre

### 1. Déployer le code sur TOUS les sites

c0co, c0c0r et Vercel lisent la même base. `next/image` refuse un hôte non déclaré :
**aucune URL Storage ne doit arriver en base avant que `next.config.js` soit en ligne partout.**

Vérifier sur chaque site que la page d'accueil et une fiche recette s'affichent.

### 2. Appliquer le SQL

Supabase → SQL Editor → coller `sql/storage-recipe-images.sql` → Run.

- La première requête affiche les politiques déjà présentes sur `storage.objects`.
- Seuls les utilisateurs **connectés** peuvent écrire, et seulement dans leur propre dossier.

**Test :** se connecter avec un compte de test, publier une photo, vérifier dans
Supabase → Storage → `recipe-images` qu'un fichier apparaît dans un dossier à son id,
et que la recette s'affiche. (Non testé avant la PR : il faut le SQL appliqué et un compte.)

### 3. Simulation (lecture seule)

```
node scripts/migrate-images-to-storage.mjs
```

Attendu : ~1 248 images, ~97 Mo en fichiers. Rien n'est écrit.

### 4. Essai sur 5 recettes

La clé **service_role** se trouve dans Supabase → Project Settings → API.
Elle donne tous les droits : la mettre seulement dans le terminal, le temps de la
commande. **Jamais** dans un fichier du dépôt, **jamais** préfixée `NEXT_PUBLIC_`.

PowerShell :

```
$env:SUPABASE_SERVICE_ROLE_KEY = "<clé service_role>"
node scripts/migrate-images-to-storage.mjs --apply --limit 5 --check-sites https://c0co.netlify.app,https://c0c0r.netlify.app,<url Vercel>
Remove-Item Env:SUPABASE_SERVICE_ROLE_KEY
```

Le script :
1. sauvegarde chaque image d'origine dans `backups/images-<date>.ndjson` (dossier ignoré par git) ;
2. envoie le fichier dans `recipe-images/migrated/<id recette>.jpg` et vérifie qu'il est lisible et complet ;
3. **avant la première modification**, vérifie que chaque site de `--check-sites` sait afficher l'image via `/_next/image` — sinon il s'arrête sans rien modifier ;
4. remplace la data URL par l'URL, uniquement si la recette contient toujours une data URL.

Ouvrir ces 5 recettes sur chaque site et vérifier les photos.

### 5. Migration complète

Même commande sans `--limit`. ~1 250 photos, quelques minutes.
Relancer la commande reprend là où elle s'est arrêtée.

### 6. Retour arrière (si besoin)

```
node scripts/migrate-images-to-storage.mjs --rollback backups/images-<date>.ndjson
```

Remet les data URL d'origine (uniquement sur les recettes qui pointent encore vers
`recipe-images/migrated/`). Les fichiers restent dans Storage.

## À savoir

- **La sauvegarde pèse ~130 Mo** et le dépôt est dans OneDrive : elle sera synchronisée.
  Utiliser `--backup-dir <dossier hors OneDrive>` si besoin, et la garder jusqu'à
  avoir vérifié l'app après migration.
- **La taille de la base ne baisse pas tout de suite** dans le tableau de bord :
  Postgres libère la place progressivement (autovacuum). Un `VACUUM FULL recipes`
  la libère immédiatement mais bloque la table pendant l'opération.
- Les avatars (`profiles.avatar_url`) ne sont pas concernés par cette migration.
- La compression reste identique à avant (800 px, JPEG ~0,8) : seul l'endroit de stockage change.
