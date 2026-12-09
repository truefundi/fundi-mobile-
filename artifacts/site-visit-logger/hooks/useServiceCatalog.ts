import { useCallback, useEffect, useState } from 'react';
import { fundiApi } from '@/services/fundi-api';
import { tr } from '@/i18n';

export type CatalogService = {
  id: string;
  name: string;
  slug: string;
  description: string;
  icon: string | null;
  category: {
    id: string;
    name: string;
    description: string;
  };
};

export function useServiceCatalog(enabled = true) {
  const [services, setServices] = useState<CatalogService[]>([]);
  const [isLoading, setIsLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const result = await fundiApi<CatalogService[]>('/api/v1/catalog/services', {
        method: 'GET',
      });
      setServices(result);
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : tr().booking.hooks.servicesFailed,
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (enabled) void refresh();
  }, [enabled, refresh]);

  return { services, isLoading, error, refresh };
}
