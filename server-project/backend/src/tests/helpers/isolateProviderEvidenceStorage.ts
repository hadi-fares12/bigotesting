// Side-effect module (release4 QA F8): MUST be the first import of any test that (transitively) loads
// ProviderOperationEvidenceService. Its module-level singleton resolves the evidence file when the module
// loads; without this the default is <backend>/data/provider_operation_evidence.json (relative to
// __dirname, not cwd), i.e. the real data directory on a server checkout.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const isolatedProviderEvidenceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'provider-evidence-isolated-'));
export const isolatedProviderEvidenceFile = path.join(isolatedProviderEvidenceDir, 'provider_operation_evidence.json');
process.env.PROVIDER_OPERATION_EVIDENCE_FILE = isolatedProviderEvidenceFile;
