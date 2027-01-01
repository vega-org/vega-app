import {useSyncExternalStore} from 'react';

type Policy = {value: string; disableCache?: boolean};
let disabled = new Set<string>();
const listeners = new Set<() => void>();

// Content cache keys are provider-value scoped, including older installations.
// If multiple sources share a value, respect the most restrictive policy.
export function syncCachePolicy(installed: Policy[]) {
  const next = new Set(
    installed.filter(p => p.disableCache === true).map(p => p.value),
  );
  if (
    next.size === disabled.size &&
    [...next].every(value => disabled.has(value))
  )
    return;
  disabled = next;
  listeners.forEach(listener => listener());
}

export function isProviderCacheDisabled(value?: string) {
  return !!value && disabled.has(value);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useProviderCacheDisabled(value?: string) {
  return useSyncExternalStore(subscribe, () => isProviderCacheDisabled(value));
}

// React Query still owns the active view and coalesces concurrent requests.
// Use a separate key so changing the policy never hydrates an older result.
export const transientOptions = {
  staleTime: 0,
  gcTime: 0,
  refetchOnMount: 'always' as const,
};
export const cacheScope = (disabled: boolean) => (disabled ? ['no-cache'] : []);
