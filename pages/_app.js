import '../styles/globals.css'
import '../styles/coco.css'
import { Figtree } from 'next/font/google'
import Head from 'next/head'
import { useEffect, useState } from 'react'
import ErrorBoundary from '../components/ErrorBoundary'
import { useRouter } from 'next/router'
import { AuthProvider } from '../components/AuthContext'
import { logFrontendError, logComponentEvent, logInfo, logDebug } from '../utils/logger'
import HuggingFaceBot from '../components/HuggingFaceBot'
import TabBar from '../components/ui/TabBar'
import { ErrorNote, ToastHost, markHydrated, markNavigated } from '../components/ui'

// Police auto-hébergée par next/font : une seule famille dans toute l'app
const figtree = Figtree({ subsets: ['latin', 'latin-ext'], weight: ['400', '500', '600', '700', '800'], display: 'swap' })

// Écrans sans barre d'onglets : connexion, présentation, formulaires plein écran
const NO_TABS = ['/presentation', '/login', '/signin', '/signup', '/register', '/forgot-password', '/auth', '/share-photo', '/edit-recipe']

function AppContent({ Component, pageProps }) {
  const [globalError, setGlobalError] = useState(null);
  const router = useRouter();

  useEffect(() => { markHydrated() }, [])

  // Service worker du push : seulement en production, pour ne pas gêner le développement
  useEffect(() => {
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {})
    }
  }, [])
  
  // Log le montage de l'application
  useEffect(() => {
    logComponentEvent('MyApp', 'MOUNTED', {
      pathname: router.pathname,
      nodeEnv: process.env.NODE_ENV,
      netlifyCommit: process.env.NEXT_PUBLIC_NETLIFY_COMMIT_REF
    });
  }, []);
  
  // Log les changements de route
  useEffect(() => {
    const handleRouteChange = (url) => {
      markNavigated()
      setGlobalError(null)
      logInfo('Navigation vers nouvelle page', { url, from: router.pathname });
    };
    
    const handleRouteChangeError = (err, url) => {
      logFrontendError(err, { 
        type: 'ROUTE_CHANGE_ERROR',
        targetUrl: url,
        currentPath: router.pathname
      });
    };

    router.events.on('routeChangeComplete', handleRouteChange);
    router.events.on('routeChangeError', handleRouteChangeError);

    return () => {
      router.events.off('routeChangeComplete', handleRouteChange);
      router.events.off('routeChangeError', handleRouteChangeError);
    };
  }, [router]);
  
  // Gestionnaire d'erreurs global pour le frontend
  useEffect(() => {
    const handleError = (event) => {
      const error = event.error || event.reason;
      
      // Utiliser le logger centralisé pour un logging uniforme
      const loggedError = logFrontendError(error, {
        type: event.type,
        eventSource: 'window.addEventListener',
        pathname: router.pathname,
        userAgent: navigator.userAgent,
        viewport: {
          width: window.innerWidth,
          height: window.innerHeight
        },
        performance: {
          navigationStart: performance.timing?.navigationStart,
          loadEventEnd: performance.timing?.loadEventEnd,
          memoryUsed: performance.memory ? {
            used: performance.memory.usedJSHeapSize,
            total: performance.memory.totalJSHeapSize,
            limit: performance.memory.jsHeapSizeLimit
          } : null
        }
      });
      
      // Set global error state to display
      setGlobalError({
        message: error?.message || "Une erreur s'est produite dans l'application",
        stack: error?.stack,
        timestamp: new Date().toISOString(),
        id: loggedError.id,
        details: {
          url: window.location.href,
          userAgent: navigator.userAgent,
          deployInfo: process.env.NEXT_PUBLIC_NETLIFY_COMMIT_REF || 'Non disponible',
          performance: loggedError.context.performance,
          viewport: loggedError.context.viewport
        }
      });
    };

    // Attacher notre gestionnaire d'erreurs
    window.addEventListener('error', handleError);

    // Attraper les rejets de promesses non gérés
    window.addEventListener('unhandledrejection', handleError);

    // Log l'attachement des handlers
    logDebug('Gestionnaires d\'erreurs globaux attachés', {
      pathname: router.pathname,
      userAgent: navigator.userAgent.substring(0, 100) // Limiter la longueur
    });

    // Nettoyage
    return () => {
      window.removeEventListener('error', handleError);
      window.removeEventListener('unhandledrejection', handleError);
      logDebug('Gestionnaires d\'erreurs globaux détachés');
    };
  }, [router.pathname]);

  const showTabs = !NO_TABS.some(
    (route) => router.pathname === route || router.pathname.startsWith(`${route}/`)
  )

  return (
    <div className={`c-shell${showTabs ? ' c-shell--tabs' : ''}`}>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      </Head>
      <a className="c-skip" href="#contenu">Aller au contenu</a>
      <main id="contenu">
        {globalError && (
          <div className="c-page" style={{ padding: '12px 16px' }}>
            <ErrorNote onRetry={() => window.location.reload()}>Un problème est survenu sur cette page.</ErrorNote>
          </div>
        )}
        <Component {...pageProps} />
      </main>
      {showTabs && <TabBar />}
      <HuggingFaceBot />
      <ToastHost />
    </div>
  )
}

function MyApp({ Component, pageProps }) {
  return (
    <ErrorBoundary>
      <style jsx global>{`
        :root {
          --font-sans: ${figtree.style.fontFamily};
          --font-display: ${figtree.style.fontFamily};
        }
      `}</style>
      <AuthProvider>
        <AppContent Component={Component} pageProps={pageProps} />
      </AuthProvider>
    </ErrorBoundary>
  )
}

export default MyApp
