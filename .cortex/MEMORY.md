# colete.davo.md — codebase map

## Add parcel wizard / manual price
- `src/components/AddParcelWizard/StepDetails.tsx` — weight, price (AUTO vs manual), payment. Turning AUTO off opens the "De ce modifici prețul?" modal; reason chips are an inline array there (telefon, volum, monitor / TV, laptop, colectare domiciliu). Manual price requires a reason.
- `src/components/AddParcelWizard/StepConfirm.tsx` — summary, shows "Motiv preț".
- The reason is `price_note`, stored inside `receiver_details` jsonb (no own column) — see `src/hooks/useParcels.ts` (~line 360), `src/lib/types.ts`.
- Reason is displayed in `src/pages/DriverHome.tsx`, `AdminDashboard.tsx`, `Archive.tsx`, and exported in `src/lib/exportExcel.ts` ("Motiv preț").
- UI is Romanian only (no i18n files).

## Server API / data storage
- `api/admin-drivers.ts` — the ONLY server function (service role); POST `{action, ...}`. Driver create/update/delete + announcements + `cash_report`. Everything except `announcements_mine` and `cash_report` requires role=admin.
- Parcels RLS: a driver can only SELECT/UPDATE rows where driver_id = self (transferred-away parcels are invisible to him) — use the API when a driver needs more.
- parcels columns: NO creator/holder/outlier columns. `driver_id` = current holder (transfer changes it and adds label 'L'). Creator = `receiver_details.creator_driver_id` (set on insert since Dec 2026), else prefix of `photo_urls[0]` (`<driverId>/<week>/…`, every parcel has photos), else driver_id.
- Client calls it via `invokeAdminApi` (exported from `src/hooks/useParcels.ts`); a 401 signs the user out.
- DB tables: profiles, driver_route_ranges, parcels, clients, client_addresses. No DDL possible from Cortex — for new data without a table, use a JSON file in Storage via the API.
- `api/` is NOT covered by `npx tsc -b` (tsconfig includes only src); old code there has supabase generic type errors if checked standalone.

## Driver announcements (Anunțuri)
- Stored as `announcements.json` in private Storage bucket `announcements` (auto-created on first save) by `api/admin-drivers.ts` (actions announcements_list/save/delete/mine).
- Target: `driver_ids` (empty = all drivers) and `routes` like 'MD>BE' (empty = all; matched against driver_route_ranges). Active `starts_on`..`ends_on` inclusive, Europe/Chisinau date — expires by itself.
- `src/hooks/useAnnouncements.ts` — types + react-query hooks.
- `src/components/AnnouncementsModal.tsx` — admin UI (button "Anunțuri" in AdminDashboard header): routes chips narrow the driver list, driver chips, period, edit/copy/delete, status Activ/Programat/Expirat.
- `src/components/DriverAnnouncements.tsx` — banner at top of DriverHome; "Am citit" collapses it (localStorage `colete-ann-read:<userId>`).

## Dare de seamă („$” button, admin + driver)
- `src/lib/cashReport.ts` — per-driver report logic: section 1 „Colectat și achitat” (payment_status='paid', creator = driver, created in period); section 2 „De încasat la livrare (COD)” (payment_status='cod', driver_id = driver; created/delivered in period or still open). COD counts as încasat when status='delivered' && cash_collected. Sums per currency (GBP/EUR/MDL when paid_mdl_amount), never added together; `isPriceOutlier` parcels shown but excluded. `creatorOf` mirrors `parcelCreator` in the API.
- `src/components/CashReportModal.tsx` — self-contained: driver selector (admin, „Toți șoferii”), period from/to (default Monday..today), fetches via `useCashReport({start,end})`, Excel, admin link „exclude din sume”.
- `useCashReport` / `useSetPriceOutlier` in `src/hooks/useParcels.ts`; data via API action `cash_report` (paginated 1000; driver gets only his own parcels). Outlier flag lives in `receiver_details.is_price_outlier`.
- Excel: `exportCashReportToExcel` in `src/lib/exportExcel.ts` (columns Nr, Expeditor, Destinatar, Sumă, Monedă, Status, Notă).
