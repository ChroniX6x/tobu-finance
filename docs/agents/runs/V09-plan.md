# V09-Plan – Beim Konto-Einstieg den aktuellen Monat abgleichen

## Ziel

Wenn ein berechtigter Nutzer ein Konto öffnet, soll die Anwendung einmal den Server fragen, ob für **diesen aktuellen Kontomonat** eine aktive Vorlage fällig ist. Eine fehlende aktuelle Pending-Buchung darf dabei idempotent angelegt werden. Bereits erledigte, übersprungene oder vorhandene Termine bleiben unverändert. Vergangene Monate werden nicht nachgeholt.

Erst nach einer erfolgreichen Serverantwort lädt die Oberfläche betroffene Buchungen, Monatswerte und Übersichten neu. Bei Fehlern darf sie keinen erfolgreichen Abgleich vortäuschen. Monatswechsel im Picker, Filter und Zukunftsvorschau lösen keinen Ensure-Aufruf aus.

## Sicherheits- und Phasengrenze

- Der Vorgang bleibt auf das autorisierte Konto begrenzt. Konto A darf weder Buchungen noch UI-Zustand von Konto B beeinflussen.
- Ein echter neuer Pending-Termin erzeugt genau ein `occurrence.generated`-Event mit System-Actor und `account_open`-Trigger. Retry, Doppelnavigation, paralleles Öffnen, Read und Preview erzeugen keine zusätzlichen Domainobjekte oder Events.
- Die Account-Einstiegs-Automatik bleibt **serverseitig standardmäßig AUS**, bis V14 und V15 die realen Korrektur- und Skip-Wege bereitstellen. V09 darf im isolierten Test ausdrücklich aktiviert werden; ein UI-Flag allein genügt nicht als Sperre.
- Dieses Dokument ist nur der Plan. Es startet keine Implementierung und behauptet keinen neuen A-/Q-PASS. Ein späteres `GO V09` ist separat erforderlich.

## Vorgehen nach einem späteren GO

1. **Voraussetzungen einmal gebündelt verifizieren:** aktuellen Branch/HEAD/Dirty-Stand und V08-Belege prüfen; H08, E00–E09 sowie Account-Zonen-Integration auf kompatiblen Quellständen und A/Q-Nachweisen abgleichen. Fehlende oder inkompatible Pflichtbelege bedeuten BLOCKED, nicht Wiederholung aller alten Tests.
2. **Bestehenden Ablauf gezielt nachzeichnen:** Auth-Wiederherstellung, Account-Routenwechsel, Account-Shell, NGXS-Ladevorgänge und D07-Testadapter untersuchen. Einen vorhandenen Ensure-Service/Contract wiederverwenden; keine zweite Finanz- oder Datumslogik einführen. Auswirkungen auf Transaktionen, Monatswerte und Übersichten vor Änderungen festhalten.
3. **Account-Einstieg integrieren:** Ensure nur für einen verlässlich autorisierten Eintrittskontext starten. Doppelnavigation, Reconnect, parallele Requests und Kontowechsel dürfen keine Duplikate oder veralteten Account-Zustände erzeugen. Normale Nutzer bleiben durch das serverseitige Gate geschützt.
4. **Gezielt absichern:** zuerst die kleinsten aussagekräftigen NGXS-/Router- und isolierten HTTP-/Mongo-Tests ausführen. Einen längeren Inaktivitätszeitraum mit kontrollierter Clock prüfen: nur CURRENT, kein Backfill. Dann echte Browser-/API-Proben für zwei Konten, Reload nach Erfolg, Fehler/Retry, wiederholtes Öffnen sowie negative Monatsnavigation/Preview. Reale Datenbanktests ausschließlich in der isolierten lokalen Testumgebung.
5. **Abnehmen und übergeben:** unabhängigen Read-only-Schlussreview auf endgültigem Diff und Belegen durchführen. Bekannte Findings vor dem Vollgate bündeln und schließen. Danach den vorgeschriebenen einmaligen `quality:full`-Lauf ausführen, A und Q getrennt mit Branch/HEAD/Dirty und Teststand dokumentieren und nach V09 STOPPEN.

## Geplante Dateien

Die Kandidaten beruhen auf dem aktuellen Repository-Inventar. Beim GO vor Änderungen anhand des tatsächlichen Datenflusses bestätigen; nur betroffene Dateien ändern.

| Datei/Bereich | Erwarteter Zweck |
| --- | --- |
| `apps/web/src/app/accounts/account-shell/account-shell.ts` | Verlässlichen Account-Eintritt erkennen und Konto-ID-Wechsel ohne Doppeltrigger behandeln. |
| `apps/web/src/app/accounts/state/` und gegebenenfalls betroffene Transaction-/Overview-States | Ensure-Ergebnis abwarten und betroffene Readmodels erst danach gezielt aktualisieren. |
| `apps/web/src/app/shared/` oder vorhandener Recurrence-API-Service | Vorhandenen Client-/State-Pfad wiederverwenden oder eng ergänzen; keine duplizierten DTOs. |
| `apps/api/src/services/recurrence-ensure.ts` und `apps/api/src/routes/` | Bestehenden D07-Service nutzen; nur falls nötig autorisierten Produktpfad und serverseitiges Default-OFF-Gate ergänzen. |
| `packages/contracts/src/recurrence-mvp.ts` | Nur ändern, wenn der vorhandene Ensure-Contract den Ablauf nicht abdeckt; Consumer und OpenAPI gemeinsam aktualisieren. |
| `apps/api/tests/integration/recurrence-ensure.test.mjs` sowie gezielte Web-/Browsertests | IT-10–12, Event-Atomarität, Retry/Parallelität und CURRENT-only-Abgleich belegen. |
| `docs/agents/runs/V09.md`, `docs/agents/runs/V09-evidence/` | Tatsächliche A/Q-Ergebnisse, Review, Testbindung und verbleibende Grenzen nachvollziehbar ablegen. |

## Abnahmekriterien und Prüfungen

- **A-V09:** Account-Einstieg gleicht aktive Vorlagen für den aktuellen Monat korrekt ab; wiederholtes Öffnen/Reconnect erzeugt keine Duplikate; Konten sind isoliert; alte Monate werden nicht nachgeholt. Activity entsteht nur für eine tatsächlich neue Pending mit System-Actor und `account_open`.
- **Q-V09:** IT-10–12 vollständig im V09-Umfang sowie R-EV-04/05/16: echte isolierte HTTP-/Mongo-Prüfung einschließlich idempotentem und parallelem Ensure, Event-Readback, Fehler ohne Teilschreibvorgang, CURRENT-only nach längerer Inaktivität und Nullwirkung für Read/Preview. Reale Browserprüfung deckt Router-/NGXS-Rennen, Kontowechsel und Aktualisierung nach Bestätigung ab.
- Gezielte betroffene Regressionen vor dem einzigen abschließenden `npm run quality:full`. Der Originalplan fordert außerdem `npm run test:integration` und `npm run e2e:real`; ihre Abdeckung ist im Gatebericht nachzuweisen. Keine Pflichtsuite durch Mock-Ersatz umgehen.
- Unabhängiger Schlussreview muss ohne bestätigte offene Produktbefunde enden. Review und Vollgate müssen an den jeweils dokumentierten Quellstand gebunden sein.

## Ausgangs- und Quellenstand

- Branch `feature/recurrences_2`, HEAD `6cbbc87a22322e6c9d443fa2b5bcc4cb66177c2d`.
- Vorhandene Dirty-Dateien laut Startinventur: `docs/agents/runs/D07.md` und sieben P02/P04-Evidence-Screenshots. Sie sind nicht Teil dieses Plans und bleiben erhalten.
- V08 wurde im aktuellen HEAD committed. Der dokumentierte V08-Vollgate bestand auf `2577ee2304df27c741e58ef696fc436ed6c7227a`, `dirty=true`, vor dem Commit; laut Übergabestand wurden Produktquellen und Tests nach diesem Gate nicht verändert. Es wird hier kein neuer Gate-Lauf behauptet.
- Normative Originalquellen: `01_Buchungsvorlagen_Implementierungsplan.md` §§V09/25.V09/29.4/44/61; `02_Date_Month_Implementierungsplan.md` H08/H09 und Account-Zonen-Abhängigkeiten; `03_Eventsystem_Implementierungsplan.md` E00–E09 und Integrationsvertrag; `04_Buchungsvorlagen_UseCases.md` UC-R04 und IT-10–12; `05_Buchungsvorlagen_UI_Spezifikation.md` GUI-06/14/17. Lokaler Einstieg und Ablaufregeln: `AGENTS.md`, `docs/agents/leitfaden-vorlagen.md`, `docs/agents/token-plan.md`, `docs/agents/runs/P02-retrospektive.md`, V08-Plan und V08-Abnahmebelege.

**Planungsstand vor Freigabe:** Hier endete die reine Planungsaufgabe; damals war keine Implementierung begonnen. Seit dem ausdrücklichen `GO V09` wird innerhalb dieses Plans umgesetzt. Danach gilt wieder STOP nach V09.

## Umsetzungshinweis nach GO V09 – 20.11.2026

Die gebündelte Vorprüfung bestätigt H08 (mit genehmigten Ausnahmen), E00–E09, P02, P04, D07 und V08 als dokumentierte Vorgänger. Der ältere `recurrence-handover.md`-Status „P04 nicht umgesetzt“ ist durch den späteren P04-Abschlussbericht überholt.

Der Ist-Code hat bereits den D07-Service und einen nur test-only gemounteten Ensurer; ein echter Account-Ensure-HTTP-Pfad fehlt. `recurrenceFeatures` ist aktuell fest auf alle AUS gesetzt. V09 ergänzt deshalb einen autorisierten Ensure-Pfad und zwei getrennte UI-/Server-Flags, die ausschließlich im isolierten `NODE_ENV=test` einschaltbar sind. Das allgemeine Recurrence-Gate sowie alle Produktionslaufzeiten bleiben geschlossen. Ein Parent-Account-Resolver soll den Request vor den Account-Unterseiten und deren Readmodel-Ladevorgängen abschließen. Fehler/Teilresultate werden sichtbar, aber nicht als Erfolg; Retry bleibt ausdrücklich benutzergesteuert und idempotent.

Erwartete Ergänzungen gegenüber der anfänglichen Kandidatenliste: `apps/web/src/app/accounts/accounts.routes.ts`, `apps/web/src/app/accounts/recurrences/account-entry-ensure.service.ts`, `apps/api/src/routes/recurrence-ensure.ts`, explizite Flags in `scripts/test-stack.mjs` und Test-Fixtures sowie API-/Web-/Realbrowserregressionen. Diese Ergänzung hält den vorgefundenen Datenfluss fest; sie ist keine Scope-Erweiterung über V09 hinaus.


**Umsetzungsstand:** Das Modul-Gate `implemented=false` und `enabled=false` bleibt geschlossen. `accountEntryEnabled` (UI-Einstieg) und `autoEnsureEnabled` (serverseitiger Schreibpfad) sind getrennte Availability-Felder; beide sind im Produkt stets `false` und lassen sich nur in `NODE_ENV=test` mit separaten Test-Flags aktivieren. Ein UI-Flag allein ?ffnet daher keinen Schreibpfad. Der aktuelle Umsetzungs- und Pr?fstatus steht in [V09 Run](V09.md); Belege und Blocker in [V09 Evidence](../../../../tobu-finance-support/agent-runs/V09/evidence/checks.md).
