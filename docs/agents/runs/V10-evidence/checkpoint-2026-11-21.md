# V10-Prozesscheckpoint – 2026-11-21

## Geprüfter Stand

- Branch: `feature/recurrences_2`
- HEAD: `6cbbc87a22322e6c9d443fa2b5bcc4cb66177c2d`
- Arbeitsbaum: dirty; V09- und frühere Nutzeränderungen bleiben erhalten. Keine Commits erstellt.
- V09 bleibt separat ohne ReplicaSet-/Realbrowser-/Full-Gate-Abnahme.

## Bis zum Checkpoint umgesetzt und geprüft

- V10-Konto-Leseendpunkt, Contracts/OpenAPI, UI-Unteransicht, Filter-/URL-/Pagination-State und isolierte Testfälle umgesetzt.
- Unabhängiger erster V10-Review fand drei bestätigte Punkte: Parent-ID-Gleichheit, URL-Schemafehler beendete Stream, fehlende Filterchips/Zeileninteraktion. Korrekturen sind im Dirty-Arbeitsbaum vorhanden; ein zweiter unabhängiger Review steht aus.
- `typecheck`: PASS nach den letzten UI- und Mock-Teständerungen.
- `format:check`, `lint`: PASS vor den allerletzten E2E-Mock-Änderungen; seitdem nur die beiden E2E-Testdateien angepasst und Prettier auf sie ausgeführt.
- `test:api`: 55/55 PASS.
- `test:web`: 41/41 PASS.
- `check:contracts`: PASS, 54 Routen abgedeckt.
- `build:web`: PASS mit bestehenden Bundle-/SCSS-/CommonJS-/optionale Stylesheet-Warnungen.
- `check:workspace`: PASS.
- Erster vollständiger Mock-E2E-Lauf: 179/184 bestanden. Vier Fehlschläge betrafen doppelte Accessible-Namen für „Buchungen“; nach eindeutiger Benennung der inneren Ansicht als „Transaktionen“ bestanden die betreffenden bestehenden Tests gezielt. Ein weiterer Fehler im Overview-Test (JSON parse) trat im parallelen Lauf auf und war im sequenziellen gezielten Wiederholungslauf nicht reproduzierbar.
- Gezielte E2E-Wiederholung: 21/22 bestanden; die drei `account-overview`- und sieben `transactions-page`-Tests bestanden. Der V10-Mock-Browsertest scheitert weiterhin, weil die Vorlagenansicht nicht freigegeben wird.

## Blocker und Diagnose

Beim V10-Mock-Browsertest wird `/api/accounts/<id>/recurrence-availability` mit HTTP 200 und dem erwarteten JSON `{ implemented:false, enabled:false, accountEntryEnabled:false, autoEnsureEnabled:false, listEnabled:true }` beantwortet. Trotzdem zeigt die Account-Shell den Fehler „Abgleich aktueller Buchungsvorlagen nicht vollständig bestätigt“ und die `TransactionsPage` zeigt die Vorlagenansicht nicht. Damit sind Resolver-Ergebnis und freigegebene UI nicht konsistent mit der beobachteten gültigen Antwort. Der eigentliche Fehlerpfad wurde noch nicht nachgewiesen.

Der Fehler blieb nach zwei gezielten Testkorrekturen bestehen (präziser Inline-Fehler-Selektor; `listEnabled` als explizite Fixture-Option). Es wurde kein weiteres Gate gestartet. Docker-CLI ist weiterhin nicht vorhanden; ReplicaSet-Integration, Realbrowser-API und `quality:full` bleiben blockiert und wurden für V10 nicht als PASS gewertet.

## Vorgeschlagener nächster Schritt

Ein einzelner gezielter Diagnose-Durchlauf ohne breites Gate: im Test den tatsächlichen Resolver-Rückgabewert, den gefundenen `ActivatedRoute`-Datenknoten und etwaige `pageerror`/HTTP-Fehler protokollieren. Damit ist feststellbar, ob die Abweichung im Resolver/Schema, in der Route-Datenhierarchie oder in der Testanwendung entsteht. Danach genau eine gebündelte Korrektur und nur den V10-Mock-Browsertest plus betroffene Typprüfung ausführen. Falls das den Fehlerpfad nicht eindeutig auflöst, vor jeder weiteren Schleife erneut abstimmen.

## Status

Keine Abnahmebehauptung: A-V10 und Q-V10 sind **nicht PASS**. Offene Arbeit: Diagnose und Fix für Resolver/UI-Availability, unabhängige Nachprüfung der Review-Fixes, aktualisierte zielgerichtete E2E-Prüfung, Docker-abhängige Tests sowie vorgeschriebene Full-Gate-Prüfung, falls Docker verfügbar wird.

## Ergänzende Diagnose nach GO – 2026-11-21

Der vereinbarte einzelne Resolver-Diagnoselauf identifizierte die erste Abweichung: Das Angular-Vite-Dependency-Cache-Bundle enthielt noch die alte `RecurrenceAvailabilitySchema` ohne `listEnabled`. Die tatsächliche Availability-Antwort war gültig, der veraltete Vite-Prebundle warf jedoch `ZodError: Unrecognized key: listEnabled`; die Resolver-Fangbehandlung setzte daraufhin `state: failed` und `listEnabled: false`. `npm exec --workspace=@tobu/web -- ng cache clean` entfernte nur den generierten Angular-Cache. Danach wurden Resolver und Vorlagen-Unteransicht aktiv. Temporäre Service-/Browser-Diagnoselogs wurden wieder entfernt.

Der erneute Einzeltest gelangt jetzt bis zur Listenzeile, scheitert aber an einem zweiten Befund: Angular/NGXS-State enthält das Listenelement vollständig (`pendingCount: 2`, `openTaskCount: 1`, `nextDue: 2026-12`, Betrag `85000`), während `innerText`/`textContent` der DOM-Elemente `.item-amount`, `.item-due` und `.item-counts` leer sind. Titel, Kategorie und Intervall werden angezeigt. Dieser Template-/DOM-Bindungsfehler ist noch nicht diagnostiziert. Daher weiterhin kein V10-Mock-E2E-PASS und keine A-/Q-Abnahme.

Der Resolver-Checkpoint ist damit abgeschlossen; ein weiterer gezielter Diagnose-/Fixlauf wäre eine neue Schleife für den DOM-Bindungsbefund. Docker fehlt weiterhin, somit bleiben isolierte ReplicaSet-/Realbrowser-/Full-Gate-Nachweise offen. Vor einem weiteren kostspieligen Lauf ist eine Prozessentscheidung des Nutzers erforderlich.

## Fortsetzung nach GO – UI-Findings behoben und aktueller Stand

Der spätere GO setzt den obigen Prozess-STOP fort. Das veraltete Angular-Vite-Prebundle wurde nur im generierten Cache entfernt; danach funktionierte die Availability-Freigabe. CurrencyPipe-/Locale- und Filter-Query-Befunde wurden behoben. Der gezielte V10-Mock-Browserlauf bestand anschließend.

Der unabhängige Review fand danach noch die fehlende Zeilenaktion gemäß UI 0B.2. Sie wurde als native, tastaturbedienbare `details`-Aktion „Aktionen für …“ mit „Details anzeigen“ umgesetzt. Zusätzlich wurde die neue Listen-SCSS unter das Angular-Komponentenbudget gekürzt. Der vollständige Chromium-Mocklauf bestand mit 184/184. Eine ergänzte isolierte Angular-Komponentenspezifikation prüft URL-Filter, Filterchipentfernung und NGXS-Selectoren; `test:web` besteht aktuell mit 43/43. Ein unabhängiger Schlussreview fand keine bestätigten Code-Findings.

**Aktueller V10-Status:** A-V10 und Q-V10 bleiben **nicht PASS**, da `test:integration`, `test:replica`, `e2e:real` und `quality:full` mangels installierter Docker-CLI nicht ausgeführt werden konnten. Die tatsächliche Dirty-Arbeitsbaumprüfung bestätigt Branch `feature/recurrences_2`, HEAD `6cbbc87a22322e6c9d443fa2b5bcc4cb66177c2d`; keine Commits, kein Reset/Stash/Rebase/Push. Die genauen Belege stehen in `V10-evidence/checks.md` und `V10-evidence/final-review.md`. V09 bleibt separat ohne Docker-/Full-Gate-Abnahme.

## Fortsetzung nach Nutzerhinweis „wenn noch was fehlt bitte fortsetzen“

Docker-Verfügbarkeit erneut read-only geprüft: keine Docker- oder Podman-CLI, kein erwarteter Docker-Installationspfad und kein laufender Docker-Dienst gefunden. Der WSL-Check wird von Windows mit `Wsl/E_ACCESSDENIED` abgewiesen. Keine Containerinstallation, WSL-Konfigurationsänderung oder Datenbank-Alternative vorgenommen. Damit bleiben ausschließlich die isolierte Docker-abhängige V10-Laufzeitabnahme und die Performance-/Indexprüfung offen; Details siehe `V10-evidence/checks.md`.

## Full-Gate nach verfügbarer Docker-Engine – Prozesscheckpoint

Der Nutzer bestätigte, dass seine Docker-Prüfkommandos Werte liefern. Die frühere Abwesenheit galt nur für die Sandbox-PATH-Auflösung; der Per-User-Pfad `C:\Users\hoffm\AppData\Local\Programs\DockerDesktop\resources\bin\docker.exe` ist außerhalb davon erreichbar. Engine 29.9.2, Linux-Backend und Compose 5.6.0 antworteten.

`npm.cmd run quality:full` lief gegen Branch `feature/recurrences_2`, HEAD `6cbbc87a22322e6c9d443fa2b5bcc4cb66177c2d`, dirty, Node 24.13.1. Workspace-, Format-, Lint-, Typecheck-, Contract-, Build-, Tooling-, API-, Web-, Mock-E2E- und ReplicaSet-Schritte bestanden. Das Full-Gate stoppte bei `test:integration`: 218 Tests, 188 bestanden, 20 fehlgeschlagen, 10 abgebrochen. `test-results/quality.json` enthält die Gatefolge und den Dirty-Status. `e2e:real`, Lifecycle und Artefaktprüfungen wurden vom Gate nicht gestartet.

### Read-only Diagnose des Integrationsergebnisses

- **V10 bestätigt:** `apps/api/tests/integration/recurrence-v10-list.test.mjs` versucht, eine zweite Transaction mit identischem `{ recurrenceId, occurrenceKey }` unter `provenance.currentAssignment` zu speichern. Der tatsächliche Unique-Index blockt dies mit `E11000`; damit kann der vorgesehene Konfliktbeleg nicht entstehen. Wahrscheinliche Korrektur wäre ein eindeutiger belegter Slot ohne zugehörige Occurrence, nicht die Verletzung des Indexes.
- **V09 bestätigt, Ursache offen:** die Testassertion erwartet ein BSON-ObjectId unter `trigger.initiatedByUserId`, der rohe Datenbankwert ist eine String-ID. `system-actor.ts` und der zentrale Contract führen die geprüfte Identität als validierte String-ID. Vor einer Änderung muss die aktuelle BSON-Validator-/Writer-Erwartung abgeglichen werden.
- **Weitere Gatefehler:** mehrere Integrationstestgruppen hatten 120–300-s-Timeouts, `ECONNRESET`/`ECONNREFUSED`, abgebrochene Subtests und „Source changed during restore verification“. Es ist plausibel, aber nicht nachgewiesen, dass parallele Docker-/API-Prozesse die Laufzeit verschärft haben; manche Fehler könnten unabhängige Altbefunde sein. E06 10k Route-/Explain-Test und viele andere Gruppen bestanden.
- **Containerbestand:** nach Cleanup war ein bereits 27 Stunden laufender `tobu-test-79c33728-8395-4578-96e0-d484e105ec49` übrig. Der Lauf hat ihn nicht erstellt; er wurde aus Vorsicht nicht entfernt.

### Verbindlicher nächster Schritt

Dies ist der erste fehlgeschlagene Full-Gate-Lauf in dieser Fortsetzung, aber mehrere kostspielige Folgeprüfungen sind absehbar und Befunde liegen in V09/V10 sowie Infrastrukturtests. Repository-Regel verlangt deshalb vor der nächsten Test-/Implementierungsschleife einen Prozesscheckpoint mit Nutzerentscheidung. Bis dahin keine Änderungen und keine weiteren Tests.

**Empfohlener Ansatz:** zunächst die Integrationsergebnisse in einem eng begrenzten, gebündelten Diagnose-/Fixplan ordnen: V10-Fixture gültig machen; den V09 BSON-/Contract-Befund abgleichen; die Timeout-/Restorefehler über explizit reduzierte Integrationstestparallelität und je betroffene Datei reproduzierbar trennen. Danach nur betroffene isolierte Suites ausführen; erst bei bereinigtem Befund einen einzigen vollständigen Full-Gate-Lauf starten. Alternative: V10-spezifische Fixture korrigieren und isoliert nachweisen, während alle V09-/P03-/Migrationsbefunde separat als Abnahmeblocker dokumentiert bleiben. Die Wahl beeinflusst den Umfang der nächsten Schleife.
