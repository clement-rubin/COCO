/**
 * Système de notifications COCO avec gestion fallback et centre de notifications
 */

import { logInfo, logError, logDebug } from './logger'

// Types de notifications
export const NOTIFICATION_TYPES = {
  SYSTEM: 'system',
  TROPHY: 'trophy',
  FRIEND_REQUEST: 'friend_request',
  FRIEND_ACCEPTED: 'friend_accepted',
  RECIPE_SHARED: 'recipe_shared',
  RECIPE_LIKED: 'recipe_liked',
  RECIPE_LIKED_STATS: 'recipe_liked_stats',
  COOKING_REMINDER: 'cooking_reminder',
  ERROR: 'error',
  SUCCESS: 'success',
  RECIPE_COMMENTED: 'recipe_commented',
  TROPHY_UNLOCKED: 'trophy_unlocked'
}

// Durées par défaut
const DEFAULT_DURATIONS = {
  [NOTIFICATION_TYPES.SYSTEM]: 5000,
  [NOTIFICATION_TYPES.TROPHY]: 8000,
  [NOTIFICATION_TYPES.FRIEND_REQUEST]: 10000,
  [NOTIFICATION_TYPES.FRIEND_ACCEPTED]: 6000,
  [NOTIFICATION_TYPES.RECIPE_SHARED]: 7000,
  [NOTIFICATION_TYPES.RECIPE_LIKED]: 4000,
  [NOTIFICATION_TYPES.RECIPE_LIKED_STATS]: 7000,
  [NOTIFICATION_TYPES.COOKING_REMINDER]: 15000,
  [NOTIFICATION_TYPES.ERROR]: 8000,
  [NOTIFICATION_TYPES.SUCCESS]: 4000
}

// Stockage local des notifications
const STORAGE_KEY = 'coco_notifications'
const MAX_STORED_NOTIFICATIONS = 50

/**
 * Gestionnaire central des notifications
 */
class NotificationManager {
  constructor() {
    this.listeners = new Map()
    this.queue = []
    this.activeNotifications = new Map()
    this.isInitialized = false
    this.fallbackContainer = null
    this.notificationCenter = null
    this.notifications = []
    this.maxNotifications = 50
    
    // Vérification côté client uniquement
    if (typeof window !== 'undefined') {
      this.loadFromStorage()
    }
  }

  /**
   * Initialise le gestionnaire de notifications
   */
  init() {
    if (this.isInitialized) return
    
    if (typeof window === 'undefined') {
      logDebug('NotificationManager: Environnement serveur détecté')
      return
    }

    this.isInitialized = true
    this.createFallbackContainer()
    
    logInfo('NotificationManager initialisé', {
      hasNativeSupport: 'Notification' in window,
      permission: this.getPermissionStatus().permission
    })
  }

  /**
   * Abonne un listener aux événements de notification
   */
  subscribe(callback) {
    if (typeof callback !== 'function') {
      return () => {}
    }

    const listenerId = `listener_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
    this.listeners.set(listenerId, callback)

    return () => {
      this.listeners.delete(listenerId)
    }
  }

  /**
   * Stocke une notification dans le localStorage
   */
  storeNotification(notification) {
    // Vérification côté client uniquement
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return null
    }
    
    try {
      const storedNotification = {
        ...notification,
        timestamp: Date.now(),
        read: false
      }

      this.notifications.unshift(storedNotification)
      
      // Limiter le nombre de notifications stockées
      if (this.notifications.length > this.maxNotifications) {
        this.notifications = this.notifications.slice(0, this.maxNotifications)
      }

      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.notifications))
      
      // Notifier les listeners
      this.notifyListeners(storedNotification)
      
      return storedNotification
    } catch (error) {
      logError('Erreur lors du stockage de la notification', error)
      return null
    }
  }

  /**
   * Récupère les notifications stockées
   */
  getStoredNotifications() {
    // Vérification côté client uniquement
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return []
    }
    
    try {
      const stored = localStorage.getItem(STORAGE_KEY)
      return stored ? JSON.parse(stored) : []
    } catch (error) {
      logError('Erreur lors de la récupération des notifications', error)
      return []
    }
  }

  /**
   * Marque une notification comme lue
   */
  markAsRead(notificationId) {
    // Vérification côté client uniquement
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return false
    }
    
    try {
      this.notifications = this.notifications.map(notif => 
        notif.id === notificationId ? { ...notif, read: true } : notif
      )
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.notifications))
      this.notifyListeners({ type: 'mark_read', id: notificationId })
      return true
    } catch (error) {
      logError('Erreur lors du marquage comme lu', error)
      return false
    }
  }

  /**
   * Marque toutes les notifications comme lues
   */
  markAllAsRead() {
    // Vérification côté client uniquement
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return false
    }
    
    try {
      this.notifications = this.notifications.map(notif => ({ ...notif, read: true }))
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.notifications))
      this.notifyListeners({ type: 'mark_all_read' })
      return true
    } catch (error) {
      logError('Erreur lors du marquage global comme lu', error)
      return false
    }
  }

  /**
   * Supprime une notification
   */
  deleteNotification(notificationId) {
    // Vérification côté client uniquement
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return false
    }
    
    try {
      this.notifications = this.notifications.filter(notif => notif.id !== notificationId)
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.notifications))
      this.notifyListeners({ type: 'delete', id: notificationId })
      return true
    } catch (error) {
      logError('Erreur lors de la suppression de la notification', error)
      return false
    }
  }

  /**
   * Vide toutes les notifications
   */
  clearAll() {
    // Vérification côté client uniquement
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return false
    }
    
    try {
      this.notifications = []
      localStorage.removeItem(STORAGE_KEY)
      this.notifyListeners({ type: 'clear_all' })
      return true
    } catch (error) {
      logError('Erreur lors du vidage des notifications', error)
      return false
    }
  }

  /**
   * Compte les notifications non lues
   */
  getUnreadCount() {
    // Vérification côté client uniquement
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return 0
    }
    
    try {
      return this.notifications.filter(notif => !notif.read).length
    } catch (error) {
      logError('Erreur lors du comptage des notifications non lues', error)
      return 0
    }
  }

  /**
   * Affiche une notification
   */
  async show(type, title, options = {}) {
    this.init()
    
    const notification = {
      id: options.id || Date.now() + Math.random(),
      type,
      title,
      body: options.body || '',
      icon: options.icon || '/icons/coco-icon-96.png',
      data: options.data || {},
      duration: options.duration || DEFAULT_DURATIONS[type] || 5000,
      forceFallback: options.forceFallback || false
    }

    // Stocker la notification
    const storedNotification = this.storeNotification(notification)

    // Tenter l'affichage natif sauf si forceFallback
    if (!notification.forceFallback && this.canShowNative()) {
      try {
        const nativeNotif = new Notification(title, {
          body: notification.body,
          icon: notification.icon,
          tag: notification.id,
          requireInteraction: type === NOTIFICATION_TYPES.FRIEND_REQUEST
        })

        logInfo('Notification native affichée', { 
          type, 
          title: title.substring(0, 50) 
        })

        return {
          success: true,
          type: 'native',
          id: notification.id,
          close: () => nativeNotif.close()
        }
      } catch (error) {
        logError('Échec notification native, fallback', error)
      }
    }

    // Fallback vers notification intégrée
    return this.showFallback(notification)
  }

  /**
   * Affiche une notification fallback
   */
  showFallback(notification) {
    if (!this.fallbackContainer) {
      this.createFallbackContainer()
    }

    const element = this.createFallbackElement(notification)
    this.fallbackContainer.appendChild(element)

    // Animation d'entrée
    setTimeout(() => {
      element.style.transform = 'none'
      element.style.opacity = '1'
    }, 60)

    // Auto-suppression
    const autoHide = setTimeout(() => {
      this.hideFallbackElement(element)
    }, notification.duration)

    // Stockage pour gestion
    this.activeNotifications.set(notification.id, {
      element,
      timeout: autoHide
    })

    logInfo('Notification fallback affichée', { 
      type: notification.type, 
      id: notification.id 
    })

    return {
      success: true,
      type: 'fallback',
      id: notification.id,
      close: () => this.hideFallbackElement(element)
    }
  }

  /**
   * Conteneur des notifications affichées dans l'app (styles : .c-popups)
   */
  createFallbackContainer() {
    if (this.fallbackContainer) return
    this.fallbackContainer = document.createElement('div')
    this.fallbackContainer.className = 'c-popups'
    this.fallbackContainer.setAttribute('role', 'status')
    document.body.appendChild(this.fallbackContainer)
  }

  /**
   * Élément d'une notification. Le titre et le texte contiennent des noms de
   * plats et de personnes : toujours textContent, jamais innerHTML.
   */
  createFallbackElement(notification) {
    const element = document.createElement('div')
    element.className = 'c-popup'
    element.style.cssText = 'transform: translateY(-12px); opacity: 0;'

    const withoutEmoji = (text) => String(text || '').replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '')
    const open = document.createElement('button')
    open.type = 'button'
    open.className = 'c-popup__main'
    const title = document.createElement('b')
    title.textContent = withoutEmoji(notification.title)
    open.appendChild(title)
    if (notification.body) {
      const body = document.createElement('span')
      body.textContent = withoutEmoji(notification.body)
      open.appendChild(body)
    }
    open.addEventListener('click', () => {
      this.markAsRead(notification.id)
      if (notification.data?.action) this.handleNotificationAction(notification.data)
      this.hideFallbackElement(element)
    })

    const close = document.createElement('button')
    close.type = 'button'
    close.className = 'c-popup__close'
    close.setAttribute('aria-label', 'Fermer')
    close.textContent = '×'
    close.addEventListener('click', () => this.hideFallbackElement(element))

    element.append(open, close)
    return element
  }

  /**
   * Masque un élément de notification fallback
   */
  hideFallbackElement(element) {
    element.style.transform = 'translateY(-12px)'
    element.style.opacity = '0'
    
    setTimeout(() => {
      if (element.parentNode) {
        element.parentNode.removeChild(element)
      }
    }, 400)
  }

  /**
   * Vérifie si les notifications natives peuvent être affichées
   */
  canShowNative() {
    return typeof window !== 'undefined' && 
           'Notification' in window && 
           Notification.permission === 'granted'
  }

  /**
   * Obtient le statut des permissions
   */
  getPermissionStatus() {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return { supported: false, permission: 'unsupported' }
    }

    return {
      supported: true,
      permission: Notification.permission,
      isGranted: Notification.permission === 'granted',
      canRequest: Notification.permission === 'default'
    }
  }

  /**
   * Demande la permission pour les notifications
   */
  async requestPermission() {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported'
    }

    try {
      const permission = await Notification.requestPermission()
      logInfo('Permission de notification demandée', { permission })
      return permission
    } catch (error) {
      logError('Erreur lors de la demande de permission', error)
      return 'denied'
    }
  }

  /**
   * Enregistre un listener pour le centre de notifications
   */
  onNotificationAdded(callback) {
    this.notificationCenter = callback
    return this.subscribe(callback)
  }

  // Charger les notifications depuis localStorage - VERSION SÉCURISÉE
  loadFromStorage() {
    // Vérification côté client uniquement
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      logInfo('localStorage non disponible (environnement serveur)', {
        component: 'NotificationManager',
        method: 'loadFromStorage'
      })
      return
    }
    
    try {
      const stored = localStorage.getItem(STORAGE_KEY)
      if (stored) {
        this.notifications = JSON.parse(stored)
        logInfo('Notifications chargées depuis le stockage', {
          count: this.notifications.length,
          component: 'NotificationManager'
        })
      }
    } catch (error) {
      logError('Échec du chargement des notifications depuis le stockage', error, {
        component: 'NotificationManager',
        method: 'loadFromStorage'
      })
      this.notifications = []
    }
  }

  // Sauvegarder dans localStorage - VERSION SÉCURISÉE
  saveToStorage() {
    // Vérification côté client uniquement
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return
    }
    
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.notifications))
    } catch (error) {
      logError('Erreur lors de la sauvegarde des notifications', error)
    }
  }

  // Ajouter une nouvelle notification
  addNotification(notification) {
    const id = 'notif_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9)
    
    const newNotification = {
      id,
      timestamp: Date.now(),
      read: false,
      ...notification
    }

    // Éviter les doublons récents (même type + même recette dans les 30 secondes)
    const isDuplicate = this.notifications.some(n => 
      n.type === newNotification.type &&
      n.data?.recipeId === newNotification.data?.recipeId &&
      (Date.now() - n.timestamp) < 30000
    )

    if (isDuplicate) {
      logInfo('Doublon de notification évité', { type: notification.type, recipeId: notification.data?.recipeId })
      return
    }

    // Ajouter en début de liste
    this.notifications.unshift(newNotification)

    // Limiter le nombre de notifications
    if (this.notifications.length > this.maxNotifications) {
      this.notifications = this.notifications.slice(0, this.maxNotifications)
    }

    this.saveToStorage()
    this.notifyListeners(newNotification)

    logInfo('Nouvelle notification ajoutée', {
      id: newNotification.id,
      type: newNotification.type,
      totalNotifications: this.notifications.length
    })

    return newNotification
  }

  // Notifier tous les listeners
  notifyListeners(notification) {
    this.listeners.forEach(listener => {
      if (typeof listener !== 'function') return

      try {
        listener(notification)
      } catch (error) {
        logError('Erreur dans le listener de notification', error)
      }
    })
  }

  /**
   * Gère les actions personnalisées des notifications
   */
  handleNotificationAction(data) {
    try {
      switch (data.action) {
        case 'view_recipe':
          if (data.recipeId && typeof window !== 'undefined') {
            window.location.href = `/recipe/${data.recipeId}`
          }
          break
        case 'view_recipe_likes':
          if (data.recipeId && typeof window !== 'undefined') {
            window.location.href = `/recipe/${data.recipeId}?tab=likes`
          }
          break
        default:
          logDebug('Action de notification non gérée', { action: data.action })
      }
    } catch (error) {
      logError('Erreur lors de l\'action de notification', error)
    }
  }
}

// Instance globale
export const notificationManager = new NotificationManager()

// Auto-initialisation côté client
if (typeof window !== 'undefined') {
  // Initialiser automatiquement quand le DOM est prêt
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      notificationManager.init()
    })
  } else {
    notificationManager.init()
  }
}

// Fonctions utilitaires
export const showTrophyNotification = (trophy) => {
  return notificationManager.show(
    NOTIFICATION_TYPES.TROPHY,
    'Nouveau trophée débloqué !',
    {
      body: `Vous avez obtenu : ${trophy.name}`,
      image: trophy.image,
      data: { trophyId: trophy.id }
    }
  )
}

export const showCookingReminderNotification = (recipe, step) => {
  return notificationManager.show(
    NOTIFICATION_TYPES.COOKING_REMINDER,
    'Rappel de cuisson',
    {
      body: `${recipe.title} - ${step}`,
      image: recipe.image,
      data: { recipeId: recipe.id, step }
    }
  )
}
