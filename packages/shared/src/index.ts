export * from './auth';
export * from './google';
export * from './ecoledirecte';
export * from './ed-protocol';
export * from './ed-raw';
export * from './tasks';
export * from './gmail';
export * from './admin';
export * from './onboarding';
export * from './time';
export * from './text';

export interface ApiErrorBody {
  error: { code: string; message: string; issues?: { path: string; message: string }[] };
}
export * from './official-client';
export * from './privacy';
export * from './app-refresh';
export * from './announcements';
export * from './pronote';
export * from './ai';
export * from './push';
export * from './grade-goals';
export * from './revision';
export * from './revision-planner';
export * from './android';
export * from './releases';
export * from './trusted-devices';
