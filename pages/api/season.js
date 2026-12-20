import { getSeasonData } from '../../lib/seasonServer'
import { logError } from '../../utils/logger'

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).json({ error: 'Méthode non autorisée' })
  }
  try {
    const data = await getSeasonData()
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=45, stale-while-revalidate=120')
    return res.status(200).json(data)
  } catch (error) {
    logError('API season', error)
    return res.status(500).json({ error: 'Impossible de charger la saison.' })
  }
}
