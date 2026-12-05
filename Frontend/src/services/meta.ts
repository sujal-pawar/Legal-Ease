import { useEffect, useState } from 'react';
import { api } from './api';

export interface CaseCategory {
  key: string;
  label: string;
  subTypes: string[];
}

interface CategoriesResponse {
  categories: CaseCategory[];
  requestExpiryDays: number;
}

// Fetched once per page load and shared by every component that needs it
let cached: Promise<CategoriesResponse> | null = null;

export const getCategories = () => {
  if (!cached) {
    cached = api.get<CategoriesResponse>('/meta/categories').then((r) => r.data);
    cached.catch(() => { cached = null; }); // allow a retry after a failure
  }
  return cached;
};

/** The shared case category list (Criminal, Civil, ...) from the server. */
export function useCategories() {
  const [data, setData] = useState<CategoriesResponse | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    getCategories()
      .then((d) => alive && setData(d))
      .catch(() => alive && setError(true));
    return () => { alive = false; };
  }, []);
  const categories = data?.categories ?? [];
  return {
    categories,
    requestExpiryDays: data?.requestExpiryDays ?? 5,
    loading: !data && !error,
    error,
    labelFor: (key?: string) => categories.find((c) => c.key === key)?.label ?? key ?? '',
  };
}
