import type { CreateTransactionDto, ValidatedCreateTransaction, PatchTransactionDto, TransactionModel } from '@tobu/contracts/transactions';
const input: CreateTransactionDto = { accountId: '100000000000000000000001', title: 'Pending', type: 'expense', amountMinor: 100, month: '2026-04', isFromSharedAccount: true };
// The client can omit a server-defaulted status. The validated server type cannot.
// @ts-expect-error HTTP input is not the validated output
const output: ValidatedCreateTransaction = input;
// @ts-expect-error money must remain a number
const wrongAmount: CreateTransactionDto = { ...input, amountMinor: '100' };
// @ts-expect-error database Date must never leak into JSON response types
const wrongDate: TransactionModel['bookDate'] = new Date();
// @ts-expect-error accountId cannot be patched
const wrongPatch: PatchTransactionDto = { accountId: '100000000000000000000001' };
void [output, wrongAmount, wrongDate, wrongPatch];
import type { CreateRecurrenceDto, Recurrence } from '@tobu/contracts/recurrences';
declare const recurrenceCreate: CreateRecurrenceDto;
// @ts-expect-error actor is never a client recurrence configuration field
const recurrenceActor: CreateRecurrenceDto = { ...recurrenceCreate, actor: 'system' };
// @ts-expect-error recurrence response timestamps are JSON strings
const recurrenceDate: Recurrence['createdAt'] = new Date();
// @ts-expect-error amountMinor remains numeric
const recurrenceAmount: CreateRecurrenceDto['config']['expectedAmountMinor'] = '100';
void [recurrenceActor, recurrenceDate, recurrenceAmount];
import type { AccountCalendar, ChangeAccountTimeZone } from '@tobu/contracts/account-time-zone';
import type { ApiAccount } from '@tobu/contracts/resources';
declare const accountCalendar: AccountCalendar;
declare const apiAccount: ApiAccount;
// @ts-expect-error Account responses must carry their authoritative calendar snapshot
const accountWithoutCalendar: ApiAccount = { _id: 'a'.repeat(24), name: null, currency: 'EUR', members: [], settings: {} };
// @ts-expect-error The UTC activation instant is a JSON string, never a Date instance
const zoneDate: AccountCalendar['zone']['effectiveAtUTC'] = new Date();
// @ts-expect-error A client cannot choose the activation boundary
const forgedZone: ChangeAccountTimeZone = { timeZone: 'UTC', expectedVersion: 0, commandId: '11111111-1111-4111-8111-111111111111', effectiveAtUTC: '2026-11-01T00:00:00.000Z' };
void [accountCalendar, apiAccount, accountWithoutCalendar, zoneDate, forgedZone];
