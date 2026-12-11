# Tokenbewusste Feature-Umsetzung für ToBu

**Aktuelle Prüfstrategie für Buchungsvorlagen V18–V27:** Geänderte Tests und Tests mit betroffener Logik gezielt auswählen, begründen und belegen. Das Vollgate folgt einmal in V28 nach Umsetzung des Features. [Prüfregel für Codex und Copilot](leitfaden-vorlagen.md#32-checks-einmal-planen-und-sinnvoll-bündeln).

**D06 abgeschlossen19.11.2026:** [N/A für Legacy-Migration/Quarantäne](runs/D06.md), gemäß Nutzerklarstellung kein Produktiveinsatz/keine Produktivdatenbank. Keine Dateninventur oder -änderung. Repräsentative synthetische Legacy-/Fehlreferenzfälle bleiben Pflicht für spätere isolierte Domain-/D07-Tests. **STOP; kein D07 ohne eigenes GO.**

**D05 abgeschlossen19.11.2026:** [A/Q PASS mit unabhängigem Schlussreview](runs/D05.md). Reale isolierte Up/Down-/Tools-/Recovery-Proben8/8 und vollständiger lokaler Gate17/17 auf dirty `d6e6fbb`; begrenzte Hashabweichung des Step-ID-Fixes transparent in D05 dokumentiert. Keine CI-/Bestands-/Produktivmigration. **STOP D05; kein D06/D07 ohne eigenes GO.**

**Letzter abgenommener Schritt18.11.2026:** [D04 A/Q PASS](runs/D04.md), unabhängig bestätigt; reiner Rhythmusrechner mit acht neuen Unitgruppen, erster17-Gruppen-Vollgate auf dirty `d6e6fbb` mit839 unveränderten Quellhashes. Nur mathematische IT-05/07/08/09-Teilnachweise; vollständige Fach-/UI-Nachweise bleiben V08/V11. Historischer D04-Abschluss, keine D05-Abnahme oder Commitfreigabe.

**Historischer Schrittabschluss18.11.2026:** [P04 A/Q PASS](runs/P04.md), unabhängig bestätigt, lokaler17-Gruppen-Vollgate auf dirty0839167 mit837 unveränderten Quellhashes. Kontozeitzone/TZ-01–15/EIT35 im P04-Umfang abgeschlossen. Frühere P04-Offenangaben unten sind historische Zwischenstände. Echte spätere Recurrence-Domain-/Ensure-Races und unveränderte Betriebs-/Security-/CI-Pflichten bleiben separat. **STOP P04; keine nächste Phase oder Commits freigegeben.**

Stand: 03.11.2026. Arbeitsplan für den Nutzer; keine Feature-Implementierung und kein Schritt-GO. Die externen Dokumente wurden für diese Planung gezielt ausgewertet, nicht vollständig fachlich auditiert. Umsetzungsstatus muss am jeweiligen Code-SHA geprüft werden.

**Aktuelle allgemeine Arbeitsregeln16.11.2026:** Jeder Agent berücksichtigt bei jedem Auftrag automatisch die [P02-Retrospektive](runs/P02-retrospektive.md) und den allgemeinen Einstieg in `AGENTS.md`: kurze Vorabpläne nur für echte Implementierungen/Fixes (keine reinen Dokumentationsaufträge), Prozessabstimmung vor weiteren kostspieligen Schleifen sowie die dort festgehaltenen Verbesserungen für gezielte Lektüre, Tests und Nachweise. Einmal je Agentenkontext lesen und danach geprüften Kontext wiederverwenden. [Vorabplanregel und Vorlage](leitfaden-vorlagen.md#21-kurzer-vorabplan-für-implementierungen-und-fixes).

## Aktueller Übergabestand: E09 abgeschlossen (13.11.2026)

**Verbindliche Folgepflichten:** [Date-/Event-Restpunktliste mit Fälligkeiten und Abschlusskriterien](date-event-followups.md). Bereits behobene H08-Teilbefunde sind dort von den noch offenen P02-/P04-/Domain-/Betriebspflichten getrennt. Ältere Schrittangaben unten sind historische Berichtsstände.

**A-E09 PASS / Q-E09 PASS**, unabhängig abschließend bestätigt. Maßgeblicher Einstieg: [E09-Bericht und Pflichtbelege](runs/E09.md). E08 ist auf `e031bf5` committed; H08-F-3 wurde im E09-GO tatsächlich behoben und unabhängig mit vierzonigen nativen Zahlungs-/Eventproben geschlossen. Clean Integrationscommit des tatsächlichen frischen17/17Vollgates: `27c21d40fd4a79f1758e087b27b54cf54d066402`,180/180Integration und30/30Realbrowser, zusätzlicher echter Tools-/KnownTrigger-/API-Neustart-Restore. Der erste Vollgatelauf bleibt rot dokumentiert; vollständiger Nachlauf mit optionaler Datei-Parallelitätssteuerung ohne Timeout-/Assertionlockerung PASS. Die vier Abschlussdokumente sind mit41a1558 committed; Gatequellen unverändert. **STOP, kein automatischer Folgeschritt.**

EIT25–30-Domain/Ensure/FullDelete bleiben bis V08–V28 NOT-RUN/BLOCKED; EIT35/TZ gehören zu P04 vor D07. P01/P02-, Legacy-, AUTH-/API-, Security- und Betriebsrestpflichten stehen im E09-Bericht und [open-issues](../migration/open-issues.md). Kein automatisches Recurrence-Coding, keine Bestandsmigration, kein Push/Merge/Deploy.

## Historischer Übergabestand: E08 abgeschlossen (13.11.2026)

**A-E08 PASS / Q-E08 PASS**, unabhängiger Schlussreview abgeschlossen. [E08-Bericht mit tatsächlichen Belegen und Gatezuordnung](runs/E08.md), [sechs Änderungsdateien](runs/E08-changed-files.md), [offene Folgepflichten](../migration/open-issues.md). Unabhängige22/22-Negativ-/Writerproben und3/3-AX-Browsernachweise sowie quellgebundene unveränderte E07-Retention-/10k-Belege; am13.11 keine Tests wiederholt. Zwischenstand BLOCKED09.11 ist überholt. Basis2a6aa41, sechs Änderungen uncommittet.

Frisches Release-Vollgate/freshci/EIT34 auf passendem clean HEAD bleibt ausdrücklich **E09 NOT-RUN**, kein behaupteter neuer Vollgate-PASS. E09 nur nach eigenem GO und seinen Voraussetzungen. H08-/P02-/Security-/Betriebsgrenzen sowie spätere Recurrence-Domain- und P04/TZ-Nachweise bleiben offen. Vor jedem Schritt tatsächlichen SHA/Dirty/Quellenstand und Belegbindung prüfen.

## Historischer Übergabestand: E07 abgeschlossen (08.11.2026)

**E07 A/Q PASS**, einschließlich unabhängigem Abschlussreview. Verbindlicher Einstieg für folgende Agents: [E07-Bericht mit Plattform-/Domain-Testmatrix und offenen Grenzen](runs/E07.md), [vollständige Änderungsdateiliste](runs/E07-changed-files.md) und [zentrale offene Punkte](../migration/open-issues.md). Die älteren Einstiegsangaben unten sind historisch. Tatsächlichen Branch/HEAD/Dirty-Status und Quellenänderungen erneut prüfen.

Als Nächstes ist E08 vorgesehen, ausschließlich nach eigenem GO; danach E09 mit seinen vollständigen Voraussetzungen. EIT25–30 sind nur auf E07-Plattformebene PASS; echte Recurrence-Domain-/HTTP-/Ensure-/FullDelete-Nachweise bleiben bis V08–V28 separat NOT-RUN/BLOCKED. EIT35/TZ gehören zu P04 vor D07. H08-/ACL-/AUTH-/API-, Dependency-, CI- und Betriebsrestpunkte mit ihren dokumentierten Fälligkeiten übernehmen, nicht durch E07 als erledigt behandeln. Keine automatische Folgeimplementierung, Bestandsmigration oder Deploymentfreigabe.

## Historischer Einstieg: Eventplattform E00 (03.11.2026)

Laut Nutzer am 03.11.2026 ist **Date/Month abgeschlossen; als Nächstes folgt E00 der Eventplattform**. P00 bleibt abgeschlossen. Keine H-Schritte für die Einführung dieses Sparplans neu starten. [H08-Abschluss](runs/H08-ABSCHLUSS.md) dokumentiert Q-PASS und A-PASS mit ausdrücklich freigegebenen Ausnahmen, keine uneingeschränkte Freigabe aller Folgegates. [H09](runs/H09.md) und [Schnittstellen-Handover](../architecture/recurrence-handover.md) liefern Navigation. Vor E00 tatsächlichen Code-/Quellenstand und Belege abgleichen; die lokale Dokumentation belegt keinen neuen CI-Lauf. H08-Ausnahmen mit ihren Fälligkeiten übernehmen, insbesondere offene Vor-E09-Punkte. E00–E09 jeweils nur nach eigenem GO ausführen.

Praktischer Einstieg: [Event-Leitfaden mit zehn fertigen Prompts](leitfaden-events.md). Der Nutzer muss weder Hashes noch Testkommandos selbst zusammensuchen; das übernimmt der ausführende Agent im jeweiligen Schritt. Die Prompts im Leitfaden nur einzeln kopieren, nicht den gesamten Leitfaden an jeden Auftrag anhängen.

## Ziel und Grundsatz

Minimiere den gesamten Verbrauch bis zur belegten Abnahme: Eingabe, Toolausgaben, Ausgabe, Reasoning soweit messbar und Nacharbeit. Kurze Prompts allein helfen wenig, wenn der Agent wiederholt dieselben Quellen durchsucht. Keine Einsparung durch ausgelassene Sicherheitsprüfungen oder verkleinerte Testabdeckung. Keine garantierte Prozentersparnis ohne Messung.

Die fünf lokalen Markdown-Quellen umfassen zusammen etwa 630 KB. Deshalb niemals alle fünf bei jedem GO erneut in den Prompt kopieren. Einmaliges vollständiges Onboarding bleibt gemäß Buchungsvorlagenplan §61.2 Pflicht; dieser Sparplan ersetzt es nicht. Beim Onboarding Dateien vollständig in begrenzten Abschnitten lesen, sodass keine Toolausgabe abgeschnitten wird. Anschließend geprüfte Quellenstände, Abschnittsverweise und Entscheidungen festhalten. Bei Quellenänderung betroffene Verträge und ihre Abhängigkeiten erneut prüfen. In einer neuen Session ohne belastbaren Onboarding-Nachweis das vollständige Onboarding nachholen.

## Quellen und Vorrang

Lokaler Quellenordner: `C:/Users/hoffm/Documents/DevProjects/tobu-finance-agent-docs`.

| Datei | Einsatz |
| --- | --- |
| `01_Buchungsvorlagen_Implementierungsplan.md` | §61 Kontrollvertrag; §59 Datumsvertrag; §57 P04; Kapitel 6–11 und 25.[ID] Aufgaben; neuere Normen 53–61 |
| `02_Date_Month_Implementierungsplan.md` | H00–H08 und alle jeweiligen Tests; §§17–19 aktuelle Freigabe-/Datumsregeln |
| `03_Eventsystem_Implementierungsplan.md` | E00–E09; §§22–24 konsolidierter Vertrag und Einzel-GO |
| `04_Buchungsvorlagen_UseCases.md` | Fachregeln UC-R01–R12 und verknüpfte IT/E2E-Anforderungen |
| `05_Buchungsvorlagen_UI_Spezifikation.md` | Formular, Aktionsmatrix, Fehler-/Leerzustände und GUI-Abnahme |

Die Bilder `edit-page.png` und `list-detail-page.png` nur für relevante UI-Arbeit laden. Der aktuelle explizite Nutzerauftrag und Projektregeln sind zu beachten; die neueren normativen Entscheidungen lösen historische Widersprüche innerhalb der Feature-Pläne auf. Kein Dokument aus einer alten Diskussion als erneute Produktfrage behandeln.

Cloud-Copilot hat keinen Zugriff auf den lokalen Nachbarordner. Vor einem Cloud-Auftrag müssen die benötigten vollständigen normativen Quellen inklusive Verweiskette im erreichbaren Repository oder als tatsächlich abrufbare Anhänge vorliegen. Nur Pfad oder Zusammenfassung genügt nicht. Diesen Export separat vorbereiten; hier werden die Originale nicht dupliziert. Bei unzugänglichen Pflichtquellen BLOCKED melden.

## Reihenfolge der Arbeit

| Abschnitt | Auftrag und Grenze |
| --- | --- |
| Einstieg erledigt | P00 laut Nutzer abgeschlossen. Bestehenden Bericht nutzen; kein neues P00-GO für die Einführung dieses Sparplans. Ein damals blockierter abhängiger Q-Gate wird dadurch nicht nachträglich PASS. |
| Datum abgeschlossen | H08-Abschluss und H09-Handover nutzen. PASS mit Ausnahmen und deren Fälligkeiten korrekt übernehmen; keine pauschale Wiederholung oder stilles Schließen offener Punkte. |
| Activity | Je eigenes GO für E00 bis E09. Inventur → Contracts → Actor/ACL → Persistenz → atomarer Writer → Bestandsmodule → Read/UI → Recurrence-Primitiven → unabhängiges Review → Abnahme. E00/E01-Vorarbeit ist laut Vertrag möglich, aber nur eigens beauftragt; E03–E09 brauchen den abgenommenen H08-Stand. |
| Buchungsvorlagen | Nach realen Plattform-Gates die P-/D-/V-Schritte gemäß Detailplan einzeln freigeben. P04 ist eigener Konto-IANA-Zonen-Slice nach H08/E09, vor D07 Current-Ensure; Hauptauftrag §57.2, keine erfundene 25.P04. P01/P02-Sicherheit nicht überspringen. |

Dies ist eine Navigation, keine Ersatz-Taskliste. Die 30 Vorlagenschritte P00–P04, D04–D07, V08–V28 behalten ihre Detailaufträge, Abhängigkeiten und A-/Q-Gates. Auch ein grünes Meilenstein-Gate erlaubt keinen automatischen Folgeschritt.

## Kontext pro Schritt

1. Schritt-ID, explizites GO und genau ein Ergebnis nennen. Keine erneute komplette Featurebeschreibung.
2. Branch, HEAD und Dirty-Status bei jedem Start tatsächlich prüfen; keinen historischen Branchnamen als aktuellen Stand übernehmen. Bei dieser Dokumentanpassung war `develop` ausgecheckt. Den vorgeschriebenen geprüften Ausgangsstand vor Coding verifizieren, laufende Nutzerarbeit erhalten und keinen Branchwechsel allein aus diesem Sparplan ableiten.
3. Projekt-Pflichtdokumente lesen, soweit für diesen Kontext noch nicht aktuell vorhanden. Danach Schrittabschnitt, aktuelle normative Nachträge und referenzierte Anforderungen vollständig lesen; historische Kapitel nur bei relevantem Konflikt.
4. Mit `rg --files` und `rg -n` die tatsächlichen Implementierungs-/Testpfade bestimmen. Pro betroffener Schicht ein vorhandenes Muster prüfen, keine vollständigen Verzeichnis-Dumps.
5. Im Schritt arbeiten, Fehler beheben, passende Tests und alle vorgeschriebenen Gates ausführen. Ganze Logs in Dateien halten; im Kontext Zusammenfassung und relevante Fehlerspannen anzeigen. Keine Secrets oder Finanzdaten in Übergaben.
6. Den kompakten Schrittbericht aus `prompts.md` erstellen. Danach STOP bis zum nächsten ausdrücklichen GO. Keine zusätzlichen Rückfragen zu bereits entschiedenen Fachregeln.

Nicht jede Dateiänderung mit einem ganzen Build prüfen. Sinnvolle zusammenhängende Änderungen bündeln. Vorgeschriebene Builds/Tests am Schrittende bleiben Pflicht. Erfolgreiche Prüfungen auf unverändertem Stand nicht grundlos wiederholen; bei neuem Code und betroffenen Abhängigkeiten neu prüfen. Ein unabhängiger Reviewer erhält Vertrag, Diff und Belege, nicht die gesamte Unterhaltung; er muss selbst prüfen können. Verpflichtende unabhängige Reviews, insbesondere H08/E08, entfallen nicht aus Kostengründen.

## Fachliche Kurzanker gegen teure Fehlstarts

- MonthKey: API `YYYY-MM`, Mongo-Monatsanker erster Tag UTC. BankDate: intern Kalendertag; bestehende und neue JSON-DTOs sowie BSON mit UTC-Mitternachts-Carrier. Kein zweites öffentliches BankDate-Format. Gemeinsame Helfer in `packages/contracts/src/calendar.ts` und freigegebene UI-Adapter verwenden.
- `occurredAt` ist echter UTC-Instant. Activity verwendet bestehende Event-Collection, persistiertes `date`, projiziertes `occurredAt`; keine zweite Historie oder neuer Bus auf Verdacht.
- Fachmutation und zugehörige Events committen gemeinsam. Kein Event bei GET, No-op, Fehler oder Rollback. Nach zulässigem FullDelete bleiben zentrale Events erhalten; genau ein atomarer `recurrence.deleted`. Batch-Gruppierung darf keine nicht atomar belegten Gesamterfolge behaupten.
- §61.3: Ersteller serverseitig als genau ein Owner-Self-Member, Wizard „Du“, atomar und retriesicher. §61.4: zugeordnete registrierte Member und Owner dürfen Kategorien ihres Accounts erstellen; keine pauschale Erweiterung anderer Rechte.
- AUTH-001/002 sind Implementierungs-/Nachweisaufgaben, kein bereits gelöster Schutz. H08/E09 und Recurrence-Domainnachweise separat führen; Plattformtests ersetzen keine späteren Domain-/HTTP-Tests.

## Verbrauch messen und nachjustieren

Ab E00 für die nächsten drei vergleichbaren Schritte eine Ausgangsmessung festhalten; abgeschlossene H-Schritte nicht zur Messung erneut ausführen und keine Werte rückwirkend erfinden. Pro Lauf: Tool/Modell, Schritt, SHA/Dirty, verfügbare Input-/Output-/Cached-/Reasoning-Tokens, Dauer, Korrekturschleifen, Ergebnis und Messquelle. Nicht verfügbare Werte als `unbekannt` markieren. Zeichenanzahl ist nur Kontextgrößenindikator, keine Tokenmessung. Copilot-Abrechnungseinheiten nicht mit Tokens gleichsetzen; ohne vergleichbare Tokenanzeige getrennt auswerten.

Kennzahl: Summe tatsächlich gemessener Tokens einschließlich Korrekturen und Review je abgenommenem Schritt. Zusätzlich Fehlerrate und Nacharbeit beobachten. Nur ähnlich große Aufgaben vergleichen, keine H00-Inventur gegen komplexe Writer-Integration. Preisberechnung nur mit aktuell verifizierten Preisen; dieser Plan legt keine Modellpreise fest.

Empfohlene Arbeitsbudgets, keine harten Abbruchlimits: GO-Prompt etwa 100–250 Wörter, Übergabe etwa 300–500 Wörter, Schlussbericht etwa 200–400 Wörter plus Beleglinks. Wird ein Budget überschritten, Pflichtnachweise trotzdem vollständig sichern. Neue Session an einer sauberen Schrittgrenze, wenn Alt-Kontext die aktuelle Aufgabe überlagert; innerhalb eines Schritts bei nützlichem Kontext bleiben. Keine parallelen Implementierer standardmäßig starten; vorgeschriebene unabhängige Reviews gezielt beauftragen. Ein Modellwechsel ist eine Nutzerentscheidung anhand gemessener Qualität und Verbrauch, kein Ersatz für passende Aufgabenabgrenzung.

## Dateien verwenden

- `AGENTS.md`: bestehende Codex-Projektregeln plus kurzer Verweis auf den sparsamen Arbeitsablauf und verbindliche Run-Evidence-Ablage. Keine neue automatisch geladene Langfassung.
- `.github/copilot-instructions.md`: bestehende Konventionen plus derselbe Einstieg und Evidence-Ablauf für Implementierer/Reviewer. Kein zweiter Fachvertrag.
- `docs/agents/runs/evidence-archive.md`: verbindliche Run-Dateiverwaltung für Codex und Copilot: Rohbelege extern archivieren, Manifest/Hashes sichern, keine Evidence stagen.
- `prompts.md`: kopierbare Aufträge und Berichtsvorlage; nur bei Bedarf laden.
- `leitfaden-events.md`: Nutzeranleitung und einzelne E00–E09-Prompts; nicht bei jedem GO vollständig erneut laden. `leitfaden-ab-h03.md` verweist für bestehende Links darauf.
- `source-index.md`: automatisch erzeugte lokale Hash-/Überschriften-Navigation, keine fachliche Abnahme.

`.github/prompts/start-baustein.prompt.md` enthält jetzt ebenfalls den Evidence-Ablauf. Für diese drei Features weiterhin die hier bereitgestellten GO-Prompts verwenden: Das ältere Template verlangt zusätzliche Scope-Bestätigung und enthält direkte App-Kommandos; diese nicht blind aus dem Workspace-Root übernehmen.

Offizielle Grundlagen für die Dateiplatzierung: [Codex AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md), [GitHub Copilot Repository Instructions](https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/add-custom-instructions/add-repository-instructions). Die Einsparstrategie ist eine projektspezifische Empfehlung, keine zugesagte Produkteigenschaft. Anweisungsunterstützung hängt vom verwendeten Copilot-Client ab; beim Einstieg prüfen.
