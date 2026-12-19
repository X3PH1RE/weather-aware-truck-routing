/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the Django API in production. Empty in development (Vite proxies /api). */
  readonly VITE_API_URL?: string;
}
