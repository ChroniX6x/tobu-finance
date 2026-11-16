import { Router, type RequestHandler } from 'express';
import { requireAccountContext } from '../auth/account-context.js';
import { recurrenceFeatures } from '../config/recurrence-features.js';
const r = Router();
r.get('/:accountId/recurrence-availability', async (req, res) => {
    if (!(await requireAccountContext(req, res, req.params.accountId))) return;
    res.json(recurrenceFeatures);
});
// Mounted before future account-scoped recurrence handlers. No body/proof can bypass readiness.
export const recurrenceAvailabilityGate: RequestHandler = async (req, res, next) => {
    if (!(await requireAccountContext(req, res, req.params.accountId))) return;
    if (!recurrenceFeatures.implemented || !recurrenceFeatures.enabled) {
        res.status(404).json({ code: 'RECURRENCE_NOT_AVAILABLE', message: 'Buchungsvorlagen sind noch nicht verfügbar.' });
        return;
    }
    next();
};
export default r;
