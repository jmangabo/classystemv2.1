import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Fingerprint, ShieldCheck, UserPlus, Trash2, Loader2, AlertTriangle, CheckCircle, Usb, Search, Copy, Check, Pause, Play
} from 'lucide-react';
import {
  collection, deleteDoc, doc, getDocs, limit, query, setDoc, where, onSnapshot
} from 'firebase/firestore';
import { db, handleFirestoreError } from '../firebase';
import { UserProfile } from '../types';

export interface BiometricMatchedTeacher {
  uid?: string;
  displayName: string;
  email?: string;
  employeeId: string;
  position?: string;
  schoolId?: string;
  photoURL?: string;
}

interface TeacherBiometricDoc {
  id: string;
  schoolId: string;
  teacherUid: string;
  employeeId: string;
  displayName: string;
  email?: string;
  position?: string;
  photoURL?: string;
  credentialId: string;
  authenticatorType?: 'platform' | 'cross-platform';
  deviceLabel?: string;
  registeredAt: string;
  registeredBy: string;
}

interface TeacherFingerprintPanelProps {
  currentUser: any;
  userProfile: UserProfile | null;
  schoolId: string;
  isVerifying: boolean;
  onVerifiedTeacher: (teacher: BiometricMatchedTeacher) => Promise<void>;
}

const bufferToBase64Url = (buf: ArrayBuffer): string => {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

const base64UrlToUint8Array = (b64url: string): Uint8Array => {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64url.length / 4) * 4, '=');
  const raw = atob(b64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
};

const randomBytes = (length = 32): Uint8Array => {
  const buf = new Uint8Array(length);
  crypto.getRandomValues(buf);
  return buf;
};

const detectDeviceLabel = (): string => {
  if (typeof navigator === 'undefined') return 'Biometric Device';
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'Android Fingerprint';
  if (/iPhone|iPad/i.test(ua)) return 'Touch ID / Face ID';
  if (/Mac/i.test(ua)) return 'Mac Touch ID';
  if (/Windows/i.test(ua)) return 'Windows Hello';
  return 'Browser Biometric Sensor';
};

const checkIsInIframe = (): boolean => {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
};

const checkPermissionsPolicy = (feature: string): boolean | null => {
  try {
    const docAny = document as any;
    const policy = docAny.permissionsPolicy || docAny.featurePolicy;
    if (policy && typeof policy.allowsFeature === 'function') {
      return Boolean(policy.allowsFeature(feature));
    }
  } catch {
    // Permissions Policy API unavailable in this browser
  }
  return null;
};

const isExpectedWebAuthnError = (err: any): boolean => {
  const name = String(err?.name || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    name === 'NotAllowedError' ||
    name === 'SecurityError' ||
    name === 'NotSupportedError' ||
    name === 'InvalidStateError' ||
    name === 'AbortError' ||
    msg.includes('permissions policy') ||
    msg.includes('not allowed') ||
    msg.includes('timed out')
  );
};

const getRpEntity = (): PublicKeyCredentialRpEntity => {
  const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
  const isValidRpId =
    Boolean(hostname) &&
    (hostname === 'localhost' || (hostname.includes('.') && !/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)));
  return isValidRpId
    ? { name: 'DepEd Teacher DTR Attendance', id: hostname }
    : { name: 'DepEd Teacher DTR Attendance' };
};

const formatWebAuthnError = (err: any, inIframe: boolean): string => {
  const name = String(err?.name || '');
  const msg = String(err?.message || '');
  const lower = msg.toLowerCase();
  if (lower.includes('permissions policy') || name === 'SecurityError') {
    return 'Fingerprint sensor access is blocked by this window or domain. Copy the app link and open it directly in its own HTTPS browser tab (Safari, Chrome, or Edge) to use Touch ID, Windows Hello, or Android Fingerprint.';
  }
  if (name === 'NotAllowedError') {
    if (inIframe) {
      return 'Embedded preview windows block fingerprint prompts. Copy the app link and open it directly in its own HTTPS browser tab to enroll or scan your fingerprint.';
    }
    return 'Fingerprint verification was cancelled, timed out, or blocked by browser settings. Please try again and approve the biometric prompt.';
  }
  if (name === 'NotSupportedError') {
    return 'This device or browser does not support WebAuthn fingerprint biometrics. Try enabling "USB FIDO2 Key" or using a device with Touch ID, Windows Hello, or Android Fingerprint.';
  }
  if (name === 'InvalidStateError') {
    return 'This fingerprint credential is already registered on this device.';
  }
  if (name === 'AbortError') {
    return 'Fingerprint request was cancelled before completion.';
  }
  return msg || 'Fingerprint operation failed. Please try again.';
};

export const TeacherFingerprintPanel: React.FC<TeacherFingerprintPanelProps> = ({
  currentUser,
  userProfile,
  schoolId,
  isVerifying,
  onVerifiedTeacher
}) => {
  const role = userProfile?.role || '';
  const isAdminManager =
    role === 'admin' ||
    role === 'system_admin' ||
    role === 'school_head' ||
    userProfile?.email === 'jessiemangabo@gmail.com';
  const isTeacherOrStaff =
    role === 'teacher' ||
    role === 'admin_staff' ||
    role === 'guidance_designate' ||
    isAdminManager;

  const [webAuthnSupported, setWebAuthnSupported] = useState(false);
  const [platformAvailable, setPlatformAvailable] = useState<boolean | null>(null);
  const [isInIframe, setIsInIframe] = useState(false);
  const [createPolicyAllowed, setCreatePolicyAllowed] = useState<boolean | null>(null);
  const [getPolicyAllowed, setGetPolicyAllowed] = useState<boolean | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [useUsbKey, setUseUsbKey] = useState(false);

  const [credentials, setCredentials] = useState<TeacherBiometricDoc[]>([]);
  const [schoolTeachers, setSchoolTeachers] = useState<BiometricMatchedTeacher[]>([]);
  const [selectedTeacherUid, setSelectedTeacherUid] = useState<string>('');
  const [deviceLabel, setDeviceLabel] = useState<string>(() => detectDeviceLabel());
  const [searchQuery, setSearchQuery] = useState('');

  const [busyAction, setBusyAction] = useState<'enroll' | 'scan' | null>(null);
  const [isAutoScanning, setIsAutoScanning] = useState(false);
  const [autoDetectEnabled, setAutoDetectEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('paperlessph_fingerprint_autodetect_v1');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [autoPaused, setAutoPaused] = useState(false);
  const [scanCycle, setScanCycle] = useState(0);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [panelFeedback, setPanelFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const mountedRef = useRef(true);
  const scanAbortRef = useRef<AbortController | null>(null);
  const rearmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyActionRef = useRef<'enroll' | 'scan' | null>(null);
  const autoDetectRef = useRef(autoDetectEnabled);
  const autoPausedRef = useRef(autoPaused);
  const credentialsRef = useRef<TeacherBiometricDoc[]>([]);
  const onVerifiedTeacherRef = useRef(onVerifiedTeacher);

  useEffect(() => { busyActionRef.current = busyAction; }, [busyAction]);
  useEffect(() => {
    autoDetectRef.current = autoDetectEnabled;
    try {
      localStorage.setItem('paperlessph_fingerprint_autodetect_v1', String(autoDetectEnabled));
    } catch {
      // ignore storage quota errors
    }
  }, [autoDetectEnabled]);
  useEffect(() => { autoPausedRef.current = autoPaused; }, [autoPaused]);
  useEffect(() => { credentialsRef.current = credentials; }, [credentials]);
  useEffect(() => { onVerifiedTeacherRef.current = onVerifiedTeacher; }, [onVerifiedTeacher]);

  const abortActiveScan = useCallback(() => {
    if (rearmTimerRef.current) {
      clearTimeout(rearmTimerRef.current);
      rearmTimerRef.current = null;
    }
    if (scanAbortRef.current) {
      try {
        scanAbortRef.current.abort();
      } catch {
        // ignore abort errors
      }
      scanAbortRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortActiveScan();
    };
  }, [abortActiveScan]);

  useEffect(() => {
    const inIframe = checkIsInIframe();
    setIsInIframe(inIframe);
    setCreatePolicyAllowed(checkPermissionsPolicy('publickey-credentials-create'));
    setGetPolicyAllowed(checkPermissionsPolicy('publickey-credentials-get'));

    const supported =
      typeof window !== 'undefined' &&
      window.isSecureContext &&
      typeof window.PublicKeyCredential !== 'undefined' &&
      typeof navigator?.credentials?.create === 'function' &&
      typeof navigator?.credentials?.get === 'function';
    setWebAuthnSupported(supported);

    if (supported && typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
      PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
        .then(ok => setPlatformAvailable(ok))
        .catch(() => setPlatformAvailable(false));
    } else {
      setPlatformAvailable(false);
    }
  }, []);

  const handleCopyAppLink = async () => {
    if (typeof window === 'undefined') return;
    const url = window.location.href;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const input = document.createElement('input');
        input.value = url;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
      }
      setCopiedLink(true);
      setPanelFeedback({
        type: 'success',
        text: 'App link copied. Paste it into a new HTTPS browser tab (Safari, Chrome, or Edge) to use your fingerprint sensor.'
      });
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      setPanelFeedback({
        type: 'error',
        text: `Could not copy automatically. Open this URL directly in a new tab: ${url}`
      });
    }
  };

  // Load enrolled teacher biometrics for this school
  useEffect(() => {
    if (!currentUser || !schoolId || !isTeacherOrStaff) return;
    const q = query(
      collection(db, 'teacher_biometrics'),
      where('schoolId', '==', schoolId),
      limit(200)
    );
    const unsub = onSnapshot(
      q,
      snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<TeacherBiometricDoc, 'id'>) }));
        list.sort((a, b) => (a.displayName || '').localeCompare(b.displayName || ''));
        setCredentials(list);
      },
      err => {
        console.error('Error loading teacher_biometrics:', err);
        handleFirestoreError(err, 'list', 'teacher_biometrics');
      }
    );
    return () => unsub();
  }, [currentUser, schoolId, isTeacherOrStaff]);

  // Load school teachers/staff directory (strictly excluding students)
  useEffect(() => {
    if (!currentUser || !schoolId || !isTeacherOrStaff) return;
    const loadTeachers = async () => {
      try {
        const q = query(collection(db, 'users'), where('schoolId', '==', schoolId), limit(200));
        const snap = await getDocs(q);
        const list: BiometricMatchedTeacher[] = snap.docs
          .map(d => {
            const u: any = d.data();
            if (u.role === 'student') return null;
            const uid = String(u.uid || d.id);
            return {
              uid,
              displayName: String(u.displayName || u.name || u.email || 'Teacher'),
              email: String(u.email || ''),
              employeeId: String(u.dtrId || u.employeeId || u.employeeNo || u.lrn || uid).trim(),
              position: String(u.position || u.adminDesignation || u.role || 'TEACHER').toUpperCase(),
              schoolId: String(u.schoolId || schoolId).trim(),
              photoURL: String(u.photoURL || u.photo || '')
            };
          })
          .filter(Boolean) as BiometricMatchedTeacher[];

        list.sort((a, b) => a.displayName.localeCompare(b.displayName));
        setSchoolTeachers(list);

        if (!selectedTeacherUid) {
          const selfMatch = list.find(t => t.uid === currentUser.uid);
          if (selfMatch) setSelectedTeacherUid(selfMatch.uid || '');
          else if (isAdminManager && list.length > 0) setSelectedTeacherUid(list[0].uid || '');
        }
      } catch (err) {
        console.error('Error loading teachers for fingerprint enrollment:', err);
      }
    };
    loadTeachers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, schoolId, isTeacherOrStaff, isAdminManager]);

  const enrollableTeachers = useMemo(() => {
    if (isAdminManager) return schoolTeachers;
    return schoolTeachers.filter(t => t.uid === currentUser?.uid);
  }, [schoolTeachers, isAdminManager, currentUser?.uid]);

  const filteredCredentials = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return credentials;
    return credentials.filter(c =>
      `${c.displayName} ${c.employeeId} ${c.position || ''} ${c.deviceLabel || ''}`.toLowerCase().includes(q)
    );
  }, [credentials, searchQuery]);

  const handleEnrollFingerprint = async () => {
    setPanelFeedback(null);
    if (!webAuthnSupported) {
      setPanelFeedback({
        type: 'error',
        text: 'WebAuthn fingerprint biometrics are unavailable in this browser or non-HTTPS context.'
      });
      return;
    }
    if (createPolicyAllowed === false) {
      setPanelFeedback({
        type: 'error',
        text: 'Fingerprint enrollment is blocked inside this embedded preview window. Copy the app link below and open it directly in its own HTTPS browser tab.'
      });
      return;
    }
    const targetTeacher =
      enrollableTeachers.find(t => t.uid === selectedTeacherUid) ||
      (!isAdminManager && currentUser
        ? {
            uid: currentUser.uid,
            displayName: String(userProfile?.displayName || currentUser.displayName || currentUser.email || 'Teacher'),
            email: String(userProfile?.email || currentUser.email || ''),
            employeeId: String((userProfile as any)?.dtrId || (userProfile as any)?.employeeId || currentUser.uid).trim(),
            position: String(userProfile?.adminDesignation || userProfile?.role || 'TEACHER').toUpperCase(),
            schoolId,
            photoURL: String(userProfile?.photoURL || '')
          }
        : null);

    if (!targetTeacher || !targetTeacher.uid) {
      setPanelFeedback({ type: 'error', text: 'Please select a teacher account first.' });
      return;
    }

    abortActiveScan();
    setAutoPaused(true);
    setBusyAction('enroll');
    setIsAutoScanning(false);
    let created: PublicKeyCredential | null = null;
    try {
      const challenge = randomBytes(32);
      const userIdBytes = new TextEncoder().encode(targetTeacher.uid).slice(0, 64);

      const authenticatorSelection: AuthenticatorSelectionCriteria = {
        userVerification: 'required',
        residentKey: 'preferred',
        ...(useUsbKey
          ? { authenticatorAttachment: 'cross-platform' as AuthenticatorAttachment }
          : platformAvailable === true
            ? { authenticatorAttachment: 'platform' as AuthenticatorAttachment }
            : {})
      };

      created = (await navigator.credentials.create({
        publicKey: {
          challenge: challenge as BufferSource,
          rp: getRpEntity(),
          user: {
            id: userIdBytes as BufferSource,
            name: (targetTeacher.email || targetTeacher.employeeId).slice(0, 120),
            displayName: targetTeacher.displayName.slice(0, 120)
          },
          pubKeyCredParams: [
            { type: 'public-key', alg: -7 },
            { type: 'public-key', alg: -257 }
          ],
          authenticatorSelection,
          timeout: 60000,
          attestation: 'none'
        }
      })) as PublicKeyCredential | null;
    } catch (err: any) {
      if (!isExpectedWebAuthnError(err)) {
        console.warn('Fingerprint enrollment failed:', err?.name || err);
      }
      setPanelFeedback({ type: 'error', text: formatWebAuthnError(err, isInIframe) });
      setBusyAction(null);
      return;
    }

    if (!created) {
      setPanelFeedback({ type: 'error', text: 'No fingerprint credential was returned.' });
      setBusyAction(null);
      return;
    }

    const credentialId = bufferToBase64Url(created.rawId);
    const bioId = `${schoolId}_${targetTeacher.uid}_${credentialId.slice(0, 16)}`.replace(/[^a-zA-Z0-9_-]/g, '_');

    const docData = {
      schoolId: schoolId.slice(0, 128),
      teacherUid: targetTeacher.uid.slice(0, 128),
      employeeId: targetTeacher.employeeId.slice(0, 128),
      displayName: targetTeacher.displayName.slice(0, 160),
      email: (targetTeacher.email || '').slice(0, 160),
      position: (targetTeacher.position || 'TEACHER').slice(0, 160),
      photoURL: (targetTeacher.photoURL || '').slice(0, 500),
      credentialId: credentialId.slice(0, 512),
      authenticatorType: (useUsbKey ? 'cross-platform' : 'platform') as 'platform' | 'cross-platform',
      deviceLabel: (deviceLabel.trim() || detectDeviceLabel()).slice(0, 120),
      registeredAt: new Date().toISOString(),
      registeredBy: String(currentUser?.uid || '').slice(0, 128)
    };

    try {
      await setDoc(doc(db, 'teacher_biometrics', bioId), docData);
      setPanelFeedback({
        type: 'success',
        text: `Fingerprint registered for ${targetTeacher.displayName}. Auto-detect is ready to log DTR attendance.`
      });
      setAutoPaused(false);
      setScanCycle(c => c + 1);
    } catch (dbErr: any) {
      setPanelFeedback({ type: 'error', text: dbErr?.message || 'Unable to save fingerprint credential.' });
      handleFirestoreError(dbErr, 'create', `teacher_biometrics/${bioId}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleScanFingerprint = useCallback(async (
    specificCredential?: TeacherBiometricDoc,
    options?: { auto?: boolean }
  ) => {
    const isAuto = Boolean(options?.auto);
    if (!isAuto) {
      setPanelFeedback(null);
      setAutoPaused(false);
    }
    if (!webAuthnSupported) {
      if (!isAuto) {
        setPanelFeedback({
          type: 'error',
          text: 'WebAuthn fingerprint biometrics are unavailable in this browser or non-HTTPS context.'
        });
      }
      return;
    }
    if (getPolicyAllowed === false) {
      if (!isAuto) {
        setPanelFeedback({
          type: 'error',
          text: 'Fingerprint scanning is blocked inside this embedded preview window. Copy the app link below and open it directly in its own HTTPS browser tab.'
        });
      }
      return;
    }

    const pool = specificCredential ? [specificCredential] : credentialsRef.current;
    if (pool.length === 0) {
      if (!isAuto) {
        setPanelFeedback({
          type: 'error',
          text: 'No teacher fingerprints are enrolled yet. Register a teacher fingerprint below first.'
        });
      }
      return;
    }

    if (isAuto && busyActionRef.current !== null) return;

    abortActiveScan();
    const controller = new AbortController();
    scanAbortRef.current = controller;

    setBusyAction('scan');
    setIsAutoScanning(isAuto);
    busyActionRef.current = 'scan';

    let assertion: PublicKeyCredential | null = null;
    try {
      const challenge = randomBytes(32);
      const allowCredentials: PublicKeyCredentialDescriptor[] = pool.map(c => ({
        type: 'public-key',
        id: base64UrlToUint8Array(c.credentialId) as BufferSource,
        transports: c.authenticatorType === 'cross-platform' ? ['usb', 'nfc', 'ble'] : ['internal']
      }));

      assertion = (await navigator.credentials.get({
        signal: controller.signal,
        publicKey: {
          challenge: challenge as BufferSource,
          allowCredentials,
          userVerification: 'required',
          timeout: isAuto ? 120000 : 60000
        }
      })) as PublicKeyCredential | null;
    } catch (err: any) {
      if (scanAbortRef.current === controller) scanAbortRef.current = null;
      // Ignore clean cancellations caused by unmount, pause, mode switch, or manual restart
      if (!mountedRef.current || controller.signal.aborted || err?.name === 'AbortError') {
        if (mountedRef.current && busyActionRef.current === 'scan') {
          setBusyAction(null);
          setIsAutoScanning(false);
        }
        return;
      }
      if (!isExpectedWebAuthnError(err)) {
        console.warn('Fingerprint scan failed:', err?.name || err);
      }
      setBusyAction(null);
      setIsAutoScanning(false);
      if (isAuto) {
        // Pause continuous auto-prompting instead of looping when browser blocks or user cancels
        setAutoPaused(true);
        setPanelFeedback({
          type: 'error',
          text: err?.name === 'NotAllowedError'
            ? 'Auto-detect paused. Tap "Scan Fingerprint" to start — your browser cancelled or requires a tap before opening the fingerprint prompt.'
            : formatWebAuthnError(err, isInIframe)
        });
      } else {
        setAutoPaused(true);
        setPanelFeedback({ type: 'error', text: formatWebAuthnError(err, isInIframe) });
      }
      return;
    }

    if (scanAbortRef.current === controller) scanAbortRef.current = null;
    if (!mountedRef.current) return;

    try {
      if (!assertion) {
        setPanelFeedback({ type: 'error', text: 'Fingerprint verification did not complete.' });
        return;
      }

      const matchedId = bufferToBase64Url(assertion.rawId);
      const matched = credentialsRef.current.find(c => c.credentialId === matchedId) || specificCredential;
      if (!matched) {
        setPanelFeedback({ type: 'error', text: 'Fingerprint did not match any enrolled teacher in this school.' });
        return;
      }

      await onVerifiedTeacherRef.current({
        uid: matched.teacherUid,
        displayName: matched.displayName,
        email: matched.email || '',
        employeeId: matched.employeeId,
        position: matched.position || 'TEACHER',
        schoolId: matched.schoolId,
        photoURL: matched.photoURL || ''
      });

      setPanelFeedback({
        type: 'success',
        text: `Verified ${matched.displayName} via fingerprint and logged DTR attendance.`
      });

      // Automatically re-arm listener after short cooldown for the next teacher
      if (autoDetectRef.current && !specificCredential && mountedRef.current) {
        rearmTimerRef.current = setTimeout(() => {
          rearmTimerRef.current = null;
          if (mountedRef.current && autoDetectRef.current && !autoPausedRef.current) {
            setScanCycle(c => c + 1);
          }
        }, 1800);
      }
    } catch (err: any) {
      setPanelFeedback({ type: 'error', text: err?.message || 'Unable to log DTR attendance after verification.' });
    } finally {
      if (mountedRef.current) {
        setBusyAction(null);
        setIsAutoScanning(false);
      }
    }
  }, [abortActiveScan, getPolicyAllowed, isInIframe, webAuthnSupported]);

  // Automatically start listening for teacher fingerprints when ready (without needing to click Scan)
  const hasEnrolledCredentials = credentials.length > 0;
  useEffect(() => {
    if (!isTeacherOrStaff) return;
    if (!autoDetectEnabled || autoPaused) return;
    if (!webAuthnSupported || getPolicyAllowed === false) return;
    // Skip unsolicited auto-prompt inside blocked/unknown preview iframes so it doesn't spam errors
    if (isInIframe && getPolicyAllowed !== true) return;
    if (!hasEnrolledCredentials) return;
    if (busyActionRef.current !== null) return;

    const timer = setTimeout(() => {
      if (
        mountedRef.current &&
        autoDetectRef.current &&
        !autoPausedRef.current &&
        busyActionRef.current === null
      ) {
        handleScanFingerprint(undefined, { auto: true });
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [
    isTeacherOrStaff,
    autoDetectEnabled,
    autoPaused,
    webAuthnSupported,
    getPolicyAllowed,
    isInIframe,
    hasEnrolledCredentials,
    scanCycle,
    handleScanFingerprint
  ]);

  const handleToggleAutoDetect = () => {
    if (autoDetectEnabled) {
      abortActiveScan();
      setBusyAction(null);
      setIsAutoScanning(false);
      setAutoDetectEnabled(false);
    } else {
      setAutoDetectEnabled(true);
      setAutoPaused(false);
      setPanelFeedback(null);
      setScanCycle(c => c + 1);
    }
  };

  const handlePauseCurrentScan = () => {
    abortActiveScan();
    setBusyAction(null);
    setIsAutoScanning(false);
    setAutoPaused(true);
  };

  const handleDeleteCredential = async (cred: TeacherBiometricDoc) => {
    if (!isAdminManager && cred.teacherUid !== currentUser?.uid) return;
    abortActiveScan();
    setConfirmDeleteId(null);
    setDeletingId(cred.id);
    try {
      await deleteDoc(doc(db, 'teacher_biometrics', cred.id));
      setPanelFeedback({ type: 'success', text: `Removed fingerprint for ${cred.displayName}.` });
    } catch (err: any) {
      setPanelFeedback({ type: 'error', text: err?.message || 'Unable to remove fingerprint.' });
      handleFirestoreError(err, 'delete', `teacher_biometrics/${cred.id}`);
    } finally {
      setDeletingId(null);
    }
  };

  if (!isTeacherOrStaff) {
    return (
      <div className="w-full max-w-md mx-auto rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center space-y-2">
        <AlertTriangle size={28} className="mx-auto text-amber-600" />
        <p className="text-sm font-black text-amber-900">Teachers &amp; Staff Only</p>
        <p className="text-xs text-amber-800">
          Fingerprint biometric attendance is restricted strictly to teachers and school personnel. Students must use QR / ID Card scanning.
        </p>
      </div>
    );
  }

  return (
    <div className="w-full max-w-md mx-auto space-y-4">
      {/* Main Scan Card */}
      <div className="rounded-2xl bg-slate-900 text-white p-5 border border-slate-800 shadow-lg space-y-4">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[10px] font-black uppercase tracking-wider">
            <ShieldCheck size={12} /> Teachers Only • DTR
          </span>
          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
            !webAuthnSupported || createPolicyAllowed === false || getPolicyAllowed === false
              ? 'bg-amber-500/15 border-amber-400/30 text-amber-300'
              : (platformAvailable || useUsbKey)
                ? 'bg-sky-500/15 border-sky-400/30 text-sky-300'
                : 'bg-amber-500/15 border-amber-400/30 text-amber-300'
          }`}>
            {!webAuthnSupported
              ? 'HTTPS Required'
              : createPolicyAllowed === false || getPolicyAllowed === false
                ? 'Open in New Tab'
                : useUsbKey
                  ? 'USB Key Ready'
                  : platformAvailable
                    ? 'Sensor Ready'
                    : isInIframe
                      ? 'Embedded Preview'
                      : 'Any Device'}
          </span>
        </div>

        {(isInIframe || createPolicyAllowed === false || getPolicyAllowed === false) && (
          <div className="rounded-xl bg-amber-500/15 border border-amber-400/30 px-3 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0 text-[11px] text-amber-100 leading-snug">
              <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-300" />
              <span>
                Browsers may block fingerprint prompts inside an embedded preview. Open the app directly in its own HTTPS tab to enroll or scan.
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopyAppLink}
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-300/40 text-amber-100 text-[10px] font-bold cursor-pointer transition"
            >
              {copiedLink ? <Check size={12} /> : <Copy size={12} />}
              {copiedLink ? 'Copied' : 'Copy Link'}
            </button>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 bg-slate-800/70 border border-slate-700/80 rounded-xl px-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`w-2 h-2 rounded-full shrink-0 ${
              busyAction === 'scan' && isAutoScanning
                ? 'bg-emerald-400 animate-ping'
                : autoDetectEnabled && !autoPaused && hasEnrolledCredentials
                  ? 'bg-emerald-400 animate-pulse'
                  : 'bg-slate-500'
            }`} />
            <span className="text-[11px] font-bold text-slate-200 truncate">
              {busyAction === 'scan' && isAutoScanning
                ? 'Auto-Detect Listening...'
                : autoDetectEnabled
                  ? autoPaused
                    ? 'Auto-Detect Paused'
                    : 'Auto-Detect Enabled'
                  : 'Auto-Detect Off'}
            </span>
          </div>
          <button
            type="button"
            onClick={handleToggleAutoDetect}
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
              autoDetectEnabled ? 'bg-emerald-500' : 'bg-slate-600'
            }`}
            title="Automatically detect teacher fingerprints without clicking Scan"
          >
            <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
              autoDetectEnabled ? 'translate-x-4.5' : 'translate-x-1'
            }`} />
          </button>
        </div>

        <div className="flex items-center gap-3.5">
          <div className={`w-12 h-12 rounded-2xl border flex items-center justify-center shrink-0 transition-colors ${
            busyAction === 'scan' || isVerifying
              ? 'bg-emerald-500/30 border-emerald-300/60 text-emerald-200 animate-pulse'
              : 'bg-emerald-500/20 border-emerald-400/30 text-emerald-300'
          }`}>
            <Fingerprint size={28} />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-black tracking-tight">Teacher Fingerprint Biometric</p>
            <p className="text-[11px] text-slate-300 mt-0.5 leading-snug">
              {busyAction === 'scan'
                ? 'Sensor active — touch your fingerprint sensor now to log AM/PM DTR automatically.'
                : 'Auto-detect listens for Touch ID, Windows Hello, Android Fingerprint, or a FIDO2 USB key.'}
            </p>
          </div>
        </div>

        {busyAction === 'scan' || isVerifying ? (
          <div className="flex items-center gap-2">
            <div className="flex-1 py-3 px-4 rounded-xl bg-emerald-600/25 border border-emerald-400/40 text-emerald-200 font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2">
              <Loader2 size={15} className="animate-spin" />
              <span>{isVerifying ? 'Logging DTR...' : 'Listening for Fingerprint...'}</span>
            </div>
            {busyAction === 'scan' && !isVerifying && (
              <button
                type="button"
                onClick={handlePauseCurrentScan}
                className="py-3 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer transition"
                title="Pause auto-detection"
              >
                <Pause size={14} />
                <span>Pause</span>
              </button>
            )}
          </div>
        ) : (
          <button
            type="button"
            disabled={busyAction !== null || isVerifying || credentials.length === 0}
            onClick={() => handleScanFingerprint(undefined, { auto: false })}
            className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition cursor-pointer shadow-md"
          >
            {autoPaused && autoDetectEnabled ? <Play size={16} /> : <Fingerprint size={18} />}
            <span>
              {autoPaused && autoDetectEnabled
                ? 'Resume Auto-Detect & Scan'
                : 'Scan Fingerprint to Log DTR'}
            </span>
          </button>
        )}

        {panelFeedback && (
          <div className={`rounded-xl px-3 py-2.5 text-[11px] font-semibold flex items-start gap-2 border ${
            panelFeedback.type === 'success'
              ? 'bg-emerald-950/70 border-emerald-500/40 text-emerald-200'
              : 'bg-rose-950/70 border-rose-500/40 text-rose-200'
          }`}>
            {panelFeedback.type === 'success' ? (
              <CheckCircle size={14} className="shrink-0 mt-0.5 text-emerald-400" />
            ) : (
              <AlertTriangle size={14} className="shrink-0 mt-0.5 text-rose-400" />
            )}
            <span>{panelFeedback.text}</span>
          </div>
        )}

        <p className="text-[10px] text-slate-400 leading-relaxed">
          Only a public WebAuthn credential ID is stored in Firestore — actual fingerprint data stays securely inside your device hardware. Students cannot use fingerprint mode.
        </p>
      </div>

      {/* Enroll Teacher Fingerprint */}
      <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
            <UserPlus size={14} className="text-indigo-600" /> Enroll Teacher Fingerprint
          </h4>
          <button
            type="button"
            onClick={() => setUseUsbKey(v => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
              useUsbKey
                ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
            title="Switch between built-in device sensor and USB FIDO2 fingerprint key"
          >
            <Usb size={11} />
            {useUsbKey ? 'USB FIDO2 Key' : 'Built-in Sensor'}
          </button>
        </div>

        <div className="space-y-2.5">
          {isAdminManager && (
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                Teacher / Staff Account
              </label>
              <select
                value={selectedTeacherUid}
                onChange={e => setSelectedTeacherUid(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {enrollableTeachers.length === 0 ? (
                  <option value="">No teacher accounts found</option>
                ) : (
                  enrollableTeachers.map(t => (
                    <option key={t.uid} value={t.uid}>
                      {t.displayName} ({t.employeeId})
                    </option>
                  ))
                )}
              </select>
            </div>
          )}

          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
              Device Label
            </label>
            <input
              type="text"
              value={deviceLabel}
              onChange={e => setDeviceLabel(e.target.value)}
              placeholder="e.g., Faculty Room Laptop"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <button
            type="button"
            disabled={busyAction !== null || isVerifying}
            onClick={handleEnrollFingerprint}
            className="w-full py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition"
          >
            {busyAction === 'enroll' ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                <span>Registering Fingerprint...</span>
              </>
            ) : (
              <>
                <Fingerprint size={14} />
                <span>Register Fingerprint for {isAdminManager ? 'Selected Teacher' : 'My Account'}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Enrolled Teacher Credentials List */}
      <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2.5 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-[11px] font-black text-slate-700 uppercase tracking-wider">
            Enrolled Teachers ({credentials.length})
          </h4>
          {credentials.length > 3 && (
            <div className="relative">
              <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Filter..."
                className="pl-7 pr-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-[11px] w-32 outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
          )}
        </div>

        {filteredCredentials.length === 0 ? (
          <p className="text-[11px] text-slate-400 text-center py-3">
            No teacher fingerprints enrolled on this school yet.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
            {filteredCredentials.map(cred => (
              <div
                key={cred.id}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-slate-800 truncate">{cred.displayName}</p>
                  <p className="text-[10px] text-slate-500 truncate">
                    {cred.employeeId} • {cred.deviceLabel || cred.authenticatorType || 'Biometric'}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={busyAction !== null || isVerifying}
                    onClick={() => handleScanFingerprint(cred)}
                    className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                    title={`Verify fingerprint for ${cred.displayName}`}
                  >
                    <Fingerprint size={11} /> Log
                  </button>
                  {(isAdminManager || cred.teacherUid === currentUser?.uid) && (
                    confirmDeleteId === cred.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={deletingId === cred.id}
                          onClick={() => handleDeleteCredential(cred)}
                          className="px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold cursor-pointer"
                        >
                          Remove
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-1.5 py-0.5 rounded bg-slate-200 hover:bg-slate-300 text-slate-700 text-[10px] font-bold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={deletingId === cred.id}
                        onClick={() => setConfirmDeleteId(cred.id)}
                        className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Remove fingerprint"
                      >
                        {deletingId === cred.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                      </button>
                    )
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
