/** @type {import('next').NextConfig} */
const isLocalWindows = process.platform === 'win32' && process.env.CI !== 'true'

// Photos de recettes servies par Supabase Storage (bucket public recipe-images).
// Doit être déployé AVANT que la base contienne des URL Storage : next/image
// refuse tout hôte distant non déclaré. Voir docs/MIGRATION-IMAGES.md.
const supabaseHost = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname
  } catch {
    return '*.supabase.co'
  }
})()

const nextConfig = {
  reactStrictMode: true,
  images: {
    domains: [
      'images.unsplash.com',
      'localhost',
      'c0c0r.netlify.app', // Add your Netlify domain
      // Add more domains if you serve images from other places
    ],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: supabaseHost,
        pathname: '/storage/v1/object/public/**',
      },
    ],
  },
  swcMinify: true,
  // Pages remplacées par la refonte. Temporaire (307) : les fichiers restent le
  // temps de valider, et les anciens liens continuent de fonctionner.
  async redirects() {
    const moved = {
      '/home': '/',
      '/social': '/',
      '/recettes': '/mes-recettes',
      '/recherche': '/explorer',
      '/collections': '/explorer',
      '/collection/:id*': '/explorer',
      '/competitions': '/progression',
      '/submit-recipe': '/share-photo',
      '/auth': '/login',
      '/signin': '/login',
      '/register': '/signup',
    }
    return Object.entries(moved).map(([source, destination]) => ({ source, destination, permanent: false }))
  },
  poweredByHeader: false,
  // Options d'optimisation pour réduire la taille du bundle
  compiler: {
    // En production, retirons tous les console.log mais gardons les erreurs
    removeConsole: process.env.NODE_ENV === 'production' 
      ? { exclude: ['error'] }
      : false,
  },
  // Configuration ESLint pour ignorer certaines erreurs pendant le build
  eslint: {
    // Warning: This allows production builds to successfully complete even if
    // your project has ESLint errors.
    ignoreDuringBuilds: true,
  },
  // Configuration TypeScript pour ignorer certaines erreurs pendant le build
  typescript: {
    // !! WARN !!
    // Dangerously allow production builds to successfully complete even if
    // your project has type errors.
    // !! WARN !!
    ignoreBuildErrors: true,
  },
  // Optimiser pour Netlify serverless sans casser les builds locaux Windows/OneDrive
  output: isLocalWindows ? undefined : 'standalone',
  // Exclusions pour réduire la taille
  experimental: {
    serverMinification: true,
  },
  // Fournir des valeurs par défaut pour les variables d'environnement en développement
  env: {
    NEXT_PUBLIC_NETLIFY_COMMIT_REF: process.env.NETLIFY_COMMIT_REF || 'development',
    NEXT_PUBLIC_NETLIFY_DEPLOY_ID: process.env.NETLIFY_DEPLOY_ID || 'dev-local',
    NEXT_PUBLIC_NETLIFY_SITE_NAME: process.env.NETLIFY_SITE_NAME || 'coco-local-dev',
  }
}

module.exports = nextConfig
