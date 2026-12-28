#!/usr/bin/env bash
# Falla si un cambio toca pantallas o módulos y ninguna guía de la Ayuda.
# Uso: check-help-guides-updated.sh <base> <head>
# PR_BODY: descripción del PR; «Ayuda: sin cambios <motivo>» lo da por revisado.
set -euo pipefail

changed=$(git diff --name-only "$1...$2")
code=$(grep -E '^(frontend/src/(app|components|features|hooks)|backend/src/modules)/' <<<"$changed" |
  grep -vE '\.(spec|test)\.tsx?$|^frontend/src/features/help/' || true)

if [ -z "$code" ]; then
  echo "No toca pantallas ni módulos."
elif grep -q '^frontend/src/features/help/guides/' <<<"$changed"; then
  echo "El cambio incluye su guía de la Ayuda."
elif grep -qiE '^[^[:alnum:]]*Ayuda: sin cambios[^[:alnum:]]+[[:alnum:]]' <<<"${PR_BODY:-}"; then
  echo "La descripción del PR indica por qué la Ayuda no cambia."
else
  echo "::error::Este cambio toca pantallas o módulos y ninguna guía de frontend/src/features/help/guides/."
  echo "Corrige la guía del módulo. Si no cambia nada para quien lo usa, escribe en la"
  echo "descripción del PR «Ayuda: sin cambios» y el motivo, y vuelve a lanzar esta comprobación."
  echo "Archivos:"
  head -20 <<<"$code"
  exit 1
fi
