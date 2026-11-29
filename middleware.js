import { NextResponse } from 'next/server'

// Pages de test et de debug : utiles en développement, mais elles étaient
// publiques en production (/test-*, /error-logs, /social-logs, fichiers HTML de test).
// En production elles renvoient une 404, sauf si ENABLE_DEBUG_PAGES=true.
const DEBUG_PAGE = /^\/(test-[^/]*|error-logs|social-logs)(\/.*)?$/

export function middleware(request) {
  const debugAllowed =
    process.env.NODE_ENV !== 'production' || process.env.ENABLE_DEBUG_PAGES === 'true'

  if (!debugAllowed && DEBUG_PAGE.test(request.nextUrl.pathname)) {
    return NextResponse.rewrite(new URL('/404', request.url), { status: 404 })
  }

  return NextResponse.next()
}

export const config = {
  matcher: ['/test-:path*', '/error-logs/:path*', '/social-logs/:path*']
}
