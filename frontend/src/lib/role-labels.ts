/** Nombre de cada rol tal como se enseña en pantalla. */
export const ROLE_LABELS: Record<string, string> = {
  SUPERADMIN: 'Superadmin',
  OWNER: 'Propietario',
  ADMIN: 'Administrador',
  USER: 'Usuario',
  USER_CUINER: 'Usuario con Cuiner',
  GESTION: 'Gestión',
  VIEWER: 'Solo lectura',
};

export function roleLabel(role?: string | null): string {
  if (!role) return '';
  return ROLE_LABELS[role] ?? role;
}
