import { useState } from 'react'
import { useMyAnnouncements, type MyAnnouncement } from '../hooks/useAnnouncements'

// Anunturile adminului pentru soferul logat, sus pe pagina principala.
// Sunt filtrate pe server (sofer / ruta / perioada) — dispar singure dupa
// data de sfarsit. „Am citit” le strange intr-un rand (tinut minte pe telefon).

function readKey(userId: string) {
  return `colete-ann-read:${userId}`
}

function loadRead(userId: string): Set<string> {
  try {
    const raw = localStorage.getItem(readKey(userId))
    return new Set(raw ? (JSON.parse(raw) as string[]) : [])
  } catch {
    return new Set()
  }
}

function formatDay(d: string) {
  const [y, m, day] = d.split('-')
  return `${day}.${m}.${y}`
}

export default function DriverAnnouncements({ userId }: { userId: string | undefined }) {
  const { data } = useMyAnnouncements(userId)
  const [read, setRead] = useState<Set<string>>(() => (userId ? loadRead(userId) : new Set()))
  const [expanded, setExpanded] = useState<Set<string>>(new Set())

  if (!userId || !data || data.length === 0) return null

  function markRead(a: MyAnnouncement) {
    const next = new Set(read)
    next.add(a.id)
    setRead(next)
    setExpanded((prev) => {
      const e = new Set(prev)
      e.delete(a.id)
      return e
    })
    try {
      // pastram doar id-urile anunturilor inca active
      const keep = [...next].filter((id) => data!.some((x) => x.id === id))
      localStorage.setItem(readKey(userId!), JSON.stringify(keep))
    } catch {
      // localStorage indisponibil — ramane citit doar in sesiunea curenta
    }
  }

  return (
    <div className="space-y-2 mb-5">
      {data.map((a) => {
        const isRead = read.has(a.id) && !expanded.has(a.id)
        if (isRead) {
          return (
            <button
              key={a.id}
              onClick={() => setExpanded((prev) => new Set(prev).add(a.id))}
              className="w-full text-left rounded-2xl px-4 py-2.5 border border-amber-200 bg-amber-50/60 text-sm text-amber-800 font-semibold truncate"
            >
              📢 {a.title || a.message}
            </button>
          )
        }
        return (
          <div key={a.id} className="rounded-2xl px-4 py-3.5 border border-amber-300 bg-amber-50">
            <div className="text-[11px] font-bold text-amber-600 uppercase tracking-wider mb-1">
              📢 Anunț · până la {formatDay(a.ends_on)}
            </div>
            {a.title && <div className="font-extrabold text-slate-800">{a.title}</div>}
            {a.message && (
              <p className="text-sm text-slate-700 whitespace-pre-line mt-1">{a.message}</p>
            )}
            <button
              onClick={() => markRead(a)}
              className="mt-3 px-4 py-1.5 rounded-full text-sm font-bold text-white bg-amber-500 hover:bg-amber-600 transition-colors"
            >
              Am citit
            </button>
          </div>
        )
      })}
    </div>
  )
}
