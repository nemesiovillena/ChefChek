'use client';

import AllergenIcon from '@/components/shared/allergen-icon';
import { useAllergens } from '@/hooks/use-allergens';

interface TabAlergenosProps {
  allergens: number[];
  setAllergens: (allergens: number[]) => void;
  hideAllergens: boolean;
  setHideAllergens: (value: boolean) => void;
}

export default function TabAlergenos({ allergens, setAllergens, hideAllergens, setHideAllergens }: TabAlergenosProps) {
  // Catálogo BD: fuente de ids y nombres; los pictogramas UE los resuelve AllergenIcon.
  const { allergens: allergenCatalog } = useAllergens();

  const toggleAllergen = (id: number) => {
    if (allergens.includes(id)) {
      setAllergens(allergens.filter((a) => a !== id));
    } else {
      setAllergens([...allergens, id]);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <label className="block text-sm font-medium text-text-default mb-3">Seleccionar Alérgenos</label>
        <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
          {allergenCatalog.map((allergen) => {
            const isSelected = allergens.includes(allergen.id);
            return (
              <button
                key={allergen.id}
                type="button"
                onClick={() => toggleAllergen(allergen.id)}
                className={`flex flex-col items-center p-2 rounded-lg border-2 transition-all ${
                  isSelected ? 'border-primary bg-secondary-container/50 shadow-sm' : 'border-line-soft hover:border-line'
                }`}
                title={allergen.name}
              >
                <AllergenIcon id={allergen.id} name={allergen.name} icon={allergen.icon} size={32} />
                <span className={`text-xs mt-1 text-center leading-tight ${isSelected ? 'font-bold text-primary' : 'text-text-soft'}`}>
                  {allergen.name}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center gap-3 p-3 bg-surface-sunken rounded-lg">
        <input
          type="checkbox"
          id="hideAllergens"
          checked={hideAllergens}
          onChange={(e) => setHideAllergens(e.target.checked)}
          className="h-4 w-4 text-primary border-line rounded focus:ring-ring"
        />
        <label htmlFor="hideAllergens" className="text-sm text-text-default">
          Ocultar en etiquetado
        </label>
        <span className="text-xs text-text-muted ml-2">Los alérgenos no se mostrarán en el etiquetado</span>
      </div>
    </div>
  );
}
