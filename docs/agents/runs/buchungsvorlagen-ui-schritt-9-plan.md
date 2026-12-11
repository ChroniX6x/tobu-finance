# Buchungsvorlagen – Schritt 9: Aktivitätsvorschau

Ausgang ist der saubere Branch `feature/recurrences_2` auf `38cf0ab`. Die Aktivitätsvorschau bleibt an ihrer bisherigen Stelle und nutzt die horizontale PrimeNG-Timeline in voller verfügbarer Breite. Maßgeblich sind der [abgestimmte Entwurf](buchungsvorlagen-ui-entwurf-plan.md) und das [PrimeNG-Inventar](../buchungsvorlagen-primeng-inventar.md).

1. Zeitstempel oberhalb der jeweiligen Markierung platzieren. Auslöser, Aktion, Text und Vorlagenlink darunter linksbündig anordnen. Marker, Verbindungslinie, Farben und Fokusdarstellung kommen aus dem installierten Theme. Die Liste scrollt bei Platzmangel horizontal innerhalb der Karte und ist per Tastatur erreichbar.
2. Ereignisse, Vorlagenlinks und den Einstieg „Alle Aktivitäten“ beibehalten. Die getrennte Activity-Seite, Monatsansicht, Projektion und Zugriffsregeln bleiben außerhalb des Layoutumbaus.

| Datei                                                              | Änderung                                                                                  |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `apps/web/src/app/accounts/account-overview/account-overview.html` | Timeline-Slots, lesbare Ausrichtung und zugänglicher Scrollbereich.                       |
| `apps/web/src/app/accounts/account-overview/account-overview.ts`   | Scoped PrimeNG-Pass-Through für Breite und Abstände.                                      |
| `apps/web/tests/e2e/account-overview.spec.ts`                      | Viele Ereignisse, Ausrichtung, Tastatur-Scrollen und Darstellung in beiden Themes prüfen. |
| `apps/web/tests/e2e/calendar-instants.spec.ts`                     | Zeitzonenprüfung am selben Ereignis mit neuem Zeitstempel-Slot erhalten.                  |
| `apps/web/tests/e2e/recurrence-v25-interop.real.spec.ts`           | Den direkten Vorlagenlink der Vorschau zusätzlich am isolierten Stack nachweisen.         |
| `docs/agents/runs/buchungsvorlagen-ui-schritt-9.md`                | Prüfstand, Ergebnisse und Nachweise festhalten.                                           |

Gezielt Browser, Typen, Format und Lint prüfen und unabhängig reviewen lassen. Danach ist das Vollgate in der PR-CI vorgesehen, einschließlich des offenen V13-Nachweises.
