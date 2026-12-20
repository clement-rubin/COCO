import { useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { RECOVERY_STRATEGIES } from '../utils/errorHandler'
import { useAuth } from './AuthContext'
import { BackButton, Band, ErrorNote, Icon } from './ui'

/** Cadre commun des écrans de compte : bandeau de saison, titre, carte. */
export default function AuthShell({ title, sub, children, footer }) {
  return (
    <div className="c-page c-auth">
      <Head><title>{`${title} · COCO`}</title></Head>
      <Band layout="tall" under>
        <div className="c-band__bar"><BackButton fallback="/presentation" /></div>
        <div style={{ maxWidth: 'min(62%, 320px)', minHeight: 110, marginTop: 14 }}>
          <h1 className="c-band__title">{title}</h1>
          {sub && <p className="c-band__text" style={{ marginTop: 6 }}>{sub}</p>}
        </div>
      </Band>
      <div className="c-card c-over" style={{ padding: 20 }}>{children}</div>
      {footer && <p className="c-auth__foot">{footer}</p>}
    </div>
  )
}

export function AuthField({ id, label, hint, value, onChange, type = 'text', ...props }) {
  const [visible, setVisible] = useState(false)
  const secret = type === 'password'
  return (
    <div className="c-field">
      <label className="c-field__label" htmlFor={id}>{label}</label>
      <div style={{ position: 'relative' }}>
        <input
          id={id} name={id} className="c-input" type={secret && visible ? 'text' : type} value={value} required
          aria-describedby={hint ? `${id}-hint` : undefined} onChange={(e) => onChange(e.target.value)}
          style={secret ? { paddingRight: 92 } : undefined} {...props}
        />
        {secret && <button type="button" className="c-link c-auth__eye" aria-pressed={visible} aria-controls={id} onClick={() => setVisible(v => !v)}>{visible ? 'Masquer' : 'Afficher'}</button>}
      </div>
      {hint && <p className="c-field__hint" id={`${id}-hint`}>{hint}</p>}
    </div>
  )
}

/** Erreur de compte ; propose de renvoyer l'email quand il n'est pas confirmé. */
export function AuthError({ error, email }) {
  const { resendConfirmation } = useAuth()
  const [state, setState] = useState('idle')
  if (!error) return null
  const canResend = error.recoveryStrategy === RECOVERY_STRATEGIES.RESEND_EMAIL && email
  const resend = async () => {
    setState('sending')
    const { error: failure } = await resendConfirmation(email)
    setState(failure ? 'failed' : 'sent')
  }
  return (
    <div style={{ marginBottom: 16 }}>
      <ErrorNote>{error.message || 'Quelque chose n’a pas fonctionné. Réessaie.'}</ErrorNote>
      {canResend && state !== 'sent' && (
        <button type="button" className="c-btn c-btn--tint c-btn--sm" style={{ marginTop: 10 }} disabled={state === 'sending'} onClick={resend}>
          <Icon name="mail" size={18} />{state === 'sending' ? 'Envoi…' : state === 'failed' ? 'Réessayer l’envoi' : 'Renvoyer l’email de confirmation'}
        </button>
      )}
      {state === 'sent' && <p className="c-note" role="status" style={{ marginTop: 10 }}>Email renvoyé à {email}. Pense à regarder les indésirables.</p>}
    </div>
  )
}

export const AuthLink = ({ href, children }) => <Link href={href} className="c-link">{children}</Link>
