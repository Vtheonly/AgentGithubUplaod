import type { Result } from "../core/result";
import type { Observable } from "../domain/repository/repository";
import type { AIProviderConfig, AIProvider, AIRequest, AIResponse } from "./model";

export interface AIConfigRepository {
  /** Reactive config stream — always emits the latest persisted config. */
  observe(): Observable<AIProviderConfig>;
  /** Update the persisted config. Writes an audit entry. */
  updateConfig(
    input: Partial<Omit<AIProviderConfig, "updatedAt" | "updatedBy">>,
    updatedBy: string,
  ): Promise<Result<AIProviderConfig>>;
  /** Ping the configured endpoint. Mock returns ok=true after 500ms. */
  testProvider(provider: AIProvider): Promise<Result<{ ok: boolean; latencyMs: number; error?: string }>>;
}

export interface LLMAdapter {
  generate(request: AIRequest): Promise<Result<AIResponse>>;
}
