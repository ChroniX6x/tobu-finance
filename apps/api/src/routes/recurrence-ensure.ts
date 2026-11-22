import { Router } from 'express';
import { RecurrenceEnsureError, ensureCurrentRecurrences } from '../services/recurrence-ensure.js';
import { requireAccountContext } from '../auth/account-context.js';
import { recurrenceFeatures } from '../config/recurrence-features.js';

const router = Router({ mergeParams: true });

router.post('/ensure-current', async (req, res) => {
    const context = await requireAccountContext(req, res, (req.params as Record<string, string>)['accountId']);
    if (!context) return;
    if (!recurrenceFeatures.autoEnsureEnabled) {
        res.status(404).json({ code: 'RECURRENCE_NOT_AVAILABLE' });
        return;
    }
    try {
        res.status(200).json(await ensureCurrentRecurrences(context, req.body ?? {}));
    } catch (error) {
        if (error instanceof RecurrenceEnsureError) {
            res.status(error.status).json({ code: error.code });
            return;
        }
        throw error;
    }
});

export default router;
