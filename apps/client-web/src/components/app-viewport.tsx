'use client';

import { useLayoutEffect } from 'react';
import { bindAppViewport } from '../lib/app-viewport';

/**
 * The head script sets --app-height before paint. This repeats the measurement after
 * hydration (and binds the listeners if that script did not run).
 */
export function AppViewport() {
  useLayoutEffect(() => bindAppViewport(), []);
  return null;
}
