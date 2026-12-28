import { Ok, type Result } from "../../core/result";
import { AuditActions } from "../../core/audit-actions";
import type { AIProvider, AIProviderConfig } from "../model";
import { appendAudit, delay } from "../../infrastructure/mock/repositories/mock-store";
import { ConfigRepository } from "./repository";

export class MockAIConfigRepository extends ConfigRepository {
  protected async afterSave(current: AIProviderConfig, merged: AIProviderConfig): Promise<Result<void>> {
    const updatedBy = merged.updatedBy;
    appendAudit({
      action: AuditActions.AiConfigUpdate,
      entityType: "ai_config",
      entityId: "default",
      actorId: updatedBy,
      actorName: updatedBy,
      diff: {
        before: { defaultProvider: current.defaultProvider, defaultModel: current.defaultModel },
        after: { defaultProvider: merged.defaultProvider, defaultModel: merged.defaultModel },
      },
      note: "Configuration IA mise à jour",
    });
    return Ok(undefined);
  }

  async testProvider(
    provider: AIProvider,
  ): Promise<Result<{ ok: boolean; latencyMs: number; error?: string }>> {
    await delay(500);
    // The mock always returns ok=true. Production will hit the configured
    // endpoint and return real status + latency.
    appendAudit({
      action: AuditActions.AiConfigTest,
      entityType: "ai_config",
      entityId: provider,
      actorId: "system",
      actorName: "system",
      note: `Test du provider ${provider} (mock — 500ms)`,
    });
    return Ok({ ok: true, latencyMs: 500 });
  }
}

/** Singleton — exported for the barrel re-export in `mock-repositories.ts`. */
export const mockAIConfigRepository = new MockAIConfigRepository();
