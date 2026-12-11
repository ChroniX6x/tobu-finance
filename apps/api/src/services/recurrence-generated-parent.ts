import { Types, type ClientSession } from 'mongoose';
import { monthKeyToAnchor, type MonthKey } from '@tobu/contracts/calendar';
import Transaction from '../models/Transaction.js';

type GeneratedConfig = {
    title: string;
    categoryId: string;
    type: 'expense' | 'income';
    expectedAmountMinor: number;
    source: 'shared' | 'private';
};

export async function createGeneratedRecurrenceParent(
    session: ClientSession,
    input: {
        transactionId: Types.ObjectId;
        accountId: Types.ObjectId;
        recurrenceId: Types.ObjectId;
        sourceRevisionId: Types.ObjectId;
        occurrenceKey: MonthKey;
        config: GeneratedConfig;
        payerId: Types.ObjectId | null;
    }
) {
    const { config, occurrenceKey, recurrenceId, sourceRevisionId } = input;
    const assignment = { recurrenceId, occurrenceKey, sourceRevisionId };
    await Transaction.create(
        [
            {
                _id: input.transactionId,
                accountId: input.accountId,
                title: config.title,
                categoryId: new Types.ObjectId(config.categoryId),
                type: config.type,
                amountMinor: config.expectedAmountMinor,
                month: monthKeyToAnchor(occurrenceKey),
                bookDate: null,
                status: 'pending',
                isFromSharedAccount: config.source === 'shared',
                paidByMemberId: input.payerId,
                parentTransactionId: null,
                provenance: { origin: 'generated', generatedFrom: assignment, currentAssignment: assignment }
            }
        ],
        { session }
    );
}
