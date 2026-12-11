# Buchungsvorlagen – Schritt 2: Vorlagenliste und letzte Ausführung

Ausgang ist `feature/recurrences_2` auf `75ea9e3`. Die [Navigation](buchungsvorlagen-ui-schritt-1.md) ist gezielt abgenommen. Der Nutzer hat Schritt 2 zur Umsetzung freigegeben. Dieser Schritt setzt die Listenansicht aus dem [überarbeiteten Entwurf](buchungsvorlagen-ui-entwurf-plan.md#überarbeitung-nach-der-ersten-durchsicht) im vorhandenen PrimeNG-Theme um.

## Vorgehen

1. **Vorhandene Bedienung übernehmen.** Filter, Trefferzahl, Cursor, Zeilenauswahl, Menü und alle bestehenden Zeilendaten anhand des [Ist/Soll-Abgleichs](buchungsvorlagen-ui-schritt-1-bestand.md) erfassen. Suche, Auswahl, Status und Aktionen mit passenden PrimeNG-Eingaben, `Tag`, `Button` und `Menu` gestalten. Datumsspalten am Desktop ausrichten und mobil beschriftet umbrechen. Der vorhandene Fokus- und Rückkehrweg bleibt ein Abnahmekriterium. Grundlegende Abweichungen vom Entwurf vor der Umsetzung vorlegen.
2. **„Letzte Ausführung“ fachlich festlegen.** Vorschlag ist das jüngste tatsächliche Buchungsdatum einer gebuchten Parent-Transaktion, die dem Vorkommen aktuell gültig zugeordnet ist. Eine manuell verknüpfte gebuchte Transaktion zählt ebenfalls. Offene, ausgesetzte, nur geplante oder entkoppelte Vorgänge ergeben kein Ausführungsdatum. Bei inaktiven Vorlagen bleibt ein vorhandenes letztes Datum sichtbar. Bei keiner Ausführung zeigt die Liste einen Strich. Vor Umsetzung die Regeln zu spät gebuchten älteren Vorkommen und zur aktuellen Zuordnung gemeinsam mit diesem Plan freigeben lassen.
3. **Datum ohne zusätzliche Abrufe pro Zeile liefern.** Die vorhandene kontobezogene Sammelabfrage und die Eltern-/Zuordnungsprüfung weiterverwenden. Den Listenvertrag um das nullable Buchungsdatum ergänzen. Das Web verwendet die vorhandenen BankDate-Helfer. API und Web gemeinsam prüfen, da der bisherige strikte Response-Parser zusätzliche Felder ablehnt.

Die Detail-, Formular-, Dialog- und Aktivitätsgestaltung bleibt in eigenen Folgepaketen. Dieser Schritt braucht keine Datenbankmigration und ändert weder Buchungen noch Zuordnungen oder Sortierregeln.

## Voraussichtliche Dateien und Prüfung

| Pfad | Änderung |
| --- | --- |
| `apps/api/src/services/recurrence-list.ts` | Buchungsdatum aus den bereits geladenen und geprüften Buchungen ableiten. |
| `packages/contracts/src/recurrences.ts`, `apps/api/docs/openapi.yaml` | Neues Listenfeld definieren und API-Beschreibung mit `npm run contracts:generate` aktualisieren. |
| `docs/architecture/recurrence-contract.md` | Bedeutung und Nullfall von `lastExecutionDate` dokumentieren. |
| `apps/web/src/app/accounts/recurrences/recurrence-list.component.ts`, `.html`, `.scss` | Datum formatieren, Listenfelder ausrichten und vorhandene Bedienelemente mit PrimeNG abbilden. |
| `packages/contracts/tests/recurrences-examples.mjs`, `packages/contracts/tests/recurrences.test.mjs`, `apps/api/tests/integration/recurrence-v10-list.test.mjs` | Vertrag und Datenfälle prüfen, einschließlich Nullwert, später Buchung, inaktiver Vorlage und ausgeschlossener Zuordnungen. Bestehende Konto- und Sortierprüfungen erhalten. |
| `apps/web/tests/e2e/recurrence-list.spec.ts`, `apps/web/tests/e2e/recurrence-list.real.spec.ts` | Datum am echten Stack sowie Layout, Filter, Tastatur, Zeilenmenü und Rückkehr prüfen. Screenshots in beiden Themes auf Desktop und Mobil vergleichen. |
| `apps/web/tests/e2e/recurrence-detail.real.spec.ts`, `apps/web/tests/e2e/recurrence-lifecycle.real.spec.ts`, `apps/web/tests/e2e/recurrence-v26-ux.real.spec.ts` | Bestehende Prüfungen an Rollen und sichtbare Werte der PrimeNG-Bedienelemente anschließen. |

Gezielte Contract-, API- und Browserfälle sowie geänderte Typen, Format und Lint prüfen. Im unabhängigen Review die Datumsableitung, den Kontobezug und den Bestandsschutz abgleichen. Bereits bestandene Navigationsprüfungen nur wiederholen, soweit diese Änderungen ihre Abläufe berühren.
