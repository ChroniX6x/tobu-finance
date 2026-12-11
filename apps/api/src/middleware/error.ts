import type { ErrorRequestHandler } from 'express';
import { AccountZonePolicyError } from '../services/account-time-zone-policy.js';
const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof AccountZonePolicyError) return res.status(err.status).json({ error: err.code });
    if (err?.name === 'ValidationError') return res.status(400).json({ error: 'MODEL_VALIDATION', details: err.message });
    if (err?.code === 11000) return res.status(409).json({ error: 'DUPLICATE_KEY', details: err.keyValue });
    console.error('[ERROR]', err);
    res.status(500).json({ error: 'INTERNAL' });
};
export default errorHandler;
