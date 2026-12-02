import type { AnthropicLanguageModelOptions } from '@ai-sdk/anthropic'

/**
 * Zentrales Sonnet-Modell für alle Text-Aufrufe im Lab.
 * claude-sonnet-4-5-20250929 wurde am 30.11.2026 abgeschaltet.
 */
export const SONNET_MODEL = 'claude-sonnet-5-5'

/**
 * Sonnet 5.5 denkt ohne Angabe vorab (adaptive thinking) — das kostet Zeit und
 * Output-Tokens. Die Lab-Aufrufe liefen auf 4.5 ohne Vorab-Denken; 'between_tools'
 * ist die niedrigste Stufe und hält dieses Verhalten. 'disabled' wirft auf 5.5
 * einen 400er. Effort explizit setzen (4.5 kannte keinen; 'high' = API-Default).
 */
export const SONNET_OPTIONS = {
  anthropic: {
    thinking: { type: 'between_tools' },
    effort: 'high',
  } satisfies AnthropicLanguageModelOptions,
}
