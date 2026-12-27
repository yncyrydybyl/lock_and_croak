// vitest runs through Vite, so import.meta.glob works in tests
interface ImportMeta {
  glob<T = unknown>(pattern: string, opts: { query: string; import: string; eager: true }): Record<string, T>;
}
