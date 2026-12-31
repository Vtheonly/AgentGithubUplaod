import type { AIConfigRepository } from "../contracts";
import type { Observable } from "../../domain/repository/repository";
import { Ok, Err, type Result } from "../../core/result";
import { Errors } from "../../core/app-error";
import { logger } from "../../core/logger";
import { SubjectBehavior } from "../../infrastructure/mock/subject-behavior";
import { DEFAULT_AI_PROVIDER_CONFIG, type AIProviderConfig, type AIProvider } from "../model";
import { loadConfig, saveConfig } from "./storage";

/** One device store. Each adapter supplies its audit or tenant write and provider probe. */
export abstract class ConfigRepository implements AIConfigRepository {
  private readonly config$ = new SubjectBehavior<AIProviderConfig>({ ...DEFAULT_AI_PROVIDER_CONFIG });
  private initial?: Promise<void>;

  private ensureLoaded() {
    return this.initial ??= this.loadInitial();
  }

  abstract testProvider(provider: AIProvider): ReturnType<AIConfigRepository["testProvider"]>;
  protected abstract afterSave(current: AIProviderConfig, merged: AIProviderConfig): Promise<Result<void>>;

  private async loadInitial(): Promise<void> {
    try {
      // loadConfig() carries the tenant overlay (the tenant row wins on
      // the non-secret fields; the device store is the offline cache).
      const cfg = await loadConfig();
      this.config$.set(cfg);
    } catch (err) {
      logger.warn("Failed to load AI config", { err });
    }
  }

  observe(): Observable<AIProviderConfig> {
    void this.ensureLoaded();
    return this.config$;
  }

  async updateConfig(
    input: Partial<Omit<AIProviderConfig, "updatedAt" | "updatedBy">>,
    updatedBy: string,
  ): Promise<Result<AIProviderConfig>> {
    await this.ensureLoaded();
    const current = this.config$.get();
    const merged: AIProviderConfig = {
      groqApiKey: input.groqApiKey !== undefined ? input.groqApiKey : current.groqApiKey,
      openRouterApiKey:
        input.openRouterApiKey !== undefined ? input.openRouterApiKey : current.openRouterApiKey,
      customApiKey: input.customApiKey !== undefined ? input.customApiKey : current.customApiKey,
      customBaseUrl: input.customBaseUrl !== undefined ? input.customBaseUrl : current.customBaseUrl,
      defaultProvider: input.defaultProvider ?? current.defaultProvider,
      defaultModel: input.defaultModel ?? current.defaultModel,
      fastModel: input.fastModel ?? current.fastModel,
      reasoningModel: input.reasoningModel ?? current.reasoningModel,
      enableSmartRouting:
        input.enableSmartRouting !== undefined
          ? input.enableSmartRouting
          : current.enableSmartRouting,
      fallbackModel:
        input.fallbackModel !== undefined ? input.fallbackModel : current.fallbackModel,
      temperature: input.temperature ?? current.temperature,
      topP: input.topP ?? current.topP,
      maxTokens: input.maxTokens ?? current.maxTokens,
      reasoningEffort: input.reasoningEffort ?? current.reasoningEffort,
      updatedAt: new Date().toISOString(),
      updatedBy,
    };

    // (1) The device store — the secrets (and the offline cache).
    try {
      await saveConfig(merged);
    } catch (err) {
      logger.error("Failed to persist AI config", { err });
      return Err(Errors.unknown(err));
    }

    const result = await this.afterSave(current, merged);
    if (!result.ok) return result;
    this.config$.set(merged);
    return Ok(merged);
  }
}
