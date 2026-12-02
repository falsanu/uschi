/// <reference types="vite/client" />

interface ImportMetaEnv {
  // Base URL of the uschi webserver (e.g. http://klaus.local:3000);
  // unset means same-origin
  readonly VITE_API_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
