import { useState } from 'react'
import type { Parcel } from '../lib/types'
import { useCashReport, useSetPriceOutlier } from '../hooks/useParcels'
import {
  type DriverReport,
  type Money,
  amountOf,
  buildCashReport,
  isCodCollected,
  isPriceOutlier,
  moneyText,
  parcelStatusText,
  periodBounds,
  sumMoney,
  toDateInput,
  weekStart,
} from '../lib/cashReport'
import { exportCashReportToExcel } from '../lib/exportExcel'

type Person = { id: string; username: string }

function ParcelRow({ p, onToggleOutlier }: { p: Parcel; onToggleOutlier?: (p: Parcel) => void }) {
  const outlier = isPriceOutlier(p)
  const amount = amountOf(p)
  const cod = p.payment_status === 'cod'
  const done = cod ? isCodCollected(p) : true
  return (
    <div className="px-4 py-2.5 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="font-bold text-slate-800 text-sm">{p.human_id}</span>
          <span
            className={`text-[10px] px-1.5 py-0.5 rounded-full border font-semibold ${
              cod
                ? done
                  ? 'bg-pill-green-bg text-emerald-700 border-pill-green-border'
                  : 'bg-amber-50 text-amber-700 border-amber-200'
                : 'bg-blue-50 text-blue-600 border-blue-200'
            }`}
          >
            {parcelStatusText(p)}
          </span>
          {outlier && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full border font-semibold bg-slate-100 text-slate-500 border-slate-200">
              preț atipic · exclus
            </span>
          )}
        </div>
        <div className="text-xs text-slate-500 truncate">
          {p.sender_details.name || '—'} → {p.receiver_details.name || '—'}
        </div>
      </div>
      <div className="flex flex-col items-end gap-0.5 shrink-0">
        <span
          className={`text-sm font-bold whitespace-nowrap ${
            outlier ? 'line-through text-slate-400' : done ? 'text-emerald-700' : 'text-amber-700'
          }`}
        >
          {amount.value.toFixed(amount.currency === 'MDL' ? 0 : 2)} {amount.currency}
        </span>
        {onToggleOutlier && (
          <button
            onClick={() => onToggleOutlier(p)}
            className="text-[10px] text-slate-400 hover:text-slate-600 underline"
          >
            {outlier ? 'include în sume' : 'exclude din sume'}
          </button>
        )}
      </div>
    </div>
  )
}

function Section({
  title,
  items,
  totals,
  onToggleOutlier,
}: {
  title: string
  items: Parcel[]
  totals: { label: string; m: Money }[]
  onToggleOutlier?: (p: Parcel) => void
}) {
  return (
    <div>
      <div className="px-4 py-2 bg-slate-50 border-y border-card-border">
        <span className="text-xs font-bold text-slate-600 uppercase tracking-wide">
          {title} · {items.length}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="px-4 py-3 text-xs text-slate-400">Niciun colet.</p>
      ) : (
        <>
          <div className="divide-y divide-card-border">
            {items.map((p) => <ParcelRow key={p.id} p={p} onToggleOutlier={onToggleOutlier} />)}
          </div>
          <div className="px-4 py-2 border-t border-card-border space-y-0.5">
            {totals.map((t) => (
              <div key={t.label} className="flex items-center justify-between gap-3 text-[11px] font-semibold text-slate-600">
                <span>{t.label}</span>
                <span className="whitespace-nowrap">{moneyText(t.m)}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function DriverBlock({
  r,
  name,
  onToggleOutlier,
}: {
  r: DriverReport
  name: string
  onToggleOutlier?: (p: Parcel) => void
}) {
  return (
    <div className="rounded-2xl border border-card-border overflow-hidden">
      <div className="bg-blue-50 border-b border-blue-100 px-4 py-2.5 space-y-0.5">
        <div className="font-bold text-blue-800 text-sm">{name}</div>
        <div className="flex items-center justify-between gap-3 text-xs font-semibold text-blue-700">
          <span>Încasat</span>
          <span className="whitespace-nowrap">{moneyText(r.received)}</span>
        </div>
        <div className="flex items-center justify-between gap-3 text-xs font-semibold text-amber-700">
          <span>De încasat (COD)</span>
          <span className="whitespace-nowrap">{moneyText(r.codPending)}</span>
        </div>
      </div>
      <Section
        title="1. Colectat și achitat"
        items={r.collected}
        totals={[{ label: 'Încasat (achitat)', m: r.collectedTotal }]}
        onToggleOutlier={onToggleOutlier}
      />
      <Section
        title="2. De încasat la livrare (COD)"
        items={r.cod}
        totals={[
          { label: 'Încasat la livrare', m: r.codCollected },
          { label: 'Rămas de încasat', m: r.codPending },
          { label: 'Total COD', m: sumMoney(r.codCollected, r.codPending) },
        ]}
        onToggleOutlier={onToggleOutlier}
      />
    </div>
  )
}

export default function CashReportModal({
  people,
  selfId,
  isAdmin,
  excludedDestinations,
  excelFilename,
  onClose,
}: {
  /** Pe cine se poate face raportul (admin: toți; șofer: doar el). */
  people: Person[]
  /** Șoferul logat — fără selector, doar raportul lui. */
  selfId?: string
  isAdmin?: boolean
  excludedDestinations?: string[] | null
  excelFilename?: string
  onClose: () => void
}) {
  const [from, setFrom] = useState(() => toDateInput(weekStart()))
  const [to, setTo] = useState(() => toDateInput(new Date()))
  const [who, setWho] = useState<string>(selfId ?? 'all')
  const validPeriod = !!from && !!to && from <= to
  const { start, end } = periodBounds(validPeriod ? from : toDateInput(weekStart()), validPeriod ? to : toDateInput(new Date()))

  const query = useCashReport({ start, end, excludedDestinations, enabled: validPeriod })
  const setOutlier = useSetPriceOutlier()

  const nameOf = (id: string) => people.find((p) => p.id === id)?.username || 'Necunoscut'
  const ids = selfId ? [selfId] : who === 'all' ? people.map((p) => p.id) : [who]
  const reports = buildCashReport(query.data ?? [], start, end, ids, nameOf).filter(
    // „Toți”: doar cei care au ceva în perioadă
    (r) => ids.length === 1 || r.collected.length > 0 || r.cod.length > 0,
  )
  const grandReceived = sumMoney(...reports.map((r) => r.received))
  const grandPending = sumMoney(...reports.map((r) => r.codPending))
  const onToggleOutlier = isAdmin
    ? (p: Parcel) => setOutlier.mutate({ parcel: p, outlier: !isPriceOutlier(p) })
    : undefined

  const fileName =
    excelFilename ??
    `dare_de_seama_${who === 'all' || selfId ? (selfId ? nameOf(selfId) : 'toti') : nameOf(who)}_${from}_${to}.xlsx`

  return (
    <div className="fixed inset-0 bg-black/30 backdrop-blur-sm z-40 flex items-end sm:items-center justify-center">
      <div className="bg-white w-full max-w-lg rounded-t-3xl sm:rounded-3xl max-h-[90vh] flex flex-col border border-card-border">
        <div className="px-5 py-4 border-b border-card-border shrink-0 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-extrabold text-slate-800">Dare de seamă</h2>
              <p className="text-xs text-slate-400">Pe șofer · sume pe monedă, nu se adună între ele</p>
            </div>
            <div className="flex items-center gap-2">
              {reports.length > 0 && (
                <button
                  onClick={() =>
                    exportCashReportToExcel(
                      reports.map((r) => ({
                        driverName: nameOf(r.driverId),
                        items: [...r.collected, ...r.cod],
                        sections: [
                          {
                            label: '1. Colectat și achitat',
                            items: r.collected,
                            summary: [{ label: 'Încasat (achitat):', value: moneyText(r.collectedTotal) }],
                          },
                          {
                            label: '2. De încasat la livrare (COD)',
                            items: r.cod,
                            summary: [
                              { label: 'Încasat la livrare:', value: moneyText(r.codCollected) },
                              { label: 'Rămas de încasat:', value: moneyText(r.codPending) },
                            ],
                          },
                        ],
                        totals: [
                          { label: `Încasat ${nameOf(r.driverId)}:`, value: moneyText(r.received) },
                          { label: `De încasat (COD) ${nameOf(r.driverId)}:`, value: moneyText(r.codPending) },
                        ],
                        gbp: r.received.gbp,
                        eur: r.received.eur,
                        mdl: r.received.mdl,
                      })),
                      fileName,
                    )
                  }
                  className="flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold text-blue-600 border border-blue-200 hover:bg-blue-50 transition-colors"
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                  Excel
                </button>
              )}
              <button
                onClick={onClose}
                className="w-9 h-9 flex items-center justify-center rounded-full border border-card-border text-slate-400 hover:text-slate-600 hover:bg-gray-50"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {!selfId && (
              <select
                value={who}
                onChange={(e) => setWho(e.target.value)}
                className="px-2 py-1.5 rounded-lg border border-card-border bg-white text-slate-700"
              >
                <option value="all">Toți șoferii</option>
                {[...people]
                  .sort((a, b) => a.username.localeCompare(b.username))
                  .map((p) => (
                    <option key={p.id} value={p.id}>{p.username}</option>
                  ))}
              </select>
            )}
            <label className="flex items-center gap-1 text-slate-500">
              de la
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="px-2 py-1 rounded-lg border border-card-border text-slate-700"
              />
            </label>
            <label className="flex items-center gap-1 text-slate-500">
              până la
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="px-2 py-1 rounded-lg border border-card-border text-slate-700"
              />
            </label>
          </div>
        </div>
        <div className="overflow-y-auto px-5 py-4 space-y-5">
          {!validPeriod ? (
            <p className="text-center text-slate-400 py-8">Alege perioada (de la … până la …).</p>
          ) : query.isLoading ? (
            <p className="text-center text-slate-400 py-8">Se încarcă…</p>
          ) : query.isError ? (
            <p className="text-center text-red-500 py-8">{(query.error as Error).message}</p>
          ) : reports.length === 0 ? (
            <p className="text-center text-slate-400 py-8">Niciun colet în perioada aleasă.</p>
          ) : (
            <>
              {reports.map((r) => (
                <DriverBlock key={r.driverId} r={r} name={nameOf(r.driverId)} onToggleOutlier={onToggleOutlier} />
              ))}
              {reports.length > 1 && (
                <div className="rounded-2xl bg-slate-800 px-4 py-3 space-y-1">
                  <div className="flex items-center justify-between gap-3 text-sm font-bold text-white">
                    <span>Total încasat</span>
                    <span className="text-right">{moneyText(grandReceived)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3 text-sm font-bold text-amber-200">
                    <span>Total de încasat (COD)</span>
                    <span className="text-right">{moneyText(grandPending)}</span>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
