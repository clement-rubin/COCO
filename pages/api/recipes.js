import { supabase } from '../../lib/supabase'
import { createClient } from '@supabase/supabase-js'
import { 
  logInfo, 
  logError, 
  logWarning, 
  logDebug, 
  logApiCall 
} from '../../utils/logger'

// Helper function to safely log error details
function logApiError(operation, error, context = {}) {
  const errorDetails = {
    operation,
    context,
    error: {
      message: error?.message,
      code: error?.code,
      details: error?.details,
      hint: error?.hint,
      name: error?.name,
      stack: error?.stack?.substring(0, 500) // Limit stack trace length
    },
    timestamp: new Date().toISOString(),
    supabaseError: error?.code ? {
      code: error.code,
      details: error.details,
      hint: error.hint,
      message: error.message
    } : null
  }

  logError(`API Error in ${operation}`, error, errorDetails)
  return errorDetails
}

// Helper function to validate and sanitize query parameters
function validateQueryParams(query) {
  const { author, user_id, category, limit = '50', logs, logsLimit = '20', friends_only, offset = '0' } = query || {}
  
  return {
    author: author && typeof author === 'string' && author.trim() ? author.trim() : null,
    user_id: user_id && typeof user_id === 'string' && user_id.trim() ? user_id.trim() : null,
    category: category && typeof category === 'string' && category.trim() ? category.trim() : null,
    limit: Math.min(Math.max(parseInt(limit) || 50, 1), 100), // Between 1 and 100
    offset: Math.max(parseInt(offset) || 0, 0), // Non-negative
    fetchLogs: logs === 'true' || logs === '1',
    logsLimit: Math.min(Math.max(parseInt(logsLimit) || 20, 1), 100), // Between 1 and 100
    friendsOnly: friends_only === 'true' || friends_only === '1'
  }
}

// Fetch logs related to recipes
async function fetchRecipeLogs(limit) {
  try {
    const { data, error } = await supabase
      .from('logs')
      .select('*')
      .eq('type', 'recipe')
      .order('timestamp', { ascending: false })
      .limit(limit)
    
    if (error) {
      throw error
    }
    
    return { logs: data || [], error: null }
  } catch (error) {
    return { logs: [], error }
  }
}

// Safe response helper to prevent "headers already sent" errors
function safeResponse(res, statusCode, data) {
  try {
    // Check if response is already sent
    if (res.writableEnded) {
      logWarning('Attempted to send response after headers sent', {
        statusCode,
        dataType: typeof data
      })
      return false
    }
    
    // Send the response
    res.status(statusCode).json(data)
    return true
  } catch (error) {
    logError('Error sending response', error, {
      statusCode,
      dataType: typeof data
    })
    
    // Last attempt to send an error if headers not sent
    try {
      if (!res.writableEnded) {
        res.status(500).json({ 
          error: 'Error sending response', 
          message: 'Server encountered an error while sending response'
        })
      }
    } catch {
      // Cannot do anything more
    }
    
    return false
  }
}

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL
const SUPABASE_PUBLIC_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

/**
 * Identifie l'appelant à partir du jeton de session (Authorization: Bearer …).
 * Renvoie l'utilisateur vérifié par Supabase Auth et un client Supabase propre
 * à CETTE requête, qui agit en son nom : les règles RLS s'appliquent à lui.
 * (Ne jamais poser de session sur le client partagé lib/supabase : elle fuirait
 * d'une requête à l'autre.)
 */
async function authenticateRequest(req) {
  const header = req.headers.authorization || req.headers.Authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null
  if (!token || !SUPABASE_URL || !SUPABASE_PUBLIC_KEY) return null

  const client = createClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } }
  })
  const { data, error } = await client.auth.getUser(token)
  if (error || !data?.user?.id) return null
  return { user: data.user, client }
}

export default async function handler(req, res) {
  // En-têtes CORS
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')

  if (req.method === 'OPTIONS') {
    return safeResponse(res, 204, null)
  }

  // Écritures (POST / PUT / DELETE) : l'identité vient UNIQUEMENT du jeton de
  // session vérifié. Avant, user_id était lu dans le corps ou l'URL, donc
  // n'importe qui pouvait publier, modifier ou supprimer au nom de n'importe qui.
  let db = supabase
  if (['POST', 'PUT', 'DELETE'].includes(req.method)) {
    const auth = await authenticateRequest(req)
    if (!auth) {
      return safeResponse(res, 401, {
        error: 'Connexion requise',
        message: 'Connectez-vous pour publier, modifier ou supprimer une recette.'
      })
    }
    const claimed = req.method === 'DELETE' ? req.query?.user_id : req.body?.user_id
    if (claimed && claimed !== auth.user.id) {
      return safeResponse(res, 403, {
        error: 'Action non autorisée',
        message: 'Vous ne pouvez agir que sur vos propres recettes.'
      })
    }
    if (req.method === 'DELETE') {
      req.query = { ...req.query, user_id: auth.user.id }
    } else if (req.body && typeof req.body === 'object') {
      req.body.user_id = auth.user.id
    }
    db = auth.client
  }

  // Log API request start
  const startTime = Date.now()
  const requestReference = `req-${Date.now()}-${Math.random().toString(36).substring(2, 10)}`
  
  try {
    logInfo(`API recipes - ${req.method} request`, {
      reference: requestReference,
      method: req.method,
      query: req.query,
      hasBody: !!req.body,
      contentType: req.headers['content-type'],
      userAgent: req.headers['user-agent']?.substring(0, 100)
    })

    if (req.method === 'GET') {
      try {
        // Validate and sanitize query parameters
        const params = validateQueryParams(req.query)
        const { author, user_id, category, limit, offset, fetchLogs, logsLimit, friendsOnly } = params
        
        logInfo('GET recipes - Request details', {
          reference: requestReference,
          originalQuery: req.query,
          sanitizedParams: params,
          hasUserId: !!user_id,
          hasAuthor: !!author,
          fetchLogs: fetchLogs,
          logsLimit: logsLimit,
          friendsOnly: friendsOnly,
          userId: user_id,
          timestamp: new Date().toISOString()
        })
        
        // If logs are requested, fetch them
        if (fetchLogs) {
          logInfo('Fetching recipe logs', {
            reference: requestReference,
            logsLimit
          })
          
          const { logs, error: logsError } = await fetchRecipeLogs(logsLimit)
          
          if (logsError) {
            logWarning('Error fetching logs', {
              reference: requestReference,
              error: logsError.message
            })
          }
          
          // If only logs were requested (no other filters), return them directly
          if (!user_id && !author && !category && !friendsOnly) {
            logInfo('Returning only logs', {
              reference: requestReference,
              logsCount: logs.length
            })
            
            return safeResponse(res, 200, { logs })
          }
        }

        // Handle friends-only recipes
        if (friendsOnly && user_id) {
          logInfo('Fetching all friends recipes (no mutual restriction)', {
            reference: requestReference,
            userId: user_id,
            limit,
            offset
          })

          try {
            // Récupérer toutes les amitiés acceptées (unidirectionnelles ou bidirectionnelles)
            const { data: allFriendships, error: friendsError } = await supabase
              .from('friendships')
              .select('user_id, friend_id, status')
              .or(`user_id.eq.${user_id},friend_id.eq.${user_id}`)
              .eq('status', 'accepted')

            if (friendsError) {
              logError('Error fetching friendships for all friends', friendsError, {
                reference: requestReference,
                userId: user_id,
                errorCode: friendsError.code
              })
              return safeResponse(res, 200, [])
            }

            if (!allFriendships || allFriendships.length === 0) {
              logInfo('No friendships found - returning empty array', {
                reference: requestReference,
                userId: user_id
              })
              return safeResponse(res, 200, [])
            }

            // Extraire tous les amis (unidirectionnels)
            const friendIds = new Set()
            allFriendships.forEach(friendship => {
              if (friendship.user_id === user_id) {
                friendIds.add(friendship.friend_id)
              } else {
                friendIds.add(friendship.user_id)
              }
            })

            // Optionnel : inclure les recettes de l'utilisateur lui-même
            // friendIds.add(user_id)

            const friendIdsArray = Array.from(friendIds)

            logInfo('All friends IDs for recipes', {
              reference: requestReference,
              totalFriendships: allFriendships.length,
              friendsCount: friendIdsArray.length,
              userId: user_id,
              friendIds: friendIdsArray.slice(0, 3)
            })

            if (friendIdsArray.length === 0) {
              logInfo('No friends found, returning empty array', {
                reference: requestReference,
                userId: user_id
              })
              return safeResponse(res, 200, [])
            }

            // Récupérer les recettes de tous les amis (unidirectionnels)
            let query = supabase
              .from('recipes')
              .select('*')
              .in('user_id', friendIdsArray)
              .order('created_at', { ascending: false })

            if (offset > 0) {
              query = query.range(offset, offset + limit - 1)
            } else {
              query = query.limit(limit)
            }

            const { data: friendsRecipes, error: recipesError } = await query

            if (recipesError) {
              logError('Error fetching all friends recipes', recipesError, {
                reference: requestReference,
                userId: user_id,
                friendsCount: friendIdsArray.length
              })
              return safeResponse(res, 200, [])
            }

            const recipes = friendsRecipes || []

            logInfo('All friends recipes fetched', {
              reference: requestReference,
              recipesCount: recipes.length,
              friendsCount: friendIdsArray.length,
              userId: user_id,
              hasResults: recipes.length > 0,
              uniqueAuthors: [...new Set(recipes.map(r => r.user_id))].length,
              sampleAuthors: [...new Set(recipes.map(r => r.user_id))].slice(0, 3)
            })

            return safeResponse(res, 200, recipes)

          } catch (allFriendsError) {
            logError('Error in all friends recipes flow', allFriendsError, {
              reference: requestReference,
              userId: user_id,
              errorMessage: allFriendsError.message
            })
            return safeResponse(res, 200, [])
          }
        }
        
        // Build the base query
        let query = supabase
          .from('recipes')
          .select('*')
        
        logDebug('Base query created', {
          reference: requestReference,
          tableName: 'recipes',
          selectFields: '*'
        })
        
        // Apply filters only if they have valid values
        if (user_id && !friendsOnly) {
          try {
            logInfo('Fetching recipes for specific user via API', {
              reference: requestReference,
              userId: user_id?.substring(0, 8) + '...',
              userIdType: typeof user_id,
              userIdLength: user_id.length
            })
            
            // Requête simplifiée et directe comme dans test-recipes
            const { data: userRecipes, error: userError } = await supabase
              .from('recipes')
              .select(`
                id,
                title,
                description,
                image,
                category,
                author,
                user_id,
                created_at,
                updated_at,
                prepTime,
                cookTime,
                difficulty,
                servings,
                ingredients,
                instructions,
                form_mode
              `)
              .eq('user_id', user_id)
              .order('created_at', { ascending: false })
            
            if (userError) {
              logError('Error fetching user recipes from database', userError, {
                reference: requestReference,
                userId: user_id?.substring(0, 8) + '...',
                errorCode: userError.code,
                errorMessage: userError.message,
                errorDetails: userError.details,
                errorHint: userError.hint,
                table: 'recipes',
                operation: 'SELECT'
              })
              
              return safeResponse(res, 500, {
                error: 'Erreur lors de la récupération des recettes utilisateur',
                message: userError.message,
                reference: requestReference,
                table: 'recipes',
                operation: 'user_recipes_query'
              })
            }
            
            // Validation et nettoyage des données comme dans test-recipes
            const safeUserRecipes = (userRecipes || []).map(recipe => {
              try {
                return {
                  id: recipe.id,
                  title: recipe.title || 'Sans titre',
                  description: recipe.description || '',
                  image: recipe.image || null,
                  category: recipe.category || 'Autre',
                  author: recipe.author || 'Chef Anonyme',
                  user_id: recipe.user_id,
                  created_at: recipe.created_at,
                  updated_at: recipe.updated_at,
                  prepTime: recipe.prepTime || null,
                  cookTime: recipe.cookTime || null,
                  difficulty: recipe.difficulty || 'Facile',
                  servings: recipe.servings || null,
                  ingredients: Array.isArray(recipe.ingredients) ? recipe.ingredients :
                              typeof recipe.ingredients === 'string' ? JSON.parse(recipe.ingredients || '[]') :
                              [],
                  instructions: Array.isArray(recipe.instructions) ? recipe.instructions :
                               typeof recipe.instructions === 'string' ? JSON.parse(recipe.instructions || '[]') :
                               [],
                  form_mode: recipe.form_mode || 'complete'
                }
              } catch (parseError) {
                logWarning('Error parsing recipe data, using fallback', {
                  recipeId: recipe?.id,
                  parseError: parseError.message,
                  originalIngredients: typeof recipe?.ingredients,
                  originalInstructions: typeof recipe?.instructions
                })
                
                return {
                  ...recipe,
                  ingredients: [],
                  instructions: [],
                  form_mode: recipe.form_mode || 'complete'
                }
              }
            })
            
            // Filtrage final de sécurité
            const validRecipes = safeUserRecipes.filter(recipe => 
              recipe && recipe.id && recipe.title && recipe.user_id === user_id
            )
            
            logInfo('User recipes processed successfully via API', {
              reference: requestReference,
              userId: user_id?.substring(0, 8) + '...',
              totalFromDB: userRecipes?.length || 0,
              afterProcessing: safeUserRecipes.length,
              afterValidation: validRecipes.length,
              recipesPreview: validRecipes.slice(0, 3).map(r => ({
                id: r.id,
                title: r.title?.substring(0, 20) + '...',
                category: r.category,
                form_mode: r.form_mode,
                created_at: r.created_at
              })),
              formModeBreakdown: {
                quick: validRecipes.filter(r => r.form_mode === 'quick').length,
                complete: validRecipes.filter(r => r.form_mode === 'complete').length,
                unknown: validRecipes.filter(r => !r.form_mode || r.form_mode === '').length
              },
              categoriesFound: [...new Set(validRecipes.map(r => r.category))],
              hasImages: validRecipes.filter(r => r.image).length,
              totalLikes: validRecipes.reduce((sum, r) => sum + (r.likes_count || 0), 0) // Ajouter le total des likes réels
            })
            
            return safeResponse(res, 200, validRecipes)
            
          } catch (userFetchError) {
            logError('Exception in user recipes fetch via API', userFetchError, {
              reference: requestReference,
              userId: user_id?.substring(0, 8) + '...',
              errorMessage: userFetchError.message,
              errorStack: userFetchError.stack?.substring(0, 500)
            })
            
            return safeResponse(res, 500, {
              error: 'Erreur lors de la récupération des recettes',
              message: userFetchError.message,
              reference: requestReference,
              method: 'api_direct_query'
            })
          }
        }
        
        // Filter by author if specified (fallback) and no user_id
        if (author && !user_id && !friendsOnly) {
          logInfo('Applying author filter (fallback)', { 
            reference: requestReference,
            author,
            authorType: typeof author,
            filterType: 'author'
          })
          query = query.eq('author', author)
        }
        
        // Filter by category if specified
        if (category) {
          logInfo('Applying category filter', { 
            reference: requestReference,
            category,
            filterType: 'category'
          })
          query = query.eq('category', category)
        }
        
        // Apply ordering, offset and limit
        query = query
          .order('created_at', { ascending: false })

        if (offset > 0) {
          query = query.range(offset, offset + limit - 1)
        } else {
          query = query.limit(limit)
        }
        
        logDebug('Executing Supabase query', {
          reference: requestReference,
          hasUserIdFilter: !!user_id,
          hasAuthorFilter: !!author && !user_id,
          hasCategoryFilter: !!category,
          limit: limit,
          timestamp: new Date().toISOString()
        })
        
        // Execute the query with timeout protection
        const queryPromise = query
        const timeoutPromise = new Promise((_, reject) => 
          setTimeout(() => reject(new Error('Query timeout after 30 seconds')), 30000)
        )
        
        const { data: recipes, error } = await Promise.race([queryPromise, timeoutPromise])
        
        logInfo('Supabase query executed', {
          reference: requestReference,
          success: !error,
          error: error?.message,
          resultCount: recipes?.length || 0,
          hasData: !!recipes,
          isArray: Array.isArray(recipes),
          timestamp: new Date().toISOString()
        })
        
        if (error) {
          logError('Supabase query error', error, {
            reference: requestReference,
            errorCode: error.code,
            errorDetails: error.details,
            errorHint: error.hint,
            query: params
          })
          throw error
        }
        
        // Ensure we have a valid array
        const safeRecipes = Array.isArray(recipes) ? recipes : []
        
        // Log detailed results for debugging
        if (safeRecipes.length > 0) {
          logInfo('Recipes found - Analysis', {
            reference: requestReference,
            totalCount: safeRecipes.length,
            recipesWithUserId: safeRecipes.filter(r => r && r.user_id).length,
            recipesWithoutUserId: safeRecipes.filter(r => r && !r.user_id).length,
            uniqueUserIds: [...new Set(safeRecipes.map(r => r?.user_id).filter(Boolean))],
            requestedUserId: user_id,
            matchingRecipes: safeRecipes.filter(r => r && r.user_id === user_id).length,
            sampleRecipes: safeRecipes.slice(0, 3).map(r => r ? {
              id: r.id,
              title: r.title,
              author: r.author,
              user_id: r.user_id,
              category: r.category,
              created_at: r.created_at,
              userIdMatch: r.user_id === user_id
            } : null).filter(Boolean),
            categories: safeRecipes.reduce((acc, r) => {
              if (r && r.category) {
                acc[r.category] = (acc[r.category] || 0) + 1
              }
              return acc
            }, {})
          })
        } else {
          logWarning('No recipes found', {
            reference: requestReference,
            query: params,
            resultType: typeof recipes,
            isNull: recipes === null,
            isEmptyArray: Array.isArray(recipes) && recipes.length === 0
          })
        }
        
        if (fetchLogs) {
          const { logs, error: logsError } = await fetchRecipeLogs(logsLimit)
          
          logInfo('Returning recipes with logs', {
            reference: requestReference,
            recipesCount: safeRecipes.length,
            logsCount: logs.length,
            hasLogsError: !!logsError
          })
          
          return safeResponse(res, 200, { 
            recipes: safeRecipes,
            logs: logsError ? [] : logs
          })
        } else {
          logInfo('Recipes retrieved successfully', {
            reference: requestReference,
            count: safeRecipes.length,
            filters: params,
            hasResults: safeRecipes.length > 0,
            timestamp: new Date().toISOString()
          })
          
          return safeResponse(res, 200, safeRecipes)
        }
      } catch (error) {
        const errorDetails = logApiError('GET_RECIPES', error, {
          reference: requestReference,
          filters: validateQueryParams(req.query),
          queryStep: 'supabase_execution',
          originalQuery: req.query
        })
        
        return safeResponse(res, 500, {
          error: 'Erreur lors de la récupération des recettes',
          message: error.message || 'Erreur inconnue',
          reference: requestReference,
          details: process.env.NODE_ENV === 'development' ? errorDetails : undefined,
          timestamp: new Date().toISOString()
        })
      }
    }
    
    if (req.method === 'POST') {
      try {
        const data = req.body
        
        if (!data || typeof data !== 'object') {
          return safeResponse(res, 400, { 
            error: 'Corps de requête invalide',
            message: 'Le corps de la requête doit être un objet JSON valide',
            reference: requestReference
          })
        }
        
        logInfo('Creating new recipe', {
          reference: requestReference,
          hasTitle: !!data.title,
          formMode: data.formMode,
          isQuickMode: data.formMode === 'quick'
        })
        
        // VALIDATION ULTRA-SIMPLIFIÉE pour mode rapide
        if (!data.title || typeof data.title !== 'string' || !data.title.trim()) {
          return safeResponse(res, 400, { 
            error: 'Le titre est obligatoire',
            required: ['title'],
            reference: requestReference
          })
        }

        // Mode rapide - traitement express
        if (data.formMode === 'quick') {
          // Pas de récupération de profil pour gagner du temps
          const authorName = data.author || 'Chef Express'
          
          const quickRecipe = {
            title: data.title.trim(),
            description: '',
            image: data.image || null,
            author: authorName,
            user_id: data.user_id?.trim() || null,
            // Mode express : seuls les produits du moment cochés sont enregistrés
            ingredients: Array.isArray(data.ingredients)
              ? data.ingredients.filter(item => typeof item === 'string' && item.trim()).slice(0, 12)
              : [],
            instructions: [],
            category: 'Photo partagée',
            difficulty: 'Facile',
            form_mode: 'quick',
            created_at: new Date().toISOString()
          }

          // Insertion directe sans validation supplémentaire
          const { data: insertedData, error } = await db
            .from('recipes')
            .insert([quickRecipe])
            .select()
          
          if (error) {
            logError('Quick recipe insertion error', error, { reference: requestReference })
            throw error
          }
          
          logInfo('Quick recipe created successfully', {
            reference: requestReference,
            recipeId: insertedData[0]?.id,
            title: insertedData[0]?.title,
            processingTime: Date.now() - startTime
          })
          
          return safeResponse(res, 201, {
            ...insertedData[0],
            message: 'Recette partagée en mode express !'
          })
        }
        
        // Mode complet - traitement existant...
        // Récupérer le nom d'utilisateur depuis le profil si user_id est fourni
        let authorName = data.author && typeof data.author === 'string' ? data.author.trim() : null
        
        if (data.user_id && typeof data.user_id === 'string' && data.user_id.trim()) {
          try {
            const { data: profile, error: profileError } = await db
              .from('profiles')
              .select('display_name')
              .eq('user_id', data.user_id.trim())
              .single()
            
            if (!profileError && profile?.display_name) {
              authorName = profile.display_name
              logInfo('Author name retrieved from profile', {
                reference: requestReference,
                userId: data.user_id.substring(0, 8) + '...',
                authorName: authorName
              })
            } else {
              logWarning('Could not retrieve author name from profile', {
                reference: requestReference,
                userId: data.user_id.substring(0, 8) + '...',
                profileError: profileError?.message,
                willCreateProfile: true
              })
              
              // Si le profil n'existe pas, essayer de le créer
              if (profileError?.code === 'PGRST116') { // No rows returned
                try {
                  const defaultProfile = {
                    user_id: data.user_id.trim(),
                    display_name: authorName || 'Utilisateur',
                    bio: null
                  }
                  
                  const { data: newProfile, error: createError } = await db
                    .from('profiles')
                    .insert([defaultProfile])
                    .select()
                    .single()
                  
                  if (!createError && newProfile) {
                    authorName = newProfile.display_name
                    logInfo('Profile created and author name set', {
                      reference: requestReference,
                      userId: data.user_id.substring(0, 8) + '...',
                      authorName: authorName
                    })
                  }
                } catch (createErr) {
                  logError('Error creating profile', createErr, {
                    reference: requestReference,
                    userId: data.user_id.substring(0, 8) + '...'
                  })
                }
              }
            }
          } catch (profileErr) {
            logError('Error retrieving profile for author name', profileErr, {
              reference: requestReference,
              userId: data.user_id.substring(0, 8) + '...'
            })
          }
        } else {
          // Si pas de user_id, utiliser le nom fourni ou un nom par défaut
          authorName = authorName || 'Chef Communauté'
        }
        
        // Ensure ingredients and instructions are properly formatted
        const ingredients = Array.isArray(data.ingredients) ? data.ingredients : 
                           typeof data.ingredients === 'string' ? data.ingredients.split('\n').filter(i => i.trim()) :
                           []
        
        const instructions = Array.isArray(data.instructions) ? data.instructions :
                            typeof data.instructions === 'string' ? 
                              data.instructions.split('\n').filter(i => i.trim()).map((inst, index) => ({
                                step: index + 1,
                                instruction: inst.trim()
                              })) :
                            []
        
        // --- AJOUT : Gestion de l'upload d'image si besoin ---
        let imageUrl = null;
        if (data.image && typeof data.image === 'string') {
          const val = data.image.trim();
          if (val.startsWith('data:image/')) {
            // Data URL: upload to Supabase Storage
            try {
              // Import dynamique pour éviter les problèmes de dépendances circulaires
              const { uploadImageToSupabase } = require('../../utils/imageUtils');
              imageUrl = await uploadImageToSupabase(val);
            } catch (uploadErr) {
              logWarning('Erreur lors de l\'upload de l\'image base64, fallback sur la data URL', uploadErr);
              imageUrl = val; // fallback: store the data URL if upload fails
            }
          } else if (val.startsWith('http://') || val.startsWith('https://')) {
            imageUrl = val;
          } else {
            // Peut-être un nom de fichier ou autre format, fallback
            imageUrl = val;
          }
        }
        // Si pas d'image, imageUrl reste null

        // Valider et nettoyer le form_mode
        const validFormModes = ['quick', 'complete']
        const formMode = data.formMode && typeof data.formMode === 'string' && 
                        validFormModes.includes(data.formMode.toLowerCase()) 
                        ? data.formMode.toLowerCase() 
                        : 'complete'

        const newRecipe = {
          title: data.title.trim(),
          description: data.description && typeof data.description === 'string' && data.description.trim() 
            ? data.description.trim() 
            : '', // Pas de texte générique enregistré en base
          image: imageUrl,
          prepTime: data.prepTime && typeof data.prepTime === 'string' ? data.prepTime.trim() : null,
          cookTime: data.cookTime && typeof data.cookTime === 'string' ? data.cookTime.trim() : null,
          category: data.category && typeof data.category === 'string' ? data.category.trim() : 'Autre',
          author: authorName,
          user_id: data.user_id && typeof data.user_id === 'string' && data.user_id.trim() ? data.user_id.trim() : null,
          ingredients: ingredients,
          instructions: instructions,
          difficulty: data.difficulty && typeof data.difficulty === 'string' ? data.difficulty.trim() : 'Facile',
          servings: data.servings ? String(data.servings) : null,
          created_at: new Date().toISOString(),
          form_mode: formMode
        }

        // IMPORTANT: Vérifier que user_id n'est pas null pour éviter les problèmes de contraintes
        if (!newRecipe.user_id) {
          logWarning('Attempting to create recipe without valid user_id', {
            reference: requestReference,
            providedUserId: data.user_id,
            authorName: authorName
          })
          
          return safeResponse(res, 400, {
            error: 'ID utilisateur requis',
            message: 'Un utilisateur valide est requis pour créer une recette',
            reference: requestReference
          })
        }

        // Valeurs par défaut intelligentes pour les partages rapides
        if (formMode === 'quick') {
          // Si c'est un partage rapide, ajuster les valeurs par défaut
          if (!newRecipe.description) {
            newRecipe.description = ''
          }
          if (!newRecipe.category || newRecipe.category === 'Autre') {
            newRecipe.category = 'Photo partagée'
          }
          // S'assurer que les tableaux sont vides mais valides
          newRecipe.ingredients = Array.isArray(newRecipe.ingredients) ? newRecipe.ingredients : []
          newRecipe.instructions = Array.isArray(newRecipe.instructions) ? newRecipe.instructions : []
        }

        logDebug('Recipe data prepared for insertion', {
          reference: requestReference,
          title: newRecipe.title,
          hasUserId: !!newRecipe.user_id,
          hasAuthor: !!newRecipe.author,
          hasImage: !!newRecipe.image,
          imageType: typeof newRecipe.image,
          imageLength: newRecipe.image?.length,
          authorSource: authorName ? (authorName === data.author ? 'provided' : 'profile') : 'default',
          category: newRecipe.category,
          ingredientsCount: newRecipe.ingredients.length,
          instructionsCount: newRecipe.instructions.length,
          formMode: newRecipe.form_mode,
          hasServings: !!newRecipe.servings
        })
        
        // Vérifier que seuls les champs vraiment obligatoires sont présents
        const requiredFields = ['title', 'author']
        const missingFields = requiredFields.filter(field => !newRecipe[field])
        
        if (missingFields.length > 0) {
          throw new Error(`Champs obligatoires manquants: ${missingFields.join(', ')}`)
        }
        
        const { data: insertedData, error } = await db
          .from('recipes')
          .insert([newRecipe])
          .select()
        
        if (error) {
          // Log detailed error information
          logError('Supabase insertion error', error, {
            reference: requestReference,
            errorCode: error.code,
            errorDetails: error.details,
            errorHint: error.hint,
            recipeData: {
              ...newRecipe,
              // Masquer les données sensibles dans les logs
              image: newRecipe.image ? `${typeof newRecipe.image} (${newRecipe.image.length} chars)` : null
            }
          })
          throw error
        }
        
        if (!insertedData || !Array.isArray(insertedData) || insertedData.length === 0) {
          throw new Error('Aucune donnée retournée après insertion')
        }
        
        logInfo('Recipe created successfully', {
          reference: requestReference,
          recipeId: insertedData[0]?.id,
          title: insertedData[0]?.title,
          userId: insertedData[0]?.user_id,
          formMode: insertedData[0]?.form_mode
        })
        
        return safeResponse(res, 201, insertedData[0])
        
      } catch (error) {
        const errorDetails = logApiError('CREATE_RECIPE', error, {
          reference: requestReference,
          hasBody: !!req.body,
          bodyKeys: req.body ? Object.keys(req.body) : [],
          queryStep: 'insert_operation'
        })
        
        return safeResponse(res, 500, {
          error: 'Erreur lors de la création de la recette',
          message: error.message || 'Erreur inconnue',
          reference: requestReference,
          details: process.env.NODE_ENV === 'development' ? errorDetails : undefined,
          timestamp: new Date().toISOString()
        })
      }
    }
    
    if (req.method === 'PUT') {
      try {
        const data = req.body
        
        if (!data || typeof data !== 'object') {
          return safeResponse(res, 400, {
            error: 'Données de mise à jour manquantes',
            message: 'Le corps de la requête doit contenir les données de la recette'
          })
        }

        const { id, user_id, ...updateFields } = data

        if (!id) {
          return safeResponse(res, 400, {
            error: 'ID de recette manquant',
            message: 'L\'ID de la recette est requis pour la mise à jour'
          })
        }

        if (!user_id) {
          return safeResponse(res, 400, {
            error: 'ID utilisateur manquant',
            message: 'L\'ID de l\'utilisateur est requis pour la mise à jour'
          })
        }

        logInfo('Updating recipe', {
          reference: requestReference,
          recipeId: id,
          userId: user_id.substring(0, 8) + '...',
          fieldsToUpdate: Object.keys(updateFields)
        })

        // Vérifier que la recette existe et appartient à l'utilisateur
        const { data: existingRecipe, error: fetchError } = await db
          .from('recipes')
          .select('user_id, title')
          .eq('id', id)
          .single()

        if (fetchError) {
          logError('Recipe not found for update', fetchError, { recipeId: id, userId: user_id })
          return safeResponse(res, 404, {
            error: 'Recette introuvable',
            message: 'La recette que vous tentez de modifier n\'existe pas'
          })
        }

        if (existingRecipe.user_id !== user_id) {
          logWarning('User attempted to update recipe they do not own', {
            recipeId: id,
            recipeOwnerId: existingRecipe.user_id,
            requestingUserId: user_id
          })
          return safeResponse(res, 403, {
            error: 'Non autorisé',
            message: 'Vous ne pouvez modifier que vos propres recettes'
          })
        }

        // Préparer les données de mise à jour
        const updateData = {
          ...updateFields,
          updated_at: new Date().toISOString()
        }

        // Nettoyer les champs vides, sauf ceux qu'on a le droit de vider
        const clearable = { description: '', prepTime: null, cookTime: null }
        Object.keys(updateData).forEach(key => {
          if (key in clearable && !updateData[key]) {
            updateData[key] = clearable[key]
          } else if (updateData[key] === null || updateData[key] === undefined || updateData[key] === '') {
            delete updateData[key]
          }
        })

        // Effectuer la mise à jour
        const { data: updatedRecipe, error: updateError } = await db
          .from('recipes')
          .update(updateData)
          .eq('id', id)
          .eq('user_id', user_id) // Double vérification de sécurité
          .select()
          .single()

        if (updateError) {
          logError('Error updating recipe', updateError, { recipeId: id, userId: user_id })
          return safeResponse(res, 500, {
            error: 'Erreur lors de la mise à jour',
            message: updateError.message
          })
        }

        logInfo('Recipe updated successfully', {
          reference: requestReference,
          recipeId: id,
          userId: user_id.substring(0, 8) + '...',
          updatedFields: Object.keys(updateData)
        })

        return safeResponse(res, 200, updatedRecipe)

      } catch (error) {
        const errorDetails = logApiError('UPDATE_RECIPE', error, {
          reference: requestReference,
          hasBody: !!req.body,
          bodyKeys: req.body ? Object.keys(req.body) : []
        })
        
        return safeResponse(res, 500, {
          error: 'Erreur lors de la mise à jour de la recette',
          message: error.message || 'Erreur inconnue',
          reference: requestReference
        })
      }
    }

    if (req.method === 'DELETE') {
      try {
        const { id, user_id } = req.query

        if (!id) {
          return safeResponse(res, 400, {
            error: 'ID de recette manquant',
            message: 'L\'ID de la recette est requis pour la suppression'
          })
        }

        if (!user_id) {
          return safeResponse(res, 400, {
            error: 'ID utilisateur manquant',
            message: 'L\'ID de l\'utilisateur est requis pour la suppression'
          })
        }

        logInfo('Deleting recipe', {
          reference: requestReference,
          recipeId: id,
          userId: user_id.substring(0, 8) + '...'
        })

        // Vérifier que la recette existe et appartient à l'utilisateur
        const { data: existingRecipe, error: fetchError } = await db
          .from('recipes')
          .select('user_id, title')
          .eq('id', id)
          .single()

        if (fetchError) {
          logError('Recipe not found for deletion', fetchError, { recipeId: id, userId: user_id })
          return safeResponse(res, 404, {
            error: 'Recette introuvable',
            message: 'La recette que vous tentez de supprimer n\'existe pas'
          })
        }

        if (existingRecipe.user_id !== user_id) {
          logWarning('User attempted to delete recipe they do not own', {
            recipeId: id,
            recipeOwnerId: existingRecipe.user_id,
            requestingUserId: user_id
          })
          return safeResponse(res, 403, {
            error: 'Non autorisé',
            message: 'Vous ne pouvez supprimer que vos propres recettes'
          })
        }

        // Effectuer la suppression
        const { error: deleteError } = await db
          .from('recipes')
          .delete()
          .eq('id', id)
          .eq('user_id', user_id) // Double vérification de sécurité

        if (deleteError) {
          logError('Error deleting recipe', deleteError, { recipeId: id, userId: user_id })
          return safeResponse(res, 500, {
            error: 'Erreur lors de la suppression',
            message: deleteError.message
          })
        }

        logInfo('Recipe deleted successfully', {
          reference: requestReference,
          recipeId: id,
          userId: user_id.substring(0, 8) + '...',
          recipeTitle: existingRecipe.title
        })

        return safeResponse(res, 200, {
          message: 'Recette supprimée avec succès',
          id
        })

      } catch (error) {
        const errorDetails = logApiError('DELETE_RECIPE', error, {
          reference: requestReference,
          query: req.query
        })
        
        return safeResponse(res, 500, {
          error: 'Erreur lors de la suppression de la recette',
          message: error.message || 'Erreur inconnue',
          reference: requestReference
        })
      }
    }

    // Méthode non supportée
    logWarning('Unsupported method', {
      reference: requestReference,
      method: req.method,
      supportedMethods: ['GET', 'POST']
    })
    
    return safeResponse(res, 405, {
      error: 'Méthode non autorisée',
      message: `La méthode ${req.method} n'est pas supportée`,
      allowedMethods: ['GET', 'POST'],
      reference: requestReference
    })
    
  } catch (globalError) {
    const errorDetails = logApiError('GLOBAL_API_ERROR', globalError, {
      reference: requestReference,
      method: req.method,
      hasQuery: !!req.query,
      hasBody: !!req.body,
      queryKeys: req.query ? Object.keys(req.query) : [],
      bodyKeys: req.body ? Object.keys(req.body) : []
    })
    
    return safeResponse(res, 500, {
      error: 'Erreur serveur interne',
      message: 'Une erreur inattendue s\'est produite',
      reference: requestReference,
      details: process.env.NODE_ENV === 'development' ? errorDetails : undefined,
      timestamp: new Date().toISOString()
    })
  } finally {
    // Log API request completion
    const endTime = Date.now()
    const duration = endTime - startTime
    
    logApiCall(`API recipes - ${req.method} completed`, 'recipes', {
      reference: requestReference,
      method: req.method,
      duration: `${duration}ms`,
      timestamp: new Date().toISOString()
    })
  }
}

export async function fetchFriendRecipes(userId, limit = 10, offset = 0) {
  try {
    logInfo(`Starting fetchFriendRecipes for user: ${userId}`, {
      userId,
      limit,
      offset
    });
    
    if (!userId) {
      throw new Error('User ID is required');
    }
    
    // Étape 1: Récupérer les amitiés acceptées
    const { data: friendships, error: friendError } = await supabase
      .from('friendships')
      .select('user_id, friend_id, created_at')
      .or(`user_id.eq.${userId},friend_id.eq.${userId}`)
      .eq('status', 'accepted');
    
    if (friendError) {
      logError('Error fetching friendships:', friendError);
      throw new Error(`Error fetching friendships: ${friendError.message}`);
    }
    
    logInfo('Friendships found:', {
      count: friendships?.length || 0,
      friendships: friendships?.map(f => ({
        user_id: f.user_id,
        friend_id: f.friend_id
      }))
    });
    
    // Extraire les IDs uniques des amis
    const friendIds = new Set();
    friendships?.forEach(f => {
      if (f.user_id === userId) {
        friendIds.add(f.friend_id);
      } else {
        friendIds.add(f.user_id);
      }
    });
    
    // Ajouter l'utilisateur lui-même pour voir ses propres recettes
    friendIds.add(userId);
    
    const friendIdsArray = Array.from(friendIds);
    
    logInfo('Friend IDs to query:', {
      friendIds: friendIdsArray,
      totalCount: friendIdsArray.length
    });
    
    if (friendIdsArray.length === 0) {
      logInfo('No friends found, returning empty array');
      return [];
    }
    
    // Étape 2: Récupérer les recettes de tous les amis (et de l'utilisateur)
    let query = supabase
      .from('recipes')
      .select(`
        id,
        title,
        description,
        image,
        category,
        author,
        user_id,
        created_at,
        updated_at,
        prepTime,
        cookTime,
        difficulty,
        ingredients,
        instructions
      `)
      .in('user_id', friendIdsArray)
      .order('created_at', { ascending: false });
    
    // Appliquer la pagination
    if (limit && limit > 0) {
      query = query.limit(parseInt(limit));
    }
    
    if (offset && offset > 0) {
      query = query.offset(parseInt(offset));
    }
    
    const { data: recipes, error: recipesError } = await query;
    
    if (recipesError) {
      logError('Error fetching recipes:', recipesError);
      throw new Error(`Error fetching recipes: ${recipesError.message}`);
    }
    
    logInfo('Recipes fetched successfully:', {
      totalRecipes: recipes?.length || 0,
      recipesByUser: recipes?.reduce((acc, recipe) => {
        acc[recipe.user_id] = (acc[recipe.user_id] || 0) + 1;
        return acc;
      }, {})
    });
    
    return recipes || [];
    
  } catch (error) {
    logError('Error in fetchFriendRecipes:', error);
    throw error;
  }
}

// Nouvelle fonction pour récupérer les recettes d'un ami spécifique
export async function fetchSpecificFriendRecipes(userId, friendId, limit = 3) {
  try {
    logInfo(`Fetching recipes for specific friend: ${friendId} by user: ${userId}`);
    
    // Vérifier d'abord que c'est bien un ami
    const { data: friendship, error: friendError } = await supabase
      .from('friendships')
      .select('id')
      .or(`user_id.eq.${userId},friend_id.eq.${userId}`)
      .or(`user_id.eq.${friendId},friend_id.eq.${friendId}`)
      .eq('status', 'accepted')
      .limit(1);
    
    if (friendError || !friendship?.length) {
      logWarning('Not friends or friendship not found', { userId, friendId });
      return [];
    }
    
    // Récupérer les recettes de l'ami
    const { data: recipes, error: recipesError } = await supabase
      .from('recipes')
      .select(`
        id,
        title,
        description,
        image,
        category,
        created_at
      `)
      .eq('user_id', friendId)
      .order('created_at', { ascending: false })
      .limit(limit);
    
    if (recipesError) {
      throw recipesError;
    }
    
    logInfo('Friend recipes fetched:', {
      friendId,
      count: recipes?.length || 0
    });
    
    return recipes || [];
    
  } catch (error) {
    logError('Error fetching specific friend recipes:', error);
    return [];
  }
}
