import { Schema, model, Types } from 'mongoose';
import { integer, protectImmutableFields } from './recurrence-fields.js';

const schema = new Schema(
    {
        accountId: { type: Types.ObjectId, required: true, immutable: true },
        isActive: { type: Boolean, required: true },
        mutationVersion: integer(1),
        nextRevisionOrdinal: integer(2),
        currentRevisionId: { type: Types.ObjectId, required: true }
    },
    { timestamps: true, versionKey: false, strict: 'throw' }
);
protectImmutableFields(schema, ['accountId']);
schema.index({ accountId: 1, _id: 1 }, { name: 'recurrence_roots_account' });
export default model('RecurrenceRoot', schema, 'recurrence_roots');
