import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { logInfo, logError, logDebug } from '../../utils/logger'

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL
const SUPABASE_PUBLIC_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

/**
 * Identifie l'appelant à partir de son jeton de session (Authorization: Bearer …),
 * vérifié par Supabase Auth. Les écritures utilisent ensuite la clé admin, donc
 * l'identité DOIT venir d'ici et jamais du corps ou de l'URL de la requête.
 */
async function authenticateRequest(req) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null
  if (!token || !SUPABASE_URL || !SUPABASE_PUBLIC_KEY) return null
  const client = createSupabaseClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  })
  const { data, error } = await client.auth.getUser(token)
  if (error || !data?.user?.id) return null
  return data.user
}

// La fiche recette lit content / author_name, le composant Comments lit text / user_name
const withAliases = (comment) => ({ ...comment, content: comment.text, author_name: comment.user_name })

export default async function handler(req, res) {
  const startTime = Date.now()
  const requestId = `comment-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`
  
  // En-têtes CORS
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')

  if (req.method === 'OPTIONS') {
    return res.status(204).end()
  }

  try {
    logInfo(`Comments API - ${req.method} request`, {
      requestId,
      method: req.method,
      query: req.query,
      hasBody: !!req.body,
      userAgent: req.headers['user-agent']?.substring(0, 100)
    })

    // Écritures : connexion obligatoire, identité issue du jeton uniquement.
    // Avant, user_id venait de la requête alors que l'API écrit avec la clé
    // admin : n'importe qui pouvait commenter ou supprimer au nom d'un autre.
    let authUser = null
    if (['POST', 'PUT', 'DELETE'].includes(req.method)) {
      authUser = await authenticateRequest(req)
      if (!authUser) {
        return res.status(401).json({
          error: 'Connexion requise',
          message: 'Connectez-vous pour commenter.',
          requestId
        })
      }
      const claimed = req.method === 'DELETE' ? req.query?.user_id : req.body?.user_id
      if (claimed && claimed !== authUser.id) {
        return res.status(403).json({
          error: 'Action non autorisée',
          message: 'Vous ne pouvez agir que sur vos propres commentaires.',
          requestId
        })
      }
    }

    // Create admin client for database operations
    const supabaseAdmin = createSupabaseClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      // Clé secret (nouveau format sb_secret_…) ; repli sur l'ancienne service_role
      process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false
        }
      }
    )

    // GET - Récupérer les commentaires d'une recette
    if (req.method === 'GET') {
      const { recipe_id, limit = 20, offset = 0 } = req.query

      if (!recipe_id) {
        return res.status(400).json({
          error: 'Paramètre manquant',
          message: 'recipe_id est requis'
        })
      }

      try {
        // First, get the comments - CORRECTION: Ne pas utiliser count avec select
        const { data: comments, error: commentsError } = await supabaseAdmin
          .from('recipe_comments')
          .select('id, text, created_at, updated_at, user_id, recipe_id, likes_count')
          .eq('recipe_id', recipe_id)
          .order('created_at', { ascending: false })
          .range(parseInt(offset), parseInt(offset) + parseInt(limit) - 1)

        if (commentsError) {
          logError('Error fetching comments', commentsError, { requestId, recipe_id })
          throw commentsError
        }

        // Obtenir le count total séparément si nécessaire
        let totalCount = 0
        try {
          const { data: countData } = await supabaseAdmin
            .from('recipe_comments')
            .select('id')
            .eq('recipe_id', recipe_id)
          
          totalCount = countData?.length || 0
        } catch (countError) {
          // Ignorer l'erreur de count, utiliser la longueur des données
          totalCount = comments?.length || 0
        }

        // Then get user info for each comment separately
        const formattedComments = []
        
        for (const comment of comments || []) {
          try {
            // Get user info from auth.users
            const { data: userData, error: userError } = await supabaseAdmin.auth.admin.getUserById(comment.user_id)
            
            let userName = 'Utilisateur'
            let userAvatar = null
            
            if (!userError && userData?.user) {
              userName = userData.user.user_metadata?.display_name || 
                        userData.user.email?.split('@')[0] || 
                        'Utilisateur'
              userAvatar = userData.user.user_metadata?.avatar_url || null
            }

            formattedComments.push(withAliases({
              id: comment.id,
              text: comment.text,
              created_at: comment.created_at,
              updated_at: comment.updated_at,
              user_id: comment.user_id,
              user_name: userName,
              user_avatar: userAvatar,
              likes_count: comment.likes_count || 0,
              userHasLiked: false,
              replies: []
            }))
          } catch (userError) {
            logError('Error fetching user data for comment', userError, { 
              requestId, 
              commentId: comment.id,
              userId: comment.user_id 
            })
            
            // Add comment with fallback user info
            formattedComments.push(withAliases({
              id: comment.id,
              text: comment.text,
              created_at: comment.created_at,
              updated_at: comment.updated_at,
              user_id: comment.user_id,
              user_name: 'Utilisateur',
              user_avatar: null,
              likes_count: comment.likes_count || 0,
              userHasLiked: false,
              replies: []
            }))
          }
        }

        logInfo('Comments retrieved successfully', {
          requestId,
          recipe_id,
          commentsCount: formattedComments.length,
          totalCount
        })

        return res.status(200).json({
          success: true,
          comments: formattedComments,
          pagination: {
            total: totalCount,
            limit: parseInt(limit),
            offset: parseInt(offset),
            hasMore: (parseInt(offset) + parseInt(limit)) < totalCount
          },
          requestId
        })

      } catch (error) {
        logError('Error getting comments', error, { requestId, recipe_id })
        return res.status(500).json({
          error: 'Erreur lors de la récupération des commentaires',
          message: error.message,
          requestId
        })
      }
    }

    // POST - Ajouter un nouveau commentaire
    if (req.method === 'POST') {
      const { recipe_id } = req.body || {}
      // La fiche recette envoyait "content", le composant Comments "text"
      const text = (req.body?.text ?? req.body?.content ?? '').toString()
      const user_id = authUser.id
      const user_name =
        authUser.user_metadata?.display_name ||
        req.body?.user_name ||
        authUser.email?.split('@')[0] ||
        'Utilisateur'

      // Validation des paramètres
      if (!recipe_id || !user_id || !text) {
        logError('Missing required parameters for comment creation', { recipe_id, user_id, text: !!text }, { requestId })
        return res.status(400).json({
          error: 'Paramètres manquants',
          message: 'recipe_id, user_id et text sont requis',
          requestId
        })
      }

      // Validation de la longueur du texte
      if (text.length > 500) {
        return res.status(400).json({
          error: 'Texte trop long',
          message: 'Le commentaire ne peut pas dépasser 500 caractères',
          requestId
        })
      }

      // Validation du format UUID
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      if (!uuidRegex.test(recipe_id) || !uuidRegex.test(user_id)) {
        return res.status(400).json({
          error: 'Format invalide',
          message: 'recipe_id et user_id doivent être des UUID valides',
          requestId
        })
      }

      try {
        // Vérifier que la recette existe
        const { data: recipe, error: recipeError } = await supabaseAdmin
          .from('recipes')
          .select('id, title, user_id')
          .eq('id', recipe_id)
          .single()

        if (recipeError) {
          logError('Error checking recipe existence', recipeError, { requestId, recipe_id })
          if (recipeError.code === 'PGRST116') {
            return res.status(404).json({
              error: 'Recette non trouvée',
              message: 'La recette spécifiée n\'existe pas',
              requestId
            })
          }
          throw recipeError
        }

        // Créer le commentaire
        const { data: newComment, error: insertError } = await supabaseAdmin
          .from('recipe_comments')
          .insert([{
            recipe_id,
            user_id,
            text: text.trim(),
            likes_count: 0
          }])
          .select('id, text, created_at, user_id, recipe_id, likes_count')
          .single()

        if (insertError) {
          logError('Error inserting comment', insertError, { requestId })
          throw insertError
        }

        // Formater la réponse
        const formattedComment = withAliases({
          id: newComment.id,
          text: newComment.text,
          created_at: newComment.created_at,
          user_id: newComment.user_id,
          user_name: user_name || 'Utilisateur',
          user_avatar: null,
          likes_count: 0,
          userHasLiked: false,
          replies: []
        })

        logInfo('Comment created successfully', {
          requestId,
          commentId: newComment.id,
          recipe_id,
          userId: user_id.substring(0, 8) + '...',
          textLength: text.length
        })

        return res.status(201).json({
          // champs du commentaire à la racine : la fiche recette lit la réponse directement
          ...formattedComment,
          success: true,
          comment: formattedComment,
          recipe: {
            id: recipe.id,
            title: recipe.title,
            user_id: recipe.user_id
          },
          requestId
        })

      } catch (error) {
        logError('Error creating comment', error, {
          requestId,
          recipe_id,
          userId: user_id?.substring(0, 8) + '...',
          textLength: text?.length
        })

        return res.status(500).json({
          error: 'Erreur lors de la création du commentaire',
          message: error.message,
          code: error.code,
          requestId
        })
      }
    }

    // PUT - Modifier son commentaire
    if (req.method === 'PUT') {
      const comment_id = req.body?.comment_id || req.body?.id
      const text = (req.body?.text ?? req.body?.content ?? '').toString().trim()

      if (!comment_id || !text) {
        return res.status(400).json({ error: 'Paramètres manquants', message: 'id et texte sont requis', requestId })
      }
      if (text.length > 500) {
        return res.status(400).json({ error: 'Texte trop long', message: 'Le commentaire ne peut pas dépasser 500 caractères', requestId })
      }

      try {
        const { data: updated, error: updateError } = await supabaseAdmin
          .from('recipe_comments')
          .update({ text, updated_at: new Date().toISOString() })
          .eq('id', comment_id)
          .eq('user_id', authUser.id)
          .select('id, text, created_at, updated_at, user_id, recipe_id, likes_count')

        if (updateError) throw updateError
        if (!updated || updated.length === 0) {
          return res.status(404).json({
            error: 'Commentaire non trouvé',
            message: "Commentaire non trouvé ou vous n'êtes pas autorisé à le modifier",
            requestId
          })
        }

        const c = updated[0]
        const formatted = withAliases({
          id: c.id,
          text: c.text,
          created_at: c.created_at,
          updated_at: c.updated_at,
          user_id: c.user_id,
          user_name: authUser.user_metadata?.display_name || authUser.email?.split('@')[0] || 'Utilisateur',
          user_avatar: null,
          likes_count: c.likes_count || 0,
          userHasLiked: false,
          replies: []
        })
        return res.status(200).json({ ...formatted, success: true, comment: formatted, requestId })
      } catch (error) {
        logError('Error updating comment', error, { requestId, comment_id })
        return res.status(500).json({ error: 'Erreur lors de la modification du commentaire', message: error.message, requestId })
      }
    }

    // DELETE - Supprimer un commentaire
    if (req.method === 'DELETE') {
      // La fiche recette envoie ?id=, les utilitaires ?comment_id=
      const comment_id = req.query.comment_id || req.query.id
      const user_id = authUser.id

      if (!comment_id) {
        return res.status(400).json({
          error: 'Paramètres manquants',
          message: 'comment_id est requis'
        })
      }

      try {
        // Supprimer le commentaire (seulement si l'utilisateur en est le propriétaire)
        const { data: deletedComment, error: deleteError } = await supabaseAdmin
          .from('recipe_comments')
          .delete()
          .eq('id', comment_id)
          .eq('user_id', user_id)
          .select('recipe_id')

        if (deleteError) {
          throw deleteError
        }

        if (!deletedComment || deletedComment.length === 0) {
          return res.status(404).json({
            error: 'Commentaire non trouvé',
            message: 'Commentaire non trouvé ou vous n\'êtes pas autorisé à le supprimer'
          })
        }

        logInfo('Comment deleted successfully', {
          requestId,
          commentId: comment_id,
          userId: user_id.substring(0, 8) + '...'
        })

        return res.status(200).json({
          success: true,
          message: 'Commentaire supprimé avec succès',
          requestId
        })

      } catch (error) {
        logError('Error deleting comment', error, { requestId, comment_id })
        return res.status(500).json({
          error: 'Erreur lors de la suppression du commentaire',
          message: error.message,
          requestId
        })
      }
    }

    // Méthode non supportée
    return res.status(405).json({
      error: 'Méthode non autorisée',
      message: `La méthode ${req.method} n'est pas supportée`
    })

  } catch (globalError) {
    const duration = Date.now() - startTime
    logError('Global error in comments API', globalError, {
      requestId,
      method: req.method,
      duration: `${duration}ms`,
      url: req.url
    })

    return res.status(500).json({
      error: 'Erreur serveur interne',
      message: globalError.message || 'Une erreur inattendue s\'est produite',
      requestId,
      timestamp: new Date().toISOString()
    })
  }
}