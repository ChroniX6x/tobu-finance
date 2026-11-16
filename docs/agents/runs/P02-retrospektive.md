# P02 – Retrospektive und Regeln für Folgeaufträge

16.11.2026. Grundlage: [P02-Run](P02.md) und dessen Fehl-/Reviewbelege. P02 ist A/Q PASS; diese Retrospektive bewertet den Arbeitsprozess. Exakte Tokenzahlen liegen nicht vor. Der erfolgreiche letzte Vollgate allein dauerte33m21.550s; wiederholte Starts und Diagnoseschleifen verursachten zusätzliche Kosten.

## Was schiefgelaufen ist

Der Agent hat zu lange weiteriteriert, ohne den Ablauf mit dem Nutzer neu abzustimmen. Das war der wichtigste Prozessfehler. Notwendige Sicherheitsprüfungen erklären den Umfang, rechtfertigen aber keine vermeidbaren Schleifen.

| Beobachtung in P02 | Ursache / vermeidbare Kosten |
| --- | --- |
| Mehrere Vollgate-Starts scheiterten früh an Workspace, Format, Contractfixture oder Typen. | Die Vorbereitung war nicht vollständig abgeschlossen. Teure Gesamtläufe wurden als Fehlersuche verwendet. |
| Alte Tests erwarteten ignorierte Tx-Felder,400 statt422 oder den gesamten heutigen Migrationskatalog. | Vertragsänderungen wurden nicht systematisch mit allen betroffenen Erwartungen und historischen Testständen abgeglichen. |
| Eigener Teststarter scheiterte zunächst an fehlender Backupkonfiguration; Browserfixtures an Mongo-Arraykonflikt und einem zu breiten Responsewarter. | Vorhandene Testinfrastruktur wurde unvollständig nachgebaut; Fixtures wurden vor dem Vollgate nicht ausreichend real ausgeführt. |
| FormsModule-, Drawer-Masken- und NG01352-Fehler wurden erst spät entdeckt. | Frühe Mock-/State-Erfolge ersetzten gedanklich einen vollständigen echten Nutzerablauf. Erfolgreiche API-Antworten allein bewiesen keine bedienbare Oberfläche. |
| Mobiltest und Screenshots erforderten weitere Schleifen. | Eingeklappte Panels und laufende Schließanimationen waren vorab nicht berücksichtigt. Bilder wurden erst nach einem erneuten Gate-Start geprüft. |
| Umfangreiche Lektüreausgaben wurden abgeschnitten; viele kleine Status-/Logabfragen und Einmalskripte entstanden. | Kontext und Werkzeugausgaben waren nicht ausreichend gebündelt. Zusätzliche Evidenzverwaltung erzeugte selbst Aufwand. |

Ein unveränderter Buchungslisten-Mocktest scheiterte einmal und bestand später einzeln sowie im Vollgate. Seine Ursache bleibt ungeklärt; daraus wird keine behobene Flake-Ursache abgeleitet.

## Ergänzung des umsetzenden Agenten – eigener Anteil

16.11.2026. Diese Ergänzung beschreibt meine konkreten Fehler im ersten P02-Umsetzungsabschnitt vom14./15.11. Sie ergänzt die spätere Wiederaufnahme und deren Befunde, ohne sie mir als eigene Beobachtungen zuzuschreiben. Die roten Läufe bleiben rote Nachweise; der abschließende Erfolg macht die vermeidbaren Schleifen nicht nachträglich sinnvoll.

| Mein Problem | Was ich daraus für die nächste Aufgabe ändere |
| --- | --- |
| Ich startete das Vollgate vor einem vollständigen Abgleich der geänderten Verträge. Erst dort fielen die Workspace-Provenienzprüfung, das Kalenderfixture mit `distribution:{}`, alte400/422-Erwartungen, das bisherige Schlucken unbekannter Actorfelder und ein E07-Test gegen den inzwischen erweiterten Katalog auf. | Vor dem Abschlusslauf eine kompakte Wirkungsmatrix erstellen: Schema → schreibende Consumer → positive/negative Fixtures → Statuscodes → historische Kataloggrenze. Betroffene Erwartungen gezielt suchen und prüfen. Historische Manifeste/Baselines unverändert lassen; notwendige Anpassungen einzeln begründen. |
| Ich verließ mich auf einen Prettier-CLI-Lauf, obwohl der Gate-Checker die Konfiguration pro Datei auflöst. Beim neuen Realfixture reichte außerdem der erste Formatdurchlauf noch nicht für eine stabile Aufrufkette. | Dieselben `resolveConfig`-/`filepath`-Optionen wie der vorhandene Checker verwenden und anschließend tatsächlich `format:check` bestehen lassen. „Formatter lief“ gilt nicht als Bereitschaftsnachweis. Nach weiteren Änderungen erneut nur die betroffene Vorbereitung prüfen. |
| Zwei neue DB-Tests waren falsch aufgebaut: Ein angebliches Legacy-Fixture verletzte bereits den Mongo-Validator; beim Up/Down-Vergleich erwartete ich auch eine unveränderte Migrationshistorie. | Vor dem eigentlichen Negativversuch bestätigen, dass das Fixture DB-seitig zulässig ist und den Zielpfad erreicht. Fach-BSON und Metadaten exakt vergleichen, erwartete Änderungen des Betriebsjournals separat prüfen. Keine Validatorlockerung für ein bequemeres Fixture. |
| Die erste Rechteentzugsprobe traf die428-Proof-Aushandlung. Deren automatischer Wiederholungsrequest wurde anschließend401/404 abgewiesen; damit war der beabsichtigte laufende Fachwrite noch nicht geprüft. | Authentifizierung, Proof-Aushandlung, Preflight, Transaktion und Antwort als getrennte Testphasen festlegen. Vor der Pause den Proof real und ohne Writes aushandeln; danach genau den ursprünglichen Request fortsetzen und Antwort sowie vollständigen Snapshot prüfen. |
| Nach einem fehlgeschlagenen NodeREPL-Edit lief der folgende Teststart trotzdem an und wiederholte denselben unveränderten Fehler. | Abhängige Änderungen und Teststarts strikt sequenziell ausführen. Bei einem Toolfehler stoppen; erst den tatsächlichen Diff bzw. die angewandte Änderung prüfen, dann testen. Ein fehlgeschlagener Edit ist kein neuer Teststand. |
| Ich prüfte zunächst Buttons und Guards, übersah aber bereits offene Editoren und die wiederverwendete Angular-Route beim Wechsel von OwnerkontoA zu MemberkontoB. Der unabhängige Review fand diese Lücken erst später. | Die UI-Matrix vor dem Coding um Zustandswechsel ergänzen: Rollenentzug bei offenem Formular, Reload, laufender Load und direkter Kontowechsel bei gleicher Komponenteninstanz. Früh einen echten Speichervorgang samt gerendertem Ergebnis prüfen; Mock-/State-Erfolge ersetzen den Realbrowser nicht. |
| Ich erzeugte viele kleine Prüfcommits und Hilfsskripte, während noch einfache Vorbereitungsfehler offen waren. Dazu kamen abgeschnittene Ausgaben und häufige kleine Logabfragen. | Erst zusammengehörige Korrekturen stabilisieren. Bestehende Runner und einen Nachweisstarter verwenden, Befehle/Exits gebündelt festhalten und nur relevante Fehlerstellen ausgeben. Eine saubere SHA ist kein Anlass für zusätzliche Commits außerhalb des aktuellen Auftrags; bei Commitverbot den tatsächlichen Dirty-Stand mit Quellhashes binden. |
| Ich arbeitete trotz wiederholter Abbrüche zu lange im selben Ablauf weiter. Statusmeldungen ersetzten dabei keine Entscheidung über den inzwischen unwirtschaftlichen Prozess. | Den unten festgelegten Abstimmungspunkt ausdrücklich anwenden: Befunde und vorhandenen Stand sichern, geänderten Ablauf mit Alternative vorlegen und auf die Nutzerentscheidung warten. Währenddessen keine nächste teure Schleife beginnen. |

### Überprüfbare Vorbereitung für die nächste Aufgabe

Vor dem nächsten teuren Abschlusslauf dokumentiere ich im jeweiligen Run kurz:

1. Die tatsächliche Änderung und alle davon betroffenen Consumer-, Fixture-, Statuscode- und Migrationsannahmen sind abgeglichen.
2. Die kleinsten aussagekräftigen Regressionen bestehen; bei UI sind echter Speichervorgang, gerenderter Zustand, relevante Rollen-/Kontowechsel und erforderliche Bilder geprüft.
3. Format und Typen der geänderten Bereiche sind nach der letzten Änderung tatsächlich geprüft; der unabhängige Vorabreview hat keine bekannten Pflichtfindings mehr offen.
4. Der vorhandene Runner, Isolation und notwendige Umgebung sind geprüft. Der Quellstand ist gebunden, die noch erforderlichen Abschlussgruppen sind benannt, und es gibt keinen bekannten Fehler, für den das Vollgate erst als Diagnose dienen müsste.

Diese Vorbereitung ist kein zusätzlicher pauschaler Freigabeschritt und kein Ersatz für Pflichtgates. Sobald der unten beschriebene Prozesskontrollpunkt erreicht ist, frage ich jedoch ausdrücklich nach der weiteren Vorgehensweise. Token-/Zeitersparnis wird nur mit verfügbaren Messwerten berichtet; für P02 erfinde ich keine Verbrauchszahlen oder Ersparnisprozente.

## Neuer Nutzerwunsch: kurzer Vorabplan mit begründeter Dateiliste

Präzisierung16.11.2026: **Nur vor echten Implementierungs-/Fixaufgaben** erstellt der Agent nach der lesenden Bestandsaufnahme und vor der Umsetzung ein kurzes Dokument unter `docs/agents/runs/<ID>-plan.md`; ohne Schritt-ID mit einem beschreibenden Auftragsnamen. Das umfasst Änderungen an Code, Tests oder Konfiguration. **Reine Dokumentations-/Textaufträge benötigen keinen Plan.** Bei gemischten Aufträgen stehen auch die zugehörigen Dokumentationsänderungen in der Dateiliste. Der Plan wird vor der Implementierung im Chat verlinkt und enthält:

- **Ziel und Lösungsweg:** welches Problem gelöst werden soll und wie die Lösung voraussichtlich funktioniert.
- **Arbeitsschritte:** wenige kurze, konkrete Schritte bis zur Prüfung und Übergabe.
- **Dateiliste:** genaue Pfade aller voraussichtlich neu anzulegenden, zu ändernden oder zu löschenden Dateien; je Datei die geplante Änderung und deren Grund, einschließlich Tests und Dokumentation.
- **Prüfungen und offene Punkte:** erforderliche Nachweise, erkennbare Unsicherheiten und Blocker in knapper Form.

Bei einer Wiederaufnahme wird der vorhandene Plan weiterverwendet. Notwendige Änderungen am Lösungsweg oder an der Dateiliste werden vor ihrer Umsetzung begründet ergänzt. Ein vorhandenes GO gilt innerhalb seines Umfangs weiter; dieser Vorabplan erzeugt keine weitere pauschale Freigabefrage. Der Prozesskontrollpunkt unten bleibt verbindlich. [Regel und kopierbare Kurzvorlage im Leitfaden](../leitfaden-vorlagen.md#21-kurzer-vorabplan-für-implementierungen-und-fixes).

## Automatisch für jeden Agenten und Auftrag berücksichtigen

Alle Verbesserungen dieser Retrospektive und beide Nutzerwünsche sind verbindliche Arbeitsregeln: **Vorabplan nur für Implementierungen/Fixes** und **gezielte Abstimmung vor weiteren kostspieligen Schleifen**. Jeder Agent liest sie einmal beim Einstieg und wendet sie bei jedem Auftrag ohne erneute Erinnerung an; geprüften Kontext danach wiederverwenden und nur geänderte Regeln erneut lesen. Der allgemeine Einstieg ist in `AGENTS.md` verankert. Dokumentationsaufträge bleiben planfrei und werden dem Umfang entsprechend geprüft. Tokensparsamkeit bedeutet gezielte Lektüre, gebündelte Änderungen, vorhandene Runner und rechtzeitige Diagnose; sie hebt keine Sicherheits-, Review- oder Pflichtprüfungen auf.

## Ablauf für den nächsten Agenten

1. **Einmal inventarisieren:** HEAD/Dirty, aktuellen Run, vorhandene Korrekturen, offene Findings und belegte Teststände abgleichen. Pflichtquellen vollständig im vorgeschriebenen Umfang lesen, aber in begrenzten Ausgaben ohne Abschneiden. Danach mit Quellenhashes und Abschnittsverweisen arbeiten.
2. **Bei Implementierungen/Fixes kurzen Vorabplan schreiben und verlinken:** Problem/Lösungsweg, Arbeitsschritte, genaue Dateiliste mit Änderungsgründen sowie Prüfungen und offene Punkte dokumentieren. Bei reiner Dokumentationspflege keinen Plan anlegen. Je Restpunkt Ursache/Hypothese und kleinste aussagekräftige Prüfung bestimmen; Produktfehler, veraltete Testannahme, Fixturefehler und Infrastrukturproblem unterscheiden.
3. **Zusammengehörige Korrekturen bündeln:** Vertragsänderungen samt Consumer-/Fixture-/Statuscode-Erwartungen prüfen. Bestehende Runner wiederverwenden; erforderliche Umgebung einschließlich Backup und Isolation vor Teststart kontrollieren.
4. **Echten vertikalen Ablauf früh prüfen:** Owner und Member mit realer Auth/API/DB; tatsächlich speichern, Antwort und gerenderten Zustand prüfen. Bei UI auch Angular-Laufzeitfehler, Mobilansicht, Tastatur und Bilder betrachten. Reviewer gezielt vor dem teuren Gate auf diesen fertigen Stand ansetzen.
5. **Vollgate erst nach Bereitschaft:** gezielte Regressionen, geänderte Typen/Format/Contracts und Bildprüfung abgeschlossen; keine bekannten Fehler offen. Quellen einfrieren, dann alle vorgeschriebenen Gruppen ausführen. Ein wiederverwendbarer Nachweisstarter genügt. Rohlogs sichern, im Chat nur Ergebnis und neue relevante Befunde berichten.
6. **Bei Fehlern zuerst diagnostizieren:** fehlgeschlagene Assertion, konkrete Antwort/DOM/Trace und Quelländerungen untersuchen. Keine blinden Wiederholungen, Timeoutsteigerungen oder Assertionlockerungen. Erforderliche Wiederholungsprüfungen bleiben Pflicht; erfolgreiche unveränderte Tests nicht ohne Anlass erneut starten.

## Gewollte Prozessunterbrechung – verbindlicher Nutzerwunsch

Der Agent pausiert zur Abstimmung **bevor** die nächste teure Schleife beginnt, wenn zusätzliche Schleifen bereits absehbar sind, spätestens nach zwei erfolglosen Korrekturschleifen zur selben Ursache oder einem zweiten fehlgeschlagenen/abgebrochenen Vollgate innerhalb des Schritts. Ein absehbarer Infrastruktur- oder Scopekonflikt löst den Kontrollpunkt früher aus.

Dann kurz festhalten: letzter bestätigter Stand, konkrete Fehler, bisherige Versuche, vermutete Prozessursache und ein empfohlener geänderter Ablauf samt Alternative. Den Nutzer ausdrücklich um diese Prozessentscheidung bitten und auf die Antwort warten. Keine weiteren teuren Teststarts oder Implementierungsschleifen währenddessen; den vorhandenen Stand und Belege sichern. Es geht um eine gezielte Optimierung innerhalb des bestehenden GO, nicht um eine erneute pauschale Freigabe desselben Auftrags.

Abstimmung und Tokenersparnis dürfen Pflichtprüfungen, unabhängigen Review und Sicherheits-/Dateninvarianten nicht reduzieren. Keine automatische Folgephase, Commits oder Bestandsdatenänderungen daraus ableiten.
