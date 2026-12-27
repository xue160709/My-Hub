export type Protocol = 'chat' | 'responses' | 'messages';

export interface ProviderConfig {
  name: string;
  baseUrl: string;
  protocol: Protocol;
  exactUrl: boolean;
  apiKey: string;
  model: string;
  stream: boolean;
}

export interface LLMSettings {
  version: 2;
  prioritizeGeminiNano: boolean;
  selectedProvider: string;
  providers: Record<string, ProviderConfig>;
}
