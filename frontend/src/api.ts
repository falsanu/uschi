import axios from 'axios';

// same-origin by default: the frontend is served by the uschi webserver
// itself; VITE_API_BASE (e.g. http://klaus.local:3000) retargets every
// request for local development against a deployed Pi
export const client = axios.create({ baseURL: import.meta.env.VITE_API_BASE });
