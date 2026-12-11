import { Router } from 'express';
import { Types } from 'mongoose';
import { User } from '../auth/models.js';
import { requireAccountContext } from '../auth/account-context.js';
import Account from '../models/Account.js';
import { RecurrenceEnsureError, ensureCurrentRecurrences } from '../services/recurrence-ensure.js';

const router = Router();

// This adapter exists only for isolated real HTTP/ReplicaSet tests. Never mount it in a product runtime.
router.post('/:accountId/ensure-current', async (req, res) => {
    const context = await requireAccountContext(req, res, req.params.accountId);
    if (!context) return;
    const revokeAfterAuth = process.env.NODE_ENV === 'test' && process.env.TOBU_TEST_D07_AUTH_RACE === '1' ? req.get('x-tobu-test-d07-revoke') : undefined;
    if (revokeAfterAuth === 'membership') {
        await Account.updateOne({ _id: context.account.accountId }, { $pull: { members: { memberId: new Types.ObjectId(context.account.memberId) } } });
    } else if (revokeAfterAuth === 'user') {
        await User.updateOne({ _id: context.actor.userId }, { $set: { isActive: false } });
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
