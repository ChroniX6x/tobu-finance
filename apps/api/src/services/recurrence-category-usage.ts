import { Types, type ClientSession } from 'mongoose';
import RecurrenceRoot from '../models/RecurrenceRoot.js';
import RecurrenceRevision from '../models/RecurrenceRevision.js';

/** Match only each template's live revision. Historical configurations remain readable. */
export async function currentRecurrenceCategoryUsage(accountId: Types.ObjectId, categoryId?: Types.ObjectId, session?: ClientSession) {
    const query = RecurrenceRoot.aggregate<{ _id: Types.ObjectId; count: number }>([
        { $match: { accountId } },
        {
            $lookup: {
                from: RecurrenceRevision.collection.name,
                localField: 'currentRevisionId',
                foreignField: '_id',
                let: { rootId: '$_id' },
                pipeline: [{ $match: { accountId, discardedAt: null, ...(categoryId ? { 'config.categoryId': categoryId } : {}), $expr: { $eq: ['$recurrenceId', '$$rootId'] } } }, { $project: { _id: 0, categoryId: '$config.categoryId' } }],
                as: 'current'
            }
        },
        { $unwind: '$current' },
        { $group: { _id: '$current.categoryId', count: { $sum: 1 } } }
    ]);
    return session ? query.session(session).exec() : query.exec();
}
