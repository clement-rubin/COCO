# Déployer les notifications

À faire dans cet ordre. Compte environ 20 minutes. Les étapes 2 et 5 se font dans la même session : entre le script SQL et le déploiement du code, un like peut brièvement notifier deux fois.

## 1. Sauvegarder

Supabase > Table Editor > `notifications` > Export > CSV. Garde le fichier dans `backups/`.
Pour retrouver les policies actuelles : SQL Editor > `select * from pg_policies where tablename = 'notifications';` puis enregistre le résultat.

## 2. Créer les tables et les triggers

SQL Editor, dans cet ordre (chaque script est relançable) :

1. `sql/notifications_push_tables.sql`
2. `sql/notifications_triggers.sql`
3. `sql/notifications_triggers_test.sql` : attendu `NOTICE: OK : 9 scénarios passent`. Si une ligne commence par `FAIL`, ne continue pas : lance `sql/notifications_rollback.sql` et préviens-moi.
4. `sql/notifications_cleanup.sql` (purge quotidienne des notifications lues depuis plus de 30 jours)

Retour arrière à tout moment : `sql/notifications_rollback.sql`.

**Retour arrière : ce que le script ne défait pas.** `notifications_rollback.sql` retire les triggers, les fonctions et les policies, mais il ne supprime pas la tâche cron de purge (`notifications_cleanup.sql`), ni la table `notifications` dans la publication realtime, ni les tables `push_subscriptions` et `notification_prefs`. Si tu veux un retour complet, supprime-les à la main (`select cron.unschedule(...)`, `alter publication supabase_realtime drop table public.notifications`, `drop table ...`).

## 3. Générer les clés

```powershell
npx web-push generate-vapid-keys
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

La première commande donne la clé publique et la clé privée. La seconde donne le secret du webhook.

## 4. Variables d'environnement Netlify

Netlify > Site configuration > Environment variables :

| Variable | Valeur |
|---|---|
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | clé publique |
| `VAPID_PRIVATE_KEY` | clé privée (jamais dans le code ni sur GitHub) |
| `VAPID_SUBJECT` | **obligatoire** : `mailto:` suivi d'une adresse de contact, ou l'adresse du site. Sans lui, `/api/push/send` répond 500 « VAPID is not configured ». |
| `PUSH_WEBHOOK_SECRET` | le secret généré à l'étape 3 |

Pour tester en local, mets les mêmes quatre variables dans `.env.local`.

## 5. Déployer le code

Avant de fusionner, ouvre le deploy preview Netlify de la pull request et vérifie qu'il compile et que l'app s'ouvre. Fusionne ensuite la pull request de `feat/notifications` et attends la fin du déploiement Netlify.

## 6. Créer le webhook (en dernier)

**Avant de créer le webhook**, vérifie les droits d'insertion des tables qui déclenchent des notifications. Dans le SQL Editor :

```sql
select * from pg_policies where tablename in ('friendships','recipe_likes');
```

Les policies INSERT doivent exiger `user_id = auth.uid()` (sinon quelqu'un peut déclencher des notifications au nom d'un autre).

Supabase > Database > Webhooks > Create a new hook :

- Name : `push-notifications`
- Table : `notifications`, événement : `Insert`
- Type : HTTP Request, méthode `POST`
- URL : `https://<ton-site>/api/push/send`
- Headers : `Content-Type: application/json` et `x-webhook-secret: <le secret de l'étape 3>`
- Timeout : `5000` ms (le défaut de 1000 ms est souvent trop court pour une fonction Netlify à froid)

## 7. Vérifier

1. Android : ouvre COCO, Profil > Notifications > Activer. Depuis un second compte, aime un de tes plats : la notification arrive, un clic ouvre le plat.
2. iPhone : ajoute COCO à l'écran d'accueil, rouvre-la depuis l'icône, active les notifications dans le profil, refais le test.
3. Cloche : le badge monte sans recharger la page ; les filtres Toutes, J'aime, Commentaires, Amis fonctionnent.
4. Réglages : désactive « Quelqu'un aime ton plat », aime à nouveau depuis le second compte (autre plat ou nouveau like) : pas de push, mais la ligne est dans la cloche.
5. Sécurité : connecté en simple utilisateur, `await supabase.from('notifications').insert({ target_user_id: '<un autre id>', type: 'x', title: 'x' })` dans la console doit échouer.
6. Isolation en lecture : connecté en simple utilisateur, `(await supabase.from('notifications').select('id, target_user_id').neq('target_user_id', (await supabase.auth.getUser()).data.user.id)).data` dans la console doit renvoyer `[]` (équivalent de `select count(*) from notifications where target_user_id <> auth.uid()` : 0 ligne visible).
7. Désactivation : dans le profil, « Désactiver » sur un appareil, puis `select count(*) from push_subscriptions where user_id = '<ton id>';` dans le SQL Editor : la ligne de cet appareil a disparu.
