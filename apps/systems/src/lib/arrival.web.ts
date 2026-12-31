import type { ArrivalState } from './arrival';

/** The browser preview has no arrival reminder. */
export const arrivalBuilt = false;
export const stopArrival = async (): Promise<void> => undefined;
export const arrivalState = async (_org: string): Promise<ArrivalState> => 'none';
export const startArrival = async (_org: string): Promise<ArrivalState> => 'none';
