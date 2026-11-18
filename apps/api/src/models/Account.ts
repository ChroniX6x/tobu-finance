import mongoose, { Schema, type InferSchemaType, type Model, model } from 'mongoose';
import { isValidIanaTimeZone } from '@tobu/contracts/calendar';
import { DEFAULT_ACCOUNT_TIME_ZONE } from '@tobu/contracts/account-time-zone';

const AccountMemberSchema = new Schema(
    {
        memberId: { type: Schema.Types.ObjectId, ref: 'Member', required: true },
        role: { type: String, enum: ['owner', 'member'], default: 'member' }
    },
    { _id: false }
);

const AccountSettingsSchema = new Schema(
    {
        dashboard: {
            historyMonths: { type: Number, min: 3, max: 24, default: 6 },
            topKCategories: { type: Number, min: 1, max: 10, default: 5 }
        },
        alerts: {
            lowBalanceForecastMinor: { type: Number, min: 0, default: 100_000 },
            carryoverLargeMinor: { type: Number, min: 0, default: 10_000 },
            stalenessDays: { type: Number, min: 1, max: 365, default: 30 }
        }
    },
    { _id: false }
);

const AccountSchema = new Schema(
    {
        name: { type: String, default: null },
        effectiveZone: { type: String, default: DEFAULT_ACCOUNT_TIME_ZONE, validate: isValidIanaTimeZone },
        pendingZone: { type: String, default: null, validate: (zone: string | null) => zone === null || isValidIanaTimeZone(zone) },
        effectiveAtUTC: { type: Date, default: null },
        currency: { type: String, default: 'EUR' },
        members: { type: [AccountMemberSchema], default: [] },
        settings: { type: AccountSettingsSchema, default: () => ({}) }
    },
    { timestamps: true }
);

AccountSchema.index({ 'members.memberId': 1 });

export type AccountDoc = InferSchemaType<typeof AccountSchema>;
export default (mongoose.models['Account'] as Model<AccountDoc> | undefined) ?? model<AccountDoc>('Account', AccountSchema);
