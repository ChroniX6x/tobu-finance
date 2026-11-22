import { Router } from 'express';
import { RecurrenceListQuerySchema } from '@tobu/contracts/recurrence-mvp';
import { requireAccountContext } from '../auth/account-context.js';
import { recurrenceFeatures } from '../config/recurrence-features.js';
import { InvalidRecurrenceListCursor, listRecurrences } from '../services/recurrence-list.js';

const r = Router({ mergeParams: true });

r.get('/', async (req, res, next) => {
    const accountId = (req.params as Record<string, string>)['accountId'];
    const context = await requireAccountContext(req, res, accountId);
    if (!context) return;
    if (!recurrenceFeatures.listEnabled) {
        res.status(404).json({ code: 'RECURRENCE_NOT_AVAILABLE' });
        return;
    }
    const query = RecurrenceListQuerySchema.safeParse(req.query);
    if (!query.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', details: query.error.issues });
        return;
    }
    try {
        res.status(200).json(await listRecurrences(context, query.data));
    } catch (error) {
        if (error instanceof InvalidRecurrenceListCursor) {
            res.status(400).json({ error: 'INVALID_CURSOR' });
            return;
        }
        next(error);
    }
});

export default r;
