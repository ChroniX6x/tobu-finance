import { Router, type RequestHandler } from 'express';
import { Types } from 'mongoose';
import { RecurrenceErrorSchema } from '@tobu/contracts/recurrences';
import { requireAccountContext } from '../auth/account-context.js';
import Account from '../models/Account.js';
import { ActivityCommitUnknown, ActivityWriteError } from '../services/activity-writer.js';
import { RecurrenceCreateError, createRecurrence } from '../services/recurrence-create.js';
import { RecurrenceUpdateError, updateRecurrence } from '../services/recurrence-update.js';
import { changeRecurrenceLifecycle, RecurrenceLifecycleError } from '../services/recurrence-lifecycle.js';
import { changeRecurrenceOccurrence } from '../services/recurrence-occurrence-actions.js';

const r = Router({ mergeParams: true });

r.post('/', async (req, res, next) => {
    const context = await requireAccountContext(req, res, (req.params as Record<string, string>)['accountId']);
    if (!context) return;
    const revokeAfterAuth = process.env.NODE_ENV === 'test' && process.env.TOBU_TEST_ENABLE_V08 === '1' ? req.get('x-tobu-test-v08-revoke') : undefined;
    if (revokeAfterAuth === 'membership') {
        const revoked = await Account.updateOne({ _id: context.account.accountId, 'members.memberId': new Types.ObjectId(context.account.memberId) }, { $pull: { members: { memberId: new Types.ObjectId(context.account.memberId) } } });
        if (revoked.modifiedCount !== 1) {
            res.sendStatus(404);
            return;
        }
    }
    try {
        res.status(201).json(await createRecurrence(context, req.body));
    } catch (error) {
        if (error instanceof ActivityCommitUnknown) {
            res.status(503).json(RecurrenceErrorSchema.parse({ code: 'COMMIT_UNKNOWN', message: 'Das Ergebnis ist noch nicht bestätigt. Bitte erneut laden.' }));
            return;
        }
        if (error instanceof RecurrenceCreateError) {
            const message =
                error.code === 'CURRENT_CHOICE_REQUIRED'
                    ? 'Für den fälligen aktuellen Monat bitte Erzeugen oder Aussetzen wählen.'
                    : error.code === 'NOT_FOUND'
                      ? 'Konto oder Zugriff nicht gefunden.'
                      : error.code === 'UNAUTHENTICATED'
                        ? 'Bitte erneut anmelden.'
                        : 'Die Vorlage konnte mit diesen Angaben nicht angelegt werden.';
            res.status(error.status).json(RecurrenceErrorSchema.parse({ code: error.code, message }));
            return;
        }
        if (error instanceof ActivityWriteError) {
            const unavailable = ['ACTIVITY_AUTHORITY_CHANGED', 'ACTIVITY_ACCOUNT_UNAVAILABLE'].includes(error.message);
            const unauthenticated = error.message === 'ACTIVITY_ACTOR_UNAVAILABLE';
            const code = unavailable ? 'NOT_FOUND' : unauthenticated ? 'UNAUTHENTICATED' : 'INVALID_STATE';
            const status = unavailable ? 404 : unauthenticated ? 401 : 409;
            res.status(status).json(RecurrenceErrorSchema.parse({ code, message: 'Autorisierung oder Datenstand hat sich geändert.' }));
            return;
        }
        next(error);
    }
});

r.patch('/:recurrenceId', async (req, res, next) => {
    const context = await requireAccountContext(req, res, (req.params as Record<string, string>)['accountId']);
    if (!context) return;
    try {
        res.status(200).json(await updateRecurrence(context, (req.params as Record<string, string>)['recurrenceId'] ?? '', req.body));
    } catch (error) {
        if (error instanceof ActivityCommitUnknown) {
            res.status(503).json(RecurrenceErrorSchema.parse({ code: 'COMMIT_UNKNOWN', message: 'Das Ergebnis ist noch nicht bestätigt. Bitte erneut laden.' }));
            return;
        }
        if (error instanceof RecurrenceUpdateError || error instanceof RecurrenceCreateError) {
            const message =
                error.code === 'CURRENT_CHOICE_REQUIRED'
                    ? 'Der aktuelle Monat ist fällig. Bitte Erzeugen oder Aussetzen wählen.'
                    : error.code === 'PENDING_CONFLICTS'
                      ? 'Es gibt aktuelle oder zukünftige offene Buchungen. Bitte diese im Formular prüfen und ihren Erhalt bestätigen.'
                      : error.code === 'VERSION_STALE'
                        ? 'Die Vorlage wurde zwischenzeitlich geändert. Bitte den aktuellen Stand neu laden.'
                        : error.code === 'NOT_FOUND'
                          ? 'Konto oder Vorlage nicht gefunden.'
                          : 'Die Vorlage konnte mit diesen Angaben nicht geändert werden.';
            res.status(error.status).json(RecurrenceErrorSchema.parse({ code: error.code, message }));
            return;
        }
        if (error instanceof ActivityWriteError) {
            const unavailable = ['ACTIVITY_AUTHORITY_CHANGED', 'ACTIVITY_ACCOUNT_UNAVAILABLE'].includes(error.message);
            const unauthenticated = error.message === 'ACTIVITY_ACTOR_UNAVAILABLE';
            const code = unavailable ? 'NOT_FOUND' : unauthenticated ? 'UNAUTHENTICATED' : 'INVALID_STATE';
            const status = unavailable ? 404 : unauthenticated ? 401 : 409;
            res.status(status).json(RecurrenceErrorSchema.parse({ code, message: 'Autorisierung oder Datenstand hat sich geändert.' }));
            return;
        }
        next(error);
    }
});

const lifecycleRoute =
    (activating: boolean): RequestHandler =>
    async (req, res, next) => {
        const context = await requireAccountContext(req, res, (req.params as Record<string, string>)['accountId']);
        if (!context) return;
        try {
            res.status(200).json(await changeRecurrenceLifecycle(context, (req.params as Record<string, string>)['recurrenceId'] ?? '', activating, req.body));
        } catch (error) {
            if (error instanceof ActivityCommitUnknown) {
                res.status(503).json(RecurrenceErrorSchema.parse({ code: 'COMMIT_UNKNOWN', message: 'Das Ergebnis ist noch nicht bestätigt. Bitte erneut laden.' }));
                return;
            }
            if (error instanceof RecurrenceLifecycleError) {
                const message =
                    error.code === 'CURRENT_CHOICE_REQUIRED'
                        ? 'Der aktuelle Monat ist fällig. Bitte Erzeugen oder Auslassen wählen.'
                        : error.code === 'VERSION_STALE'
                          ? 'Die Vorlage wurde zwischenzeitlich geändert. Bitte neu laden.'
                          : error.code === 'NOT_FOUND'
                            ? 'Konto oder Vorlage nicht gefunden.'
                            : 'Die Vorlage konnte nicht geändert werden.';
                res.status(error.status).json(RecurrenceErrorSchema.parse({ code: error.code, message }));
                return;
            }
            if (error instanceof ActivityWriteError) {
                const unavailable = ['ACTIVITY_AUTHORITY_CHANGED', 'ACTIVITY_ACCOUNT_UNAVAILABLE'].includes(error.message);
                const unauthenticated = error.message === 'ACTIVITY_ACTOR_UNAVAILABLE';
                const code = unavailable ? 'NOT_FOUND' : unauthenticated ? 'UNAUTHENTICATED' : 'INVALID_STATE';
                res.status(unavailable ? 404 : unauthenticated ? 401 : 409).json(RecurrenceErrorSchema.parse({ code, message: 'Autorisierung oder Datenstand hat sich geändert.' }));
                return;
            }
            next(error);
        }
    };
r.post('/:recurrenceId/activate', lifecycleRoute(true));
r.post('/:recurrenceId/deactivate', lifecycleRoute(false));

const occurrenceRoute =
    (action: 'skip' | 'unskip'): RequestHandler =>
    async (req, res, next) => {
        const params = req.params as Record<string, string>;
        const context = await requireAccountContext(req, res, params['accountId']);
        if (!context) return;
        try {
            res.status(200).json(await changeRecurrenceOccurrence(context, params['recurrenceId'] ?? '', params['occurrenceKey'] ?? '', action, req.body));
        } catch (error) {
            if (error instanceof RecurrenceLifecycleError) {
                const message =
                    error.code === 'CURRENT_CHOICE_REQUIRED'
                        ? 'Bitte entscheiden, ob jetzt eine Buchung erzeugt werden soll.'
                        : error.code === 'VERSION_STALE'
                          ? 'Der Termin oder die Buchung hat sich geändert. Bitte den aktuellen Stand prüfen.'
                          : 'Die Terminaktion konnte nicht ausgeführt werden.';
                res.status(error.status).json(RecurrenceErrorSchema.parse({ code: error.code, message }));
                return;
            }
            if (error instanceof ActivityCommitUnknown) {
                res.status(503).json(RecurrenceErrorSchema.parse({ code: 'COMMIT_UNKNOWN', message: 'Das Ergebnis ist noch nicht bestätigt. Bitte erneut laden.' }));
                return;
            }
            if (error instanceof ActivityWriteError) {
                const unavailable = ['ACTIVITY_AUTHORITY_CHANGED', 'ACTIVITY_ACCOUNT_UNAVAILABLE'].includes(error.message);
                const unauthenticated = error.message === 'ACTIVITY_ACTOR_UNAVAILABLE';
                const code = unavailable ? 'NOT_FOUND' : unauthenticated ? 'UNAUTHENTICATED' : 'INVALID_STATE';
                res.status(unavailable ? 404 : unauthenticated ? 401 : 409).json(RecurrenceErrorSchema.parse({ code, message: 'Der Zugriff oder der Datenstand hat sich geändert.' }));
                return;
            }
            next(error);
        }
    };
r.post('/:recurrenceId/occurrences/:occurrenceKey/skip', occurrenceRoute('skip'));
r.post('/:recurrenceId/occurrences/:occurrenceKey/unskip', occurrenceRoute('unskip'));

export default r;
