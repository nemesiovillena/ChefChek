'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAuth } from '@/contexts/auth.context';
import { useRouter } from 'next/navigation';
import apiClient from '@/lib/api-client';
import { slugify } from '@/lib/utils';
import { rememberRestaurant, useRememberedRestaurant } from '@/lib/remembered-restaurant';
import { AuthCard, AuthError, FieldError, authInputClass, authLabelClass, authSubmitClass } from '@/components/auth/auth-card';

export const dynamic = 'force-dynamic';

// El restaurante puede venir recordado de este dispositivo; si no, se comprueba
// junto a los demás campos (ver requireTenant).
const loginSchema = z.object({
  tenantSlug: z.string(),
  email: z.string().email('Escribe un correo válido, por ejemplo nombre@restaurante.com.'),
  password: z.string().min(4, 'La contraseña tiene al menos 4 caracteres.'),
});

type LoginFormData = z.infer<typeof loginSchema>;

/**
 * Quien no gestiona y tiene ficha de empleado entra por "Mi espacio" si el
 * portal está activo; el resto, por el panel.
 */
async function landingPath(user: { role: string; isSharedAccount?: boolean }): Promise<string> {
  if (!['USER', 'VIEWER'].includes(user.role) || user.isSharedAccount) return '/dashboard';
  try {
    await apiClient.get('/v1/rrhh/me/profile');
    return '/dashboard/mi-espacio';
  } catch {
    return '/dashboard';
  }
}

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const remembered = useRememberedRestaurant();
  const [changingRestaurant, setChangingRestaurant] = useState(false);
  const [isLoading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const showRemembered = Boolean(remembered) && !changingRestaurant;
  const form = useForm<LoginFormData>({ resolver: zodResolver(loginSchema), defaultValues: { tenantSlug: '' } });
  const errors = form.formState.errors;

  // Sin restaurante recordado el campo es obligatorio. Se marca también cuando
  // fallan otros campos, para decir todo lo que falta de una vez.
  const requireTenant = (): boolean => {
    if (showRemembered || slugify(form.getValues('tenantSlug'))) return true;
    form.setError('tenantSlug', { message: 'Escribe el código de tu restaurante.' }, { shouldFocus: true });
    return false;
  };

  const onSubmit = async (data: LoginFormData) => {
    if (!requireTenant()) return;
    const tenantSlug = showRemembered ? (remembered ?? '') : slugify(data.tenantSlug);
    setLoading(true);
    setError('');
    try {
      const user = await login({ email: data.email, password: data.password, tenantSlug });
      rememberRestaurant(tenantSlug);
      router.push(await landingPath(user));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se ha podido entrar. Revisa los datos y vuelve a intentarlo.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard heading="Iniciar sesión" description="Entra con los datos que te dio tu restaurante.">
      <form className="mt-8 space-y-stack-md" onSubmit={form.handleSubmit(onSubmit, requireTenant)} noValidate>
        <AuthError message={error} />

        {showRemembered ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-[var(--surface-container-high)] py-2 pl-stack-md pr-2">
            <div className="flex min-w-0 flex-col">
              <span className="font-label-sm text-label-sm text-on-surface-variant">Restaurante</span>
              <span className="truncate font-body-md text-body-md font-semibold text-primary">{remembered}</span>
            </div>
            <button
              type="button"
              onClick={() => setChangingRestaurant(true)}
              className="min-h-[44px] shrink-0 rounded-md border border-border px-stack-md font-label-md text-label-md text-on-surface hover:bg-[var(--surface-container-highest)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--secondary)] cursor-pointer"
            >
              Cambiar
            </button>
          </div>
        ) : (
          <div>
            <label htmlFor="tenantSlug" className={authLabelClass}>
              Restaurante
            </label>
            <input
              id="tenantSlug"
              type="text"
              autoComplete="organization"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="warynessy"
              aria-describedby={errors.tenantSlug ? 'tenantSlug-error tenantSlug-ayuda' : 'tenantSlug-ayuda'}
              aria-invalid={Boolean(errors.tenantSlug)}
              {...form.register('tenantSlug')}
              className={authInputClass}
            />
            <FieldError id="tenantSlug-error" message={errors.tenantSlug?.message} />
            <p id="tenantSlug-ayuda" className="mt-2 font-label-sm text-label-sm text-on-surface-variant">
              El código que te dio ChefChek. Este dispositivo lo recordará.
            </p>
          </div>
        )}

        <div>
          <label htmlFor="email" className={authLabelClass}>
            Correo electrónico
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="nombre@restaurante.com"
            aria-describedby={errors.email ? 'email-error' : undefined}
            aria-invalid={Boolean(errors.email)}
            {...form.register('email')}
            className={authInputClass}
          />
          <FieldError id="email-error" message={errors.email?.message} />
        </div>

        <div>
          <label htmlFor="password" className={authLabelClass}>
            Contraseña
          </label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            aria-describedby={errors.password ? 'password-error' : undefined}
            aria-invalid={Boolean(errors.password)}
            {...form.register('password')}
            className={authInputClass}
          />
          <FieldError id="password-error" message={errors.password?.message} />
        </div>

        <div className="pt-2">
          <button type="submit" disabled={isLoading} className={authSubmitClass}>
            {isLoading ? 'Entrando…' : 'Iniciar sesión'}
          </button>
        </div>
      </form>
    </AuthCard>
  );
}
