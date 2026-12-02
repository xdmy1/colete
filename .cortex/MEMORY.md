# colete.davo.md — codebase map

## Add parcel wizard / manual price
- `src/components/AddParcelWizard/StepDetails.tsx` — weight, price (AUTO vs manual), payment. Turning AUTO off opens the "De ce modifici prețul?" modal; reason chips are an inline array there (telefon, volum, monitor / TV, laptop, colectare domiciliu). Manual price requires a reason.
- `src/components/AddParcelWizard/StepConfirm.tsx` — summary, shows "Motiv preț".
- The reason is `price_note`, stored inside `receiver_details` jsonb (no own column) — see `src/hooks/useParcels.ts` (~line 360), `src/lib/types.ts`.
- Reason is displayed in `src/pages/DriverHome.tsx`, `AdminDashboard.tsx`, `Archive.tsx`, and exported in `src/lib/exportExcel.ts` ("Motiv preț").
- UI is Romanian only (no i18n files).

## Server API / data storage
- `api/admin-drivers.ts` — the ONLY server function (service role); POST `{action, ...}`. Driver create/update/delete + announcements. Everything except `announcements_mine` requires role=admin.
- Client calls it via `invokeAdminApi` (exported from `src/hooks/useParcels.ts`); a 401 signs the user out.
- DB tables: profiles, driver_route_ranges, parcels, clients, client_addresses. No DDL possible from Cortex — for new data without a table, use a JSON file in Storage via the API.
- `api/` is NOT covered by `npx tsc -b` (tsconfig includes only src); old code there has supabase generic type errors if checked standalone.

## Driver announcements (Anunțuri)
- Stored as `announcements.json` in private Storage bucket `announcements` (auto-created on first save) by `api/admin-drivers.ts` (actions announcements_list/save/delete/mine).
- Target: `driver_ids` (empty = all drivers) and `routes` like 'MD>BE' (empty = all; matched against driver_route_ranges). Active `starts_on`..`ends_on` inclusive, Europe/Chisinau date — expires by itself.
- `src/hooks/useAnnouncements.ts` — types + react-query hooks.
- `src/components/AnnouncementsModal.tsx` — admin UI (button "Anunțuri" in AdminDashboard header): routes chips narrow the driver list, driver chips, period, edit/copy/delete, status Activ/Programat/Expirat.
- `src/components/DriverAnnouncements.tsx` — banner at top of DriverHome; "Am citit" collapses it (localStorage `colete-ann-read:<userId>`).
