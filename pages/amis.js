import { useCallback, useEffect, useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import {
  Avatar, ConfirmSheet, DishPhoto, Empty, ErrorNote, Icon, Loading, PageBand, Segmented, plural, toast
} from '../components/ui'
import { supabase } from '../lib/supabase'
import { logError } from '../utils/logger'
import { removeFriend } from '../utils/profileUtils'

// Une même personne ne doit apparaître qu'une fois, même si la base contient
// deux amitiés (A -> B et B -> A). Voir sql/fix-duplicate-friendships.sql.
const uniqueByUser = (list) => list.filter((f, i, all) => all.findIndex((x) => x.userId === f.userId) === i)

const TAB_QUERY = { requests: 'demandes', discover: 'decouvrir' }
const MIN_SEARCH_LENGTH = 2

export default function Amis() {
  const router = useRouter()
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState('friends')
  const [friends, setFriends] = useState([])
  const [friendRequests, setFriendRequests] = useState([])
  const [sentRequests, setSentRequests] = useState([])
  const [suggestions, setSuggestions] = useState([])
  const [searchTerm, setSearchTerm] = useState('')
  const [searchResults, setSearchResults] = useState(null)
  const [searchLoading, setSearchLoading] = useState(false)
  const [actionState, setActionState] = useState({})
  const [failed, setFailed] = useState(false)
  const [removing, setRemoving] = useState(null)
  const [lastDishes, setLastDishes] = useState({})

  const showFeedback = toast

  // Les notifications ouvrent directement l'onglet des demandes
  useEffect(() => {
    const tab = Object.keys(TAB_QUERY).find(key => TAB_QUERY[key] === router.query.tab)
    if (tab) setActiveTab(tab)
  }, [router.query.tab])

  const ensureProfileExists = useCallback(async (userId) => {
    try {
      const { data: existing, error } = await supabase
        .from('profiles')
        .select('id')
        .eq('user_id', userId)
        .maybeSingle()

      if (error && error.code !== 'PGRST116') throw error

      if (!existing) {
        await supabase.from('profiles').insert({
          user_id: userId,
          display_name: 'Utilisateur',
          bio: '',
          is_private: false,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
      }
    } catch (error) {
      logError('Error ensuring profile exists', error)
    }
  }, [])

  const loadFriendsFallback = useCallback(async (userId) => {
    try {
      const { data, error } = await supabase.rpc('get_user_friends_simple', {
        target_user_id: userId
      })
      if (error) throw error
      const formatted = data?.map((f) => ({
        friendshipId: f.friendship_id,
        userId: f.friend_user_id,
        name: f.friend_display_name,
        bio: f.friend_bio,
        avatar: f.friend_avatar_url
      })) || []
      setFriends(uniqueByUser(formatted))
      return formatted
    } catch (error) {
      logError('Failed to load friends via RPC', error)
      // Direct query fallback
      try {
        const { data: fs } = await supabase
          .from('friendships')
          .select('id, user_id, friend_id')
          .or(`user_id.eq.${userId},friend_id.eq.${userId}`)
          .eq('status', 'accepted')
        const ids = (fs || []).map(f => f.user_id === userId ? f.friend_id : f.user_id)
        const { data: profiles } = await supabase
          .from('profiles')
          .select('user_id, display_name, bio, avatar_url')
          .in('user_id', ids)
        const byId = Object.fromEntries((profiles || []).map(p => [p.user_id, p]))
        const formatted = (fs || []).map(f => {
          const fid = f.user_id === userId ? f.friend_id : f.user_id
          const p = byId[fid] || {}
          return { friendshipId: f.id, userId: fid, name: p.display_name || 'Utilisateur', bio: p.bio || '', avatar: p.avatar_url || null }
        })
        setFriends(uniqueByUser(formatted))
        return formatted
      } catch {
        setFriends([])
        return []
      }
    }
  }, [])

  const loadFriendRequestsFallback = useCallback(async (userId) => {
    try {
      const { data, error } = await supabase.rpc('get_pending_friend_requests', {
        target_user_id: userId
      })
      if (error) throw error
      const formatted = data?.map((r) => ({
        id: r.friendship_id,
        userId: r.requester_user_id,
        name: r.requester_display_name,
        bio: r.requester_bio,
        avatar: r.requester_avatar_url
      })) || []
      setFriendRequests(formatted)
      return formatted
    } catch (error) {
      logError('Failed to load friend requests via RPC', error)
      try {
        const { data: fs } = await supabase
          .from('friendships')
          .select('id, user_id')
          .eq('friend_id', userId)
          .eq('status', 'pending')
        const ids = (fs || []).map(f => f.user_id)
        const { data: profiles } = await supabase
          .from('profiles')
          .select('user_id, display_name, bio, avatar_url')
          .in('user_id', ids)
        const byId = Object.fromEntries((profiles || []).map(p => [p.user_id, p]))
        const formatted = (fs || []).map(f => {
          const p = byId[f.user_id] || {}
          return { id: f.id, userId: f.user_id, name: p.display_name || 'Utilisateur', bio: p.bio || '', avatar: p.avatar_url || null }
        })
        setFriendRequests(formatted)
        return formatted
      } catch {
        setFriendRequests([])
        return []
      }
    }
  }, [])

  const loadSentRequests = useCallback(async (userId) => {
    try {
      const { data: rows, error } = await supabase
        .from('friendships')
        .select('id, friend_id, created_at')
        .eq('user_id', userId)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
      if (error) throw error
      if (!rows || rows.length === 0) { setSentRequests([]); return [] }
      const ids = rows.map(r => r.friend_id).filter(Boolean)
      const { data: profiles } = await supabase
        .from('profiles')
        .select('user_id, display_name, bio, avatar_url')
        .in('user_id', ids)
      const byId = Object.fromEntries((profiles || []).map(p => [p.user_id, p]))
      const formatted = rows.map(r => {
        const p = byId[r.friend_id] || {}
        return {
          id: r.id,
          userId: r.friend_id,
          name: p.display_name || 'Utilisateur',
          bio: p.bio || '',
          avatar: p.avatar_url || null,
          createdAt: r.created_at
        }
      })
      setSentRequests(formatted)
      return formatted
    } catch (error) {
      logError('Failed to load sent requests', error)
      setSentRequests([])
      return []
    }
  }, [])

  const loadFriendsOverview = useCallback(async (userId) => {
    if (!userId) return { friendsList: [], requestsList: [] }

    // Query friendships table directly — same client as getFriendshipStats (which works)
    const { data: rows, error: rowsErr } = await supabase
      .from('friendships')
      .select('id, user_id, friend_id, status, created_at')
      .or(`user_id.eq.${userId},friend_id.eq.${userId}`)
      .in('status', ['accepted', 'pending'])
      .order('created_at', { ascending: false })

    if (rowsErr) {
      logError('Failed to query friendships', rowsErr)
      // Try RPC fallback
      const [friendsList, requestsList] = await Promise.all([
        loadFriendsFallback(userId),
        loadFriendRequestsFallback(userId)
      ])
      return { friendsList, requestsList }
    }

    const accepted = (rows || []).filter(r => r.status === 'accepted')
    const pendingIncoming = (rows || []).filter(r => r.status === 'pending' && r.friend_id === userId)

    // Collect all user IDs we need profiles for
    const profileIds = new Set()
    accepted.forEach(r => {
      const otherId = r.user_id === userId ? r.friend_id : r.user_id
      if (otherId) profileIds.add(otherId)
    })
    pendingIncoming.forEach(r => {
      if (r.user_id) profileIds.add(r.user_id)
    })

    // Batch-load profiles
    let profileMap = {}
    if (profileIds.size > 0) {
      const { data: profiles } = await supabase
        .from('profiles')
        .select('user_id, display_name, bio, avatar_url')
        .in('user_id', Array.from(profileIds))
      profileMap = Object.fromEntries((profiles || []).map(p => [p.user_id, p]))
    }

    const friendsList = accepted.map(r => {
      const otherId = r.user_id === userId ? r.friend_id : r.user_id
      const p = profileMap[otherId] || {}
      return {
        friendshipId: r.id,
        userId: otherId,
        name: p.display_name || 'Utilisateur',
        bio: p.bio || '',
        avatar: p.avatar_url || null
      }
    }).filter(f => f.userId)

    const requestsList = pendingIncoming.map(r => {
      const p = profileMap[r.user_id] || {}
      return {
        id: r.id,
        userId: r.user_id,
        name: p.display_name || 'Utilisateur',
        bio: p.bio || '',
        avatar: p.avatar_url || null
      }
    }).filter(r => r.userId)

    setFriends(uniqueByUser(friendsList))
    setFriendRequests(requestsList)
    return { friendsList, requestsList }
  }, [loadFriendsFallback, loadFriendRequestsFallback])

  const loadSuggestions = useCallback(async (userId, excludedIds = new Set()) => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('user_id, display_name, bio, avatar_url, is_private')
        .eq('is_private', false)
        .order('updated_at', { ascending: false })
        .limit(20)
      if (error) throw error
      const filtered = (data || [])
        .filter(p => !excludedIds.has(p.user_id) && p.user_id !== userId)
        .slice(0, 8)
      setSuggestions(filtered)
      return filtered
    } catch (error) {
      logError('Failed to load suggestions', error)
      setSuggestions([])
      return []
    }
  }, [])

  const computeExcludedIds = useCallback((uid, friendsList, requestsList) => {
    const s = new Set()
    if (uid) s.add(uid)
    friendsList?.forEach(f => s.add(f.userId))
    requestsList?.forEach(r => s.add(r.userId))
    return s
  }, [])

  const checkUser = useCallback(async () => {
    setLoading(true)
    setFailed(false)
    try {
      const { data: { user: u } } = await supabase.auth.getUser()
      if (!u) {
        router.push('/login?redirect=' + encodeURIComponent('/amis'))
        return
      }
      setUser(u)
      const { friendsList, requestsList } = await loadFriendsOverview(u.id)
      await loadSentRequests(u.id)
      const excl = computeExcludedIds(u.id, friendsList, requestsList)
      await loadSuggestions(u.id, excl)
    } catch (error) {
      logError('Failed to initialise friends page', error)
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [computeExcludedIds, loadFriendsOverview, loadSentRequests, loadSuggestions])

  useEffect(() => { checkUser() }, [checkUser])

  // Dernier plat et nombre de plats de chaque personne affichée
  const friendKey = [...new Set([
    ...[...friends, ...friendRequests, ...sentRequests].map(p => p.userId),
    ...[...suggestions, ...(searchResults || [])].map(p => p.user_id)
  ])].filter(Boolean).sort().join()
  useEffect(() => {
    if (!friendKey) return undefined
    let alive = true
    Promise.all(friendKey.split(',').map(async id => {
      const { data, count, error } = await supabase.from('recipes')
        .select('id, title, image, ingredients, created_at', { count: 'exact' })
        .eq('user_id', id).order('created_at', { ascending: false }).limit(1)
      return error ? null : [id, { recipe: data[0], count }]
    })).then(entries => { if (alive) setLastDishes(prev => ({ ...prev, ...Object.fromEntries(entries.filter(Boolean)) })) }).catch(() => {})
    return () => { alive = false }
  }, [friendKey])

  const refreshLists = useCallback(async () => {
    if (!user) return
    const { friendsList, requestsList } = await loadFriendsOverview(user.id)
    await loadSentRequests(user.id)
    const excl = computeExcludedIds(user.id, friendsList, requestsList)
    await loadSuggestions(user.id, excl)
  }, [computeExcludedIds, loadFriendsOverview, loadSentRequests, loadSuggestions, user])

  const handleSearch = async (event) => {
    event.preventDefault()
    if (!user) return
    const term = searchTerm.trim()
    if (term.length < MIN_SEARCH_LENGTH) { setSearchResults([]); return }
    setSearchLoading(true)
    try {
      // Try Supabase RPC first
      const { data, error } = await supabase.rpc('search_users_simple', {
        search_term: term,
        current_user_id: user.id
      })
      if (error) throw error
      setSearchResults((data || []).filter(u => u.user_id !== user.id))
      setActiveTab('discover')
    } catch {
      // Fallback to API search
      try {
        const res = await fetch(`/api/friends?query=${encodeURIComponent(term)}`)
        const data = await res.json()
        const results = Array.isArray(data)
          ? data.filter(u => u.user_id !== user.id)
          : []
        setSearchResults(results)
        setActiveTab('discover')
      } catch (err) {
        logError('Search failed completely', err)
        showFeedback('La recherche n’a pas fonctionné. Réessaie.')
      }
    } finally {
      setSearchLoading(false)
    }
  }

  const sendFriendRequest = async (targetUserId) => {
    if (!user || targetUserId === user.id) return
    const key = `send-${targetUserId}`
    setActionState(prev => ({ ...prev, [key]: 'loading' }))
    let nextState
    try {
      await ensureProfileExists(user.id)
      await ensureProfileExists(targetUserId)

      const { data: rows, error: rowErr } = await supabase
        .from('friendships')
        .select('id, status, user_id, friend_id')
        .or(`and(user_id.eq.${user.id},friend_id.eq.${targetUserId}),and(user_id.eq.${targetUserId},friend_id.eq.${user.id})`)
        .limit(1)
      if (rowErr) throw rowErr

      const existing = rows?.[0] || null

      if (existing?.status === 'accepted') {
        showFeedback('Vous êtes déjà amis')
        nextState = 'pending'
        await refreshLists()
      } else if (existing?.status === 'blocked') {
        showFeedback('La demande n’est pas partie. Réessaie.')
      } else if (existing?.status === 'pending') {
        if (existing.friend_id === user.id) {
          const { error: ae } = await supabase
            .from('friendships')
            .update({ status: 'accepted', updated_at: new Date().toISOString() })
            .eq('id', existing.id)
          if (ae) throw ae
          showFeedback('Cette personne t’avait déjà invité : vous êtes amis')
        } else {
          showFeedback('Demande déjà envoyée')
        }
        nextState = 'pending'
        await refreshLists()
      } else if (existing?.status === 'rejected') {
        const { error: re } = await supabase
          .from('friendships')
          .update({ user_id: user.id, friend_id: targetUserId, status: 'pending', updated_at: new Date().toISOString() })
          .eq('id', existing.id)
        if (re) throw re
        showFeedback('Demande renvoyée')
        nextState = 'pending'
        await refreshLists()
      } else {
        const { error: ie } = await supabase.from('friendships').insert({
          user_id: user.id,
          friend_id: targetUserId,
          status: 'pending',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
        if (ie) {
          if (ie.code === '23505') {
            showFeedback('Demande déjà en cours')
            nextState = 'pending'
            await refreshLists()
            return
          }
          throw ie
        }
        showFeedback('Demande envoyée')
        nextState = 'pending'
        await refreshLists()
      }
    } catch (error) {
      logError('Failed to send friend request', error)
      showFeedback('La demande n’est pas partie. Réessaie.')
    } finally {
      setActionState(prev => ({ ...prev, [key]: nextState }))
    }
  }

  const respondToFriendRequest = async (friendshipId, action, requesterId) => {
    if (!user) return
    const key = `request-${friendshipId}`
    setActionState(prev => ({ ...prev, [key]: 'loading' }))
    try {
      if (action === 'accept') {
        const { error } = await supabase
          .from('friendships')
          .update({ status: 'accepted', updated_at: new Date().toISOString() })
          .eq('id', friendshipId)
        if (error) throw error
        showFeedback('Nouvel ami dans ton cercle')
      } else {
        const { error } = await supabase.from('friendships').delete().eq('id', friendshipId)
        if (error) throw error
        showFeedback('Demande refusée')
      }
      await refreshLists()
      setActionState(prev => ({ ...prev, [key]: undefined, [`send-${requesterId}`]: undefined }))
    } catch (error) {
      logError('Failed to respond to friend request', error)
      showFeedback('Ça n’a pas fonctionné. Réessaie.')
      setActionState(prev => ({ ...prev, [key]: undefined }))
    }
  }

  const handleRemoveFriend = async (friendUserId) => {
    if (!user) return
    const key = `remove-${friendUserId}`
    setActionState(prev => ({ ...prev, [key]: 'loading' }))
    try {
      const result = await removeFriend(user.id, friendUserId)
      if (!result?.success) throw new Error(result?.error || 'remove failed')
      showFeedback('Ami retiré')
      await refreshLists()
    } catch (error) {
      logError('Failed to remove friend', error)
      showFeedback('Le retrait n’a pas fonctionné. Réessaie.')
    } finally {
      setActionState(prev => ({ ...prev, [key]: undefined }))
    }
  }

  const cancelSentRequest = async (friendshipId, targetUserId) => {
    if (!user) return
    const key = `cancel-${friendshipId}`
    setActionState(prev => ({ ...prev, [key]: 'loading' }))
    try {
      const { error } = await supabase.from('friendships').delete().eq('id', friendshipId)
      if (error) throw error
      showFeedback('Demande annulée')
      await refreshLists()
    } catch (error) {
      logError('Failed to cancel sent request', error)
      showFeedback('L’annulation n’a pas fonctionné. Réessaie.')
    } finally {
      setActionState(prev => ({ ...prev, [key]: undefined, [`send-${targetUserId}`]: undefined }))
    }
  }

  const searching = searchTerm.trim().length >= MIN_SEARCH_LENGTH && searchResults !== null
  const friendIds = new Set(friends.map(f => f.userId))
  const sentByUser = new Map(sentRequests.map(r => [r.userId, r]))
  const requestByUser = new Map(friendRequests.map(r => [r.userId, r]))

  const changeTab = (tab) => {
    setActiveTab(tab)
    router.replace(tab === 'friends' ? '/amis' : `/amis?tab=${TAB_QUERY[tab]}`, undefined, { shallow: true, scroll: false })
  }

  const row = (person, action, detail) => {
    const last = lastDishes[person.userId]
    return (
      <li key={person.userId} className="c-person">
        <Link href={`/profile/${person.userId}`} className="c-person__main">
          <Avatar name={person.name} src={person.avatar} userId={person.userId} size={44} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <b>{person.name || 'Utilisateur'}</b>
            <span className="c-muted c-small c-person__detail">{detail || (last?.recipe ? `${plural(last.count, 'plat')} · dernier : ${last.recipe.title}` : person.bio || (last ? 'Pas encore de plat' : '\u00a0'))}</span>
          </span>
          {!detail && last?.recipe && <DishPhoto recipe={last.recipe} className="c-thumb" sizes="56px" alt="" artSize={34} />}
        </Link>
        {action}
      </li>
    )
  }

  const discoverAction = (person) => {
    const request = requestByUser.get(person.userId)
    const sent = sentByUser.get(person.userId)
    const state = actionState[`send-${person.userId}`]
    if (friendIds.has(person.userId)) return <span className="c-muted c-small" style={{ fontWeight: 700 }}>Déjà ami</span>
    if (request) return <button type="button" className="c-btn c-btn--sm" disabled={actionState[`request-${request.id}`] === 'loading'} onClick={() => respondToFriendRequest(request.id, 'accept', person.userId)}>Accepter</button>
    if (sent || state === 'pending') return <span className="c-muted c-small" style={{ fontWeight: 700 }}>Demande envoyée</span>
    return <button type="button" className="c-btn c-btn--tint c-btn--sm" disabled={state === 'loading'} onClick={() => sendFriendRequest(person.userId)} aria-label={`Ajouter ${person.name}`}>{state === 'loading' ? '…' : 'Ajouter'}</button>
  }

  const discoverList = (list) => (
    <ul className="c-card c-people">
      {list.map(p => ({ userId: p.user_id, name: p.display_name, bio: p.bio, avatar: p.avatar_url })).map(p => row(p, discoverAction(p)))}
    </ul>
  )

  return (
    <div className="c-page">
      <Head><title>Mes amis · COCO</title></Head>
      <PageBand title="Mes amis" back="/profil" sub={user && !loading ? `${plural(friends.length, 'personne')} dans ton cercle` : 'Ton cercle'} />

      <form onSubmit={handleSearch} role="search" style={{ display: 'flex', gap: 8, margin: '16px 16px 0' }}>
        <label className="c-search" style={{ flex: 1, minWidth: 0 }}>
          <Icon name="search" />
          <span className="sr-only">Chercher quelqu’un par son nom</span>
          <input
            className="c-input" type="search" value={searchTerm} enterKeyHint="search" placeholder="Nom d’un proche"
            onChange={(e) => { setSearchTerm(e.target.value); setSearchResults(null) }}
          />
        </label>
        <button type="submit" className="c-btn" style={{ minHeight: 52 }} disabled={searchLoading || searchTerm.trim().length < MIN_SEARCH_LENGTH}>{searchLoading ? '…' : 'Chercher'}</button>
      </form>

      <Segmented
        label="Mes amis" style={{ margin: '14px 16px 0' }} value={activeTab} onChange={changeTab}
        options={[
          { value: 'friends', label: 'Mes amis' },
          { value: 'requests', label: friendRequests.length ? `Demandes · ${friendRequests.length}` : 'Demandes' },
          { value: 'discover', label: 'Découvrir' }
        ]}
      />

      <div style={{ margin: '14px 16px 0' }}>
        {loading && <Loading label="On dresse la table" />}
        {!loading && failed && <ErrorNote onRetry={checkUser}>Tes amis n’ont pas pu se charger.</ErrorNote>}

        {!loading && !failed && activeTab === 'friends' && (friends.length === 0 ? (
          <Empty title="Ton cercle est encore vide" action={<button type="button" className="c-btn" onClick={() => changeTab('discover')}>Trouver des amis</button>}>
            Ajoute ta famille et tes amis pour voir qui cuisine quoi.
          </Empty>
        ) : (
          <ul className="c-card c-people">
            {friends.map(friend => row(friend, (
              <button type="button" className="c-iconbtn c-iconbtn--bare" aria-label={`Retirer ${friend.name} de tes amis`} onClick={() => setRemoving(friend)}><Icon name="more" /></button>
            )))}
          </ul>
        ))}

        {!loading && !failed && activeTab === 'requests' && (
          <>
            {friendRequests.length === 0 && sentRequests.length === 0 && <Empty title="Aucune demande en attente">Les invitations reçues et envoyées s’affichent ici.</Empty>}
            {friendRequests.length > 0 && (
              <>
                <h2 className="c-h3">Reçues</h2>
                <ul className="c-card c-people" style={{ marginTop: 10 }}>
                  {friendRequests.map(request => {
                    const busy = actionState[`request-${request.id}`] === 'loading'
                    return row(request, (
                      <span style={{ display: 'flex', gap: 8 }}>
                        <button type="button" className="c-btn c-btn--sm" disabled={busy} onClick={() => respondToFriendRequest(request.id, 'accept', request.userId)}>Accepter</button>
                        <button type="button" className="c-iconbtn" disabled={busy} aria-label={`Refuser ${request.name}`} onClick={() => respondToFriendRequest(request.id, 'decline', request.userId)}><Icon name="close" /></button>
                      </span>
                    ), request.bio || 'Veut rejoindre ton cercle')
                  })}
                </ul>
              </>
            )}
            {sentRequests.length > 0 && (
              <>
                <h2 className="c-h3" style={{ marginTop: friendRequests.length ? 22 : 0 }}>Envoyées</h2>
                <ul className="c-card c-people" style={{ marginTop: 10 }}>
                  {sentRequests.map(request => row(request, (
                    <button type="button" className="c-btn c-btn--plain c-btn--sm" disabled={actionState[`cancel-${request.id}`] === 'loading'} onClick={() => cancelSentRequest(request.id, request.userId)}>Annuler</button>
                  ), 'En attente de réponse'))}
                </ul>
              </>
            )}
          </>
        )}

        {!loading && !failed && activeTab === 'discover' && (searching ? (
          <>
            <div className="c-head"><h2 className="c-h3">Résultats</h2><button type="button" className="c-link" onClick={() => { setSearchTerm(''); setSearchResults(null) }}>Effacer</button></div>
            {searchResults.length ? discoverList(searchResults) : <Empty style={{ marginTop: 10 }} title="Personne à ce nom">Vérifie l’orthographe, ou invite cette personne à créer son compte.</Empty>}
          </>
        ) : suggestions.length ? (
          <><h2 className="c-h3" style={{ marginBottom: 10 }}>Ils cuisinent aussi sur COCO</h2>{discoverList(suggestions)}</>
        ) : <Empty title="Tu connais déjà tout le monde">Dès qu’une nouvelle personne s’inscrit, elle apparaît ici.</Empty>)}
      </div>

      <ConfirmSheet
        open={!!removing} onClose={() => setRemoving(null)} title={`Retirer ${removing?.name || ''} ?`} action="Retirer"
        text="Vous ne serez plus amis. Vos plats restent en ligne, et tu pourras renvoyer une demande plus tard."
        onConfirm={() => { const { userId } = removing; setRemoving(null); handleRemoveFriend(userId) }}
      />
    </div>
  )
}
