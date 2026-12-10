// Vitest-only shim: lets Vite resolve the experimental `node:sqlite` builtin
// by loading it through Node's native require at runtime.
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const sqlite = req('node:sqlite');

export const DatabaseSync = sqlite.DatabaseSync;
export default sqlite;
