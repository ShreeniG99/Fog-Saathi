/// <reference types="vite/client" />
interface ImportMetaEnv {
  /** HTTP API origin, e.g. https://abc.execute-api.ap-south-1.amazonaws.com. Empty = same origin. */
  readonly VITE_API_BASE?: string;
  /** WebSocket URL, e.g. wss://xyz.execute-api.ap-south-1.amazonaws.com/prod. Empty = same origin /ws. */
  readonly VITE_WS_URL?: string;
  /** Optional map tile URL template for a keyed dark provider. Empty = OpenStreetMap, darkened. */
  readonly VITE_TILE_URL?: string;
  readonly VITE_TILE_ATTRIBUTION?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
