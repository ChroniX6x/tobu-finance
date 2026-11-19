# D06 – Plan für den bedingten Alt-Daten-Audit

**Nutzerklarstellung19.11.2026:** Es gibt keine produktive Datenbank und keinen produktiven Einsatz. Bestehende Daten dürfen bei Strukturänderungen angepasst werden; für spätere Tests soll eine ausreichende, repräsentative Datenbasis erhalten bleiben. Damit ist die bedingte Legacy-/Live-Datenmigration als D06-MVP-N/A vorgesehen. [D06 als N/A abgeschlossen](D06.md); weder lokale noch andere Datenbanken wurden inspiziert oder geändert. Kein Implementierungs-GO.

**Ausgang:** `feature/recurrences_2`, HEAD `fd272aafae63cdf7a295028a9a20f95aed48651e`, Arbeitsbaum mit uncommittierten D04-/D05-Berichten und Screenshots. D04 und D05 sind auf ihrem dokumentierten Dirty-Stand A/Q PASS; D05 ist im aktuellen HEAD enthalten. Die uncommittierten Belege bleiben erhalten. Keine Commit-/Pushfreigabe aus diesem Plan.

## Beschlossene Einordnung

Der Zweck von D06 ist der Schutz produktiver oder ausdrücklich aufzubewahrender Altbestände vor einer geratenen Konvertierung. Laut Nutzer gibt es solche Produktivbestände hier nicht. Daher ist **D06-N/A für eine Legacy-Datenmigration, Quarantäne oder Bestandsbereinigung** die passende MVP-Entscheidung; ein vorsorglicher Audit jeder lokalen Datenbank ist nicht erforderlich. Diese Einordnung bezieht sich auf die Fachmigration, nicht auf die weiterhin nötigen D05-Schema-/Indexprüfungen oder späteren Sicherheits-/Referenztests.

Für spätere D06/D07-/V-Schritte bleiben gezielte Legacy-Fälle als **isolierte Fixtures** wichtig: nullable Legacy-Recurrence, zugehörige Buchung mit altem `recurrenceId`, fehlende/ungültige Referenz, falscher Accountbezug und gültige Referenzen. Diese Testfälle dürfen aus synthetischen Daten aufgebaut werden; lokale Dev-/Demo-Daten müssen dafür nicht als dauerhafte Legacy-Sammlung erhalten bleiben. Falls echte lokale Testdaten angepasst werden, vorher einen ausreichenden repräsentativen Testsatz sichern und anschließend die zuständigen Regressionen gegen die synthetischen Fixtures ausführen. Kein Lösch-/Bereinigungs- oder Umbaulauf wird durch diesen Plan gestartet.

## Schritte

1. In einem späteren D06-Auftrag Branch/HEAD/Dirty und D05-Commitbindung prüfen; D05-Gate lag auf dem vorangehenden Dirty-Stand. Nicht aus dem lokalen Umgebungszustand auf Produktionsdaten schließen, sondern die Nutzerangabe „kein Produktiveinsatz“ als Scopeentscheidung festhalten.
2. D06-N/A für Legacy-Migration/Quarantäne dokumentieren; keine Datenbankinventur und keine Collection-Anpassung ausführen.
3. Für nachfolgende tatsächlich freigegebene Implementierungsschritte die genannten Legacy-/Fehlreferenzfälle als isolierte synthetische Fixtures bereitstellen oder bestehende passende Fixtures wiederverwenden. Änderungen an Fixtures gehören in den Plan des jeweiligen Implementierungsschritts.
4. Bei einem neuen Befund auf erhaltenswerte echte Altbestände Umfang erneut mit dem Nutzer klären; niemals Werte oder Beziehungen raten. D07-Ensure- und Securitynachweise bleiben eigenständige Pflichtprüfungen.

## Vorgesehene Nachweise/Dateien bei einem späteren D06-GO

| Datei | Änderung und Zweck |
| --- | --- |
| `docs/agents/runs/D06-plan.md` | Diese Klarstellung und N/A-Einordnung festhalten; keine neue Run-/Fortschrittsdatenbank. |
| Spätere D06-/D07-Implementierungspläne | Nur falls ein konkreter späterer Schritt Legacy-/Fehlreferenzfixtures benötigt, dort genaue Fixture-/Testpfade und Prüfungen ergänzen. |
| Lokale Datenbanken | Keine Änderung im Rahmen der N/A-Entscheidung. Keine Inventur ohne ein ausdrücklich benanntes Ziel und separaten Auftrag. |

## Prüfungen und STOP-Kriterien

Für D06-N/A als Scopeentscheidung sind keine neuen Produkt-/DB-Tests vorgesehen. Original D06-Qs reale isolierte Mongo-Proben bleiben relevant, wenn die späteren freigegebenen Schema-/Ensure-/Referenzpfade implementiert werden; sie werden dem zuständigen Schritt zugeordnet und nicht durch D06-N/A übersprungen. D05-Belege nur bei passender Commit-/Quellbindung wiederverwenden. Für Testfälle ausschließlich synthetische isolierte Daten verwenden.

**STOP ohne Mutation**, wenn künftig doch erhaltenswerte echte Altbestände auftauchen oder unklar wird, welche lokalen Testdaten erhalten werden müssen. Fehlende Zahler, Owner, Anker, Occurrence-IDs oder Cross-Account-Beziehungen nie erraten. Vor kostenintensiven Schleifen den Prozesskontrollpunkt aus `AGENTS.md` beachten.

**Maßgebliche Quellen:** Original01 §§D06, 21, 25.D06, STOP-5/D-07 und neuere §§53–61; SHA256 `f92fd310aad93b6c17520c3f149bedcb09e14a8cbc6fbb1f4cc520ca7e18c2ca`. D05-Abschluss und DB-Handover ergänzen den Umfang. Der Plan ist keine Erlaubnis, irgendeine Datenbank zu inspizieren oder zu verändern.

**Ergebnis:** D06-Legacy-Migration/Quarantäne im MVP = **N/A gemäß Nutzerklarstellung**, umgesetzt und in [D06-Run](D06.md) dokumentiert. Für den nächsten Feature-Schritt ist ein eigenes GO erforderlich; die D06-N/A-Entscheidung ist keine Freigabe für D07. **STOP.**
