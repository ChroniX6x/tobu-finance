import type { ClientSession } from 'mongoose';
import Account from '../models/Account.js';
import { reject } from './activity-route.js';
export { accountCalendar, accountResponse, planAccountTimeZone } from './account-time-zone-policy.js';
/** Future consumers must claim the same account document inside their Mongo transaction. */
export async function claimAccountCalendar(accountId: unknown, expectedVersion: number, session: ClientSession) {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || expectedVersion > Number.MAX_SAFE_INTEGER - 2) reject(409, 'ACCOUNT_REVISION_INVALID');
    const result = await Account.updateOne({ _id: accountId, $or: [{ __v: expectedVersion }, ...(expectedVersion === 0 ? [{ __v: null }] : [])] }, { $set: { __v: expectedVersion + 1 } }, { session, timestamps: false });
    if (result.modifiedCount !== 1) reject(409, 'ACCOUNT_VERSION_STALE');
}
