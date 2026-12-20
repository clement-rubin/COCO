import { useEffect, useState } from 'react'
import { useAuth } from './AuthContext'
import { logUserInteraction } from '../utils/logger'
import { Sheet, Loading } from './ui'

/**
 * Assistant recettes (Hugging Face). Plus de bouton flottant : il s'ouvre
 * depuis Explorer et la page recette avec openAssistant().
 */
export default function HuggingFaceBot() {
  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState(false)
  const { user } = useAuth()

  useEffect(() => {
    const show = () => {
      setReady(false)
      setOpen(true)
      logUserInteraction('HUGGINGFACE_BOT_OPENED', 'assistant', { userId: user?.id })
    }
    window.addEventListener('coco:assistant', show)
    return () => window.removeEventListener('coco:assistant', show)
  }, [user?.id])

  return (
    <Sheet open={open} onClose={() => setOpen(false)} title="Assistant recettes">
      <p className="c-muted c-small">Un robot spécialisé en cuisine. Il peut se tromper, vérifie les temps de cuisson.</p>
      <div style={{ position: 'relative', height: 'min(60vh, 520px)', marginTop: 12 }}>
        {!ready && <div style={{ position: 'absolute', inset: 0 }}><Loading label="L’assistant arrive" /></div>}
        <iframe
          src="https://elizabathhelen-recipe-and-cooking-chatbot.hf.space"
          title="Assistant recettes"
          onLoad={() => setReady(true)}
          style={{ position: 'relative', width: '100%', height: '100%', border: 0, borderRadius: 16, opacity: ready ? 1 : 0 }}
        />
      </div>
    </Sheet>
  )
}
