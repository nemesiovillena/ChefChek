'use client';

import PageHeader from '@/components/shared/page-header';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/contexts/auth.context';
import { useNotification } from '@/components/notification-system';
import { useRouter } from 'next/navigation';
import { AI_PROVIDERS, ASSISTANT_KEY_STORE_PROVIDER, OCR_MODELS, getApiKey, getApiKeyForModel, getOcrModel, getProviderForModel, sanitizeApiKey, setApiKey, setOcrModel } from '@/lib/ai-api-keys';
import { apiClient } from '@/lib/api-client';
import { Key, Eye, EyeOff, Check, AlertTriangle, Percent, ScanText, CheckCircle2, MessageSquare } from 'lucide-react';
import { ModuleListWidget } from '@/features/modules/components/module-list-widget';
import { RoleAccessPanel } from './components/role-access-panel';
import { PersonalPunchAccessPanel } from './components/personal-punch-access-panel';
import { DashboardDevicesConfigSection } from './components/dashboard-devices-config-section';
import { PushAlertsSection } from './components/push-alerts-section';
import { BackupConfigSection } from './components/backup-config-section';
import { CheckInConfigSection } from './components/check-in-config-section';
import { useCostingConfig, useUpdateCostingConfig } from '@/hooks/use-costing-config';
import { usePurchaseOrderConfig, useUpdatePurchaseOrderConfig } from '@/hooks/use-purchase-order-config';
import { useOcrConfig, useUpdateOcrConfig } from '@/hooks/use-ocr-config';
import { useAiAssistantConfig } from '@/hooks/use-ai-assistant-config';
import { useRecipeCaptureConfig } from '@/hooks/use-recipe-capture-config';
import { SmtpConfigSection } from './components/smtp-config-section';
import { MailInboxConfigSection } from './components/mail-inbox-config-section';
import { AiAssistantConfigSection } from './components/ai-assistant-config-section';
import { RecipeCaptureConfigSection } from './components/recipe-capture-config-section';
import { EtiquetadoConfigSection } from './components/etiquetado-config-section';
import { ConservationDefaultsSection } from './components/conservation-defaults-section';
import { SictedConfigSection } from './components/sicted-config-section';
import { RacionesConfigSection } from './components/raciones-config-section';
import { LocationsConfigSection } from './components/locations-config-section';
import { PriceAlertConfigSection } from './components/price-alert-config-section';
import { SettingsSectionIndex } from './components/settings-section-index';
import { UserLabelSettings } from './components/user-label-settings';

export const dynamic = 'force-dynamic';

interface TenantConfig {
  id: string;
  name: string;
  slug: string;
  domain?: string;
  isActive: boolean;
  createdAt: string;
}

/**
 * El rol Usuario solo ve el estado de la impresora de etiquetas (comprobar que
 * Browser Print la reconoce); el resto de Configuración es para gerencia.
 * Se bifurca aquí, antes de los hooks de la página completa, para no pedir al
 * servidor datos que ese rol no puede leer.
 */
export default function SettingsPage() {
  const { user } = useAuth();
  // La oficina (GESTION) tampoco gestiona el tenant: sus ajustes de fichaje
  // están en Personal → Ajustes de fichaje.
  if (user?.role === 'USER' || user?.role === 'GESTION') return <UserLabelSettings />;
  return <FullSettingsPage />;
}

function FullSettingsPage() {
  const { user, isLoading, isAuthenticated } = useAuth();
  const router = useRouter();
  const addNotification = useNotification();
  const [config, setConfig] = useState<TenantConfig | null>(null);
  const [pageLoading, setPageLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    domain: '',
  });

  // API keys state: provider id → key value
  const [apiKeys, setApiKeysState] = useState<Record<string, string>>(() => {
    const loaded: Record<string, string> = {};
    AI_PROVIDERS.forEach(p => {
      loaded[p.id] = getApiKey(p.id);
    });
    return loaded;
  });
  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({});
  const [savedKeys, setSavedKeys] = useState<Record<string, boolean>>({});

  // Costeo de recetas: coste objetivo máximo (%) global del tenant
  const { data: costingConfig } = useCostingConfig();

  // Texto fijo añadido a los pedidos generados desde una lista de compra
  const { data: purchaseOrderConfig } = usePurchaseOrderConfig();

  // Motor de extracción (OCR de albaranes): modelo IA + API key por tenant en
  // el servidor (compartido entre dispositivos). Se cachea también en
  // localStorage para compatibilidad con clientes antiguos.
  const { data: ocrServerConfig } = useOcrConfig();
  const updateOcrConfig = useUpdateOcrConfig();
  // Selección explícita del usuario (null = usar la config del servidor/localStorage).
  const [userOcrModel, setUserOcrModel] = useState<string | null>(null);
  const ocrModel =
    userOcrModel ??
    (ocrServerConfig?.model && ocrServerConfig.model !== 'regex'
      ? ocrServerConfig.model
      : getOcrModel());

  // Migración una sola vez: si el servidor aún no tiene config pero este
  // navegador sí (cliente previo a esta función), subirla. Efecto externo puro:
  // no llama a setState (evita renders en cascada).
  const ocrMigratedRef = useRef(false);
  useEffect(() => {
    if (!ocrServerConfig || ocrMigratedRef.current) return;
    ocrMigratedRef.current = true;
    const hasServer = ocrServerConfig.model && ocrServerConfig.model !== 'regex';
    if (hasServer) return;
    const localModel = getOcrModel();
    const localKey =
      localModel && localModel !== 'regex' ? getApiKeyForModel(localModel) : '';
    if (localModel && localModel !== 'regex' && localKey) {
      updateOcrConfig.mutate({ model: localModel, apiKey: localKey });
    }
  }, [ocrServerConfig, updateOcrConfig]);

  const handleOcrModelChange = (modelId: string) => {
    setUserOcrModel(modelId);
    setOcrModel(modelId); // cache local
    updateOcrConfig.mutate({ model: modelId, apiKey: getApiKeyForModel(modelId) });
  };
  const [ocrAdvancedOpen, setOcrAdvancedOpen] = useState(false);
  const selectedOcrModel = OCR_MODELS.find((m) => m.id === ocrModel);
  const ocrModelNeedsApiKey = ocrModel && ocrModel !== 'regex';
  // Hay key si está en localStorage (este navegador) o en el servidor (otro dispositivo).
  const ocrModelHasApiKey =
    ocrModelNeedsApiKey && (!!getApiKeyForModel(ocrModel) || !!ocrServerConfig?.hasApiKey);

  // Asistente IA: para saber si su proveedor tiene key guardada en el servidor.
  const { data: assistantConfig } = useAiAssistantConfig();
  // Captura de recetas: su modelo tiene config (y key) propia por tenant.
  const { data: recipeCaptureConfig } = useRecipeCaptureConfig();
  // Providers con key guardada en el servidor (cifrada, compartida entre
  // dispositivos): el motor OCR activo y el proveedor del asistente. Solo
  // esos dos persisten clave en servidor; el resto viven en este navegador.
  const serverKeyProviderIds = new Set<string>();
  if (ocrModelNeedsApiKey && ocrServerConfig?.hasApiKey) {
    const ocrProvider = getProviderForModel(ocrModel);
    if (ocrProvider) serverKeyProviderIds.add(ocrProvider);
  }
  if (assistantConfig?.hasApiKey && assistantConfig.provider) {
    serverKeyProviderIds.add(ASSISTANT_KEY_STORE_PROVIDER[assistantConfig.provider]);
  }
  if (recipeCaptureConfig?.hasApiKey && recipeCaptureConfig.provider) {
    serverKeyProviderIds.add(ASSISTANT_KEY_STORE_PROVIDER[recipeCaptureConfig.provider]);
  }

  // Handle authentication redirect in useEffect, not in render
  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.push('/login');
    }
  }, [isLoading, isAuthenticated, router]);

  useEffect(() => {
    if (!isAuthenticated || !user?.tenantId) return;
    const tenantId = user.tenantId;
    let cancelled = false;
    const fetchData = async () => {
      try {
        const response = await apiClient.get<TenantConfig>(`/v1/tenants/${tenantId}`);
        if (cancelled) return;
        setConfig(response.data);
        setFormData({
          name: response.data.name,
          domain: response.data.domain || '',
        });
      } catch (error) {
        console.error('Error fetching tenant config:', error);
      } finally {
        if (!cancelled) setPageLoading(false);
      }
    };
    fetchData();
    return () => { cancelled = true; };
  }, [isAuthenticated, user?.tenantId]);

  // Don't render anything if not authenticated or loading
  if (!isAuthenticated || isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface-sunken">
        <div className="text-lg">Cargando…</div>
      </div>
    );
  }

  const handleApiKeyChange = (providerId: string, key: string) => {
    setApiKeysState(prev => ({ ...prev, [providerId]: sanitizeApiKey(key) }));
    setSavedKeys(prev => ({ ...prev, [providerId]: false }));
  };

  const handleApiKeySave = (providerId: string) => {
    const key = apiKeys[providerId] || '';
    setApiKey(providerId, key); // cache local
    setSavedKeys(prev => ({ ...prev, [providerId]: true }));
    setTimeout(() => {
      setSavedKeys(prev => ({ ...prev, [providerId]: false }));
    }, 2000);
    // Si la key pertenece al modelo OCR activo, persistirla en el servidor
    // (multi-device). El resto de providers se guardan solo en localStorage
    // hasta que se seleccionen como motor OCR.
    if (getProviderForModel(ocrModel) === providerId && ocrModel && ocrModel !== 'regex') {
      updateOcrConfig.mutate({ model: ocrModel, apiKey: key });
    }
  };

  const toggleShowKey = (providerId: string) => {
    setShowKeys(prev => ({ ...prev, [providerId]: !prev[providerId] }));
  };

  /** Simple validation: key starts with expected prefix */
  const isKeyValid = (providerId: string): boolean | null => {
    const key = apiKeys[providerId];
    if (!key) return null;
    const provider = AI_PROVIDERS.find(p => p.id === providerId);
    if (!provider) return true;
    // keyPrefixes vacío = proveedor sin prefijo documentado (p. ej. OpenCode Zen).
    return (
      provider.keyPrefixes.length === 0 ||
      provider.keyPrefixes.some(prefix => key.startsWith(prefix))
    );
  };

  const handleSave = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!config) return;

    try {
      const response = await apiClient.patch<TenantConfig>(`/v1/tenants/${config.id}`, formData);
      setConfig(response.data);
      setEditing(false);
    } catch (error) {
      console.error('Error saving tenant config:', error);
      addNotification({ type: 'error', title: 'Error al guardar', message: 'No se pudieron guardar los cambios. Inténtalo de nuevo.' });
    }
  };

  if (isLoading || pageLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface-sunken">
        <div className="text-lg">Cargando…</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface-sunken">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <PageHeader title="Configuración" className="mb-4" />
        <SettingsSectionIndex />

        {/* Datos del negocio */}
        <div id="negocio" className="scroll-mt-40 bg-surface-raised shadow rounded-lg mb-6 p-6">
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-xl font-semibold">Datos del negocio</h2>
            {!editing && (
              <button
                onClick={() => setEditing(true)}
                className="px-4 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90"
              >
                Editar
              </button>
            )}
          </div>

          {editing ? (
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-text-default mb-1">
                  Nombre del negocio
                </label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full px-3 py-2 border border-line rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-text-default mb-1">
                  Dominio personalizado (opcional)
                </label>
                <input
                  type="text"
                  value={formData.domain}
                  onChange={(e) => setFormData({ ...formData, domain: e.target.value })}
                  className="w-full px-3 py-2 border border-line rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
                  placeholder="tudominio.com"
                />
              </div>
              <div className="flex space-x-4">
                <button
                  type="submit"
                  className="px-4 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90"
                >
                  Guardar cambios
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-4 py-2 bg-surface-container-high text-text-default rounded-md hover:bg-surface-container-highest"
                >
                  Cancelar
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="flex justify-between">
                <span className="text-text-soft">ID:</span>
                <span className="font-mono text-sm">{config?.id}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-soft">Slug:</span>
                <span className="font-mono text-sm">{config?.slug}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-soft">Nombre:</span>
                <span className="font-medium">{config?.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-soft">Dominio personalizado:</span>
                <span className="font-medium">{config?.domain || 'No configurado'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-soft">Estado:</span>
                <span className={`px-2 py-1 rounded-full text-xs font-semibold ${
                  config?.isActive
                    ? 'bg-success/15 text-success'
                    : 'bg-error/15 text-error'
                }`}>
                  {config?.isActive ? 'Activo' : 'Inactivo'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-soft">Creado:</span>
                <span className="font-medium">
                  {config?.createdAt ? new Date(config.createdAt).toLocaleDateString() : ''}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Costeo de Recetas */}
        <div id="costeo" className="scroll-mt-40 bg-surface-raised shadow rounded-lg mb-6 p-6">
          <div className="flex items-center gap-2 mb-4">
            <Percent className="h-5 w-5 text-primary" />
            <h2 className="text-xl font-semibold">Costeo de recetas</h2>
          </div>
          <p className="text-sm text-text-muted mb-4">
            Coste objetivo máximo aplicado por defecto al escandallo de las recetas, y multiplicador usado para calcular el PVP teórico (coste × multiplicador).
          </p>
          <CostingConfigForm
            key={`${costingConfig?.targetCostPercentage ?? 'loading'}-${costingConfig?.theoreticalPriceMultiplier ?? 'loading'}`}
            initialTargetCostPercentage={costingConfig?.targetCostPercentage ?? 30}
            initialTheoreticalPriceMultiplier={costingConfig?.theoreticalPriceMultiplier ?? 4}
          />
        </div>

        <div id="avisos-precio" className="scroll-mt-40">
          <PriceAlertConfigSection />
        </div>

        <div id="etiquetas" className="scroll-mt-40">
          <EtiquetadoConfigSection />
        </div>

        <div id="conservacion" className="scroll-mt-40">
          <ConservationDefaultsSection />
        </div>

        <div id="sicted" className="scroll-mt-40">
          <SictedConfigSection />
        </div>

        <div id="contador-platos" className="scroll-mt-40">
          <RacionesConfigSection />
        </div>

        <div id="locales" className="scroll-mt-40">
          <LocationsConfigSection />
        </div>

        {/* Lectura de albaranes: básica (sin IA) o con IA; el modelo concreto va plegado en «Avanzado». */}
        <div id="ocr" className="scroll-mt-40 bg-surface-raised shadow rounded-lg mb-6 p-6">
          <div className="flex items-center gap-2 mb-2">
            <ScanText className="h-5 w-5 text-primary" strokeWidth={1.5} aria-hidden />
            <h2 className="text-xl font-semibold">Lectura de albaranes</h2>
          </div>
          <p className="text-sm text-text-muted mb-4">Cómo lee ChefChek las fotos de albaranes que subes.</p>
          <div role="radiogroup" aria-label="Lectura de albaranes" className="grid gap-2 sm:grid-cols-2">
            {[
              { ai: false, title: 'Básica, sin IA', text: 'Gratis. Lee el texto tal cual y puede dejar líneas sin reconocer.' },
              { ai: true, title: 'Con IA', text: 'Reconoce artículos, cantidades y precios. Cuesta céntimos por albarán y necesita la clave del servicio de IA.' },
            ].map((opt) => {
              const selected = opt.ai === Boolean(ocrModelNeedsApiKey);
              return (
                <button
                  key={opt.title}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    if (!opt.ai) handleOcrModelChange('regex');
                    else if (!ocrModelNeedsApiKey) setOcrAdvancedOpen(true);
                  }}
                  className={`min-h-[44px] rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                    selected ? 'border-primary bg-surface-subtle ring-1 ring-primary' : 'border-line-soft hover:border-primary/60'
                  }`}
                >
                  <div className="text-sm font-semibold text-text-strong">{opt.title}</div>
                  <div className="mt-1 text-sm text-text-muted">{opt.text}</div>
                </button>
              );
            })}
          </div>
          {ocrModelNeedsApiKey && (
            <p className="text-sm mt-3 flex items-center gap-1.5">
              {ocrModelHasApiKey ? (
                <span className="text-success flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} aria-hidden />
                  Funcionando con {selectedOcrModel?.name ?? ocrModel}
                </span>
              ) : (
                <span className="text-warning flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4" strokeWidth={1.5} aria-hidden />
                  Falta la clave: añádela en «Claves de IA», más abajo
                </span>
              )}
            </p>
          )}
          <details
            className="mt-4 rounded-lg border border-line-soft"
            open={ocrAdvancedOpen}
            onToggle={(e) => setOcrAdvancedOpen(e.currentTarget.open)}
          >
            <summary className="flex min-h-[44px] cursor-pointer items-center px-3 text-sm font-medium text-text-strong">
              Avanzado: modelo de IA
            </summary>
            <div className="px-3 pb-3">
              {!ocrModelNeedsApiKey && (
                <p className="mb-3 text-sm text-text-muted">Para leer con IA, elige un modelo.</p>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {OCR_MODELS.filter((m) => m.id !== 'regex').map((model) => (
                  <button
                    key={model.id}
                    type="button"
                    aria-pressed={ocrModel === model.id}
                    onClick={() => handleOcrModelChange(model.id)}
                    className={`min-h-[44px] p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      ocrModel === model.id
                        ? 'border-primary bg-surface-subtle ring-1 ring-primary'
                        : 'border-line-soft hover:border-primary/60'
                    }`}
                  >
                    <div className="text-xs font-medium text-text-strong truncate">{model.name}</div>
                    <div className="text-xs text-text-muted">{model.cost} por albarán</div>
                  </button>
                ))}
              </div>
              {selectedOcrModel && ocrModelNeedsApiKey && (
                <p className="text-xs text-text-muted mt-3">{selectedOcrModel.desc}</p>
              )}
            </div>
          </details>
        </div>

        {/* SMTP para envío de pedidos (módulo Compras) */}
        <div id="correo" className="scroll-mt-40 mb-6 mt-6">
          <SmtpConfigSection />
        </div>

        {/* Buzón del restaurante (módulo correo): leer y enviar desde Personal → Correo */}
        <div id="correo-restaurante" className="scroll-mt-40 mb-6">
          <MailInboxConfigSection />
        </div>

        {/* Asistente IA "ChefChek" */}
        <div id="asistente" className="scroll-mt-40 mb-6">
          <AiAssistantConfigSection />
        </div>

        {/* Modelo IA de la Captura de recetas (solo modelos con visión) */}
        <div id="captura-recetas-ia" className="scroll-mt-40 mb-6">
          <RecipeCaptureConfigSection />
        </div>

        {/* Texto fijo del pedido al proveedor */}
        <div id="mensaje-proveedor" className="scroll-mt-40 bg-surface-raised shadow rounded-lg mb-6 p-6">
          <div className="flex items-center gap-2 mb-4">
            <MessageSquare className="h-5 w-5 text-primary" />
            <h2 className="text-xl font-semibold">Mensaje al proveedor</h2>
          </div>
          <p className="text-sm text-text-muted mb-4">
            Texto que se añade a todo pedido generado desde una lista de compra (PDF, email y WhatsApp), después del listado de artículos.
          </p>
          <PurchaseOrderNoteForm
            key={purchaseOrderConfig?.supplierNote ?? 'loading'}
            initialSupplierNote={purchaseOrderConfig?.supplierNote ?? ''}
          />
        </div>

        {/* Claves de los servicios de IA: configuración técnica, plegada por defecto. */}
        <details id="claves-api" className="scroll-mt-40 bg-surface-raised shadow rounded-lg p-6">
          <summary className="flex min-h-[44px] cursor-pointer items-center gap-2">
            <Key className="h-5 w-5 text-primary" strokeWidth={1.5} aria-hidden />
            <h2 className="text-xl font-semibold">Claves de IA</h2>
            <span className="text-sm font-normal text-text-muted">(avanzado)</span>
          </summary>
          <p className="text-sm text-text-muted mb-6 mt-4">
            Configura las claves API de los proveedores de IA para la extracción de datos de albaranes
            y el asistente ChefChek. La clave del motor de extracción seleccionado se guarda en el
            servidor (cifrada) y se comparte entre todos tus dispositivos; el resto quedan solo en
            este navegador.
          </p>
          <div className="space-y-6">
            {AI_PROVIDERS.map((provider) => {
              const hasKey = !!apiKeys[provider.id];
              // Key en el servidor para algún motor que la usa (OCR/asistente):
              // agregada desde otro dispositivo aunque este navegador no la tenga.
              const hasServerKey = serverKeyProviderIds.has(provider.id);
              const validity = isKeyValid(provider.id);
              const isSaved = savedKeys[provider.id];
              const isShown = showKeys[provider.id];

              return (
                <div key={provider.id} className="border border-line-soft rounded-lg p-4">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-text-strong">{provider.name}</span>
                      {hasKey ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-success/15 text-success">
                          <Check className="h-3 w-3" /> Configurada
                        </span>
                      ) : hasServerKey ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-success/10 text-success ring-1 ring-inset ring-success/40">
                          <CheckCircle2 className="h-3 w-3" /> Guardada en el servidor
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-surface-subtle text-text-muted">
                          Sin clave
                        </span>
                      )}
                    </div>
                    {validity === false && (
                      <span className="inline-flex items-center gap-1 text-xs text-amber-600">
                        <AlertTriangle className="h-3 w-3" />
                        Formato inesperado
                      </span>
                    )}
                  </div>

                  {/* Available models for this provider */}
                  <div className="flex flex-wrap gap-1 mb-3">
                    {provider.models.map(m => (
                      <span key={m.id} className="px-2 py-0.5 rounded text-xs bg-surface-subtle text-text-soft">
                        {m.name}
                      </span>
                    ))}
                  </div>

                  {/* API Key Input */}
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <input
                        type={isShown ? 'text' : 'password'}
                        value={apiKeys[provider.id] || ''}
                        onChange={(e) => handleApiKeyChange(provider.id, e.target.value)}
                        placeholder={provider.keyPlaceholder}
                        className="w-full px-3 py-2 pr-10 border border-line rounded-md focus:outline-none focus:ring-2 focus:ring-ring text-sm font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => toggleShowKey(provider.id)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-soft"
                      >
                        {isShown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleApiKeySave(provider.id)}
                      className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
                        isSaved
                          ? 'bg-green-600 text-white'
                          : 'bg-primary text-primary-foreground hover:bg-primary/90'
                      }`}
                    >
                      {isSaved ? '✓ Guardada' : 'Guardar'}
                    </button>
                    {hasKey && (
                      <button
                        type="button"
                        onClick={() => {
                          handleApiKeyChange(provider.id, '');
                          handleApiKeySave(provider.id);
                        }}
                        className="px-3 py-2 border border-error/50 text-error rounded-md text-sm hover:bg-error/10"
                      >
                        Eliminar
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </details>

        {/* Module Configuration */}
        <div id="modulos" className="scroll-mt-40 mt-6">
          <ModuleListWidget />
        </div>

        {/* Check-in: qué ve y qué puede hacer el empleado al fichar */}
        <div id="check-in" className="scroll-mt-40 mt-6">
          <CheckInConfigSection />
        </div>

        {/* Avisos en el móvil: solo para quien está autorizado */}
        <div id="avisos" className="scroll-mt-40 mt-6 empty:hidden">
          <PushAlertsSection />
        </div>

        {/* Copias de seguridad (OWNER/ADMIN): estado de la copia del servidor */}
        <div id="copias-seguridad" className="scroll-mt-40 mt-6 empty:hidden">
          <BackupConfigSection />
        </div>

        {/* Permisos por rol (OWNER/ADMIN): qué apartados ven USER y VIEWER */}
        <div id="permisos" className="scroll-mt-40 mt-6">
          <RoleAccessPanel />
        </div>

        {/* Quién puede fichar desde su propia cuenta (el resto, solo en el kiosco) */}
        <div id="fichar-cuenta" className="scroll-mt-40 mt-6">
          <PersonalPunchAccessPanel />
        </div>

        {/* Inicio de cada dispositivo compartido: título y cards (OWNER/ADMIN) */}
        <div id="pantallas" className="scroll-mt-40 mt-6">
          <DashboardDevicesConfigSection />
        </div>
      </div>
    </div>
  );
}

/** Formulario del texto fijo del pedido al proveedor; se remonta (via key) cuando llega un nuevo valor del servidor. */
function PurchaseOrderNoteForm({ initialSupplierNote }: { initialSupplierNote: string }) {
  const updateMutation = useUpdatePurchaseOrderConfig();
  const [supplierNote, setSupplierNote] = useState(initialSupplierNote);
  const [saved, setSaved] = useState(false);

  const handleSave = async () => {
    await updateMutation.mutateAsync({ supplierNote });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className="space-y-3">
      <textarea
        value={supplierNote}
        onChange={(e) => setSupplierNote(e.target.value)}
        rows={3}
        placeholder="Si no dispone de algún artículo, por favor, comuníquelo."
        className="w-full px-3 py-2 border border-line rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-ring"
      />
      <button
        type="button"
        onClick={handleSave}
        disabled={updateMutation.isPending}
        className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
          saved ? 'bg-green-600 text-white' : 'bg-primary text-primary-foreground hover:bg-primary/90'
        } disabled:opacity-50`}
      >
        {saved ? '✓ Guardado' : 'Guardar'}
      </button>
    </div>
  );
}

/** Formulario del % de coste objetivo y del multiplicador de PVP teórico, ambos globales; se remonta (via key) cuando llega un nuevo valor del servidor. */
function CostingConfigForm({
  initialTargetCostPercentage,
  initialTheoreticalPriceMultiplier,
}: {
  initialTargetCostPercentage: number;
  initialTheoreticalPriceMultiplier: number;
}) {
  const updateCostingConfigMutation = useUpdateCostingConfig();
  const [targetCostPercentage, setTargetCostPercentage] = useState(String(initialTargetCostPercentage));
  const [theoreticalPriceMultiplier, setTheoreticalPriceMultiplier] = useState(String(initialTheoreticalPriceMultiplier));
  const [saved, setSaved] = useState(false);

  const handleSave = async () => {
    const targetCostValue = parseFloat(targetCostPercentage);
    const multiplierValue = parseFloat(theoreticalPriceMultiplier);
    if (Number.isNaN(targetCostValue) || targetCostValue < 0 || targetCostValue > 100) return;
    if (Number.isNaN(multiplierValue) || multiplierValue <= 0) return;
    await updateCostingConfigMutation.mutateAsync({
      targetCostPercentage: targetCostValue,
      theoreticalPriceMultiplier: multiplierValue,
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className="flex items-end gap-3">
      <div>
        <label className="block text-sm font-medium text-text-default mb-1">
          Coste objetivo máximo (%)
        </label>
        <input
          type="number"
          min={0}
          max={100}
          step="any"
          value={targetCostPercentage}
          onChange={(e) => setTargetCostPercentage(e.target.value)}
          className="w-32 px-3 py-2 border border-line rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
        />
      </div>
      <div>
        <label className="block text-sm font-medium text-text-default mb-1">
          Multiplicador PVP teórico
        </label>
        <input
          type="number"
          min={0.1}
          max={100}
          step="any"
          value={theoreticalPriceMultiplier}
          onChange={(e) => setTheoreticalPriceMultiplier(e.target.value)}
          className="w-32 px-3 py-2 border border-line rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
        />
      </div>
      <button
        type="button"
        onClick={handleSave}
        disabled={updateCostingConfigMutation.isPending}
        className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
          saved ? 'bg-green-600 text-white' : 'bg-primary text-primary-foreground hover:bg-primary/90'
        } disabled:opacity-50`}
      >
        {saved ? '✓ Guardado' : 'Guardar'}
      </button>
    </div>
  );
}