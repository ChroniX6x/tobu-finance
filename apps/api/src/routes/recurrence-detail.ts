import { Router, type NextFunction, type Request, type Response } from 'express';
import { ZodError } from 'zod';
import { MonthKeySchema } from '@tobu/contracts/calendar';
import { RecurrenceCandidatesQuerySchema, RecurrenceHistoryQuerySchema, RecurrenceRevisionsQuerySchema } from '@tobu/contracts/recurrence-mvp';
import { requireAccountContext } from '../auth/account-context.js';
import { recurrenceCandidateReadEnabled, recurrenceDetailReadEnabled } from '../config/recurrence-features.js';
import { getRecurrenceDetail, getRecurrenceHistory, getRecurrenceRevisions, InvalidRecurrenceDetailCursor, InvalidRecurrenceDetailData } from '../services/recurrence-detail.js';
import { getRecurrenceCandidates } from '../services/recurrence-candidates.js';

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
        res.json(result);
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
        res.status(200).json(recurrenceCandidateReadEnabled ? { ...result, candidateSearchEnabled: true } : result);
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
        res.status(200).json(result);
    } catch (error) {
        handleReadError(error, res, next);
    }
});

r.get('/:recurrenceId', async (req, res, next) => {
    const context = await authorize(req, res);
    if (!context) return;
    try {
        const result = await getRecurrenceDetail(context, req.params['recurrenceId']!);
        if (!result) {
            res.sendStatus(404);
            return;
        }
        res.status(200).json(result);
    } catch (error) {
        handleReadError(error, res, next);
    }
});

export default r;
