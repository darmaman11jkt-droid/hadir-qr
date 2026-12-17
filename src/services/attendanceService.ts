import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import {
  AttendanceRecord,
  AttendanceSettings,
  BOOTSTRAPPED_ADMIN_EMAIL,
  CUTOFF_TIME_REGEX,
  EMAIL_REGEX,
  OperatorRecord,
  OperatorRole,
  Participant,
  ParticipantInput,
  SavedEvent,
  ScanOutcome,
  SESSION_ID_REGEX,
} from '../types/attendance';
import {
  determineAttendanceStatus,
  formatIndonesianDate,
  formatTimeWib,
  getIndonesianDayName,
  getLocalDateKey,
  normalizeScannedPayload,
  validateParticipantInput,
} from '../utils/dateAndAudio';

export function generateSessionId(): string {
  return `ses-${Date.now()}`;
}

export const DEFAULT_SETTINGS: AttendanceSettings = {
  cutoffTime: '08:00',
  cooldownSeconds: 3,
  organizationName: 'HadirQR Enterprise',
  eventName: 'Absensi Kedatangan Harian',
  eventDay: getIndonesianDayName(new Date()),
  eventDate: formatIndonesianDate(new Date()),
  eventTime: '08:00 - 17:00 WIB',
  sessionId: 'default',
};

export async function checkOperatorAccess(email: string | null | undefined): Promise<{
  allowed: boolean;
  isAdmin: boolean;
}> {
  if (!email) return { allowed: false, isAdmin: false };
  const lower = email.trim().toLowerCase();
  if (lower === BOOTSTRAPPED_ADMIN_EMAIL) {
    return { allowed: true, isAdmin: true };
  }
  const path = `operators/${lower}`;
  try {
    const snap = await getDoc(doc(db, 'operators', lower));
    if (!snap.exists()) {
      return { allowed: false, isAdmin: false };
    }
    const data = snap.data() as OperatorRecord;
    return {
      allowed: Boolean(data.active),
      isAdmin: Boolean(data.active && data.role === 'admin'),
    };
  } catch (error) {
    // Jika permission denied karena belum terdaftar sebagai operator, kembalikan allowed: false
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      return { allowed: false, isAdmin: false };
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeParticipants(
  onData: (participants: Participant[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'participants';
  const q = query(collection(db, path), orderBy('employeeId', 'asc'), limit(500));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: Participant[] = snapshot.docs.map((d) => d.data() as Participant);
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        } else {
          throw wrapped;
        }
      }
    }
  );
}

export function subscribeAttendanceByDate(
  dateKey: string,
  onData: (records: AttendanceRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'attendance';
  const q = query(
    collection(db, path),
    where('dateKey', '==', dateKey),
    limit(500)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: AttendanceRecord[] = snapshot.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AttendanceRecord, 'id'>),
        }))
        .sort((a, b) => {
          const tA = a.scanTime ? a.scanTime.toMillis() : Date.now();
          const tB = b.scanTime ? b.scanTime.toMillis() : Date.now();
          return tB - tA;
        });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        } else {
          throw wrapped;
        }
      }
    }
  );
}

export async function fetchMonthlyAttendance(monthKey: string): Promise<AttendanceRecord[]> {
  if (!/^\d{4}-\d{2}$/.test(monthKey)) {
    throw new Error('Format bulan tidak valid. Gunakan format YYYY-MM.');
  }
  const path = 'attendance';
  const startDate = `${monthKey}-01`;
  const endDate = `${monthKey}-31`;

  try {
    const q = query(
      collection(db, path),
      where('dateKey', '>=', startDate),
      where('dateKey', '<=', endDate),
      orderBy('dateKey', 'asc'),
      limit(7500)
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<AttendanceRecord, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeSettings(
  onData: (settings: AttendanceSettings) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'settings/attendance_config';
  return onSnapshot(
    doc(db, 'settings', 'attendance_config'),
    (snap) => {
      if (snap.exists()) {
        onData({
          ...DEFAULT_SETTINGS,
          ...(snap.data() as Partial<AttendanceSettings>),
        });
      } else {
        onData(DEFAULT_SETTINGS);
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        if (onError) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        } else {
          throw wrapped;
        }
      }
    }
  );
}

export function subscribeSavedEvents(
  onData: (events: SavedEvent[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'events';
  const q = query(collection(db, path), orderBy('updatedAt', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: SavedEvent[] = snapshot.docs.map((d) => d.data() as SavedEvent);
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        } else {
          throw wrapped;
        }
      }
    }
  );
}

export async function saveAttendanceSettings(
  settings: Pick<
    AttendanceSettings,
    | 'cutoffTime'
    | 'cooldownSeconds'
    | 'organizationName'
    | 'eventName'
    | 'eventDay'
    | 'eventDate'
    | 'eventTime'
    | 'sessionId'
  > & { startNewSession?: boolean }
): Promise<void> {
  const email = auth.currentUser?.email;
  if (!email) throw new Error('Sesi operator tidak ditemukan.');

  const path = 'settings/attendance_config';
  const nextEventName =
    settings.eventName.trim().slice(0, 120) || DEFAULT_SETTINGS.eventName;
  const nextEventDay =
    settings.eventDay.trim().slice(0, 40) || DEFAULT_SETTINGS.eventDay;
  const nextEventDate =
    settings.eventDate.trim().slice(0, 40) || DEFAULT_SETTINGS.eventDate;
  const nextEventTime =
    settings.eventTime.trim().slice(0, 40) || DEFAULT_SETTINGS.eventTime;

  try {
    const ref = doc(db, 'settings', 'attendance_config');
    const existing = await getDoc(ref);
    const prev = existing.exists()
      ? (existing.data() as Partial<AttendanceSettings>)
      : undefined;

    const eventChanged = prev
      ? (prev.eventName ?? '') !== nextEventName ||
        (prev.eventDay ?? '') !== nextEventDay ||
        (prev.eventDate ?? '') !== nextEventDate ||
        (prev.eventTime ?? '') !== nextEventTime
      : nextEventName !== DEFAULT_SETTINGS.eventName ||
        nextEventDay !== DEFAULT_SETTINGS.eventDay ||
        nextEventDate !== DEFAULT_SETTINGS.eventDate ||
        nextEventTime !== DEFAULT_SETTINGS.eventTime;

    let nextSessionId = 'default';
    if (settings.startNewSession || eventChanged) {
      nextSessionId = generateSessionId();
    } else if (settings.sessionId && SESSION_ID_REGEX.test(settings.sessionId)) {
      nextSessionId = settings.sessionId;
    } else if (prev?.sessionId && SESSION_ID_REGEX.test(prev.sessionId)) {
      nextSessionId = prev.sessionId;
    }

    const payload = {
      cutoffTime: settings.cutoffTime.trim(),
      cooldownSeconds: Math.min(15, Math.max(1, Math.round(settings.cooldownSeconds))),
      organizationName:
        settings.organizationName.trim().slice(0, 100) || DEFAULT_SETTINGS.organizationName,
      eventName: nextEventName,
      eventDay: nextEventDay,
      eventDate: nextEventDate,
      eventTime: nextEventTime,
      sessionId: nextSessionId,
      updatedAt: serverTimestamp(),
      updatedBy: email,
    };

    if (existing.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, payload);
    }

    // Simpan riwayat kegiatan sebelumnya jika belum tercatat di koleksi events
    if (prev) {
      const prevSessionId =
        prev.sessionId && SESSION_ID_REGEX.test(prev.sessionId)
          ? prev.sessionId
          : 'default';
      if (prevSessionId !== nextSessionId && prev.eventName) {
        const prevEventRef = doc(db, 'events', prevSessionId);
        const prevEventSnap = await getDoc(prevEventRef);
        if (!prevEventSnap.exists()) {
          const prevDateKey = prev.updatedAt
            ? getLocalDateKey(prev.updatedAt.toDate())
            : getLocalDateKey();
          const prevCutoff =
            prev.cutoffTime && CUTOFF_TIME_REGEX.test(prev.cutoffTime)
              ? prev.cutoffTime
              : '08:00';
          await setDoc(prevEventRef, {
            eventId: prevSessionId,
            eventName: String(prev.eventName).trim().slice(0, 120) || DEFAULT_SETTINGS.eventName,
            eventDay: String(prev.eventDay || DEFAULT_SETTINGS.eventDay).trim().slice(0, 40) || DEFAULT_SETTINGS.eventDay,
            eventDate: String(prev.eventDate || DEFAULT_SETTINGS.eventDate).trim().slice(0, 40) || DEFAULT_SETTINGS.eventDate,
            eventTime: String(prev.eventTime || DEFAULT_SETTINGS.eventTime).trim().slice(0, 40) || DEFAULT_SETTINGS.eventTime,
            cutoffTime: prevCutoff,
            dateKey: prevDateKey,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            createdBy: email,
          });
        }
      }
    }

    // Simpan atau perbarui kegiatan aktif pada koleksi events
    const currentEventRef = doc(db, 'events', nextSessionId);
    const currentEventSnap = await getDoc(currentEventRef);
    const todayKey = getLocalDateKey();
    if (currentEventSnap.exists()) {
      await updateDoc(currentEventRef, {
        eventName: nextEventName,
        eventDay: nextEventDay,
        eventDate: nextEventDate,
        eventTime: nextEventTime,
        cutoffTime: payload.cutoffTime,
        dateKey: todayKey,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(currentEventRef, {
        eventId: nextSessionId,
        eventName: nextEventName,
        eventDay: nextEventDay,
        eventDate: nextEventDate,
        eventTime: nextEventTime,
        cutoffTime: payload.cutoffTime,
        dateKey: todayKey,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: email,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function activateSavedEvent(
  savedEvent: SavedEvent,
  currentSettings: AttendanceSettings
): Promise<void> {
  const email = auth.currentUser?.email;
  if (!email) throw new Error('Sesi operator tidak ditemukan.');

  const path = 'settings/attendance_config';
  const safeSessionId =
    savedEvent.eventId && SESSION_ID_REGEX.test(savedEvent.eventId)
      ? savedEvent.eventId
      : 'default';

  try {
    const ref = doc(db, 'settings', 'attendance_config');
    const existing = await getDoc(ref);
    const payload = {
      cutoffTime: CUTOFF_TIME_REGEX.test(savedEvent.cutoffTime)
        ? savedEvent.cutoffTime
        : currentSettings.cutoffTime,
      cooldownSeconds: Math.min(15, Math.max(1, Math.round(currentSettings.cooldownSeconds))),
      organizationName:
        currentSettings.organizationName.trim().slice(0, 100) ||
        DEFAULT_SETTINGS.organizationName,
      eventName:
        savedEvent.eventName.trim().slice(0, 120) || DEFAULT_SETTINGS.eventName,
      eventDay:
        savedEvent.eventDay.trim().slice(0, 40) || DEFAULT_SETTINGS.eventDay,
      eventDate:
        savedEvent.eventDate.trim().slice(0, 40) || DEFAULT_SETTINGS.eventDate,
      eventTime:
        savedEvent.eventTime.trim().slice(0, 40) || DEFAULT_SETTINGS.eventTime,
      sessionId: safeSessionId,
      updatedAt: serverTimestamp(),
      updatedBy: email,
    };

    if (existing.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, payload);
    }

    const evRef = doc(db, 'events', safeSessionId);
    const evSnap = await getDoc(evRef);
    if (evSnap.exists()) {
      await updateDoc(evRef, {
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteSavedEvent(eventId: string): Promise<void> {
  const path = `events/${eventId}`;
  try {
    await deleteDoc(doc(db, 'events', eventId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteAttendanceRecord(attendanceId: string): Promise<void> {
  const cleanId = attendanceId.trim();
  if (!cleanId) {
    throw new Error('ID catatan kehadiran tidak valid.');
  }
  const path = `attendance/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'attendance', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertParticipant(
  input: ParticipantInput,
  isNew: boolean
): Promise<void> {
  const validationError = validateParticipantInput(input);
  if (validationError) {
    throw new Error(validationError);
  }

  const employeeId = input.employeeId.trim();
  const path = `participants/${employeeId}`;
  const ref = doc(db, 'participants', employeeId);

  try {
    if (isNew) {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        throw new Error(`Peserta dengan ID '${employeeId}' sudah terdaftar.`);
      }
      await setDoc(ref, {
        employeeId,
        name: input.name.trim(),
        department: input.department.trim(),
        role: input.role,
        active: input.active,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: input.name.trim(),
        department: input.department.trim(),
        role: input.role,
        active: input.active,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('sudah terdaftar')) {
      throw error;
    }
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function toggleParticipantActive(
  employeeId: string,
  active: boolean
): Promise<void> {
  const path = `participants/${employeeId}`;
  try {
    await updateDoc(doc(db, 'participants', employeeId), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeParticipant(employeeId: string): Promise<void> {
  const path = `participants/${employeeId}`;
  try {
    await deleteDoc(doc(db, 'participants', employeeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function bulkImportParticipants(
  items: ParticipantInput[],
  existingIds: Set<string>
): Promise<{ created: number; updated: number }> {
  let created = 0;
  let updated = 0;
  const CHUNK_SIZE = 350;

  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    const chunk = items.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);

    for (const item of chunk) {
      const id = item.employeeId.trim();
      const ref = doc(db, 'participants', id);
      if (existingIds.has(id)) {
        batch.update(ref, {
          name: item.name.trim(),
          department: item.department.trim(),
          role: item.role,
          active: item.active,
          updatedAt: serverTimestamp(),
        });
        updated += 1;
      } else {
        batch.set(ref, {
          employeeId: id,
          name: item.name.trim(),
          department: item.department.trim(),
          role: item.role,
          active: item.active,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        created += 1;
      }
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'participants');
    }
  }

  return { created, updated };
}

export async function seedSampleParticipants(): Promise<number> {
  const samples: ParticipantInput[] = [
    { employeeId: 'EMP-001', name: 'Aulia Pratama', department: 'Operasional', role: 'staff', active: true },
    { employeeId: 'EMP-002', name: 'Bima Wijaya', department: 'Teknologi Informasi', role: 'admin', active: true },
    { employeeId: 'EMP-003', name: 'Citra Kusuma', department: 'Keuangan', role: 'staff', active: true },
    { employeeId: 'EMP-004', name: 'Dimas Nugroho', department: 'Sumber Daya Manusia', role: 'staff', active: true },
    { employeeId: 'EMP-005', name: 'Eka Putriani', department: 'Pemasaran', role: 'staff', active: true },
    { employeeId: 'EMP-006', name: 'Fajar Ramadhan', department: 'Logistik', role: 'staff', active: true },
    { employeeId: 'EMP-007', name: 'Gita Lestari', department: 'Operasional', role: 'staff', active: true },
    { employeeId: 'EMP-008', name: 'Hendra Santoso', department: 'Teknologi Informasi', role: 'staff', active: true },
  ];

  const existingSnap = await getDocs(query(collection(db, 'participants'), limit(500)));
  const existingIds = new Set(existingSnap.docs.map((d) => d.id));
  const toCreate = samples.filter((s) => !existingIds.has(s.employeeId));
  if (toCreate.length === 0) return 0;

  const { created } = await bulkImportParticipants(toCreate, existingIds);
  return created;
}

export async function recordAttendanceScan(
  rawQrText: string,
  cutoffTime: string,
  sessionId?: string,
  eventName?: string,
  cachedParticipant?: Participant
): Promise<ScanOutcome> {
  const employeeId = normalizeScannedPayload(rawQrText);
  if (!employeeId) {
    return {
      outcome: 'error',
      employeeId: '',
      message: 'QR Code atau ID peserta kosong.',
    };
  }

  const operatorEmail = auth.currentUser?.email;
  if (!operatorEmail) {
    return {
      outcome: 'error',
      employeeId,
      message: 'Operator belum login.',
    };
  }

  if (cachedParticipant && !cachedParticipant.active) {
    return {
      outcome: 'inactive',
      employeeId: cachedParticipant.employeeId,
      name: cachedParticipant.name,
      department: cachedParticipant.department,
    };
  }

  const now = new Date();
  const dateKey = getLocalDateKey(now);
  const safeSessionId =
    sessionId && SESSION_ID_REGEX.test(sessionId) ? sessionId : 'default';
  const safeEventName =
    (eventName || DEFAULT_SETTINGS.eventName).trim().slice(0, 120) ||
    DEFAULT_SETTINGS.eventName;
  const attendanceId =
    safeSessionId === 'default'
      ? `${dateKey}_${employeeId}`
      : `${dateKey}_${safeSessionId}_${employeeId}`;
  const participantRef = doc(db, 'participants', employeeId);
  const attendanceRef = doc(db, 'attendance', attendanceId);

  try {
    const result = await runTransaction(db, async (tx) => {
      let participant = cachedParticipant;
      if (!participant) {
        const participantSnap = await tx.get(participantRef);
        if (!participantSnap.exists()) {
          return { outcome: 'not_found', employeeId } as ScanOutcome;
        }
        participant = participantSnap.data() as Participant;
        if (!participant.active) {
          return {
            outcome: 'inactive',
            employeeId: participant.employeeId,
            name: participant.name,
            department: participant.department,
          } as ScanOutcome;
        }
      }

      const attendanceSnap = await tx.get(attendanceRef);
      if (attendanceSnap.exists()) {
        const existing = attendanceSnap.data() as Omit<AttendanceRecord, 'id'>;
        const scanTimeText = existing.scanTime
          ? formatTimeWib(existing.scanTime.toDate())
          : formatTimeWib(now);
        return {
          outcome: 'duplicate',
          employeeId: participant.employeeId,
          name: participant.name,
          department: participant.department,
          status: existing.status,
          scanTimeText,
        } as ScanOutcome;
      }

      const status = determineAttendanceStatus(now, cutoffTime);
      tx.set(attendanceRef, {
        dateKey,
        employeeId: participant.employeeId,
        name: participant.name,
        department: participant.department,
        scanTime: serverTimestamp(),
        status,
        scannedBy: operatorEmail,
        sessionId: safeSessionId,
        eventName: safeEventName,
      });

      return {
        outcome: 'success',
        employeeId: participant.employeeId,
        name: participant.name,
        department: participant.department,
        status,
        scanTimeText: formatTimeWib(now),
      } as ScanOutcome;
    });

    return result;
  } catch (error) {
    if (
      cachedParticipant &&
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === 'permission-denied'
    ) {
      try {
        const latestSnap = await getDoc(participantRef);
        if (!latestSnap.exists()) {
          return { outcome: 'not_found', employeeId };
        }
        const latest = latestSnap.data() as Participant;
        if (!latest.active) {
          return {
            outcome: 'inactive',
            employeeId: latest.employeeId,
            name: latest.name,
            department: latest.department,
          };
        }
      } catch {
        // Lanjut ke handler standar di bawah
      }
    }
    handleFirestoreError(error, OperationType.WRITE, `attendance/${attendanceId}`);
  }
}

export function subscribeOperators(
  onData: (operators: OperatorRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'operators';
  const q = query(collection(db, path), orderBy('email', 'asc'), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as OperatorRecord);
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        } else {
          throw wrapped;
        }
      }
    }
  );
}

export async function addOperator(
  emailRaw: string,
  nameRaw: string,
  role: OperatorRole
): Promise<void> {
  const email = emailRaw.trim().toLowerCase();
  const name = nameRaw.trim();
  if (!EMAIL_REGEX.test(email)) {
    throw new Error('Format email operator tidak valid.');
  }
  if (name.length < 1 || name.length > 100) {
    throw new Error('Nama operator harus 1–100 karakter.');
  }

  const path = `operators/${email}`;
  try {
    await setDoc(doc(db, 'operators', email), {
      email,
      name,
      role,
      active: true,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleOperatorActive(
  email: string,
  active: boolean
): Promise<void> {
  const lower = email.trim().toLowerCase();
  const path = `operators/${lower}`;
  try {
    await updateDoc(doc(db, 'operators', lower), { active });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeOperator(email: string): Promise<void> {
  const lower = email.trim().toLowerCase();
  const path = `operators/${lower}`;
  try {
    await deleteDoc(doc(db, 'operators', lower));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
