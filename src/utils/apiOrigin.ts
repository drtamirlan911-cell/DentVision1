import { resolveApiOrigin } from './apiOriginPolicy.js';

/**
 * The browser must never guess a live backend. Local Vite development may use
 * the loopback API; every deployed build must provide an explicit origin.
 */
export const API_URL: string = resolveApiOrigin(import.meta.env.VITE_API_URL, import.meta.env.DEV);
