'use client';

import { Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/auth.context';
import { useWebSite } from '@/hooks/use-web-site';
import { WebSiteSettingsForm } from '../components/web-site-settings-form';

const MANAGER_ROLES = ['ADMIN', 'OWNER', 'SUPERADMIN'];

export default function WebConfigurationPage() {
  const { user, isLoading: authLoading } = useAuth();
  const canManage = MANAGER_ROLES.includes(user?.role ?? '');
  const site = useWebSite();

  return (
    <div className="px-margin-mobile md:px-margin-desktop mx-auto max-w-container-max-width pb-28 pt-8">
      <h2 className="font-headline-lg text-headline-lg text-primary mb-2">Web del restaurante</h2>
      <p className="mb-6 text-[var(--on-surface-variant)]">
        Dirección, plantilla, secciones e idiomas de la web pública. Todo lo que se ve en ella se gestiona desde ChefChek.
      </p>
      {authLoading || (canManage && site.isLoading) ? (
        <Loader2 className="h-6 w-6 animate-spin text-[var(--on-surface-variant)]" aria-label="Cargando" />
      ) : !canManage ? (
        <p className="text-[var(--on-surface-variant)]">Esta sección es solo para gerencia.</p>
      ) : site.error || !site.data ? (
        <p className="text-[var(--error)]">No se ha podido cargar la configuración de la web.</p>
      ) : (
        // `key`: si otro guardado cambia los datos, el formulario se rehace con ellos.
        <WebSiteSettingsForm key={site.data.updatedAt} site={site.data} />
      )}
    </div>
  );
}
