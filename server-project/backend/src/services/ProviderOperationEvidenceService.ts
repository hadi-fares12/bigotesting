import fs from 'fs';
import path from 'path';

export type ProviderOutcome =
  | 'PROVIDER_CONFIRMED'
  | 'PROVIDER_ACCEPTED_LOCAL_SYNC_FAILED'
  | 'PROVIDER_REJECTED'
  | 'REQUIRES_OFFICIAL_APP'
  | 'NOT_SUPPORTED'
  | 'NOT_TESTED';

export interface OperationStages {
  sourceImplemented: boolean;
  javaCompiles: boolean;
  transportWorks: boolean;
  bigoResponded: boolean;
  bigoAccepted: boolean;
  independentlyVerified: boolean;
}

export interface ProviderOperationRecord {
  id: string;
  localAccountId: string;
  bigoUid: string | null;
  operation: string;
  authorizedRequestStatus: 'AUTHORIZED_EXECUTED' | 'BLOCKED_BY_POLICY' | 'NOT_EXECUTED';
  actualProviderRequest: string | null;
  actualProviderResponse: string | null;
  resCode: number | null;
  providerAccepted: boolean;
  providerOutcome: ProviderOutcome;
  stages: OperationStages;
  evidenceSummary: string;
  timestampUtc: string;
  testOnly: boolean;
}

const VALID_OUTCOMES: ReadonlySet<ProviderOutcome> = new Set([
  'PROVIDER_CONFIRMED',
  'PROVIDER_ACCEPTED_LOCAL_SYNC_FAILED',
  'PROVIDER_REJECTED',
  'REQUIRES_OFFICIAL_APP',
  'NOT_SUPPORTED',
  'NOT_TESTED',
]);

export function classifyProviderResponse(params: {
  httpStatus: number;
  resCode?: number | null;
  explicitOutcome?: string | null;
  providerAccepted?: boolean;
  requiresOfficialApp?: boolean;
  notSupported?: boolean;
  bigoResponded: boolean;
}): ProviderOutcome {
  if (params.notSupported) return 'NOT_SUPPORTED';
  if (params.requiresOfficialApp) return 'REQUIRES_OFFICIAL_APP';
  if (!params.bigoResponded) return 'NOT_TESTED';

  // Strict rule: HTTP 200 MUST NEVER be treated as PROVIDER_CONFIRMED if BIGO resCode is an error
  const rc = typeof params.resCode === 'number' ? params.resCode : null;
  const rcOk = rc === 200 || rc === 0;
  if (params.httpStatus === 200 && params.providerAccepted === true && rcOk) {
    return 'PROVIDER_CONFIRMED';
  }
  if (params.explicitOutcome && VALID_OUTCOMES.has(params.explicitOutcome as ProviderOutcome)) {
    const eo = params.explicitOutcome as ProviderOutcome;
    if (eo === 'PROVIDER_CONFIRMED' && (!rcOk || params.providerAccepted !== true)) {
      return 'PROVIDER_REJECTED';
    }
    return eo;
  }
  return 'PROVIDER_REJECTED';
}

export class ProviderOperationEvidenceService {
  private readonly filePath: string;
  private records: ProviderOperationRecord[] = [];

  constructor(customFilePath?: string) {
    // release4 F8: PROVIDER_OPERATION_EVIDENCE_FILE lets tests point the singleton at a temp file.
    this.filePath =
      customFilePath ||
      process.env.PROVIDER_OPERATION_EVIDENCE_FILE ||
      path.join(__dirname, '../../data/provider_operation_evidence.json');
    this.load();
  }

  public getFilePath(): string {
    return this.filePath;
  }

  private load(): void {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        if (Array.isArray(parsed?.records)) {
          this.records = parsed.records;
        }
      }
    } catch {
      this.records = [];
    }
  }

  private persist(): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmp = `${this.filePath}.tmp.${process.pid}`;
    fs.writeFileSync(
      tmp,
      JSON.stringify(
        {
          schemaVersion: 1,
          updatedAtUtc: new Date().toISOString(),
          records: this.records.slice(-500),
        },
        null,
        2
      ),
      { mode: 0o600 }
    );
    fs.renameSync(tmp, this.filePath);
  }

  public record(input: Omit<ProviderOperationRecord, 'id' | 'timestampUtc' | 'providerOutcome'> & {
    httpStatus: number;
    requiresOfficialApp?: boolean;
    notSupported?: boolean;
    explicitOutcome?: ProviderOutcome;
  }): ProviderOperationRecord {
    const outcome = classifyProviderResponse({
      httpStatus: input.httpStatus,
      resCode: input.resCode,
      explicitOutcome: input.explicitOutcome,
      providerAccepted: input.providerAccepted,
      requiresOfficialApp: input.requiresOfficialApp,
      notSupported: input.notSupported,
      bigoResponded: input.stages.bigoResponded,
    });

    // Enforce invariant: PROVIDER_CONFIRMED requires all 6 stages and bigoAccepted=true
    const finalOutcome: ProviderOutcome =
      outcome === 'PROVIDER_CONFIRMED' &&
      !(input.stages.bigoResponded && input.stages.bigoAccepted && input.stages.independentlyVerified)
        ? 'PROVIDER_REJECTED'
        : outcome;

    const rec: ProviderOperationRecord = {
      id: `poe_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      localAccountId: input.localAccountId,
      bigoUid: input.bigoUid,
      operation: input.operation,
      authorizedRequestStatus: input.authorizedRequestStatus,
      actualProviderRequest: input.actualProviderRequest,
      actualProviderResponse: input.actualProviderResponse,
      resCode: input.resCode,
      providerAccepted: finalOutcome === 'PROVIDER_CONFIRMED',
      providerOutcome: finalOutcome,
      stages: { ...input.stages, bigoAccepted: finalOutcome === 'PROVIDER_CONFIRMED' },
      evidenceSummary: input.evidenceSummary,
      timestampUtc: new Date().toISOString(),
      testOnly: Boolean(input.testOnly),
    };

    this.records.push(rec);
    this.persist();
    return rec;
  }

  /** Production summary strictly excludes TEST_ONLY fixture records. */
  public getProductionSummary(): {
    allowedOutcomes: ProviderOutcome[];
    productionRecordCount: number;
    excludedTestOnlyCount: number;
    countsByOutcome: Record<ProviderOutcome, number>;
    recentProductionRecords: ProviderOperationRecord[];
  } {
    const prod = this.records.filter((r) => !r.testOnly);
    const counts: Record<ProviderOutcome, number> = {
      PROVIDER_CONFIRMED: 0,
      PROVIDER_ACCEPTED_LOCAL_SYNC_FAILED: 0,
      PROVIDER_REJECTED: 0,
      REQUIRES_OFFICIAL_APP: 0,
      NOT_SUPPORTED: 0,
      NOT_TESTED: 0,
    };
    for (const r of prod) {
      if (VALID_OUTCOMES.has(r.providerOutcome)) {
        counts[r.providerOutcome]++;
      }
    }
    return {
      allowedOutcomes: Array.from(VALID_OUTCOMES),
      productionRecordCount: prod.length,
      excludedTestOnlyCount: this.records.length - prod.length,
      countsByOutcome: counts,
      recentProductionRecords: prod.slice(-50),
    };
  }
}

export const providerOperationEvidenceService = new ProviderOperationEvidenceService();
