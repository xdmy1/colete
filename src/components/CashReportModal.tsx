import type { Parcel } from '../lib/types'
import { formatPrice } from '../lib/utils'
import {
  type DriverReport,
  type Money,
  type ReportGroup,
  type ReportSection,
  emptyMoney,
  isEmptyMoney,
  moneyText,
  weekStart,
} from '../lib/cashReport'
import { exportCashReportToExcel } from '../lib/exportExcel'

const PAY_LABEL: Record<string, string> = { paid: 'achitat', cod: 'COD', transfer: 'transfer' }
const PAY_CLASS: Record<string, string> = {
  paid: 'bg-blue-50 text-blue-600 border-blue-200',
  cod: 'bg-amber-50 text-amber-700 border-amber-200',
  transfer: 'bg-purple-50 text-purple-600 border-purple-200',
}

function ParcelRow({ p }: { p: Parcel }) {
  const pay = p.payment_status || 'cod'
  return (
    <div className="px-4 py-2.5 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="font-bold text-slate-800 text-sm">{p.human_id}</span>
          <span className="text-[10px] text-slate-400">{p.origin_code}→{p.delivery_destination}</span>
          <span className={`text-[10px] px-1.5 py-0.5 rounded-full border font-semibold ${PAY_CLASS[pay] ?? PAY_CLASS.cod}`}>
            {PAY_LABEL[pay] ?? pay}
          </span>
          {p.status === 'delivered' && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full border font-semibold bg-pill-green-bg text-emerald-700 border-pill-green-border">
              livrat
            </span>
          )}
        </div>
        <div className="text-xs text-slate-400 truncate">
          {p.payment_status === 'paid' ? p.sender_details.name : p.receiver_details.name}
        </div>
      </div>
      <span className="text-sm font-bold text-emerald-700 whitespace-nowrap">
        {p.paid_mdl_amount ? `${Number(p.paid_mdl_amount).toFixed(0)} MDL` : formatPrice(p.price, p.currency)}
      </span>
    </div>
  )
}

function Group({ title, g }: { title: string; g: ReportGroup }) {
  if (g.items.length === 0) return null
  const split = [
    !isEmptyMoney(g.paid) && `achitat ${moneyText(g.paid)}`,
    !isEmptyMoney(g.cod) && `COD ${moneyText(g.cod)}`,
    !isEmptyMoney(g.transfer) && `transfer ${moneyText(g.transfer)}`,
  ].filter(Boolean)
  return (
    <div>
      <div className="px-4 pt-2.5 pb-1 flex items-center justify-between gap-3">
        <span className="text-[11px] font-semibold text-slate-500">
          {title} · {g.items.length}
        </span>
        <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">{moneyText(g.total)}</span>
      </div>
      <div className="divide-y divide-card-border">
        {g.items.map((p) => <ParcelRow key={p.id} p={p} />)}
      </div>
      {split.length > 0 && (
        <p className="px-4 py-2 text-[11px] text-slate-500 border-t border-card-border">{split.join(' · ')}</p>
      )}
    </div>
  )
}

function Section({ title, s }: { title: string; s: ReportSection }) {
  return (
    <div>
      <div className="px-4 py-2 bg-slate-50 border-y border-card-border flex items-center justify-between gap-3">
        <span className="text-xs font-bold text-slate-600 uppercase tracking-wide">
          {title} · {s.count}
        </span>
        <span className="text-xs font-bold text-slate-700 whitespace-nowrap">{moneyText(s.total)}</span>
      </div>
      {s.count === 0 ? (
        <p className="px-4 py-3 text-xs text-slate-400">Niciun colet.</p>
      ) : (
        <>
          <Group title="Livrate săptămâna aceasta" g={s.delivered} />
          <Group title="Înregistrate, încă nelivrate (și cele de azi)" g={s.open} />
        </>
      )}
    </div>
  )
}

function DriverBlock({ r, name }: { r: DriverReport; name?: string }) {
  return (
    <div className="rounded-2xl border border-card-border overflow-hidden">
      {name && (
        <div className="bg-blue-50 border-b border-blue-100 px-4 py-2.5 flex items-center justify-between gap-3">
          <span className="font-bold text-blue-800 text-sm">{name}</span>
          <span className="text-xs font-bold text-blue-700 whitespace-nowrap">{moneyText(r.total)}</span>
        </div>
      )}
      <Section title="Spre MD (oriunde → MD)" s={r.toMd} />
      <Section title="Din MD (MD → oriunde)" s={r.fromMd} />
    </div>
  )
}

export default function CashReportModal({
  reports,
  isLoading,
  driverName,
  single,
  excelFilename,
  onClose,
}: {
  reports: DriverReport[]
  isLoading: boolean
  /** Admin: numele fiecărui om. Lipsă = raportul șoferului (un singur om). */
  driverName?: (id: string) => string
  single?: boolean
  excelFilename?: string
  onClose: () => void
}) {
  const start = weekStart()
  const grand: Money = emptyMoney()
  for (const r of reports) {
    grand.gbp += r.total.gbp
    grand.eur += r.total.eur
    grand.mdl += r.total.mdl
  }
  const nameOf = (id: string) => (driverName ? driverName(id) : 'Șofer')

  return (
    <div className="fixed inset-0 bg-black/30 backdrop-blur-sm z-40 flex items-end sm:items-center justify-center">
      <div className="bg-white w-full max-w-lg rounded-t-3xl sm:rounded-3xl max-h-[90vh] flex flex-col border border-card-border">
        <div className="flex items-center justify-between px-5 py-4 border-b border-card-border shrink-0">
          <div>
            <h2 className="text-lg font-extrabold text-slate-800">Dare de seamă</h2>
            <p className="text-xs text-slate-400">
              Săptămâna aceasta (de luni {start.toLocaleDateString('ro-RO', { day: '2-digit', month: '2-digit' })}), inclusiv azi
            </p>
          </div>
          <div className="flex items-center gap-2">
            {reports.length > 0 && (
              <button
                onClick={() =>
                  exportCashReportToExcel(
                    reports.map((r) => ({
                      driverName: nameOf(r.driverId),
                      items: [
                        ...r.toMd.delivered.items, ...r.toMd.open.items,
                        ...r.fromMd.delivered.items, ...r.fromMd.open.items,
                      ],
                      sections: [
                        { label: 'Spre MD — livrate', items: r.toMd.delivered.items },
                        { label: 'Spre MD — înregistrate, nelivrate', items: r.toMd.open.items },
                        { label: 'Din MD — livrate', items: r.fromMd.delivered.items },
                        { label: 'Din MD — înregistrate, nelivrate', items: r.fromMd.open.items },
                      ].filter((x) => x.items.length > 0),
                      gbp: r.total.gbp,
                      eur: r.total.eur,
                      mdl: r.total.mdl,
                    })),
                    excelFilename,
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
        <div className="overflow-y-auto px-5 py-4 space-y-5">
          {isLoading ? (
            <p className="text-center text-slate-400 py-8">Se încarcă…</p>
          ) : reports.length === 0 ? (
            <p className="text-center text-slate-400 py-8">Niciun colet săptămâna aceasta.</p>
          ) : (
            <>
              {reports.map((r) => (
                <DriverBlock key={r.driverId} r={r} name={single ? undefined : nameOf(r.driverId)} />
              ))}
              {!single && (
                <div className="rounded-2xl bg-slate-800 px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-sm font-bold text-white">Total general</span>
                  <span className="text-sm font-bold text-white text-right">{moneyText(grand)}</span>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
