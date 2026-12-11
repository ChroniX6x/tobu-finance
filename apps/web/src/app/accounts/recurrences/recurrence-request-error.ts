import { HttpErrorResponse } from '@angular/common/http';

export function recurrenceRequestError(
  error: unknown,
  fallback: string,
): string {
  if (!(error instanceof HttpErrorResponse)) return fallback;
  switch (error.status) {
    case 0:
      return 'Verbindung unterbrochen. Versuche es erneut, sobald die Verbindung wieder da ist.';
    case 401:
      return 'Deine Sitzung ist abgelaufen. Melde dich erneut an.';
    case 403:
      return 'Du hast keine Berechtigung für diese Aktion in diesem Konto.';
    case 404:
      return 'Das Konto oder die Vorlage ist nicht mehr verfügbar.';
    case 409:
      return 'Der aktuelle Stand hat sich geändert. Prüfe deine Eingaben vor dem nächsten Versuch.';
    case 422:
      return 'Die Angaben konnten nicht übernommen werden. Prüfe die Eingaben und die ausgewählten Referenzen.';
    default:
      return fallback;
  }
}
