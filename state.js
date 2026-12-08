// Root mirror for /api/state — delegates directly to ./api/state.js to prevent handler drift
export { createStateApiHandler, resolveAccountRecordIdentity, default } from './api/state.js';
