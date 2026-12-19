export enum SuppressionType {
  NEWS = 'nieuws',
  ADVERTISING = 'reclame',
  TRAFFIC = 'verkeer',
  MUSIC_DJ = 'muziek_dj',
  SCHEDULE = 'tijdschema',
}

export interface AudioLog {
  id: string;
  timestamp: Date;
  type: SuppressionType | 'system';
  message: string;
}

export interface GeminiSuppressionState {
  isSuppressed: boolean;
  reason: SuppressionType;
}

export type Mode = 'ai' | 'schedule' | 'hybrid';
export type ListenMode = 'eco' | 'always';
