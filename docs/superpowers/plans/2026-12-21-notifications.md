# Notifications System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the notification bell reliable (likes, comments, friend events, friends' dishes) and add web push on phones through a PWA.

**Architecture:** Postgres triggers on `recipe_likes`, `recipe_comments`, `friendships` and `recipes` insert rows into `notifications` (single source of truth). A Supabase Database Webhook on `notifications` INSERT calls `/api/push/send`, which sends a web push to the recipient's devices unless their preferences opt out. The bell listens to Supabase Realtime. A manifest and a minimal service worker make COCO installable and able to show pushes.

**Tech Stack:** Next.js 13 (pages router), React 18, Supabase (Postgres, Realtime, RLS), `web-push`, Netlify, Node built-in test runner (`node:test`) for pure logic only.

**Spec:** `docs/superpowers/specs/2026-12-21-notifications-design.md`. Branch: `feat/notifications` (already checked out).

**Ground rules for every task**
- The project has no test framework. Pure logic is tested with `node --test`. Everything else is verified with `npm run build` and, where a page is touched, in the browser pane. If `npm run build` fails, first check whether the same failure exists on the commit before your change (`git stash`, build, `git stash pop`) before blaming your change.
- Agents cannot run SQL against the real Supabase project and cannot send a real push. SQL and push are verified by review here and executed later by the user with `docs/notifications-deploy.md`.
- UI strings are French and use "tu" (the app's voice). Code and comments follow the existing style (comments in French are fine).
- Do not touch `.claude/`, `.impeccable/`, `DESIGN.md`, `PRODUCT.md` (untracked, not part of this work). Never `git add -A`; add only the files named in the task.
- Commit message ends with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## File map

| File | Action | Responsibility |
|---|---|---|
| `lib/notificationMessages.mjs` | create | Pure rules: type to preference, type to filter, target URL, push payload |
| `tests/notificationMessages.test.mjs` | create | Tests for the rules above |
| `package.json` | modify | `test` script, `web-push` dependency |
| `sql/notifications_triggers.sql` | create | Triggers, policies, dedupe index, realtime publication |
| `sql/notifications_push_tables.sql` | create | `push_subscriptions`, `notification_prefs` |
| `sql/notifications_cleanup.sql` | create | Daily purge of read notifications |
| `sql/notifications_rollback.sql` | create | Undo of the triggers and policy change |
| `sql/notifications_triggers_test.sql` | create | Scenarios run inside a transaction ending in ROLLBACK |
| `scripts/make-icons.mjs` | create | Generates the PNG icons without dependencies |
| `public/icons/*.png`, `public/manifest.webmanifest` | create | PWA identity |
| `pages/_document.js` | modify | Manifest, theme color, apple icon links |
| `netlify.toml` | modify | `no-cache` header for `/sw.js` |
| `public/sw.js` | create | Show push, open the right screen on click |
| `pages/_app.js` | modify | Register the service worker (production) |
| `lib/supabaseAdmin.js` | create | Server-side service-role client |
| `pages/api/push/send.js` | create | Webhook target: filter by prefs, send web push |
| `pages/api/push/subscription.js` | create | Save / remove a device subscription |
| `lib/push.js` | create | Client helpers: state, enable, disable |
| `hooks/usePush.js` | create | React hook around `lib/push.js` |
| `components/NotificationSettings.js` | create | Push button + per-type switches |
| `styles/coco.css` | modify | `.c-switch` |
| `pages/profil.js` | modify | Mount the settings block |
| `components/NotificationCenter.js` | modify | Realtime, filters, targets, push banner |
| `pages/api/recipe-likes.js`, `components/Comments.js`, `components/QuickCommentModal.js`, `components/AddictiveFeed.js`, `utils/likesUtils.js`, `utils/notificationUtils.js`, `pages/test-*.js` | modify | Remove the old duplicate notification creation |
| `docs/notifications-deploy.md` | create | Deployment order, env vars, webhook, manual checks |

---

### Task 1: Pure notification rules (TDD)

**Files:**
- Create: `lib/notificationMessages.mjs`
- Create: `tests/notificationMessages.test.mjs`
- Modify: `package.json` (scripts)

- [ ] **Step 1: Write the failing test**

Create `tests/notificationMessages.test.mjs`:

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_PREFS, filterOf, notificationTarget, pushPayload, wantsPush
} from '../lib/notificationMessages.mjs'

test('wantsPush: defaults enable everything except friends\' dishes', () => {
  assert.equal(wantsPush('recipe_liked', null), true)
  assert.equal(wantsPush('recipe_commented', undefined), true)
  assert.equal(wantsPush('friend_request', {}), true)
  assert.equal(wantsPush('friend_accepted', {}), true)
  assert.equal(wantsPush('friend_posted', null), false)
})

test('wantsPush: explicit preferences win over defaults', () => {
  assert.equal(wantsPush('recipe_liked', { likes: false }), false)
  assert.equal(wantsPush('friend_posted', { friend_posts: true }), true)
  assert.equal(wantsPush('friend_request', { friends: false }), false)
})

test('wantsPush: unknown types never push', () => {
  assert.equal(wantsPush('trophy', null), false)
  assert.equal(wantsPush(undefined, null), false)
})

test('DEFAULT_PREFS matches the SQL defaults', () => {
  assert.deepEqual(DEFAULT_PREFS, { likes: true, comments: true, friends: true, friend_posts: false })
})

test('notificationTarget: dishes, comments, friends, trophies', () => {
  assert.equal(notificationTarget('recipe_liked', { recipeId: 'r1' }), '/recipe/r1')
  assert.equal(notificationTarget('friend_posted', { recipeId: 'r2' }), '/recipe/r2')
  assert.equal(notificationTarget('recipe_commented', { recipeId: 'r3' }), '/recipe/r3#comments')
  assert.equal(notificationTarget('friend_request', {}), '/amis?tab=demandes')
  assert.equal(notificationTarget('friend_accepted', {}), '/amis')
  assert.equal(notificationTarget('trophy', {}), '/profil?tab=trophies')
  assert.equal(notificationTarget('system', {}), null)
})

test('notificationTarget: legacy local comment notifications keep their anchor', () => {
  assert.equal(notificationTarget('recipe_commented', { recipeId: 'r4', type: 'comment' }), '/recipe/r4#comments')
  assert.equal(notificationTarget('recipe_shared', { recipeId: 'r5', type: 'comment' }), '/recipe/r5#comments')
})

test('filterOf groups types for the bell filters', () => {
  assert.equal(filterOf('recipe_liked'), 'likes')
  assert.equal(filterOf('recipe_liked_stats'), 'likes')
  assert.equal(filterOf('recipe_commented'), 'comments')
  assert.equal(filterOf('system', { type: 'comment' }), 'comments')
  assert.equal(filterOf('friend_request'), 'friends')
  assert.equal(filterOf('friend_accepted'), 'friends')
  assert.equal(filterOf('friend_posted'), 'friends')
  assert.equal(filterOf('trophy'), 'other')
})

test('pushPayload builds what the service worker needs', () => {
  const payload = pushPayload({
    id: 'n1', type: 'recipe_commented', title: 'Bob a commenté ton plat', body: 'Délicieux',
    data: { recipeId: 'r9' }
  })
  assert.deepEqual(payload, {
    title: 'Bob a commenté ton plat', body: 'Délicieux', url: '/recipe/r9#comments', tag: 'n1', type: 'recipe_commented'
  })
})

test('pushPayload falls back to the home page and an empty body', () => {
  const payload = pushPayload({ id: 'n2', type: 'friend_accepted', title: 'Alice a accepté ta demande', body: null, data: null })
  assert.equal(payload.url, '/amis')
  assert.equal(payload.body, '')
  assert.equal(pushPayload({ id: 'n3', type: 'system', title: 'x', data: {} }).url, '/')
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test tests/notificationMessages.test.mjs`
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `lib/notificationMessages.mjs`.

- [ ] **Step 3: Write the implementation**

Create `lib/notificationMessages.mjs`:

```js
/**
 * Règles pures des notifications, partagées par la cloche (navigateur),
 * l'envoi du push (serveur) et les tests. Aucun import : ce fichier doit
 * rester utilisable tel quel par Node et par Next.
 */

// Type de notification (colonne `type`) -> réglage de l'utilisateur
export const PREF_BY_TYPE = {
  recipe_liked: 'likes',
  recipe_commented: 'comments',
  friend_request: 'friends',
  friend_accepted: 'friends',
  friend_posted: 'friend_posts'
}

// Identiques aux valeurs par défaut de la table notification_prefs
export const DEFAULT_PREFS = { likes: true, comments: true, friends: true, friend_posts: false }

export function wantsPush(type, prefs) {
  const key = PREF_BY_TYPE[type]
  if (!key) return false
  return { ...DEFAULT_PREFS, ...(prefs || {}) }[key] === true
}

// Filtre de la cloche : likes | comments | friends | other
export function filterOf(type, data) {
  if (type === 'recipe_liked' || type === 'recipe_liked_stats') return 'likes'
  if (type === 'recipe_commented' || data?.type === 'comment') return 'comments'
  if (type === 'friend_request' || type === 'friend_accepted' || type === 'friend_posted') return 'friends'
  return 'other'
}

// Écran à ouvrir au clic ; null s'il n'y en a pas
export function notificationTarget(type, data) {
  const info = data || {}
  if (info.recipeId) {
    const comment = type === 'recipe_commented' || info.type === 'comment'
    return `/recipe/${info.recipeId}${comment ? '#comments' : ''}`
  }
  if (type === 'friend_request') return '/amis?tab=demandes'
  if (type === 'friend_accepted') return '/amis'
  if (type === 'trophy') return '/profil?tab=trophies'
  return null
}

// Contenu envoyé au service worker
export function pushPayload(record) {
  return {
    title: record.title,
    body: record.body || '',
    url: notificationTarget(record.type, record.data) || '/',
    tag: record.id,
    type: record.type
  }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test tests/notificationMessages.test.mjs`
Expected: all tests PASS (`# fail 0`).

- [ ] **Step 5: Add the npm script and commit**

In `package.json`, in `"scripts"`, add after the `"lint"` line (add a comma to the previous line):

```json
    "test": "node --test tests/notificationMessages.test.mjs"
```

Run: `npm test`
Expected: `# pass 9`, `# fail 0`.

```bash
git add lib/notificationMessages.mjs tests/notificationMessages.test.mjs package.json
git commit -m "feat(notifications): pure rules for preferences, filters, targets and push payload"
```

---

### Task 2: SQL triggers, policies, realtime, rollback and scenario test

**Files:**
- Create: `sql/notifications_triggers.sql`
- Create: `sql/notifications_rollback.sql`
- Create: `sql/notifications_triggers_test.sql`

Context: tables are `recipe_likes(recipe_id, user_id)`, `recipe_comments(recipe_id, user_id, text)`, `friendships(id, user_id, friend_id, status)` with status in `pending|accepted|rejected|blocked`, `recipes(id, user_id, title)`, `profiles(user_id, display_name)`, `notifications(id, target_user_id, type, title, body, data jsonb, read, created_at)`. A re-sent friend request is an UPDATE of a `rejected` row to `pending` (see `pages/amis.js`). An accepted request is an UPDATE of `pending` to `accepted`.

- [ ] **Step 1: Write the trigger script**

Create `sql/notifications_triggers.sql`:

```sql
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
create or replace function public.notify_friendship()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'pending' then
      insert into public.notifications (target_user_id, type, title, body, data)
      values (
        new.friend_id,
        'friend_request',
        public.notif_actor_name(new.user_id) || ' veut devenir ton ami',
        null,
        jsonb_build_object('actorId', new.user_id, 'friendshipId', new.id)
      );
    end if;
  elsif new.status is distinct from old.status then
    if new.status = 'pending' then
      insert into public.notifications (target_user_id, type, title, body, data)
      values (
        new.friend_id,
        'friend_request',
        public.notif_actor_name(new.user_id) || ' veut devenir ton ami',
        null,
        jsonb_build_object('actorId', new.user_id, 'friendshipId', new.id)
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
    case when f.user_id = new.user_id then f.friend_id else f.user_id end,
    'friend_posted',
    actor || ' a publié un plat',
    coalesce(new.title, 'Un nouveau plat'),
    jsonb_build_object('recipeId', new.id, 'actorId', new.user_id)
  from public.friendships f
  where f.status = 'accepted'
    and (f.user_id = new.user_id or f.friend_id = new.user_id)
  limit 200;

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

-- 8. Temps réel : la cloche reçoit les nouvelles lignes sans attendre
do $$
begin
  alter publication supabase_realtime add table public.notifications;
exception when duplicate_object then
  null; -- déjà publiée
end;
$$;

commit;
```

- [ ] **Step 2: Write the rollback script**

Create `sql/notifications_rollback.sql`:

```sql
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
```

- [ ] **Step 3: Write the scenario test**

First read the `newRecipe` object built in `pages/api/recipes.js` (search for `newRecipe`) and the `recipes` columns it sets. If `recipes` has NOT NULL columns other than `id`, `title`, `author`, `user_id`, add them to both `insert into public.recipes` statements below.

Create `sql/notifications_triggers_test.sql`:

```sql
-- Scénarios des triggers de notifications.
-- À lancer dans Supabase > SQL Editor APRÈS sql/notifications_triggers.sql.
-- Tout est annulé à la fin (ROLLBACK) : aucune donnée réelle n'est touchée.
-- Résultat attendu : "NOTICE: OK : 8 scénarios passent". Toute erreur commence par "FAIL".

begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'alice@notif-test.local'),
  ('00000000-0000-0000-0000-0000000000b2', 'bob@notif-test.local');

insert into public.profiles (user_id, display_name) values
  ('00000000-0000-0000-0000-0000000000a1', 'Alice Test'),
  ('00000000-0000-0000-0000-0000000000b2', 'Bob Test')
on conflict (user_id) do update set display_name = excluded.display_name;

insert into public.recipes (id, title, author, user_id) values
  ('00000000-0000-0000-0000-00000000aa01', 'Gratin de test', 'Alice Test', '00000000-0000-0000-0000-0000000000a1');

do $$
declare
  alice constant uuid := '00000000-0000-0000-0000-0000000000a1';
  bob   constant uuid := '00000000-0000-0000-0000-0000000000b2';
  plat  constant uuid := '00000000-0000-0000-0000-00000000aa01';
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

  raise notice 'OK : 8 scénarios passent';
end;
$$;

rollback;
```

- [ ] **Step 4: Static review (no database available)**

Run: `grep -c "create trigger" sql/notifications_triggers.sql`
Expected: `4`.

Run: `grep -c "drop trigger if exists" sql/notifications_rollback.sql`
Expected: `4`.

Re-read `sql/notifications_triggers.sql` once, checking: every `create or replace function` has a matching trigger; every trigger function has an `exception when others` block that returns `new`; no statement outside the single `begin; ... commit;`.

- [ ] **Step 5: Commit**

```bash
git add sql/notifications_triggers.sql sql/notifications_rollback.sql sql/notifications_triggers_test.sql
git commit -m "feat(notifications): create notifications with SQL triggers and close open insert policy"
```

---

### Task 3: SQL tables for push and preferences, daily cleanup

**Files:**
- Create: `sql/notifications_push_tables.sql`
- Create: `sql/notifications_cleanup.sql`

- [ ] **Step 1: Write the tables script**

Create `sql/notifications_push_tables.sql`:

```sql
-- =====================================================================
-- Push et réglages de notifications
-- À lancer dans Supabase > SQL Editor. Idempotent.
--
-- push_subscriptions : écrite UNIQUEMENT par l'API (/api/push/subscription,
--   rôle service) ; chacun peut seulement lire ses propres appareils.
-- notification_prefs : chacun lit et modifie sa ligne depuis l'app.
-- =====================================================================

begin;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user
  on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "Users read own subscriptions" on public.push_subscriptions;
create policy "Users read own subscriptions"
  on public.push_subscriptions for select using (user_id = auth.uid());

create table if not exists public.notification_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  likes boolean not null default true,
  comments boolean not null default true,
  friends boolean not null default true,
  friend_posts boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.notification_prefs enable row level security;

drop policy if exists "Users read own prefs" on public.notification_prefs;
create policy "Users read own prefs"
  on public.notification_prefs for select using (user_id = auth.uid());

drop policy if exists "Users insert own prefs" on public.notification_prefs;
create policy "Users insert own prefs"
  on public.notification_prefs for insert with check (user_id = auth.uid());

drop policy if exists "Users update own prefs" on public.notification_prefs;
create policy "Users update own prefs"
  on public.notification_prefs for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());

commit;
```

- [ ] **Step 2: Write the cleanup script**

Create `sql/notifications_cleanup.sql`:

```sql
-- Purge quotidienne : les notifications lues depuis plus de 30 jours sont supprimées.
-- Demande l'extension pg_cron (incluse dans Supabase). Idempotent : relancer
-- ce script remplace la tâche existante du même nom.
create extension if not exists pg_cron with schema pg_catalog;

select cron.schedule(
  'coco-clean-notifications',
  '15 3 * * *',
  $$delete from public.notifications where read = true and created_at < now() - interval '30 days'$$
);
```

- [ ] **Step 3: Static review and commit**

Run: `grep -c "enable row level security" sql/notifications_push_tables.sql`
Expected: `2`.

```bash
git add sql/notifications_push_tables.sql sql/notifications_cleanup.sql
git commit -m "feat(notifications): add push subscriptions, preferences tables and daily cleanup"
```

---

### Task 4: Manifest and icons

**Files:**
- Create: `scripts/make-icons.mjs`
- Create (generated): `public/icons/icon-192.png`, `public/icons/icon-512.png`, `public/icons/icon-maskable-512.png`, `public/icons/apple-touch-icon.png`
- Create: `public/manifest.webmanifest`
- Modify: `pages/_document.js`

- [ ] **Step 1: Write the icon generator**

Create `scripts/make-icons.mjs` (no dependency: encodes PNG with `node:zlib`). The icon is the winter brand violet with a white plate ring; `scale` shrinks the drawing for the maskable icon so Android can crop the edges.

```js
// Génère les icônes de l'app installable : `node scripts/make-icons.mjs`
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'

const PURPLE = [0x6a, 0x3f, 0xa0] // couleur de la saison d'hiver (styles/coco.css)
const WHITE = [255, 255, 255]

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buffer) => {
  let c = 0xffffffff
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

function png(size, pixel) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // 8 bits par canal
  header[9] = 6 // RGBA
  const stride = size * 4 + 1
  const rows = Buffer.alloc(stride * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) rows.set(pixel(x, y), y * stride + 1 + x * 4)
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

const mix = (a, b, t) => a.map((value, i) => Math.round(value * (1 - t) + b[i] * t))
const cover = (distance, radius) => Math.min(1, Math.max(0, radius - distance + 0.5)) // bord lissé

function plate(size, scale) {
  const unit = size * scale
  return png(size, (x, y) => {
    const d = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2)
    let color = mix(PURPLE, WHITE, cover(d, unit * 0.34))
    color = mix(color, PURPLE, cover(d, unit * 0.22))
    return [...color, 255]
  })
}

mkdirSync('public/icons', { recursive: true })
writeFileSync('public/icons/icon-192.png', plate(192, 1))
writeFileSync('public/icons/icon-512.png', plate(512, 1))
writeFileSync('public/icons/icon-maskable-512.png', plate(512, 0.8))
writeFileSync('public/icons/apple-touch-icon.png', plate(180, 1))
console.log('Icônes écrites dans public/icons')
```

- [ ] **Step 2: Generate and check the icons**

Run: `node scripts/make-icons.mjs`
Expected: `Icônes écrites dans public/icons`.

Run: `node -e "const fs=require('fs');for(const f of fs.readdirSync('public/icons')){const b=fs.readFileSync('public/icons/'+f);console.log(f,b.readUInt32BE(16)+'x'+b.readUInt32BE(20))}"`
Expected: `apple-touch-icon.png 180x180`, `icon-192.png 192x192`, `icon-512.png 512x512`, `icon-maskable-512.png 512x512`.

Open `public/icons/icon-512.png` with the Read tool and confirm a violet square with a white ring.

- [ ] **Step 3: Write the manifest**

Create `public/manifest.webmanifest`:

```json
{
  "name": "COCO",
  "short_name": "COCO",
  "description": "Partage tes plats de saison avec tes amis.",
  "id": "/",
  "start_url": "/",
  "scope": "/",
  "display": "standalone",
  "lang": "fr",
  "background_color": "#FFFFFF",
  "theme_color": "#6A3FA0",
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "/icons/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ]
}
```

- [ ] **Step 4: Link it from the document**

In `pages/_document.js`, replace

```jsx
        <link rel="icon" href="/favicon.ico" />
```

with

```jsx
        <link rel="icon" href="/favicon.ico" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <meta name="theme-color" content="#6A3FA0" />
        <meta name="apple-mobile-web-app-title" content="COCO" />
```

- [ ] **Step 5: Verify in the browser and commit**

Start the dev server with `preview_start` (`coco-dev`), then run in the page: `fetch('/manifest.webmanifest').then(r => r.json()).then(m => m.name)`.
Expected: `"COCO"`. Check `document.querySelector('link[rel=manifest]').href` ends with `/manifest.webmanifest`. Stop the server when done.

```bash
git add scripts/make-icons.mjs public/icons public/manifest.webmanifest pages/_document.js
git commit -m "feat(pwa): installable manifest and generated icons"
```

---

### Task 5: Service worker and registration

**Files:**
- Create: `public/sw.js`
- Modify: `pages/_app.js`
- Modify: `netlify.toml`

- [ ] **Step 1: Write the service worker**

Create `public/sw.js`. It caches nothing, so the app can never be served stale.

```js
// Service worker de COCO : affiche les notifications push et ouvre le bon écran.
// Il ne met RIEN en cache : l'app reste toujours à jour.

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { body: event.data ? event.data.text() : '' }
  }

  event.waitUntil(
    self.registration.showNotification(data.title || 'COCO', {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      tag: data.tag || undefined,
      data: { url: data.url || '/' }
    })
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const client of windows) {
      if (new URL(client.url).origin === self.location.origin) {
        await client.focus()
        if ('navigate' in client) await client.navigate(target)
        return
      }
    }
    await self.clients.openWindow(target)
  })())
})
```

- [ ] **Step 2: Register it in production**

In `pages/_app.js`, inside `AppContent`, directly after the line `useEffect(() => { markHydrated() }, [])`, add:

```jsx
  // Service worker du push : seulement en production, pour ne pas gêner le développement
  useEffect(() => {
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {})
    }
  }, [])
```

- [ ] **Step 3: Make Netlify revalidate the worker**

Append to the end of `netlify.toml`:

```toml

# Le service worker doit toujours être revalidé pour que les mises à jour arrivent
[[headers]]
  for = "/sw.js"
  [headers.values]
    Cache-Control = "no-cache"
```

- [ ] **Step 4: Verify and commit**

Start `coco-dev` with `preview_start`, load `/`, then in the page run: `fetch('/sw.js').then(r => r.status + ' ' + r.headers.get('content-type'))`.
Expected: starts with `200 ` and contains `javascript`. Run `read_console_messages` with `onlyErrors: true`: no errors. Stop the server.

```bash
git add public/sw.js pages/_app.js netlify.toml
git commit -m "feat(pwa): service worker that shows pushes and opens the right screen"
```

---

### Task 6: Server side of the push

**Files:**
- Modify: `package.json` (dependency)
- Create: `lib/supabaseAdmin.js`
- Create: `pages/api/push/send.js`
- Create: `pages/api/push/subscription.js`

- [ ] **Step 1: Install the library**

Run: `npm install web-push`
Expected: `web-push` added to `dependencies` in `package.json` and `package-lock.json`.

- [ ] **Step 2: Add the server-side Supabase client**

Create `lib/supabaseAdmin.js`:

```js
import { createClient } from '@supabase/supabase-js'

// Client à clé secrète, réservé aux routes API : ne jamais l'importer côté navigateur.
// Même variables que pages/api/recipe-likes.js.
export function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Supabase credentials are not configured')

  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })
}
```

- [ ] **Step 3: Write the webhook route**

Create `pages/api/push/send.js`. Supabase's webhook posts `{ type: 'INSERT', table: 'notifications', record: {...} }` with the custom header `x-webhook-secret`.

```js
import crypto from 'node:crypto'
import webpush from 'web-push'
import { getAdminClient } from '../../../lib/supabaseAdmin'
import { pushPayload, wantsPush } from '../../../lib/notificationMessages.mjs'
import { logError } from '../../../utils/logger'

function sameSecret(received, expected) {
  const a = Buffer.from(String(received || ''))
  const b = Buffer.from(String(expected || ''))
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b)
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  if (!sameSecret(req.headers['x-webhook-secret'], process.env.PUSH_WEBHOOK_SECRET)) {
    return res.status(401).json({ error: 'Unauthorized' })
  }

  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  if (!publicKey || !privateKey) return res.status(500).json({ error: 'VAPID keys are not configured' })

  const record = req.body?.record
  if (!record?.target_user_id || !record?.type) return res.status(400).json({ error: 'Invalid payload' })

  try {
    const admin = getAdminClient()

    const { data: prefs } = await admin
      .from('notification_prefs').select('*').eq('user_id', record.target_user_id).maybeSingle()
    if (!wantsPush(record.type, prefs)) return res.status(200).json({ sent: 0, skipped: 'preferences' })

    const { data: subscriptions, error } = await admin
      .from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', record.target_user_id)
    if (error) throw error
    if (!subscriptions?.length) return res.status(200).json({ sent: 0, skipped: 'no-device' })

    // web-push exige un contact : mailto: ou adresse du site
    const subject = process.env.VAPID_SUBJECT || process.env.URL || 'https://localhost'
    webpush.setVapidDetails(subject, publicKey, privateKey)

    const payload = JSON.stringify(pushPayload(record))
    const expired = []
    let sent = 0

    await Promise.all(subscriptions.map(async (subscription) => {
      try {
        await webpush.sendNotification(
          { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
          payload,
          { TTL: 86400 }
        )
        sent++
      } catch (sendError) {
        // 404 / 410 : l'appareil s'est désabonné, on l'oublie
        if (sendError.statusCode === 404 || sendError.statusCode === 410) expired.push(subscription.id)
        else logError('Push send failed', sendError, { statusCode: sendError.statusCode })
      }
    }))

    if (expired.length) await admin.from('push_subscriptions').delete().in('id', expired)

    return res.status(200).json({ sent, removed: expired.length })
  } catch (error) {
    logError('Push webhook failed', error)
    return res.status(500).json({ error: 'Push failed' })
  }
}
```

- [ ] **Step 4: Write the subscription route**

Create `pages/api/push/subscription.js`. It checks the user's session token (`Authorization: Bearer`, sent by `authFetch`) and writes with the service role, so an endpoint that moves from one account to another on the same browser is taken over cleanly.

```js
import { getAdminClient } from '../../../lib/supabaseAdmin'
import { logError } from '../../../utils/logger'

async function userFrom(req, admin) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : null
  if (!token) return null
  const { data, error } = await admin.auth.getUser(token)
  return error ? null : data?.user || null
}

export default async function handler(req, res) {
  if (req.method !== 'POST' && req.method !== 'DELETE') return res.status(405).json({ error: 'Method not allowed' })

  try {
    const admin = getAdminClient()
    const user = await userFrom(req, admin)
    if (!user) return res.status(401).json({ error: 'Unauthorized' })

    if (req.method === 'POST') {
      const { endpoint, keys } = req.body?.subscription || {}
      if (!endpoint || !keys?.p256dh || !keys?.auth) return res.status(400).json({ error: 'Invalid subscription' })

      const { error } = await admin.from('push_subscriptions').upsert({
        user_id: user.id,
        endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        user_agent: String(req.headers['user-agent'] || '').slice(0, 200)
      }, { onConflict: 'endpoint' })
      if (error) throw error
      return res.status(200).json({ ok: true })
    }

    const endpoint = req.body?.endpoint
    if (!endpoint) return res.status(400).json({ error: 'Missing endpoint' })
    const { error } = await admin.from('push_subscriptions').delete().eq('endpoint', endpoint).eq('user_id', user.id)
    if (error) throw error
    return res.status(200).json({ ok: true })
  } catch (error) {
    logError('Push subscription failed', error)
    return res.status(500).json({ error: 'Subscription failed' })
  }
}
```

- [ ] **Step 5: Verify behavior of the guards**

Start `coco-dev` with `preview_start`. In the page, run:

```js
(async () => {
  const noSecret = await fetch('/api/push/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
  const noToken = await fetch('/api/push/subscription', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
  const wrongMethod = await fetch('/api/push/send')
  return [noSecret.status, noToken.status, wrongMethod.status]
})()
```

Expected: `[401, 401, 405]`. (If the Supabase variables are missing in `.env.local`, `/api/push/subscription` returns 500 instead of 401: that is acceptable, note it in your report.) Then run `npm run build`. Expected: compiles. Stop the server.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json lib/supabaseAdmin.js pages/api/push/send.js pages/api/push/subscription.js
git commit -m "feat(push): webhook route that sends web push and device subscription route"
```

---

### Task 7: Client push, hook, settings block

**Files:**
- Create: `lib/push.js`
- Create: `hooks/usePush.js`
- Create: `components/NotificationSettings.js`
- Modify: `styles/coco.css` (append)
- Modify: `pages/profil.js`

- [ ] **Step 1: Client helpers**

Create `lib/push.js`:

```js
import { authFetch } from '../utils/authFetch'

const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY

function keyToBytes(base64) {
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob(padded.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (char) => char.charCodeAt(0))
}

const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent)
const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true

/**
 * État du push sur cet appareil :
 * loading n'existe pas ici (voir usePush) ; unsupported | needs-install | denied | off | on
 */
export async function getPushState() {
  // Sur iPhone, le push n'existe qu'une fois COCO ajoutée à l'écran d'accueil
  if (isIOS() && !isInstalled()) return 'needs-install'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window) || !PUBLIC_KEY) {
    return 'unsupported'
  }
  if (Notification.permission === 'denied') return 'denied'

  const registration = await navigator.serviceWorker.getRegistration()
  const subscription = registration ? await registration.pushManager.getSubscription() : null
  return subscription && Notification.permission === 'granted' ? 'on' : 'off'
}

const json = { 'Content-Type': 'application/json' }

// À appeler depuis un clic : iOS exige un geste de l'utilisateur
export async function enablePush() {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('permission-denied')

  const registration = await navigator.serviceWorker.register('/sw.js')
  await navigator.serviceWorker.ready

  const subscription = (await registration.pushManager.getSubscription())
    || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(PUBLIC_KEY) })

  const response = await authFetch('/api/push/subscription', {
    method: 'POST', headers: json, body: JSON.stringify({ subscription: subscription.toJSON() })
  })
  if (!response.ok) throw new Error('subscribe-failed')
}

export async function disablePush() {
  const registration = await navigator.serviceWorker.getRegistration()
  const subscription = registration ? await registration.pushManager.getSubscription() : null
  if (!subscription) return

  await authFetch('/api/push/subscription', {
    method: 'DELETE', headers: json, body: JSON.stringify({ endpoint: subscription.endpoint })
  })
  await subscription.unsubscribe()
}
```

- [ ] **Step 2: React hook**

First run `Read` on `hooks/useProfile.js` to match its style (default export, file naming). Then create `hooks/usePush.js`:

```js
import { useCallback, useEffect, useState } from 'react'
import { disablePush, enablePush, getPushState } from '../lib/push'

/** État du push sur cet appareil + actions. state : loading | unsupported | needs-install | denied | off | on */
export default function usePush() {
  const [state, setState] = useState('loading')
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    try { setState(await getPushState()) } catch { setState('unsupported') }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  const run = (action) => async () => {
    setBusy(true)
    try { await action() } catch {} finally { setBusy(false); refresh() }
  }

  return { state, busy, enable: run(enablePush), disable: run(disablePush) }
}
```

- [ ] **Step 3: Settings component**

Create `components/NotificationSettings.js`. Preferences live in `notification_prefs` (RLS: own row only); a missing row means the defaults.

```js
import { useEffect, useState } from 'react'
import { useAuth } from './AuthContext'
import usePush from '../hooks/usePush'
import { supabase } from '../lib/supabase'
import { DEFAULT_PREFS } from '../lib/notificationMessages.mjs'
import { logError } from '../utils/logger'

const OPTIONS = [
  { key: 'likes', label: 'Quelqu’un aime ton plat' },
  { key: 'comments', label: 'Quelqu’un commente ton plat' },
  { key: 'friends', label: 'Demandes d’ami et acceptations' },
  { key: 'friend_posts', label: 'Un ami publie un plat' }
]

const MESSAGES = {
  unsupported: 'Ce navigateur ne gère pas les notifications.',
  denied: 'Les notifications sont bloquées. Autorise COCO dans les réglages du navigateur.',
  'needs-install': 'Sur iPhone, ajoute d’abord COCO à l’écran d’accueil (bouton Partager, puis « Sur l’écran d’accueil »), puis rouvre l’app.'
}

export default function NotificationSettings() {
  const { user } = useAuth()
  const push = usePush()
  const [prefs, setPrefs] = useState(DEFAULT_PREFS)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!user?.id) return
    supabase.from('notification_prefs').select('*').eq('user_id', user.id).maybeSingle()
      .then(({ data }) => { if (data) setPrefs({ ...DEFAULT_PREFS, ...data }) })
  }, [user?.id])

  const toggle = async (key) => {
    const next = { ...prefs, [key]: !prefs[key] }
    setPrefs(next)
    setFailed(false)
    const { error } = await supabase.from('notification_prefs').upsert({
      user_id: user.id,
      likes: next.likes,
      comments: next.comments,
      friends: next.friends,
      friend_posts: next.friend_posts,
      updated_at: new Date().toISOString()
    }, { onConflict: 'user_id' })
    if (error) {
      logError('Notification prefs not saved', error)
      setPrefs(prefs)
      setFailed(true)
    }
  }

  return (
    <div className="c-card c-pad" style={{ marginTop: 12 }}>
      {push.state === 'off' && (
        <button type="button" className="c-btn c-btn--block" onClick={push.enable} disabled={push.busy}>
          {push.busy ? 'Un instant…' : 'Activer les notifications'}
        </button>
      )}
      {push.state === 'on' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ flex: 1 }}>Notifications activées sur cet appareil.</span>
          <button type="button" className="c-btn c-btn--tint c-btn--sm" onClick={push.disable} disabled={push.busy}>Désactiver</button>
        </div>
      )}
      {MESSAGES[push.state] && <p className="c-note">{MESSAGES[push.state]}</p>}

      <div role="group" aria-label="Ce que tu reçois" style={{ marginTop: push.state === 'loading' ? 0 : 14 }}>
        {OPTIONS.map(({ key, label }) => (
          <label key={key} className="c-switch">
            <span>{label}</span>
            <input type="checkbox" role="switch" checked={prefs[key]} onChange={() => toggle(key)} />
          </label>
        ))}
      </div>
      {failed && <p className="c-field__error" role="alert">Le réglage n’a pas été enregistré. Réessaie.</p>}
    </div>
  )
}
```

- [ ] **Step 4: Switch style**

Append to the end of `styles/coco.css`:

```css

/* ---------- Réglages de notifications ---------- */
.c-switch { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 48px; font-size: 15px; }
.c-switch + .c-switch { border-top: 1px solid var(--s-border); }
.c-switch input { appearance: none; position: relative; flex-shrink: 0; width: 48px; height: 28px; margin: 0; border-radius: 999px; background: var(--s-border-control); cursor: pointer; transition: background .2s var(--ease); }
.c-switch input::after { content: ''; position: absolute; top: 3px; left: 3px; width: 22px; height: 22px; border-radius: 50%; background: #FFFFFF; transition: transform .2s var(--ease); }
.c-switch input:checked { background: var(--season); }
.c-switch input:checked::after { transform: translateX(20px); }
.c-switch input:focus-visible { outline: 3px solid var(--season); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .c-switch input, .c-switch input::after { transition: none; } }
```

- [ ] **Step 5: Mount it in the profile**

In `pages/profil.js`, add to the imports (after `import Trophies from '../components/Trophies'`):

```js
import NotificationSettings from '../components/NotificationSettings'
```

and, in the `tab === 'overview'` block, directly after the closing `</section>` of the "Mes informations" section (the one containing `<h2 className="c-h2">Mes informations</h2>`), add:

```jsx
          <section className="c-section">
            <h2 className="c-h2">Notifications</h2>
            <NotificationSettings />
          </section>
```

- [ ] **Step 6: Verify and commit**

Run: `npm run build`. Expected: compiles.

Then, because `/profil` needs a signed-in user, verify the component in isolation: create the temporary page `pages/zz-settings-preview.js` containing

```js
import NotificationSettings from '../components/NotificationSettings'
export default function P() { return <div className="c-page"><NotificationSettings /></div> }
```

start `coco-dev`, open `/zz-settings-preview`, and check with `read_page` that the four switches render and that a message or button appears for the push state (without a signed-in user the preference save is not exercised). Toggle one switch with `computer` and confirm it flips visually. Take a screenshot. Then delete `pages/zz-settings-preview.js` and stop the server.

```bash
git add lib/push.js hooks/usePush.js components/NotificationSettings.js styles/coco.css pages/profil.js
git commit -m "feat(notifications): push activation and per-type preferences in the profile"
```

---

### Task 8: Bell: realtime, filters, targets, push banner

**Files:**
- Modify: `components/NotificationCenter.js`

Read the whole file first. Make exactly these changes.

- [ ] **Step 1: Imports**

Replace the first imports block lines

```js
import { notificationManager } from '../utils/notificationUtils'
```

with

```js
import { notificationManager } from '../utils/notificationUtils'
import { filterOf, notificationTarget } from '../lib/notificationMessages.mjs'
import usePush from '../hooks/usePush'
```

- [ ] **Step 2: Replace the browser-permission state with the push hook**

Delete these two state lines:

```js
  const [permissionStatus, setPermissionStatus] = useState(null)
  const [isRequestingPermission, setIsRequestingPermission] = useState(false)
```

and add in their place:

```js
  const push = usePush()
```

Then delete every remaining use of `permissionStatus`, `setPermissionStatus`, `isRequestingPermission`, `setIsRequestingPermission` and the whole `handleRequestPermission` function (search for each name; the calls inside the first `useEffect`, inside `handleVisibilityChange` and inside `handleOpen` are one-liners). Also delete the `const askPermission = ...` line.

- [ ] **Step 3: Realtime subscription**

Directly after the `loadNotifications` `useCallback` definition (the one that ends with `}, [fetchSupabaseNotifications])`), add:

```js
  // Une nouvelle ligne en base fait apparaître la notification tout de suite ;
  // le sondage toutes les 30 s reste en secours.
  useEffect(() => {
    if (!user?.id) return undefined
    const channel = supabase
      .channel(`notifications:${user.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `target_user_id=eq.${user.id}` },
        () => loadNotifications(false)
      )
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [user?.id, loadNotifications])
```

- [ ] **Step 4: Filters, icons and targets from the shared rules**

Replace the whole `getFilteredNotifications` function (the `switch` on `filter`) with:

```js
  const getFilteredNotifications = () => (
    filter === 'all' ? notifications : notifications.filter(n => filterOf(n.type, n.data) === filter)
  )
```

Delete the two helpers `const isLike = ...` and `const isComment = ...`, and replace the whole `iconFor` function with:

```js
  const iconFor = (notification) => {
    const group = filterOf(notification.type, notification.data)
    if (group === 'likes') return 'heart'
    if (group === 'comments') return 'comment'
    return {
      trophy: 'trophy',
      friend_request: 'users',
      friend_accepted: 'users',
      friend_posted: 'pan',
      recipe_shared: 'pan',
      cooking_reminder: 'clock',
      error: 'alert'
    }[notification.type] || 'bell'
  }
```

Replace the whole `targetFor` function with:

```js
  const targetFor = ({ type, data }) => notificationTarget(type, data)
```

- [ ] **Step 5: Push banner**

Replace the whole `{askPermission && ( ... )}` block at the top of the `<Sheet>` with:

```jsx
        {(push.state === 'off' || push.state === 'needs-install') && (
          <div className="c-note" style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
            <span style={{ flex: 1 }}>
              {push.state === 'needs-install'
                ? 'Ajoute COCO à l’écran d’accueil pour recevoir les notifications sur iPhone.'
                : 'Reçois les nouvelles même quand COCO est fermé.'}
            </span>
            {push.state === 'off' && (
              <button type="button" className="c-btn c-btn--sm" onClick={push.enable} disabled={push.busy}>
                {push.busy ? 'Un instant…' : 'Activer'}
              </button>
            )}
          </div>
        )}
```

- [ ] **Step 6: Friends filter and empty message**

In the `<Segmented ... options=[...]>` of the filters, add a fourth option after `comments`:

```js
            { value: 'friends', label: 'Amis' }
```

and in the `<Empty ... title=...>`, replace the `title` expression with:

```jsx
            title={{ likes: 'Pas encore de j’aime', comments: 'Pas encore de commentaire', friends: 'Rien du côté de tes amis' }[filter] || 'Rien de nouveau'}
```

- [ ] **Step 7: Verify and commit**

Run: `grep -n "permissionStatus\|isRequestingPermission\|askPermission\|isLike\|isComment" components/NotificationCenter.js`
Expected: no output.

Run: `npm run build`. Expected: compiles.

Verify in the browser: `NotificationCenter` is only rendered for a signed-in user, so create the temporary page `pages/zz-bell-preview.js`:

```js
import NotificationCenter from '../components/NotificationCenter'
export default function P() { return <div className="c-page"><NotificationCenter /></div> }
```

Start `coco-dev`, open `/zz-bell-preview`, and run `read_console_messages` (`onlyErrors: true`): no errors from `NotificationCenter` (a Supabase 401/empty list is fine). Click the bell with `computer`, then check with `read_page` that the four filter options Toutes, J’aime, Commentaires, Amis are present. Delete `pages/zz-bell-preview.js` and stop the server.

```bash
git add components/NotificationCenter.js
git commit -m "feat(notifications): realtime bell, friend filter, shared targets and push banner"
```

---

### Task 9: Remove the old duplicate notification creation

**Files:**
- Modify: `pages/api/recipe-likes.js`, `components/Comments.js`, `components/QuickCommentModal.js`, `components/AddictiveFeed.js`, `utils/likesUtils.js`, `utils/notificationUtils.js`, and any `pages/test-*.js` that import removed functions

The triggers from Task 2 now create these notifications. Keeping the old paths would show every notification twice.

- [ ] **Step 1: Server like notification**

In `pages/api/recipe-likes.js`, find the function containing `.from('notifications').insert(` (around lines 215 to 257, it ends with the `logDebug('Notification insert skipped ...')` catch). Delete that whole function and every call to it (search for its name), then delete any import or constant that became unused. The like itself must still be created exactly as before.

- [ ] **Step 2: Browser-side toasts for comments and likes**

1. `components/Comments.js`: delete the block that starts with the comment `// Send notification if not own recipe` and ends at the closing brace of the `if (result.recipe && result.recipe.user_id !== user.id) { ... }`; delete the line `import { showRecipeCommentNotification } from '../utils/notificationUtils'`.
2. `components/QuickCommentModal.js`: same, the block `// Send notification if not own recipe` (`if (recipe && recipe.user_id !== user.id) { showRecipeCommentNotification(...) }`) and its import.
3. `components/AddictiveFeed.js`: delete the block that starts with `// Déclencher une notification pour le propriétaire de la recette` (the `if (recipe && recipe.user && ...) { showRecipeLikedNotification(...) }`), keep the `// Animation de like` code after it, and delete `import { showRecipeLikedNotification } from '../utils/notificationUtils'`.
4. `utils/likesUtils.js`: delete line 2 (`import { showRecipeLikeInteractionNotification, showRecipeLikeWithStatsNotification } from './notificationUtils'`) after confirming with `grep -n "showRecipeLike" utils/likesUtils.js` that nothing else in the file uses them.

- [ ] **Step 3: Delete the dead exports**

Run: `grep -rn "showFriendRequestNotification\|showFriendAcceptedNotification\|showRecipeSharedNotification\|showRecipeLikedNotification\|showRecipeCommentNotification\|showRecipeLikeInteractionNotification\|showRecipeLikeWithStatsNotification" --include=*.js --include=*.jsx . | grep -v node_modules | grep -v "\.next"`

In `utils/notificationUtils.js`, delete those seven exported functions. For each other file the grep listed (expected: only `pages/test-*.js`, which are development-only pages), remove the import of the deleted names and the handlers or buttons that call them, keeping the rest of the page intact. Keep `showTrophyNotification`, `showCookingReminderNotification` and `showRecipeParticipationNotification`.

- [ ] **Step 4: Verify and commit**

Run: `grep -rn "showFriendRequestNotification\|showFriendAcceptedNotification\|showRecipeSharedNotification\|showRecipeLikedNotification\|showRecipeCommentNotification\|showRecipeLikeInteractionNotification\|showRecipeLikeWithStatsNotification" --include=*.js --include=*.jsx . | grep -v node_modules | grep -v "\.next"`
Expected: no output.

Run: `grep -n "from('notifications')" pages/api/recipe-likes.js`
Expected: no output.

Run: `npm run build`. Expected: compiles with no "is not exported" or "is not defined" error.

```bash
git add pages/api/recipe-likes.js components/Comments.js components/QuickCommentModal.js components/AddictiveFeed.js utils/likesUtils.js utils/notificationUtils.js
git add pages/test-*.js
git commit -m "refactor(notifications): drop browser-side and API-side duplicates now created by triggers"
```

(`git add pages/test-*.js` only stages files you actually changed; run `git status --short` first and stage only modified files.)

---

### Task 10: Deployment runbook

**Files:**
- Create: `docs/notifications-deploy.md`

- [ ] **Step 1: Write the runbook**

Create `docs/notifications-deploy.md`:

````markdown
# Déployer les notifications

À faire dans cet ordre. Compte environ 20 minutes. Les étapes 2 et 5 se font dans la même session : entre le script SQL et le déploiement du code, un like peut brièvement notifier deux fois.

## 1. Sauvegarder

Supabase > Table Editor > `notifications` > Export > CSV. Garde le fichier dans `backups/`.
Pour retrouver les policies actuelles : SQL Editor > `select * from pg_policies where tablename = 'notifications';` puis enregistre le résultat.

## 2. Créer les tables et les triggers

SQL Editor, dans cet ordre (chaque script est relançable) :

1. `sql/notifications_push_tables.sql`
2. `sql/notifications_triggers.sql`
3. `sql/notifications_triggers_test.sql` : attendu `NOTICE: OK : 8 scénarios passent`. Si une ligne commence par `FAIL`, ne continue pas : lance `sql/notifications_rollback.sql` et préviens-moi.
4. `sql/notifications_cleanup.sql` (purge quotidienne des notifications lues depuis plus de 30 jours)

Retour arrière à tout moment : `sql/notifications_rollback.sql`.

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
| `VAPID_SUBJECT` | `mailto:` suivi d'une adresse de contact, ou l'adresse du site |
| `PUSH_WEBHOOK_SECRET` | le secret généré à l'étape 3 |

Pour tester en local, mets les mêmes quatre variables dans `.env.local`.

## 5. Déployer le code

Fusionne la pull request de `feat/notifications` et attends la fin du déploiement Netlify.

## 6. Créer le webhook (en dernier)

Supabase > Database > Webhooks > Create a new hook :

- Name : `push-notifications`
- Table : `notifications`, événement : `Insert`
- Type : HTTP Request, méthode `POST`
- URL : `https://<ton-site>/api/push/send`
- Headers : `Content-Type: application/json` et `x-webhook-secret: <le secret de l'étape 3>`

## 7. Vérifier

1. Android : ouvre COCO, Profil > Notifications > Activer. Depuis un second compte, aime un de tes plats : la notification arrive, un clic ouvre le plat.
2. iPhone : ajoute COCO à l'écran d'accueil, rouvre-la depuis l'icône, active les notifications dans le profil, refais le test.
3. Cloche : le badge monte sans recharger la page ; les filtres Toutes, J'aime, Commentaires, Amis fonctionnent.
4. Réglages : désactive « Quelqu'un aime ton plat », aime à nouveau depuis le second compte (autre plat ou nouveau like) : pas de push, mais la ligne est dans la cloche.
5. Sécurité : connecté en simple utilisateur, `await supabase.from('notifications').insert({ target_user_id: '<un autre id>', type: 'x', title: 'x' })` dans la console doit échouer.
````

- [ ] **Step 2: Final build, test, commit**

Run: `npm test`
Expected: `# fail 0`.

Run: `npm run build`
Expected: compiles.

```bash
git add docs/notifications-deploy.md
git commit -m "docs(notifications): deployment runbook"
```

---

## Self-review (spec coverage)

| Spec requirement | Task |
|---|---|
| 5 triggers, no self-notification, like dedupe, open policy removed | Task 2 |
| `recipe-likes.js` stops writing notifications | Task 9 |
| Daily purge of read notifications | Task 3 |
| Manifest, icons, `_document` links | Task 4 |
| Service worker (show + open screen, no cache) | Task 5 |
| `push_subscriptions` + RLS, subscription only after a click | Tasks 3, 6, 7 |
| Webhook route with secret, prefs, expired devices removed | Task 6 |
| VAPID env vars, key generation | Tasks 6, 10 |
| iPhone install hint | Tasks 7, 8 (`needs-install`) |
| Realtime, polling kept as fallback | Task 8 |
| Local toasts no longer fabricate like/comment/friend notifications | Task 9 |
| Filters from `type`, click targets, `#comments` anchor | Tasks 1, 8 |
| Profile block: push button + 4 switches, defaults, `notification_prefs` | Tasks 3, 7 |
| Backup, rollback, transaction test, deploy order, manual checks | Tasks 2, 10 |
| Branch and pull request | Done by `finishing-a-development-branch` after Task 10 |

Names used across tasks: `wantsPush`, `filterOf`, `notificationTarget`, `pushPayload`, `DEFAULT_PREFS` (Task 1) are the same in Tasks 6, 7, 8. Env vars `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `PUSH_WEBHOOK_SECRET` are identical in Tasks 6, 7, 10. Notification types are identical in SQL (Task 2) and in `PREF_BY_TYPE` (Task 1).

Known deviation from the spec: the spec says no automated test tool is added. This plan uses Node's built-in `node --test` (no dependency) for the one pure module, because its rules are shared by three places and cheap to test.
