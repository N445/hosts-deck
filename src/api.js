export const invoke = window.__TAURI__?.core.invoke ?? (await import('../tests/fake-backend.js')).invoke;
