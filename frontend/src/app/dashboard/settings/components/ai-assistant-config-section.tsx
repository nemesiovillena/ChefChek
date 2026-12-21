'use client';

import { useState, useSyncExternalStore } from 'react';
import { AlertTriangle, Bot, Check, CheckCircle2, Loader2 } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import {
  ASSISTANT_KEY_STORE_PROVIDER,
  getApiKey,
  getApiKeyPresenceSnapshot,
  subscribeToApiKeyChanges,
} from '@/lib/ai-api-keys';
import {
  useAiAssistantConfig,
  useSaveAiAssistantConfig,
  type AiAssistantProvider,
} from '@/hooks/use-ai-assistant-config';
import { AI_MODELS, aiModelName, type AiModelOption } from '@/lib/ai-models';

const PROVIDER_LABELS: Record<AiAssistantProvider, string> = {
  openai: 'OpenAI',
  gemini: 'Gemini',
  anthropic: 'Anthropic',
  opencode: 'OpenCode Zen',
  openrouter: 'OpenRouter',
};

/** Proveedor del almacén «Claves API» que corresponde a cada proveedor del asistente. */
const KEY_STORE_PROVIDER = ASSISTANT_KEY_STORE_PROVIDER as Record<AiAssistantProvider, string>;

/** Último recurso del prefill cuando no hay nada configurado. */
const DEFAULT_MODEL_ID = AI_MODELS[0].id;

/**
 * Configuración del modelo IA del asistente "ChefChek" (chat en lenguaje
 * natural sobre precios/compras/recetas/stock), por tenant. La rejilla muestra
 * todos los modelos (igual que el motor OCR) y avisa si falta la API key del
 * proveedor; sin key para el proveedor elegido no se puede guardar. Al guardar,
 * la key del almacén local «Claves API» se sincroniza al servidor cifrada.
 */
export function AiAssistantConfigSection() {
  const addNotification = useNotification();
  const { data: config, isLoading } = useAiAssistantConfig();
  const saveMut = useSaveAiAssistantConfig();

  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    provider: 'openai' as AiAssistantProvider,
    model: '',
  });
  /** Modelo de respaldo ('' = ninguno). Se usa si el principal falla. */
  const [fallbackModelId, setFallbackModelId] = useState('');

  // Re-render en vivo cuando cambien las keys en «Claves API» (misma pestaña u otra).
  useSyncExternalStore(subscribeToApiKeyChanges, getApiKeyPresenceSnapshot, () => '');

  const hasLocalKey = (p: AiAssistantProvider) => Boolean(getApiKey(KEY_STORE_PROVIDER[p]));
  const hasServerKey = (p: AiAssistantProvider) => Boolean(config?.hasApiKey) && config?.provider === p;
  /** Hay una API key utilizable para ese proveedor (local en «Claves API», o ya
   *  guardada en el servidor si no se cambia de proveedor). */
  const keyReady = (p: AiAssistantProvider) => hasLocalKey(p) || hasServerKey(p);

  const startEditing = () => {
    const savedInCatalog = AI_MODELS.find((m) => m.id === config?.model);
    let provider: AiAssistantProvider;
    let model: string;
    if (savedInCatalog) {
      provider = savedInCatalog.provider;
      model = savedInCatalog.id;
    } else if (config?.model && config.provider) {
      // Modelo guardado fuera del catálogo (p.ej. un id retirado): conservarlo.
      provider = config.provider;
      model = config.model;
    } else {
      provider = AI_MODELS[0].provider;
      model = DEFAULT_MODEL_ID;
    }
    setForm({ provider, model });
    setFallbackModelId(config?.fallbackModel ?? '');
    setEditing(true);
  };

  const handleModelPick = (option: AiModelOption) => {
    setForm((f) => ({ ...f, provider: option.provider, model: option.id }));
  };

  const handleSave = async () => {
    try {
      // La key viaja del almacén «Claves API» al servidor (cifrada, multi-
      // dispositivo), igual que al elegir el motor de extracción OCR. Vacía
      // (= proveedor visible solo por key de servidor) → conservar la guardada.
      const apiKey = getApiKey(KEY_STORE_PROVIDER[form.provider]);
      const fallback = AI_MODELS.find((m) => m.id === fallbackModelId);
      const fallbackKey = fallback ? getApiKey(KEY_STORE_PROVIDER[fallback.provider]) : '';
      await saveMut.mutateAsync({
        provider: form.provider,
        model: form.model.trim(),
        apiKey: apiKey || undefined,
        ...(fallback
          ? {
              fallbackProvider: fallback.provider,
              fallbackModel: fallback.id,
              fallbackApiKey: fallbackKey || undefined,
            }
          : { clearFallback: Boolean(config?.fallbackModel) }),
      });
      setEditing(false);
      addNotification({
        type: 'success',
        title: 'Asistente configurado',
        message: 'ChefChek ya puede responder tus preguntas.',
      });
    } catch (e) {
      addNotification({
        type: 'error',
        title: 'No se pudo guardar',
        message: e instanceof Error ? e.message : 'Error desconocido',
      });
    }
  };

  const selectedModel = AI_MODELS.find((m) => m.id === form.model);
  const selectedProvider = selectedModel?.provider ?? form.provider;
  const selectedKeyReady = keyReady(selectedProvider);

  return (
    <section className="rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--on-surface)]">
        <Bot className="h-5 w-5 text-[var(--primary)]" />
        Asistente IA (ChefChek)
      </h2>
      <p className="mt-1 text-sm text-[var(--on-surface-variant)]">
        Modelo de IA que usa el asistente para responder preguntas sobre precios,
        compras, recetas y stock. Elige cualquier modelo; necesitas la API key de
        su proveedor en «Claves de IA» (más abajo). Se guarda cifrada en el servidor.
      </p>

      {isLoading ? (
        <div className="flex items-center gap-2 py-6 text-[var(--on-surface-variant)]">
          <Loader2 className="h-4 w-4 animate-spin" /> Cargando…
        </div>
      ) : !editing ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {config?.provider ? (
            <p className="text-sm text-[var(--on-surface)]">
              {config.model ? aiModelName(config.model) : PROVIDER_LABELS[config.provider]}
              {(() => {
                const cost = AI_MODELS.find((m) => m.id === config.model)?.cost;
                return cost ? <span className="text-[var(--on-surface-variant)]"> ({cost}/llamada)</span> : null;
              })()}
              {' · '}
              {keyReady(config.provider) ? (
                <span className="inline-flex items-center gap-1 font-medium text-green-600">
                  <CheckCircle2 className="h-3.5 w-3.5" /> API key configurada
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-medium text-amber-600">
                  <AlertTriangle className="h-3.5 w-3.5" /> sin clave: añádela en «Claves de IA»
                </span>
              )}
            </p>
          ) : (
            <p className="text-sm italic text-[var(--on-surface-variant)]">
              Sin configurar: el asistente todavía no puede responder preguntas.
            </p>
          )}
          {config?.fallbackModel && (
            <p className="w-full text-xs text-[var(--on-surface-variant)]">
              Respaldo: {aiModelName(config.fallbackModel)}
              {config.hasFallbackApiKey ? '' : ' · sin clave guardada en el servidor'}
            </p>
          )}
          <button
            onClick={startEditing}
            className="rounded-xl border border-[var(--outline-variant)] px-4 py-2 text-sm font-medium text-[var(--on-surface)] hover:bg-[var(--surface-container-low)]"
          >
            {config?.provider ? 'Editar' : 'Configurar'}
          </button>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {/* Rejilla de modelos — misma interfaz que el motor de extracción OCR.
              *  Se muestran todos, pero solo son utilizables los del proveedor
              *  con API key agregada («Claves API» o servidor); el resto queda
              *  atenuado y no seleccionable. */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5">
            {AI_MODELS.map((model) => {
              const isSelected = form.model === model.id;
              const usable = keyReady(model.provider);
              return (
                <button
                  key={model.id}
                  type="button"
                  disabled={!usable}
                  onClick={() => handleModelPick(model)}
                  className={`relative rounded-lg border p-2 text-left transition-colors ${
                    isSelected
                      ? 'border-[var(--primary)] bg-[var(--surface-container-low)] ring-1 ring-[var(--primary)]'
                      : 'border-[var(--outline-variant)] hover:border-[var(--primary)]'
                  } ${usable ? '' : 'cursor-not-allowed opacity-40 hover:border-[var(--outline-variant)]'}`}
                >
                  {isSelected && (
                    <span className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--primary)] text-primary-foreground">
                      <Check className="h-2.5 w-2.5" strokeWidth={3} />
                    </span>
                  )}
                  {usable && !isSelected && (
                    <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-green-500" aria-hidden="true" />
                  )}
                  <div className="truncate text-xs font-medium text-[var(--on-surface)]">{model.name}</div>
                  <div className="text-[11px] text-[var(--on-surface-variant)]">{model.cost}/llamada</div>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-[var(--on-surface-variant)]">
            Los modelos atenuados necesitan la clave de su proveedor en «Claves de IA».
          </p>

          {/* Respaldo: si el modelo principal falla, el asistente reintenta con este. */}
          <div className="space-y-1">
            <label htmlFor="ai-fallback-model" className="block text-sm font-medium text-[var(--on-surface)]">
              Modelo de respaldo (opcional)
            </label>
            <select
              id="ai-fallback-model"
              value={fallbackModelId}
              onChange={(e) => setFallbackModelId(e.target.value)}
              className="w-full rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 py-2 text-sm text-[var(--on-surface)]"
            >
              <option value="">Ninguno</option>
              {AI_MODELS.filter((m) => m.id !== form.model).map((m) => (
                <option key={m.id} value={m.id} disabled={!keyReady(m.provider)}>
                  {PROVIDER_LABELS[m.provider]}: {m.name} ({m.cost}/llamada)
                  {keyReady(m.provider) ? '' : ' · sin clave'}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-[var(--on-surface-variant)]">
              Si el modelo principal falla (saturación, clave o modelo retirado), el asistente
              reintenta una vez con este. Necesita su propia clave en «Claves de IA».
            </p>
          </div>

          {/* Descripción del modelo elegido + aviso de key (igual que el motor OCR) */}
          <p className="text-xs text-[var(--on-surface-variant)]">
            {selectedModel
              ? `${selectedModel.name}: ${selectedModel.desc}.`
              : `Modelo personalizado: ${form.model}`}
          </p>
          {selectedKeyReady ? (
            <p className="flex items-center gap-1 text-xs text-green-600">
              <CheckCircle2 className="h-3 w-3" />
              API key de {PROVIDER_LABELS[selectedProvider]} configurada
            </p>
          ) : (
            <p className="flex items-start gap-1 text-xs text-amber-600">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              Configura la clave de {PROVIDER_LABELS[selectedProvider]} en «Claves
              API», más abajo, para poder usar este modelo.
            </p>
          )}

          <div className="flex gap-2">
            <button
              onClick={handleSave}
              disabled={saveMut.isPending || !selectedKeyReady}
              className="rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              {saveMut.isPending ? 'Guardando…' : 'Guardar'}
            </button>
            <button
              onClick={() => setEditing(false)}
              className="rounded-xl border border-[var(--outline-variant)] px-4 py-2 text-sm font-medium text-[var(--on-surface)]"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
