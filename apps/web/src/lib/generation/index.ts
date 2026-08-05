/** Public surface of live widget generation. */
export {
  DEFAULT_PROVIDER_ID,
  PROVIDERS,
  byokProviders,
  getProvider,
  requireProvider,
  type ProviderId,
  type ProviderSpec,
} from "./providers";
export {
  forgetAllByokKeys,
  forgetByokKey,
  isByokStorageAvailable,
  maskKey,
  readByokKey,
  saveByokKey,
  storedByokProviders,
} from "./byokStore";
export {
  GenerationError,
  GenerationUnavailableError,
  WIDGET_SYSTEM_PROMPT,
  buildMessages,
  createGenerationRecorder,
  extractSource,
  gatewayCallerFromRequest,
  gatewayCallerFromTransport,
  generateWidget,
  resolveCredentials,
  type GatewayCaller,
  type GatewayRequestFn,
  type GenerateWidgetOptions,
  type GenerateWidgetResult,
  type GenerationCredentials,
  type ResolveCredentialsInput,
} from "./client";
