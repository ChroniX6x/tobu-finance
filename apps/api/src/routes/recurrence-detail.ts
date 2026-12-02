import { Router, type NextFunction, type Request, type Response } from 'express';
import { ZodError } from 'zod';
import { MonthKeySchema } from '@tobu/contracts/calendar';
import {
    RecurrenceAssignmentPreviewQuerySchema,
    RecurrenceCandidatesQuerySchema,
    RecurrenceDeletePreviewQuerySchema,
    RecurrenceDeleteSchema,
    RecurrenceErrorSchema,
    RecurrenceHistoryQuerySchema,
    RecurrenceLinkPreviewQuerySchema,
    RecurrenceRevisionsQuerySchema
} from '@tobu/contracts/recurrence-mvp';
import { requireAccountContext, requireOwnerContext, resolveAccountContext } from '../auth/account-context.js';
import { recurrenceAssignmentEnabled, recurrenceCandidateReadEnabled, recurrenceDeleteEnabled, recurrenceDetailReadEnabled, recurrenceDiscardEnabled, recurrenceLinkEnabled } from '../config/recurrence-features.js';
import { getRecurrenceDetail, getRecurrenceHistory, getRecurrenceRevisions, InvalidRecurrenceDetailCursor, InvalidRecurrenceDetailData } from '../services/recurrence-detail.js';
import { getRecurrenceCandidates } from '../services/recurrence-candidates.js';
import { ActivityCommitUnknown, ActivityWriteError } from '../services/activity-writer.js';
import { recurrenceMutationScope, RecurrenceLifecycleError } from '../services/recurrence-lifecycle.js';
import { linkRecurrence, previewRecurrenceLink } from '../services/recurrence-link.js';
import { correctAssignment, previewAssignment } from '../services/recurrence-assignment.js';
import { activityRoute, DomainRejection, reject } from '../services/activity-route.js';
import { deleteRecurrence, readRecurrenceDelete, recurrenceDeleteIdentity, verifyRecurrenceDelete } from '../services/recurrence-delete.js';
import { discardRecurrenceRevision, readRecurrenceDiscard } from '../services/recurrence-discard.js';

const r = Router({ mergeParams: true });

async function authorize(req: Request, res: Response) {
    const context = await requireAccountContext(req, res, (req.params as Record<string, string>)['accountId']);
    if (!context) return null;
    if (!recurrenceDetailReadEnabled) {
        res.status(404).json({ code: 'RECURRENCE_NOT_AVAILABLE' });
        return null;
    }
    return context;
}

function handleReadError(error: unknown, res: Response, next: NextFunction) {
    if (error instanceof InvalidRecurrenceDetailCursor) {
        res.status(400).json({ error: 'INVALID_CURSOR' });
        return;
    }
    if (error instanceof InvalidRecurrenceDetailData) {
        res.status(409).json({ code: 'INVALID_STATE', message: 'Der Vorlagenverlauf ist unvollständig oder widersprüchlich.' });
        return;
    }
    if (error instanceof ZodError) {
        res.status(409).json({ code: 'INVALID_STATE', message: 'Der Vorlagenverlauf ist unvollständig oder widersprüchlich.' });
        return;
    }
    next(error);
}

function handleLinkError(error: unknown, res: Response, next: NextFunction) {
    if (error instanceof RecurrenceLifecycleError || error instanceof ActivityCommitUnknown || error instanceof ActivityWriteError) {
        const code =
            error instanceof RecurrenceLifecycleError
                ? error.code
                : error instanceof ActivityCommitUnknown
                  ? 'COMMIT_UNKNOWN'
                  : error.message === 'ACTIVITY_ACTOR_UNAVAILABLE'
                    ? 'UNAUTHENTICATED'
                    : ['ACTIVITY_AUTHORITY_CHANGED', 'ACTIVITY_ACCOUNT_UNAVAILABLE'].includes(error.message)
                      ? 'NOT_FOUND'
                      : 'INVALID_STATE';
        const status = error instanceof RecurrenceLifecycleError ? error.status : code === 'COMMIT_UNKNOWN' ? 503 : code === 'UNAUTHENTICATED' ? 401 : code === 'NOT_FOUND' ? 404 : 409;
        const message =
            code === 'COMMIT_UNKNOWN'
                ? 'Das Ergebnis ist noch unklar. Dieselbe Zuordnung kann geprüft werden.'
                : code === 'VERSION_STALE'
                  ? 'Der Termin oder die Buchung hat sich geändert. Bitte die Vorschau neu laden.'
                  : 'Die Zuordnung konnte nicht ausgeführt werden.';
        res.status(status).json(RecurrenceErrorSchema.parse({ code, message }));
        return;
    }
    handleReadError(error, res, next);
}

function assignmentRoute(action: 'preview' | 'reassign' | 'unlink') {
    return async (req: Request, res: Response, next: NextFunction) => {
        const context = await authorize(req, res);
        if (!context) return;
        if (!recurrenceAssignmentEnabled) {
            res.sendStatus(404);
            return;
        }
        const id = req.params.recurrenceId;
        const month = MonthKeySchema.safeParse(req.params.occurrenceKey);
        if (!month.success || typeof id !== 'string' || !/^[a-f\d]{24}$/.test(id)) {
            res.status(422).json(RecurrenceErrorSchema.parse({ code: 'INVALID_REFERENCE', message: 'Das Vorkommen ist ungültig.' }));
            return;
        }
        const source = { recurrenceId: id, occurrenceKey: month.data };
        try {
            if (action !== 'preview') {
                res.json(await correctAssignment(context, source, action, req.body));
                return;
            }
            const query = RecurrenceAssignmentPreviewQuerySchema.safeParse(req.query);
            if (!query.success) {
                res.status(422).json(RecurrenceErrorSchema.parse({ code: 'INVALID_REFERENCE', message: 'Das Ziel ist ungültig.' }));
                return;
            }
            const { targetRecurrenceId, targetOccurrenceKey } = query.data;
            const target = targetRecurrenceId && targetOccurrenceKey ? { recurrenceId: targetRecurrenceId, occurrenceKey: targetOccurrenceKey } : null;
            res.json(await previewAssignment(context, source, target));
        } catch (error) {
            handleLinkError(error, res, next);
        }
    };
}
r.get('/:recurrenceId/occurrences/:occurrenceKey/assignment-preview', assignmentRoute('preview'));
r.post('/:recurrenceId/occurrences/:occurrenceKey/reassign', assignmentRoute('reassign'));
r.post('/:recurrenceId/occurrences/:occurrenceKey/unlink', assignmentRoute('unlink'));

r.get('/:recurrenceId/occurrences/:occurrenceKey/link-preview', async (req, res, next) => {
    const context = await authorize(req, res);
    if (!context) return;
    if (!recurrenceLinkEnabled) {
        res.sendStatus(404);
        return;
    }
    const key = MonthKeySchema.safeParse(req.params.occurrenceKey);
    const query = RecurrenceLinkPreviewQuerySchema.safeParse(req.query);
    if (!key.success || !query.success || !/^[a-f\d]{24}$/.test(req.params.recurrenceId)) {
        res.status(422).json(RecurrenceErrorSchema.parse({ code: 'INVALID_REFERENCE', message: 'Termin oder Buchung ist ungültig.' }));
        return;
    }
    try {
        res.json(await previewRecurrenceLink(context, req.params.recurrenceId, key.data, query.data.transactionId));
    } catch (error) {
        handleLinkError(error, res, next);
    }
});

r.post('/:recurrenceId/occurrences/:occurrenceKey/link', async (req, res, next) => {
    const context = await authorize(req, res);
    if (!context) return;
    if (!recurrenceLinkEnabled) {
        res.sendStatus(404);
        return;
    }
    const key = MonthKeySchema.safeParse(req.params.occurrenceKey);
    if (!key.success || !/^[a-f\d]{24}$/.test(req.params.recurrenceId)) {
        res.status(422).json(RecurrenceErrorSchema.parse({ code: 'INVALID_REFERENCE', message: 'Der Termin ist ungültig.' }));
        return;
    }
    try {
        res.json(await linkRecurrence(context, req.params.recurrenceId, key.data, req.body));
    } catch (error) {
        handleLinkError(error, res, next);
    }
});

r.get('/:recurrenceId/occurrences/:occurrenceKey/link-candidates', async (req, res, next) => {
    const context = await authorize(req, res);
    if (!context) return;
    if (!recurrenceCandidateReadEnabled) {
        res.sendStatus(404);
        return;
    }
    const month = MonthKeySchema.safeParse(req.params.occurrenceKey);
    const query = RecurrenceCandidatesQuerySchema.safeParse(req.query);
    if (!month.success || !query.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR' });
        return;
    }
    try {
        const result = await getRecurrenceCandidates(context, req.params.recurrenceId, month.data, query.data);
        if (!result) {
            res.sendStatus(404);
            return;
        }
        res.json(recurrenceLinkEnabled ? { ...result, linkEnabled: true } : result);
    } catch (error) {
        handleReadError(error, res, next);
    }
});

r.get('/:recurrenceId/history', async (req, res, next) => {
    const context = await authorize(req, res);
    if (!context) return;
    const query = RecurrenceHistoryQuerySchema.safeParse(req.query);
    if (!query.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', details: query.error.issues });
        return;
    }
    try {
        const result = await getRecurrenceHistory(context, req.params['recurrenceId']!, query.data);
        if (!result) {
            res.sendStatus(404);
            return;
        }
        res.status(200).json({
            ...result,
            ...(recurrenceCandidateReadEnabled ? { candidateSearchEnabled: true } : {}),
            ...(recurrenceAssignmentEnabled ? { assignmentActionsEnabled: true } : {})
        });
    } catch (error) {
        handleReadError(error, res, next);
    }
});

r.get('/:recurrenceId/revisions', async (req, res, next) => {
    const context = await authorize(req, res);
    if (!context) return;
    const query = RecurrenceRevisionsQuerySchema.safeParse(req.query);
    if (!query.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', details: query.error.issues });
        return;
    }
    try {
        const result = await getRecurrenceRevisions(context, req.params['recurrenceId']!, query.data);
        if (!result) {
            res.sendStatus(404);
            return;
        }
        res.status(200).json(recurrenceDiscardEnabled && context.account.role === 'owner' ? { ...result, discardAvailable: true } : result);
    } catch (error) {
        handleReadError(error, res, next);
    }
});

r.get('/:recurrenceId/revisions/latest/discard-preview', async (req, res, next) => {
    if (!recurrenceDiscardEnabled) return next();
    const { recurrenceId } = req.params;
    const accountId = (req.params as Record<string, string>)['accountId'];
    if (!/^[a-f\d]{24}$/i.test(recurrenceId)) return res.sendStatus(404);
    res.set('Cache-Control', 'no-store');
    return activityRoute(req, res, async (session) => {
        const context = await resolveAccountContext(req, accountId, session);
        if (!context) return { status: 404 };
        if (context.account.role !== 'owner') return reject(403, 'OWNER_REQUIRED');
        return { status: 200, body: (await readRecurrenceDiscard(context, recurrenceId.toLowerCase(), session)).preview };
    });
});

r.post('/:recurrenceId/revisions/latest/discard', async (req, res, next) => {
    if (!recurrenceDiscardEnabled) return next();
    const { recurrenceId } = req.params;
    const accountId = (req.params as Record<string, string>)['accountId'];
    if (!/^[a-f\d]{24}$/i.test(recurrenceId)) return res.sendStatus(404);
    const context = await requireOwnerContext(req, res, accountId);
    if (!context) return;
    try {
        res.json(await discardRecurrenceRevision(context, recurrenceId.toLowerCase(), req.body));
    } catch (error) {
        if (error instanceof DomainRejection) {
            res.status(error.status).json(error.body);
        } else if (error instanceof ActivityCommitUnknown) {
            res.status(503).json({ error: 'COMMIT_UNKNOWN' });
        } else if (error instanceof ActivityWriteError || (error instanceof Error && 'code' in error && error.code === 11000)) {
            res.status(409).json({ error: 'VERSION_STALE' });
        } else {
            handleReadError(error, res, next);
        }
    }
});

function recurrenceDeletionRoute(write: boolean) {
    return async (req: Request, res: Response, next: NextFunction) => {
        const { accountId, recurrenceId } = req.params;
        if (!recurrenceDeleteEnabled) return next();
        if (typeof recurrenceId !== 'string' || !/^[a-f\d]{24}$/i.test(recurrenceId)) {
            res.sendStatus(404);
            return;
        }
        const id = recurrenceId.toLowerCase();
        res.set('Cache-Control', 'no-store');
        return activityRoute(req, res, async (session, emit) => {
            const context = await resolveAccountContext(req, accountId, session);
            if (!context) return { status: 404 };
            if (context.account.role !== 'owner') return reject(403, 'OWNER_REQUIRED');
            if (!write) {
                const query = RecurrenceDeletePreviewQuerySchema.safeParse(req.query);
                if (!query.success) return reject(422, 'INVALID_DELETE_PREVIEW');
                const body = query.data.proof ? await verifyRecurrenceDelete(context, id, query.data.proof, session) : (await readRecurrenceDelete(context, id, session)).preview;
                return { status: 200, body };
            }
            const state = await readRecurrenceDelete(context, id, session);
            const parsed = RecurrenceDeleteSchema.safeParse(req.body);
            if (!parsed.success) return reject(422, 'INVALID_DELETE_CONFIRMATION');
            const { proof, expectedVersion, confirmedTitle } = parsed.data;
            if (proof !== state.preview.proof || expectedVersion !== state.preview.expectedVersion) return reject(409, 'VERSION_STALE');
            if (confirmedTitle !== state.preview.title) return reject(422, 'INVALID_DELETE_CONFIRMATION');
            if (!state.preview.canDelete) return reject(409, 'RECURRENCE_DELETE_BLOCKED');
            await emit(
                context,
                recurrenceDeleteIdentity(context, id, proof),
                [{ code: 'recurrence.deleted', subject: { kind: 'recurrence', id }, params: { recurrenceId: id } }],
                (session) => deleteRecurrence(state, session),
                recurrenceMutationScope()
            );
            return { status: 204 };
        });
    };
}

r.get('/:recurrenceId/delete-preview', recurrenceDeletionRoute(false));
r.delete('/:recurrenceId', recurrenceDeletionRoute(true));

r.get('/:recurrenceId', async (req, res, next) => {
    const context = await authorize(req, res);
    if (!context) return;
    try {
        const result = await getRecurrenceDetail(context, req.params['recurrenceId']!);
        if (!result) {
            res.sendStatus(404);
            return;
        }
        res.status(200).json(recurrenceDeleteEnabled && context.account.role === 'owner' ? { ...result, deleteAvailable: true } : result);
    } catch (error) {
        handleReadError(error, res, next);
    }
});

export default r;
