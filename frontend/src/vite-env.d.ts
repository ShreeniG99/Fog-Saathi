/// <reference types="vite/client" />
interface ImportMetaEnv {
  /** HTTP API origin, e.g. https://abc.execute-api.ap-south-1.amazonaws.com. Empty = same origin. */
  readonly VITE_API_BASE?: string;
  /** WebSocket URL, e.g. wss://xyz.execute-api.ap-south-1.amazonaws.com/prod. Empty = same origin /ws. */
  readonly VITE_WS_URL?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
