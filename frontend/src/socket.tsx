import { io } from 'socket.io-client';

// VITE_API_BASE: the base URL of the uschi webserver (e.g.
// http://klaus.local:3000), used by the draw socket and the REST client.
// Unset means same-origin: in production the uschi webserver serves the
// frontend itself, and the vite dev server falls back to window.location.
// See frontend/.env.sample for local development against a deployed Pi.
const url = import.meta.env.VITE_API_BASE || undefined;

export const socket = io(url);
