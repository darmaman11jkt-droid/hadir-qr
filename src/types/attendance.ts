import type { Timestamp } from 'firebase/firestore';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'darmaman11jkt@gmail.com';

// Konstanta validasi yang disinkronkan verbatim dengan firebase-blueprint.json & firestore.rules
export const EMPLOYEE_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
export const SESSION_ID_REGEX = /^[a-zA-Z0-9-]+$/;
export const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const CUTOFF_TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
export const EMAIL_REGEX = /^[a-z0-9_.+-]+@[a-z0-9-]+\.[a-z0-9-.]+$/;

export const MAX_EMPLOYEE_ID_LEN = 32;
export const MIN_EMPLOYEE_ID_LEN = 2;
export const MAX_NAME_LEN = 100;
export const MIN_NAME_LEN = 2;
export const MAX_DEPARTMENT_LEN = 64;
export const MAX_EVENT_NAME_LEN = 120;
export const MAX_EVENT_FIELD_LEN = 40;

export type ParticipantRole = 'staff' | 'admin';
export type AttendanceStatus = 'Hadir' | 'Terlambat';
export type OperatorRole = 'operator' | 'admin';

export interface Participant {
  employeeId: string;
  name: string;
  department: string;
  role: ParticipantRole;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ParticipantInput {
  employeeId: string;
  name: string;
  department: string;
  role: ParticipantRole;
  active: boolean;
}

export interface AttendanceRecord {
  id: string;
  dateKey: string;
  employeeId: string;
  name: string;
  department: string;
  scanTime: Timestamp | null;
  status: AttendanceStatus;
  scannedBy: string;
  sessionId?: string;
  eventName?: string;
}

export interface AttendanceSettings {
  cutoffTime: string;
  cooldownSeconds: number;
  organizationName: string;
  eventName: string;
  eventDay: string;
  eventDate: string;
  eventTime: string;
  sessionId?: string;
  updatedAt?: Timestamp;
  updatedBy?: string;
}

export interface SavedEvent {
  eventId: string;
  eventName: string;
  eventDay: string;
  eventDate: string;
  eventTime: string;
  cutoffTime: string;
  dateKey: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy?: string;
}

export interface OperatorRecord {
  email: string;
  name: string;
  role: OperatorRole;
  active: boolean;
  createdAt?: Timestamp;
}

export type ScanOutcome =
  | {
      outcome: 'success';
      employeeId: string;
      name: string;
      department: string;
      status: AttendanceStatus;
      scanTimeText: string;
    }
  | {
      outcome: 'duplicate';
      employeeId: string;
      name: string;
      department: string;
      status: AttendanceStatus;
      scanTimeText: string;
    }
  | {
      outcome: 'inactive';
      employeeId: string;
      name: string;
      department: string;
    }
  | {
      outcome: 'not_found';
      employeeId: string;
    }
  | {
      outcome: 'error';
      employeeId: string;
      message: string;
    };
