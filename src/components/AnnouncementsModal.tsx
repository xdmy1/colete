import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { backdropClose } from '../lib/backdropClose'
import { ROUTES } from '../lib/utils'
import type { Profile } from '../lib/types'
import {
  todayMoldova,
  useAnnouncements,
  useDeleteAnnouncement,
  useSaveAnnouncement,
  type Announcement,
  type AnnouncementInput,
} from '../hooks/useAnnouncements'

// ADMIN: anunturi pentru soferi. Tinta = rute (optional) + soferi (optional);
// perioada de la/pana la — dupa ultima zi anuntul dispare singur.

const routeKey = (r: { origin: string; destination: string }) => `${r.origin}>${r.destination}`
const routeLabel = (key: string) => ROUTES.find((r) => routeKey(r) === key)?.label ?? key

function formatDay(d: string) {
  const [y, m, day] = d.split('-')
  return `${day}.${m}.${y}`
}

function addDays(d: string, n: number) {
  const dt = new Date(`${d}T12:00:00Z`)
  dt.setUTCDate(dt.getUTCDate() + n)
  return dt.toISOString().slice(0, 10)
}

function useAllRouteRanges(enabled: boolean) {
  return useQuery({
    queryKey: ['all-driver-routes'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('driver_route_ranges')
        .select('driver_id, origin, destination')
      if (error) throw error
      const map = new Map<string, Set<string>>()
      for (const r of data as { driver_id: string; origin: string; destination: string }[]) {
        if (!map.has(r.driver_id)) map.set(r.driver_id, new Set())
        map.get(r.driver_id)!.add(routeKey(r))
      }
      return map
    },
    enabled,
  })
}

function emptyDraft(): AnnouncementInput {
  const today = todayMoldova()
  return { title: '', message: '', driver_ids: [], routes: [], starts_on: today, ends_on: addDays(today, 7) }
}

export default function AnnouncementsModal({
  drivers,
  onClose,
}: {
  drivers: Profile[]
  onClose: () => void
}) {
  const { data: announcements, isLoading, error: loadError } = useAnnouncements()
  const [draft, setDraft] = useState<AnnouncementInput | null>(null)
  const deleteAnn = useDeleteAnnouncement()
  const driverName = (id: string) => drivers.find((d) => d.id === id)?.username ?? '(șters)'
  const today = todayMoldova()

  async function remove(a: Announcement) {
    if (!confirm(`Ștergi anunțul „${a.title || a.message.slice(0, 40)}”?`)) return
    try {
      await deleteAnn.mutateAsync(a.id)
    } catch (e) {
      alert((e as Error).message)
    }
  }

  return (
    <div
      className="fixed inset-0 bg-black/30 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center"
      {...backdropClose(onClose)}
    >
      <div
        className="bg-white w-full max-w-lg rounded-t-3xl sm:rounded-3xl max-h-[90vh] flex flex-col border border-card-border"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-white border-b border-card-border px-5 py-4 flex items-center justify-between rounded-t-3xl shrink-0">
          <div>
            <h2 className="text-lg font-extrabold text-slate-800">Anunțuri</h2>
            <p className="text-xs text-slate-400">Șoferii aleși le văd când intră în aplicație</p>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 flex items-center justify-center rounded-full border border-card-border text-slate-400 hover:text-slate-600 hover:bg-gray-50"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="overflow-y-auto px-4 py-4 space-y-2">
          {draft ? (
            <AnnouncementForm drivers={drivers} initial={draft} onDone={() => setDraft(null)} />
          ) : (
            <button
              onClick={() => setDraft(emptyDraft())}
              className="w-full py-3 rounded-2xl border border-dashed border-amber-300 text-amber-600 font-bold text-sm hover:bg-amber-50 transition-colors"
            >
              + Anunț nou
            </button>
          )}

          {isLoading && <p className="text-sm text-slate-400 text-center py-4">Se încarcă…</p>}
          {loadError && <p className="text-sm text-red-500">{(loadError as Error).message}</p>}
          {announcements && announcements.length === 0 && !draft && (
            <p className="text-sm text-slate-400 text-center py-4">Niciun anunț încă</p>
          )}

          {announcements?.map((a) => {
            const status =
              today < a.starts_on ? 'Programat' : today > a.ends_on ? 'Expirat' : 'Activ'
            const statusCls =
              status === 'Activ'
                ? 'bg-pill-green-bg text-emerald-700 border-pill-green-border'
                : status === 'Programat'
                  ? 'bg-blue-50 text-blue-600 border-blue-200'
                  : 'bg-gray-50 text-slate-400 border-card-border'
            return (
              <div key={a.id} className="rounded-2xl border border-card-border px-4 py-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    {a.title && <div className="font-bold text-slate-800">{a.title}</div>}
                    {a.message && (
                      <p className="text-sm text-slate-600 whitespace-pre-line line-clamp-3">{a.message}</p>
                    )}
                  </div>
                  <span className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full border ${statusCls}`}>
                    {status}
                  </span>
                </div>
                <div className="text-xs text-slate-500 mt-2 space-y-0.5">
                  <div>📅 {formatDay(a.starts_on)} – {formatDay(a.ends_on)}</div>
                  <div>
                    🛣️ {a.routes.length ? a.routes.map(routeLabel).join(', ') : 'Toate rutele'}
                  </div>
                  <div>
                    👤{' '}
                    {a.driver_ids.length
                      ? a.driver_ids.map(driverName).join(', ')
                      : a.routes.length
                        ? 'Toți șoferii de pe rutele alese'
                        : 'Toți șoferii'}
                  </div>
                </div>
                <div className="flex gap-2 mt-3">
                  <button
                    onClick={() =>
                      setDraft({
                        id: a.id,
                        title: a.title,
                        message: a.message,
                        driver_ids: a.driver_ids,
                        routes: a.routes,
                        starts_on: a.starts_on,
                        ends_on: a.ends_on,
                      })
                    }
                    className="px-3 py-1.5 rounded-full text-xs font-semibold text-indigo-600 border border-indigo-200 hover:bg-indigo-50"
                  >
                    Editează
                  </button>
                  <button
                    onClick={() =>
                      setDraft({
                        title: a.title,
                        message: a.message,
                        driver_ids: a.driver_ids,
                        routes: a.routes,
                        starts_on: emptyDraft().starts_on,
                        ends_on: emptyDraft().ends_on,
                      })
                    }
                    className="px-3 py-1.5 rounded-full text-xs font-semibold text-slate-500 border border-card-border hover:bg-gray-50"
                  >
                    Copiază
                  </button>
                  <button
                    onClick={() => remove(a)}
                    disabled={deleteAnn.isPending}
                    className="px-3 py-1.5 rounded-full text-xs font-semibold text-red-500 border border-red-200 hover:bg-red-50 disabled:opacity-50"
                  >
                    Șterge
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function AnnouncementForm({
  drivers,
  initial,
  onDone,
}: {
  drivers: Profile[]
  initial: AnnouncementInput
  onDone: () => void
}) {
  const save = useSaveAnnouncement()
  const { data: routesByDriver } = useAllRouteRanges(true)
  const [d, setD] = useState<AnnouncementInput>(initial)
  const [error, setError] = useState<string | null>(null)

  const driverList = useMemo(
    () => drivers.filter((p) => p.role === 'driver').sort((a, b) => a.username.localeCompare(b.username)),
    [drivers]
  )
  // Cu rute alese, lista arata doar soferii care lucreaza pe ele
  const visibleDrivers = d.routes.length
    ? driverList.filter((p) => d.routes.some((r) => routesByDriver?.get(p.id)?.has(r)))
    : driverList

  function toggle(list: string[], value: string) {
    return list.includes(value) ? list.filter((x) => x !== value) : [...list, value]
  }

  const recipients = d.driver_ids.length ? d.driver_ids.length : visibleDrivers.length

  async function submit() {
    setError(null)
    if (!d.title.trim() && !d.message.trim()) return setError('Scrie titlul sau textul anunțului')
    if (!d.starts_on || !d.ends_on) return setError('Alege perioada')
    if (d.ends_on < d.starts_on) return setError('Data de sfârșit e înaintea datei de început')
    try {
      await save.mutateAsync(d)
      onDone()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const chip = (active: boolean) =>
    `px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
      active ? 'bg-amber-500 border-amber-500 text-white' : 'border-card-border text-slate-600 hover:bg-gray-50'
    }`

  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 space-y-3">
      <input
        value={d.title}
        onChange={(e) => setD({ ...d, title: e.target.value })}
        placeholder="Titlu (ex: Schimbare oră plecare Belgia)"
        className="w-full rounded-xl border border-card-border px-3 py-2 text-sm bg-white"
      />
      <textarea
        value={d.message}
        onChange={(e) => setD({ ...d, message: e.target.value })}
        placeholder="Textul anunțului"
        rows={4}
        className="w-full rounded-xl border border-card-border px-3 py-2 text-sm bg-white"
      />

      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs font-semibold text-slate-500">
          Activ de la
          <input
            type="date"
            value={d.starts_on}
            onChange={(e) => setD({ ...d, starts_on: e.target.value })}
            className="mt-1 w-full rounded-xl border border-card-border px-3 py-2 text-sm bg-white text-slate-800"
          />
        </label>
        <label className="text-xs font-semibold text-slate-500">
          Până la (inclusiv)
          <input
            type="date"
            value={d.ends_on}
            min={d.starts_on}
            onChange={(e) => setD({ ...d, ends_on: e.target.value })}
            className="mt-1 w-full rounded-xl border border-card-border px-3 py-2 text-sm bg-white text-slate-800"
          />
        </label>
      </div>

      <div>
        <div className="text-xs font-semibold text-slate-500 mb-1.5">
          Rute <span className="font-normal text-slate-400">(niciuna = toate)</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {ROUTES.map((r) => {
            const key = routeKey(r)
            return (
              <button
                key={key}
                type="button"
                onClick={() => setD({ ...d, routes: toggle(d.routes, key) })}
                className={chip(d.routes.includes(key))}
              >
                {r.label}
              </button>
            )
          })}
        </div>
      </div>

      <div>
        <div className="text-xs font-semibold text-slate-500 mb-1.5 flex items-center justify-between">
          <span>
            Șoferi <span className="font-normal text-slate-400">(niciunul bifat = toți din listă)</span>
          </span>
          {d.driver_ids.length > 0 && (
            <button
              type="button"
              onClick={() => setD({ ...d, driver_ids: [] })}
              className="text-amber-600 font-semibold"
            >
              Debifează
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {visibleDrivers.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setD({ ...d, driver_ids: toggle(d.driver_ids, p.id) })}
              className={chip(d.driver_ids.includes(p.id))}
            >
              {p.username}
            </button>
          ))}
          {visibleDrivers.length === 0 && (
            <span className="text-xs text-slate-400">Niciun șofer pe rutele alese</span>
          )}
        </div>
        {d.driver_ids.some((id) => !visibleDrivers.some((p) => p.id === id)) && (
          <p className="text-xs text-slate-400 mt-1">
            + {d.driver_ids.filter((id) => !visibleDrivers.some((p) => p.id === id)).length} bifați în afara rutelor alese
          </p>
        )}
      </div>

      <p className="text-xs text-slate-500">
        Îl văd: <b>{recipients}</b> {recipients === 1 ? 'șofer' : 'șoferi'}, între {formatDay(d.starts_on || todayMoldova())} și{' '}
        {formatDay(d.ends_on || todayMoldova())}. După ultima zi dispare singur.
      </p>

      {error && <p className="text-sm text-red-500">{error}</p>}

      <div className="flex gap-2">
        <button
          onClick={onDone}
          className="flex-1 py-2.5 rounded-xl border border-card-border text-slate-500 font-semibold text-sm hover:bg-gray-50"
        >
          Anulează
        </button>
        <button
          onClick={submit}
          disabled={save.isPending}
          className="flex-1 py-2.5 rounded-xl bg-amber-500 text-white font-bold text-sm hover:bg-amber-600 disabled:opacity-50"
        >
          {save.isPending ? 'Se salvează…' : initial.id ? 'Salvează' : 'Publică'}
        </button>
      </div>
    </div>
  )
}
