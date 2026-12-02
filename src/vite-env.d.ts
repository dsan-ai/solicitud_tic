/// <reference types="vite/client" />

declare module 'virtual:app-version' {
  export const APP_BASE_VERSION: string;
  export const APP_BUILD_HASH: string;
  export const APP_BUILD_DATE: string;
  export const APP_VERSION: string;
}
