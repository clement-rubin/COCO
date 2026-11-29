#!/usr/bin/env node
/**
 * Migration des photos de recettes : base64 dans `recipes.image` -> Supabase Storage.
 *
 * Par défaut : SIMULATION (lecture seule). Rien n'est écrit.
 *
 *   node scripts/migrate-images-to-storage.mjs
 *       Compte les images, leur poids, leurs formats. Clé anon suffisante.
 *
 *   node scripts/migrate-images-to-storage.mjs --apply --limit 5 \
 *        --check-sites https://c0co.netlify.app,https://c0c0r.netlify.app
 *       Migre 5 recettes. Exige SUPABASE_SERVICE_ROLE_KEY dans l'environnement
 *       du shell (jamais dans un fichier versionné, jamais en NEXT_PUBLIC_).
 *
 *   node scripts/migrate-images-to-storage.mjs --rollback backups/images-XXXX.ndjson
 *       Remet les data URL d'origine à partir d'une sauvegarde.
 *
 * Garde-fous :
 *  - Sauvegarde de chaque image d'origine (NDJSON) AVANT toute modification.
 *  - Après le 1er upload et AVANT le 1er UPDATE : vérifie que chaque site
 *    déployé sait servir l'image via /_next/image (config next.config.js en
 *    ligne). Sinon arrêt, aucune ligne modifiée.
 *  - UPDATE filtré par id ET image LIKE 'data:%' : une recette modifiée entre-temps
 *    n'est jamais écrasée. Relancer le script reprend là où il s'est arrêté.
 *
 * Voir docs/MIGRATION-IMAGES.md.
 */
import { createClient } from '@supabase/supabase-js'
import fs from 'node:fs'
import path from 'node:path'

const BUCKET = 'recipe-images'
const FOLDER = 'migrated'
const CONCURRENCY = 4

// ---------- arguments ----------
const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const option = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}

const APPLY = flag('--apply')
const LIMIT = option('--limit') ? parseInt(option('--limit'), 10) : Infinity
const ROLLBACK_FILE = option('--rollback')
const BACKUP_DIR = option('--backup-dir') || 'backups'
const CHECK_SITES = (option('--check-sites') || '')
  .split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean)
const SKIP_SITE_CHECK = flag('--skip-site-check')

// ---------- configuration ----------
const readEnvLocal = () => {
  try {
    const out = {}
    for (const line of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
      const m = line.match(/^(\w+)=(.*)$/)
      if (m) out[m[1]] = m[2].trim()
    }
    return out
  } catch {
    return {}
  }
}
const envLocal = readEnvLocal()
const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || envLocal.NEXT_PUBLIC_SUPABASE_URL
// La clé service-role ne vient QUE du shell (pas de .env.local)
const SERVICE_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  envLocal.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || envLocal.NEXT_PUBLIC_SUPABASE_ANON_KEY

class Abort extends Error {}
const fail = (message) => {
  throw new Abort(message)
}

function validateConfig() {
  if (!SUPABASE_URL) fail('NEXT_PUBLIC_SUPABASE_URL introuvable (env ou .env.local).')
  if ((APPLY || ROLLBACK_FILE) && !SERVICE_KEY) {
    fail('--apply / --rollback exigent SUPABASE_SECRET_KEY (ou SUPABASE_SERVICE_ROLE_KEY) dans l\'environnement du shell.')
  }
  if (APPLY && !SKIP_SITE_CHECK && CHECK_SITES.length === 0) {
    fail('--apply exige --check-sites <url1,url2,…> (les sites déployés), ou --skip-site-check en connaissance de cause.')
  }
}

let supabase

// ---------- utilitaires ----------
const parseDataUrl = (value) => {
  const m = typeof value === 'string' && value.match(/^data:([^;,]+);base64,(.*)$/s)
  if (!m) return null
  const mime = m[1]
  const bytes = Buffer.from(m[2], 'base64')
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'
  return { mime, bytes, ext }
}

const mb = (n) => `${(n / 1048576).toFixed(1)} Mo`

// On ne filtre PAS sur `image LIKE 'data:%'` ici : Postgres devrait décompresser
// ~130 Mo de base64 et dépasse le statement_timeout de Supabase. On liste les id
// (index de clé primaire), puis le tri data URL / URL se fait lot par lot.
async function listDataUrlIds() {
  const ids = []
  const page = 1000
  let last = null
  for (;;) {
    let query = supabase
      .from('recipes')
      .select('id')
      .not('image', 'is', null)
      .order('id', { ascending: true })
      .limit(page)
    if (last) query = query.gt('id', last)
    const { data, error } = await query
    if (error) fail(`Lecture des recettes impossible : ${error.message}`)
    ids.push(...data.map((r) => r.id))
    if (data.length < page) break
    last = data[data.length - 1].id
  }
  return ids
}

async function fetchImages(ids) {
  const { data, error } = await supabase.from('recipes').select('id,image').in('id', ids)
  if (error) throw new Error(error.message)
  return data
}

async function runPool(items, worker) {
  let index = 0
  const runners = Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
    while (index < items.length) {
      const item = items[index++]
      await worker(item)
    }
  })
  await Promise.all(runners)
}

// ---------- simulation ----------
async function dryRun(ids) {
  const mimes = {}
  let total = 0
  let biggest = 0
  let dataRows = 0
  let alreadyUrl = 0
  for (let i = 0; i < ids.length; i += 25) {
    const rows = await fetchImages(ids.slice(i, i + 25))
    for (const row of rows) {
      const parsed = parseDataUrl(row.image)
      if (!parsed) { alreadyUrl++; continue }
      dataRows++
      mimes[parsed.mime] = (mimes[parsed.mime] || 0) + 1
      total += parsed.bytes.length
      biggest = Math.max(biggest, parsed.bytes.length)
    }
    process.stdout.write(`  … ${Math.min(i + 25, ids.length)}/${ids.length} lues\r`)
  }
  console.log('\n\nSimulation (rien n\'est modifié)')
  console.log(`  Recettes avec image base64 : ${dataRows}`)
  console.log(`  Déjà en URL (ignorées)      : ${alreadyUrl}`)
  console.log(`  Formats                    : ${JSON.stringify(mimes)}`)
  console.log(`  Poids en fichiers          : ${mb(total)} (plus grosse : ${(biggest / 1024).toFixed(0)} Ko)`)
  console.log(`  Poids actuel en base64     : ~${mb(total * 4 / 3)}`)
  console.log('\nPour migrer : --apply --limit 5 --check-sites <url1,url2> (voir docs/MIGRATION-IMAGES.md)\n')
}

// ---------- vérification des sites ----------
async function checkSitesServe(publicUrl) {
  for (const site of CHECK_SITES) {
    const probe = `${site}/_next/image?url=${encodeURIComponent(publicUrl)}&w=640&q=75`
    let ok = false
    let detail = ''
    try {
      const res = await fetch(probe)
      const type = res.headers.get('content-type') || ''
      ok = res.ok && type.startsWith('image/')
      detail = `${res.status} ${type}`
    } catch (error) {
      detail = error.message
    }
    if (!ok) {
      fail(
        `Le site ${site} ne sert pas encore les images Storage (${detail}).\n` +
        '  Déployez d\'abord next.config.js (remotePatterns) sur ce site.\n' +
        '  Aucune recette n\'a été modifiée.'
      )
    }
    console.log(`  ✓ ${site} sert l'image via /_next/image`)
  }
}

// ---------- migration ----------
async function apply(ids) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backupFile = path.join(BACKUP_DIR, `images-${stamp}.ndjson`)
  const scope = Number.isFinite(LIMIT) ? `au plus ${LIMIT} recette(s)` : 'toutes les recettes restantes'
  console.log(`\nMigration de ${scope}. Sauvegarde : ${backupFile}\n`)

  let sitesChecked = SKIP_SITE_CHECK
  const stats = { migrated: 0, skipped: 0, failed: 0, bytes: 0 }

  const migrateOne = async (row) => {
    const parsed = parseDataUrl(row.image)
    if (!parsed) { stats.skipped++; return }

    // 1. Sauvegarde d'abord
    fs.appendFileSync(backupFile, JSON.stringify({ id: row.id, image: row.image }) + '\n')

    // 2. Upload (idempotent)
    const objectPath = `${FOLDER}/${row.id}.${parsed.ext}`
    const { error: uploadError } = await supabase.storage.from(BUCKET).upload(objectPath, parsed.bytes, {
      contentType: parsed.mime,
      cacheControl: '31536000',
      upsert: true
    })
    if (uploadError) throw new Error(`upload : ${uploadError.message}`)
    const { data: { publicUrl } } = supabase.storage.from(BUCKET).getPublicUrl(objectPath)

    // 3. L'objet est bien lisible publiquement, et entier
    const res = await fetch(publicUrl)
    const served = res.ok ? Buffer.from(await res.arrayBuffer()) : null
    if (!served || served.length !== parsed.bytes.length) {
      throw new Error(`vérification : ${res.status}, ${served?.length ?? 0}/${parsed.bytes.length} octets`)
    }

    // 4. Avant la toute première mise à jour : les sites savent-ils l'afficher ?
    if (!sitesChecked) {
      console.log('Vérification des sites déployés…')
      await checkSitesServe(publicUrl)
      sitesChecked = true
    }

    // 5. Mise à jour protégée : seulement si l'image est toujours une data URL
    const { data: updated, error: updateError } = await supabase
      .from('recipes')
      .update({ image: publicUrl })
      .eq('id', row.id)
      .like('image', 'data:%')
      .select('id')
    if (updateError) throw new Error(`update : ${updateError.message}`)
    if (!updated?.length) { stats.skipped++; return } // modifiée entre-temps

    stats.migrated++
    stats.bytes += parsed.bytes.length
  }

  // Un Abort (sites pas prêts) arrête tout ; une autre erreur ne touche qu'une recette
  const safeMigrate = async (row) => {
    try {
      await migrateOne(row)
    } catch (e) {
      if (e instanceof Abort) throw e
      stats.failed++
      console.error(`  ✖ ${row.id} : ${e.message}`)
    }
  }

  // --limit porte sur les recettes encore en base64 (une relance progresse toujours)
  let remaining = LIMIT
  for (let i = 0; i < ids.length && remaining > 0; i += 25) {
    const rows = (await fetchImages(ids.slice(i, i + 25)))
      .filter((row) => parseDataUrl(row.image))
      .slice(0, remaining)
    remaining -= rows.length

    // Premier élément seul (vérification des sites), puis le reste en parallèle
    const first = sitesChecked ? [] : rows.splice(0, 1)
    for (const row of first) await safeMigrate(row)
    await runPool(rows, safeMigrate)
    process.stdout.write(`  … ${stats.migrated} migrée(s), ${stats.failed} échec(s)\r`)
  }

  console.log(`\n\nTerminé : ${stats.migrated} migrée(s) (${mb(stats.bytes)}), ${stats.skipped} ignorée(s), ${stats.failed} échec(s).`)
  console.log(`Sauvegarde : ${backupFile}`)
  console.log('Relancer la même commande reprend les recettes restantes.\n')
  if (stats.failed) process.exitCode = 2
}

// ---------- retour arrière ----------
async function rollback(file) {
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)
  let restored = 0
  for (const line of lines) {
    const { id, image } = JSON.parse(line)
    const { data, error } = await supabase
      .from('recipes')
      .update({ image })
      .eq('id', id)
      .like('image', `%/storage/v1/object/public/${BUCKET}/${FOLDER}/%`)
      .select('id')
    if (error) console.error(`  ✖ ${id} : ${error.message}`)
    else if (data?.length) restored++
  }
  console.log(`\nRetour arrière : ${restored}/${lines.length} recette(s) remise(s) en data URL.`)
  console.log('Les fichiers restent dans Storage (à supprimer à la main si besoin).\n')
}

// ---------- main ----------
try {
  validateConfig()
  supabase = createClient(SUPABASE_URL, SERVICE_KEY || ANON_KEY, {
    auth: { persistSession: false }
  })
  if (ROLLBACK_FILE) {
    await rollback(ROLLBACK_FILE)
  } else {
    const ids = await listDataUrlIds()
    if (!APPLY) await dryRun(ids)
    else await apply(ids)
  }
} catch (error) {
  console.error(`\n✖ ${error.message}\n`)
  process.exitCode = 1
}
