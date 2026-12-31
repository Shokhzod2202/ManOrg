import * as Crypto from 'expo-crypto';
import { api, whereAmI } from '@manorg/app-native';

export type PunchAction = 'start' | 'pause' | 'resume' | 'end';
export interface PunchState {
  serverTime: string;
  status: 'off' | 'working' | 'paused';
  needsLocation?: boolean;
  startNeedsLocation?: boolean;
  startRadiusM?: number;
  allowedActions: PunchAction[];
  current: { startedAt: string; workedMinutes: number } | null;
  todayPlan: { startDate: string; endDate: string; startTime: string; endTime: string } | null;
  /** A producer's staff log the day's output before the shift can end. */
  endNeedsOutput?: boolean;
  endRequested?: boolean;
  /** The day this shift's output counts on; a night shift keeps the day it started. */
  outputDate?: string | null;
  openShiftDate?: string | null;
  endRefused?: { shiftDate: string } | null;
  outsideNotice?: {
    action: PunchAction;
    occurredAt: string;
    shiftDate: string;
    startedAt: string;
  } | null;
}

export interface Place {
  latitude: number;
  longitude: number;
  accuracy?: number;
}

/** Where the phone is now, asked only for a press; or why it is not known. */
export async function punchPlace(): Promise<Place | 'denied' | 'unknown'> {
  const p = await whereAmI(true);
  if (p && typeof p === 'object')
    return { latitude: p.lat, longitude: p.lng, accuracy: p.accuracy };
  return p === 'denied' ? 'denied' : 'unknown';
}

/** One press; pressed twice on a slow line, it still counts once. */
export const sendPunch = (action: PunchAction, location?: Place): Promise<PunchState> =>
  api.post<PunchState>(
    '/punch',
    { action, ...(location ? { location } : {}) },
    { idempotencyKey: Crypto.randomUUID() },
  );
