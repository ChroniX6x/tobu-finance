# ToBu Finance – Copilot-Rahmenbedingungen

Für Buchungsvorlagen, Date/Month und AccountActivity gilt ergänzend der [tokenbewusste Ablauf](../docs/agents/token-plan.md), mit [GO-Prompts](../docs/agents/prompts.md). Nur den ausdrücklich freigegebenen Schritt ausführen; §61 verlangt danach A-/Q-Bericht und STOP. Vollständiges initiales Onboarding und Pflichtreviews bleiben erhalten. Quellen gezielt nachladen, keine wiederholten Gesamtdumps. In Cloud-Sessions muss der lokale externe Quellenordner zuerst tatsächlich zugänglich gemacht werden; ohne Pflichtquellen nicht implementieren. Diese Dokumentation ist kein Implementierungs-GO.

Für Buchungsvorlagen V18–V27 nur geänderte Tests und Tests mit betroffener Logik ausführen. Direkte und indirekte Auswirkungen berücksichtigen und die Auswahl im Run belegen. Das Vollgate folgt einmal in V28. [Prüfregel](../docs/agents/leitfaden-vorlagen.md#32-checks-einmal-planen-und-sinnvoll-bündeln).

## Projekt-Überblick

Gemeinsamer Projekteinstieg für alle Agents: [AGENTS.md](../AGENTS.md). Für Datenbankänderungen außerdem [Migrations-Handover](../docs/database/migration-handover.md), [Migrationserstellung](../docs/database/migration-authoring.md) und bei Strukturänderungen [Backup/Recovery](../docs/database/structural-migrations.md) lesen. Run-Berichte bleiben in `docs/agents/runs`; Rohlogs, Screenshots und andere Laufbelege gehören in `../tobu-finance-support/agent-runs/<RUN>/evidence/` und dürfen nicht eingecheckt werden. Beim Run-Abschluss deren `MANIFEST.json` mit Branch, HEAD, Dirty-Status, Checks, Zeit und SHA-256 aktualisieren. Ist das Archiv nicht beschreibbar, nutze nur einen verfügbaren dauerhaften CI-Artefaktspeicher; sonst Evidence-Erfassung als BLOCKED melden und kein Q-PASS behaupten. Verfahren: [Evidence-Archiv](../docs/agents/runs/evidence-archive.md). Diese Regel gilt für Copilot-Implementierer und Reviewer. Keine Secrets, `.env`-Dateien oder Browser-Authdaten archivieren.

ToBu Finance ist eine Haushalts-App mit Angular 21 Frontend (`apps/web/`) und Express.js/Mongoose Backend (`apps/api/`) im npm-Workspace. Befehle vom Repository-Root ausführen; keine App-eigenen Installationen oder Lockdateien anlegen.

- **Frontend:** Angular 21 (zoneless/signal-basiert), NGXS State, PrimeNG v21, Tailwind CSS
- **Backend:** Express.js, Mongoose/MongoDB, Zod-Validierung, JWT-Auth
- **Pfad-Alias:** `@/` → `src/app/`

---

## Prozess-Regeln (kritisch)

### Phasen & Commits
- **Immer nur eine Phase (Baustein) pro Session implementieren** — nie zwei auf einmal ohne explizite Aufforderung
- Jede Phase endet mit einem commit-bereiten Zustand bevor die nächste beginnt
- Nach jeder Phase muss ein **unabhängiges Sub-Agenten-Review** stattfinden (Details siehe Abschnitt Review)
- Bei Unklarheiten oder Designentscheidungen **immer zuerst den User fragen** — nie eigenständig annehmen

### Rückfragen
- Designentscheidungen (Farbe, Layout, UX-Flow, Namensgebung) → immer rückfragen
- Wenn eine Anforderung mehrere Interpretationen hat → rückfragen
- Wenn ein Baustein-Scope unklar ist → Taskliste lesen und Scope bestätigen lassen

---

## Angular Frontend – Coding-Konventionen

### Pflicht bei jeder Komponente
- `ChangeDetectionStrategy.OnPush` immer setzen
- Standalone Components (kein NgModule)
- Signale (`signal()`, `computed()`) für lokalen State — keine direkten Properties
- `select()` Shorthand von NGXS für Store-Selectors
- `inject()` statt Constructor-Parameter für Dependency Injection
- `takeUntilDestroyed()` für alle Subscriptions

### Angular-Features
- Immer neueste Angular-Features nutzen: `@if`, `@for`, `@switch` (keine `*ngIf`, `*ngFor`)
- `input()`, `output()` Signal-API für Component-Inputs/Outputs
- Lazy Loading: `loadComponent` für einzelne Seiten, `loadChildren` für Sub-Route-Dateien

### PrimeNG
- **PrimeNG ist der Standard für UI-Steuerelemente** in der installierten Version. Vor Implementierung und Review neue oder neu gestaltete Screens vollständig einschließlich Unterkomponenten, Zuständen, Menüs und Dialogen abgleichen. Verwendbare Komponenten übernehmen und fachlich oder technisch begründete Ausnahmen dokumentieren. PrimeNG-Direktiven auf nativen Elementen und semantisches HTML für Inhalte verwenden, wo sie passen.
- Änderungen mit grundlegend anderer Darstellung, Navigation oder Bedienung vor Umsetzung gesammelt veranschaulichen und vom Nutzer freigeben lassen. Tastatur, Fokus, responsive Darstellung und beide Themes prüfen. [Verbindliche Projektregel](../AGENTS.md#frontend-component-standard) · [Inventar der Buchungsvorlagen](../docs/agents/buchungsvorlagen-primeng-inventar.md)
- PrimeNG Standalone-Import-Stil (kein PrimeNGModule)
- Für Toasts: `MessageService` aus `primeng/api`, `p-toast` in Shell-Komponente

### Theming – Dark/Light Mode
- Das gekaufte PrimeNG-App-Template und das konfigurierte Theme sind für alle App-Ansichten verbindlich. Vorhandene Shell, Layoutmuster, Komponentenstile, Typografie, Abstände, Icons und semantische Tokens direkt wiederverwenden. Eigenes CSS oder eigene UI auf dokumentierte Lücken begrenzen und mit den vorhandenen Tokens gestalten. Einstieg sind `apps/web/src/app/shell/`, `apps/web/src/assets/layout/` und `apps/web/src/app/app.config.ts`.
- **Immer beide Modi berücksichtigen** — nie nur einen Modus testen/implementieren
- CSS-Klassen aus PrimeNG-Theme-System verwenden: `text-color`, `text-muted-color`, `bg-surface-card`, `border-surface`, `text-primary`
- Keine hardcodierten Hex-Farben oder `text-gray-*` für UI-Elemente — immer semantische Theme-Tokens
- Tailwind nur für Layout/Spacing, semantische Farben via PrimeNG-Tokens

### State (NGXS)
- `provideStates([XyzState])` auf Route-Ebene, nie global in `app.config.ts`
- State-Dateien: `state/xyz.state.ts`, `state/xyz.actions.ts`
- Pattern: `LoadXyz(accountId)` → API-Call → `tap(vm => patchState)` → `catchError` → EMPTY
- `cancelUncompleted: true` bei Load-Actions die häufig neu getriggert werden
- Kein optimistisches Speichern: immer Serverantwort abwarten, dann `ReloadXyz()` + Toast

### Routing
- `accountId` liegt auf dem Grandparent-Route → immer via `pathFromRoot` lesen:
  ```ts
  const accountId = this.route.snapshot.pathFromRoot
    .map(r => r.params['accountId'])
    .find(id => !!id);
  ```
- `data: { breadcrumb: 'Name' }` bei jeder neuen Route setzen

### Layout-Pattern (Desktop/Mobile)
- Desktop: 2-Spalten — sticky Sekundärnavigation links (140-180px) + Inhaltsbereich rechts
- Mobile: `p-accordion` mit `[multiple]="true"` für alle Sektionen
- Breakpoint: `(max-width: 767px)` via `BreakpointObserver`
- Section-IDs folgen dem Muster `{page}-{section}-section` für IntersectionObserver/Scroll

### API-Service
- `API_BASE_URL` Token via `inject(API_BASE_URL)` — nie hardcodierte URLs
- HTTP-Methoden immer typisiert: `this.http.get<ResponseType>(...)`

---

## Datenkonventionen

- **Geldwerte:** immer als `amountMinor` (Integer, Minor Units / Cent) — UI zeigt Euro
- **Monate:** immer als `YYYY-MM` String — API akzeptiert `YYYY-MM`, Backend persistiert als Date (Month-Anchor)
- **Datum/Monat/Buchungstag:** kanonische Umrechnungen (MonthKey, UTC-Monatsanker, BankDate und Träger, `currentMonthKey`) ausschließlich über `@tobu/contracts/calendar`, nie neu implementieren. In `apps/api` und `apps/web` für alle übrige Datums-/Zeitlogik **Luxon** (`DateTime`) verwenden, immer mit expliziter Zone (`{ zone: 'utc' }` bzw. `DateTime.utc()` für Monatsanker und BankDates). Kein `DateTime.fromJSDate()`/`DateTime.now()` ohne Zone, kein lokales `new Date(y, m, d)`, kein `getMonth()`/`getDate()`/`toLocale*` für fachliche Monate oder Buchungstage. Keine zweite Datumsbibliothek. `packages/contracts` nutzt Luxon nur in `calendar.ts` (gleiche gepinnte Version wie die Apps, von `check:contracts` erzwungen); alle anderen Contract-Dateien bleiben zod-only. BankDate ist ein Kalendertag, kein Zeitpunkt, und wird nie lokalisiert. Details: [AGENTS.md](../AGENTS.md) und `docs/architecture/contracts.md`.
- **Backend TypeScript:** Imports mit `.js`-Extension (`import { X } from './file.js'`)
- **IDs:** MongoDB ObjectId als `string` im Frontend

---

## Kompilierung & Qualitätssicherung

### Nach jeder Implementierung prüfen
1. `npm run typecheck` → muss 0 Fehler zeigen
2. `npm run build` → muss 0 Fehler zeigen
3. Bei Template-Fehlern: Angular-Build zeigt mehr als `tsc` allein

---

## Sub-Agenten-Review (nach jeder Phase)

Nach Abschluss einer Phase **muss** ein unabhängiger Sub-Agent-Review stattfinden:

- Sub-Agent bekommt: Baustein-Scope, alle betroffenen Dateien, Konzept-Referenz
- Sub-Agent prüft:
  1. Korrekte Umsetzung der Baustein-Anforderungen
  2. Einhaltung aller Angular-Patterns (OnPush, Standalone, Signals, etc.)
  3. Kompilierbarkeit (TypeScript + Angular Templates)
  4. Dark/Light Mode-Kompatibilität (semantische Theme-Tokens?)
  5. Vollständigkeit des Baustein-Scopes
  6. Übereinstimmung mit dem Konzept
- Gefundene Fehler werden **vor dem Commit** behoben
- Gesamturteil: ✅ Bereit für Commit / ⚠️ Kleinere Fixes / ❌ Kritische Fehler

---

## Konzept- & Implementierungsdokumente

- Konzept Planung-Page: `apps/api/docs/impl_doc/planning/to_bu_planung_page_konzept_v_1.md`
- Taskliste Planung-Page: `apps/api/docs/impl_doc/planning/ToBu_Planung_Taskliste_Agent_Ready.md`
- Referenz-Implementierung Layout: `apps/web/src/app/accounts/account-management/master-data/master-data-page.component.ts`
- Referenz-Implementierung State: `apps/web/src/app/accounts/account-management/master-data/state/master-data-page.state.ts`
