'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/auth.context';
import { AuthCard, AuthError, FieldError, authInputClass, authLabelClass, authSubmitClass } from '@/components/auth/auth-card';

export const dynamic = 'force-dynamic';

// Entrada de la plataforma, aparte de la de los restaurantes para que su
// personal no vea una puerta que no es para ellos.
const schema = z.object({
  email: z.string().email('Escribe un correo válido.'),
  password: z.string().min(6, 'La contraseña tiene al menos 6 caracteres.'),
});

type FormData = z.infer<typeof schema>;

export default function SuperadminLoginPage() {
  const { loginSuperadmin } = useAuth();
  const router = useRouter();
  const [isLoading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const form = useForm<FormData>({ resolver: zodResolver(schema) });
  const errors = form.formState.errors;

  const onSubmit = async (data: FormData) => {
    setLoading(true);
    setError('');
    try {
      await loginSuperadmin(data.email, data.password);
      router.push('/superadmin');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se ha podido entrar. Revisa los datos y vuelve a intentarlo.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard heading="Acceso de la plataforma" description="Administración de ChefChek.">
      <form className="mt-8 space-y-stack-md" onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <AuthError message={error} />
        <div>
          <label htmlFor="sa-email" className={authLabelClass}>
            Correo electrónico
          </label>
          <input
            id="sa-email"
            type="email"
            autoComplete="email"
            aria-describedby={errors.email ? 'sa-email-error' : undefined}
            aria-invalid={Boolean(errors.email)}
            {...form.register('email')}
            className={authInputClass}
          />
          <FieldError id="sa-email-error" message={errors.email?.message} />
        </div>
        <div>
          <label htmlFor="sa-password" className={authLabelClass}>
            Contraseña
          </label>
          <input
            id="sa-password"
            type="password"
            autoComplete="current-password"
            aria-describedby={errors.password ? 'sa-password-error' : undefined}
            aria-invalid={Boolean(errors.password)}
            {...form.register('password')}
            className={authInputClass}
          />
          <FieldError id="sa-password-error" message={errors.password?.message} />
        </div>
        <div className="pt-2">
          <button type="submit" disabled={isLoading} className={authSubmitClass}>
            {isLoading ? 'Entrando…' : 'Entrar'}
          </button>
        </div>
      </form>
    </AuthCard>
  );
}
