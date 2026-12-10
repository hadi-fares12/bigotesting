// Side-effect module: MUST be the first import of any test that (transitively) loads
// GiftManagerService / routes/api. ES/TS imports are hoisted, so setting
// process.env.GIFT_LEDGER_STORAGE_DIR in the test body runs AFTER those modules have already
// resolved the default <cwd>/secure_storage gift ledger path. That is how v131 fixture rows ended
// up in <cwd>/secure_storage/gift_ledger.json despite the earlier "AUDIT FIX".
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const isolatedGiftStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'giftledger-isolated-'));
process.env.GIFT_LEDGER_STORAGE_DIR = isolatedGiftStorageDir;
