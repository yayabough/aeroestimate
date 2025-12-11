export type ApiResponse<T = any> =
  | ({ ok: true } & T)
  | { ok: false; analysisError?: string; error?: string; status?: number };
