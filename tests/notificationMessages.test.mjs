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

test('pushPayload caps the title at 120 characters', () => {
  const long = 'a'.repeat(300)
  const payload = pushPayload({ id: 'n4', type: 'system', title: long, body: 'ok', data: {} })
  assert.equal(payload.title.length, 120)
  assert.equal(payload.title.endsWith('…'), true)
  assert.equal(pushPayload({ id: 'n5', type: 'system', title: 'a'.repeat(120), data: {} }).title, 'a'.repeat(120))
})

test('pushPayload caps the body at 200 characters', () => {
  const long = 'b'.repeat(500)
  const payload = pushPayload({ id: 'n6', type: 'system', title: 'x', body: long, data: {} })
  assert.equal(payload.body.length, 200)
  assert.equal(payload.body.endsWith('…'), true)
  assert.equal(pushPayload({ id: 'n7', type: 'system', title: 'x', body: 'b'.repeat(200), data: {} }).body, 'b'.repeat(200))
})
