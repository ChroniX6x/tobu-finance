// Normal/product runtimes cannot enable recurrence features through environment
// configuration. The explicit switches below exist only for isolated tests.
const isolatedTest = process.env.NODE_ENV === 'test';

export const recurrenceDetailReadEnabled = isolatedTest && process.env.TOBU_TEST_ENABLE_V11_DETAIL === '1';
export const recurrenceAmountAdoptionEnabled = isolatedTest && process.env.TOBU_TEST_ENABLE_V18_AMOUNT === '1';
export const recurrenceCandidateReadEnabled = isolatedTest && process.env.TOBU_TEST_ENABLE_V19_CANDIDATES === '1';
export const recurrenceLinkEnabled = recurrenceCandidateReadEnabled && process.env.TOBU_TEST_ENABLE_V20_LINK === '1';
export const recurrenceAssignmentEnabled = recurrenceLinkEnabled && process.env.TOBU_TEST_ENABLE_V21_ASSIGNMENT === '1';
export const recurrenceLinkedDeleteEnabled = recurrenceAssignmentEnabled && process.env.TOBU_TEST_ENABLE_V22_LINKED_DELETE === '1';
export const recurrenceDeleteEnabled = recurrenceDetailReadEnabled && process.env.TOBU_TEST_ENABLE_V23_DELETE === '1';
export const recurrenceDiscardEnabled = recurrenceDetailReadEnabled && process.env.TOBU_TEST_ENABLE_V24_DISCARD === '1';
export const recurrenceInteropEnabled = recurrenceDetailReadEnabled && process.env.TOBU_TEST_ENABLE_V25_INTEROP === '1';

export const recurrenceFeatures = Object.freeze({
    implemented: false,
    enabled: false,
    accountEntryEnabled: isolatedTest && process.env.TOBU_TEST_ENABLE_V09_UI === '1',
    autoEnsureEnabled: isolatedTest && process.env.TOBU_TEST_ENABLE_V09_AUTOENSURE === '1',
    listEnabled: isolatedTest && process.env.TOBU_TEST_ENABLE_V10_LIST === '1'
});
