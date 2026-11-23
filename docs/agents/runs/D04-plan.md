# D04 – Plan für den reinen Rhythmusrechner

**Abgeschlossen18.11.2026: A-D04=PASS, Q-D04=PASS.** [Run und Quellbindung](D04.md), [unabhängiger Schlussreview](../../../../tobu-finance-support/agent-runs/D04/evidence/review-final.md). Acht neue Unitgruppen und erster17-Gruppen-Vollgate bestanden, keine offenen bestätigten D04-Punkte. Alle Änderungen uncommittiert; keine Commit-/Folgefreigabe. **STOP D04.**

**Implementierungs-GO erhalten:** Nach dem reinen Planauftrag hat der Nutzer ausdrücklich „ok go d04“ erteilt. Nur D04 umsetzen und abnehmen, anschließend STOP; keine neue Commitfreigabe. Die zunächst als „P05“ angefragte Planung wurde gemäß Originalregister §61.7 unter der richtigen ID D04 abgelegt.

**Ausgang:** Branch `feature/recurrences_2`, HEAD `d6e6fbb1bb2a29f7571707e23cf227844278925c`, Arbeitsbaum vor diesem Dokument sauber. [P04 ist unabhängig mit A/Q PASS abgenommen](P04.md); seine Prüfbelege bleiben dem dort dokumentierten Dirty-Stand zugeordnet. D04 hat noch keine ausgeführten Tests und keinen A/Q-PASS.

## Was danach funktionieren soll

Eine reine Backendfunktion beantwortet: „Ist dieser Monat fällig?“ und „Welche nächsten drei oder vier Termine ergeben sich ab dem angegebenen Monat?“ Sie benötigt Startmonat, Intervall und optional einen Tag. Den Bezugsmonat gibt der Aufrufer ausdrücklich vor; der Rechner liest keine Uhr und bestimmt keine eigene Kontozone.

Beispiel: Monatlich ab Januar mit Tag31 ergibt Januar31, Februar28 beziehungsweise29 und wieder März31. Der kurze Februar verschiebt den Rhythmus nicht dauerhaft. Ohne Tag bleibt die Vorschau ausschließlich monatsbezogen; sie erfindet weder einen Buchungstag noch ein Zahlungsdatum. Späte Zahlung, Skip oder Reaktivierung ändern den Startanker nicht.

## Vorgehen

1. Bestehende P03-Verträge und kanonische Kalenderhelfer wiederverwenden. Monatsschlüssel bleiben `YYYY-MM`; weitere Datumsarithmetik erfolgt mit Luxon und ausdrücklicher UTC-Zone.
2. Fälligkeit direkt aus dem Monatsabstand zum Start berechnen. Auch große Zeitsprünge und600Monatsintervalle dürfen keine Schleife durch alle vergangenen Termine auslösen. Die Vorschau beginnt einschließlich des vorgegebenen Bezugsmonats und erzeugt nur ihre drei oder vier Kandidaten.
3. Eingaben und Grenzfälle gemeinsam prüfen: Intervalle1–600 als ganze Zahlen, optionale Tage1–31, ungültige Werte und Kalenderüberlauf. Tabellen und reproduzierbare Eigenschaftstests vor dem Abschlusslauf vervollständigen.

## Dateien dieses Schritts

| Datei | Änderung und Zweck |
| --- | --- |
| `apps/api/src/services/recurrence-schedule.ts` – neu | Reine Fälligkeits-/Vorschaufunktionen für spätere Preview- und Ensure-Consumer. Keine DB-, Auth-, Activity- oder UI-Abhängigkeit; keine zweite Kalenderbibliothek. |
| `apps/api/tests/unit/recurrence-schedule.test.mjs` – neu | Unabhängige Erwartungstabellen, Eigenschaften und Seiteneffekt-Negativbeleg; vorhandenes Node-Testmuster der reinen Zeitzonenpolicy verwenden. |
| `docs/architecture/recurrence-contract.md` | Tatsächlich implementierte Rechenregeln und Grenze zu späteren Domainaktionen dokumentieren. |
| `docs/agents/token-plan.md` | Nach belegter Abnahme den aktuellen Schrittstand verlinken; alte P04-Angaben historisch erhalten. Keine Folgephase freigeben. |
| `docs/agents/runs/D04.md` und `docs/agents/runs/D04-evidence/` – neu | Befehle, Ergebnisse, HEAD/Dirty-/Quellbindung und Reviews in einer Ablage. Historische P04-Belege erhalten. |
| `docs/agents/token-plan.md` | Nach belegtem Abschluss den aktuellen Einstieg auf D04 setzen; keine Folgephase freigeben. |

Shared-Verträge, OpenAPI, Kalenderkonvertierungen und öffentliche Routen sollen unverändert bleiben. Wird dort ein bestätigter Anschluss nötig, vor der Änderung genau benennen und den Plan ergänzen.

Vor Code festgelegter Anschluss: `isDue(occurrenceMonth, startMonth, intervalMonths)` sowie `listUpcoming(schedule, fromMonth, limit=3)` für ausschließlich3/4 Kandidaten. Schedule enthält nur Startmonat, Intervall und optionalen Tag; bestehende Feldschemas werden wiederverwendet. Ungültige Eingaben und ein Ergebnis außerhalb der kanonischen Jahre1000–9999 werden kontrolliert abgewiesen; keine teilweise gekürzte Vorschau. Der Rechner liefert mathematische Kandidaten, keinen Aktiv-/Skip-/Zahlungsstatus. Keine Uhr, DB/Auth/Activity-Imports oder Netzwerkzugriffe; ein isolierter Unitprozess mit aktiv geprüfter Importsperre belegt diesen Negativfall. Große Sprünge, Clamping, Grenzwerte, Unveränderlichkeit sowie Clock-/Zonenunabhängigkeit werden zusammen geprüft.

Wirkungsabgleich: neuer bislang unverdrahteter Service, daher keine geänderten Antwortfixtures, Statuscodes oder historischen Migrationsziele. Vorhandene Node-Unittest- und Root-Qualityskripte direkt verwenden, keinen P04-Runner kopieren. Der Pflichtlauf erzeugt Bilder in sieben vorhandenen P02-/P04-Nachweispfaden: neue Ausgaben in D04 archivieren, verifizierte ursprüngliche HEAD-Bytes wiederherstellen. `.gitignore`/`.gitattributes` der neuen Evidenzablage halten Logs als Nachweise fest. Keine Anwendungstests für reine nachträgliche Dokumentupdates wiederholen.

## Prüfungen und Abschluss

Gezielt: API bauen und die vollständige neue Unitdatei ausführen. Abdecken: Start-/historische Monate, Jahreswechsel, Februar2024/2025, Tage29–31/null, Intervalle1/2/3/5/6/12/24/120/600, große Sprünge, ungültige Typen/Werte und Darstellung außerhalb1000–9999. Wiederholte Berechnung muss dieselben Kandidaten liefern und ohne DB-/Eventzugriff funktionieren. Bestehende Flag-off-HTTP-Negativtests bleiben erhalten.

Vor dem Gate: Wirkungsabgleich, Format, baselinebewusste Lintprüfung, gezielte Tests und unabhängiger Vorabreview. Dann **ein vollständiger `npm run quality:full`** mit allen Pflichtgruppen; darin enthaltene Prüfungen nicht zusätzlich grundlos wiederholen. Vorher keine neuen Teststarter bauen. Nach dem Gate unabhängiger Schlussreview, getrennte A-/Q-Bewertung und STOP. Bei absehbaren Folgeschleifen gilt der Prozesskontrollpunkt aus AGENTS.md.

**Grenzen:** IT-05/07/08/09 erhalten hier nur rechnerische Teilnachweise; vollständige Fach-/UI-Nachweise folgen in V08/V11. Keine Modelle, Migration, Buchungserzeugung, UI, aktive Previewroute oder Ensure-Aktivierung. Keine neuen Fachentscheidungen bekannt. Kein D05 oder anderer Folgeschritt freigegeben.

**Originalquellen:** `C:/Users/hoffm/Documents/DevProjects/tobu-finance-agent-docs/01_Buchungsvorlagen_Implementierungsplan.md`, §7/D04, §25.D04, §32 und neuere §§53–61; SHA256 unverändert `f92fd310aad93b6c17520c3f149bedcb09e14a8cbc6fbb1f4cc520ca7e18c2ca`. UseCases04: IT-05/07/08/09. Historische Aussagen zu offenen Intervall-/Kontozonenentscheidungen werden durch diese neueren Normen und die belegten P03/P04-Abschlüsse ersetzt.
