import { useState } from 'react';
import { Utensils } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

export function FoodImage({ src, alt, className = 'h-44 w-full object-cover' }) {
  const [failed, setFailed] = useState(false);
  const { t } = useLanguage();

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-forest-50 text-forest-700 ${className}`}
      >
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-forest-100 text-forest-700">
          <Utensils className="h-6 w-6" />
        </div>
        <span className="mt-2 text-xs font-medium text-forest-700/80">
          {t('common.surplusFoodBatch')}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
