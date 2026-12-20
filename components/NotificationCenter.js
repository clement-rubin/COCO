import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/router'
import { notificationManager } from '../utils/notificationUtils'
import { logUserInteraction } from '../utils/logger'
import { useAuth } from './AuthContext'
import { supabase } from '../lib/supabase'
import { ConfirmSheet, Empty, Icon, Loading, Segmented, Sheet, timeAgo } from './ui'

const NotificationCenter = () => {
  const { user } = useAuth()
  const router = useRouter()
  const [confirmClear, setConfirmClear] = useState(false)
  const [isOpen, setIsOpen] = useState(false)
  const [notifications, setNotifications] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [filter, setFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [permissionStatus, setPermissionStatus] = useState(null)
  const [isRequestingPermission, setIsRequestingPermission] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    notificationManager.init()
    loadNotifications()
    setPermissionStatus(notificationManager.getPermissionStatus())

    const unsubscribe = notificationManager.subscribe((event) => {
      if (!event) return

      if (typeof event === 'object' && 'title' in event) {
        setNotifications(prev => {
          const filtered = prev.filter(notification => notification.id !== event.id)
          return [event, ...filtered].slice(0, 50)
        })
      } else {
        setNotifications(notificationManager.getStoredNotifications())
      }

      setUnreadCount(notificationManager.getUnreadCount())
    })

    const handleVisibilityChange = () => {
      if (document.hidden) return
      loadNotifications(false)
      setPermissionStatus(notificationManager.getPermissionStatus())
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)

    const pollInterval = setInterval(() => {
      if (!document.hidden) loadNotifications(false)
    }, 30000)

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      clearInterval(pollInterval)
      if (typeof unsubscribe === 'function') {
        unsubscribe()
      }
    }
  }, [])

  const fetchSupabaseNotifications = useCallback(async () => {
    if (!user?.id) return []
    try {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('target_user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(50)

      if (error) return []
      return (data || []).map(n => ({
        id: `sb_${n.id}`,
        sbId: n.id,
        type: n.type,
        title: n.title,
        body: n.body,
        data: n.data || {},
        read: n.read || false,
        timestamp: new Date(n.created_at).getTime()
      }))
    } catch {
      return []
    }
  }, [user?.id])

  const loadNotifications = useCallback(async (withSpinner = true) => {
    if (withSpinner) setLoading(true)

    const local = notificationManager.getStoredNotifications()
    const remote = await fetchSupabaseNotifications()

    const merged = [...remote, ...local]
      .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
      .slice(0, 50)

    setNotifications(merged)
    setUnreadCount(merged.filter(n => !n.read).length)
    setLoading(false)
  }, [fetchSupabaseNotifications])

  const updateUnreadCount = () => {
    setUnreadCount(notifications.filter(n => !n.read).length)
  }

  const handleOpen = () => {
    setIsOpen(true)
    logUserInteraction('TOGGLE_NOTIFICATION_CENTER', 'notification-bell', {
      unreadCount
    })

    setPermissionStatus(notificationManager.getPermissionStatus())

    setTimeout(async () => {
      notificationManager.markAllAsRead()
      if (user?.id) {
        try {
          await supabase
            .from('notifications')
            .update({ read: true })
            .eq('target_user_id', user.id)
            .eq('read', false)
        } catch {}
      }
      setUnreadCount(0)
    }, 800)
  }

  const handleDeleteNotification = async (notificationId) => {
    if (String(notificationId).startsWith('sb_')) {
      const sbId = String(notificationId).replace('sb_', '')
      try { await supabase.from('notifications').delete().eq('id', sbId) } catch {}
    } else {
      notificationManager.deleteNotification(notificationId)
    }
    loadNotifications(false)
  }

  const handleClearAll = async () => {
    setConfirmClear(false)
    notificationManager.clearAll()
    if (user?.id) {
      try { await supabase.from('notifications').delete().eq('target_user_id', user.id) } catch {}
    }
    loadNotifications(false)
  }

  const handleRequestPermission = async () => {
    if (permissionStatus && !permissionStatus.canRequest) {
      return
    }

    try {
      setIsRequestingPermission(true)
      await notificationManager.requestPermission()
    } finally {
      setPermissionStatus(notificationManager.getPermissionStatus())
      setIsRequestingPermission(false)
      updateUnreadCount()
    }
  }

  const getFilteredNotifications = () => {
      switch (filter) {
      case 'likes':
        return notifications.filter(
          n => n.type === 'recipe_liked' || n.type === 'recipe_liked_stats'
        )
      case 'comments':
        return notifications.filter(n => n.data?.type === 'comment')
      case 'system':
        return notifications.filter(n => ['system', 'trophy', 'friend_request', 'friend_accepted'].includes(n.type))
      default:
        return notifications
    }
  }

  const isLike = (n) => n.type === 'recipe_liked' || n.type === 'recipe_liked_stats'
  const isComment = (n) => n.data?.type === 'comment'

  const iconFor = (notification) => {
    if (isLike(notification)) return 'heart'
    if (isComment(notification)) return 'comment'
    return {
      trophy: 'trophy',
      friend_request: 'users',
      friend_accepted: 'users',
      recipe_shared: 'pan',
      cooking_reminder: 'clock',
      error: 'alert'
    }[notification.type] || 'bell'
  }

  const targetFor = ({ type, data }) => {
    if (data?.recipeId) return `/recipe/${data.recipeId}${data.type === 'comment' ? '#comments' : ''}`
    if (type === 'friend_request') return '/amis?tab=demandes'
    if (type === 'friend_accepted') return '/amis'
    if (type === 'trophy') return '/profil?tab=trophies'
    return null
  }

  const follow = (target) => {
    setIsOpen(false)
    router.push(target)
  }

  const visible = getFilteredNotifications()
  const askPermission = permissionStatus?.supported && !permissionStatus.isGranted
  // Les anciennes notifications commencent par un emoji : on ne garde que le texte
  const clean = (text) => String(text || '').replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '')

  return (
    <>
      <button
        type="button"
        className="c-iconbtn c-iconbtn--band"
        onClick={handleOpen}
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} non lue${unreadCount > 1 ? 's' : ''}` : 'Notifications'}
      >
        <Icon name="bell" />
        {unreadCount > 0 && <span className="c-iconbtn__dot">{unreadCount > 9 ? '9+' : unreadCount}</span>}
      </button>

      <Sheet open={isOpen} onClose={() => setIsOpen(false)} title="Notifications">
        {askPermission && (
          <div className="c-note" style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
            <span style={{ flex: 1 }}>
              {permissionStatus.permission === 'denied'
                ? 'Les notifications sont bloquées. Autorise COCO dans les réglages du navigateur.'
                : 'Reçois les j’aime et les commentaires même quand COCO est fermé.'}
            </span>
            {permissionStatus.canRequest && (
              <button type="button" className="c-btn c-btn--sm" onClick={handleRequestPermission} disabled={isRequestingPermission}>
                {isRequestingPermission ? 'Un instant…' : 'Activer'}
              </button>
            )}
          </div>
        )}

        <Segmented
          label="Filtrer les notifications"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'Toutes' },
            { value: 'likes', label: 'J’aime' },
            { value: 'comments', label: 'Commentaires' }
          ]}
        />

        {loading ? <Loading label="On relève le courrier" /> : visible.length === 0 ? (
          <Empty
            style={{ border: 0 }}
            title={filter === 'likes' ? 'Pas encore de j’aime' : filter === 'comments' ? 'Pas encore de commentaire' : 'Rien de nouveau'}
          >
            Publie un plat : tes amis pourront l’aimer et le commenter.
          </Empty>
        ) : (
          <ul style={{ marginTop: 8 }}>
            {visible.map(notification => {
              const target = targetFor(notification)
              const Row = target ? 'button' : 'div'
              return (
                <li key={notification.id} className="c-notif">
                  <Row
                    className="c-notif__main"
                    {...(target ? { type: 'button', onClick: () => follow(target) } : {})}
                  >
                    <span className="c-notif__icon" data-unread={!notification.read || undefined}><Icon name={iconFor(notification)} /></span>
                    <span style={{ minWidth: 0 }}>
                      <span className="c-notif__title">{clean(notification.title)}</span>
                      {notification.body && <span className="c-notif__body">{clean(notification.body)}</span>}
                      <span className="c-notif__time">{timeAgo(notification.timestamp)}</span>
                    </span>
                  </Row>
                  <button type="button" className="c-iconbtn c-iconbtn--bare" aria-label="Supprimer cette notification" onClick={() => handleDeleteNotification(notification.id)}>
                    <Icon name="close" size={18} />
                  </button>
                </li>
              )
            })}
          </ul>
        )}

        {notifications.length > 0 && (
          <button type="button" className="c-link" style={{ marginTop: 8 }} onClick={() => { setIsOpen(false); setConfirmClear(true) }}>
            Tout supprimer
          </button>
        )}
      </Sheet>

      <ConfirmSheet
        open={confirmClear} onClose={() => setConfirmClear(false)} onConfirm={handleClearAll}
        title="Supprimer toutes les notifications ?" text="Elles disparaissent pour de bon. Tes plats et tes commentaires ne bougent pas."
        action="Tout supprimer"
      />
    </>
  )
}

export default NotificationCenter
