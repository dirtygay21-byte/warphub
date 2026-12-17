import { deviceStorage } from '../../device';
import { useState } from 'react';
import { pointsLeft } from '../../engine/budget';

export function useBudgetOrder(system: '40k' | 'warcry' | 'aos' | 'aos-ror', limit: number, spent: number) {
  const key = 'warphub:budget:' + system;
  const [enabled, setEnabled] = useState(() => {
    try {
      return deviceStorage().getItem(key) === '1';
    } catch {
      return false;
    }
  });
  const remaining = pointsLeft(limit, spent);
  const toggle = () => {
    setEnabled(!enabled);
    try {
      deviceStorage().setItem(key, enabled ? '0' : '1');
    } catch {
      /* только в этой сессии */
    }
  };
  return { remaining, active: enabled && remaining !== null, toggle };
}
