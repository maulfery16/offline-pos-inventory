'use client';

import bcrypt from 'bcryptjs';

export interface OfflineCredential {
  key: string;
  userId: string;
  userName: string;
  role: string;
  tenantId?: string;
  branchId?: string;
  deviceId?: string;
  hash: string;
}

const CREDENTIALS_KEY = 'offlineCredentials';
const BRANCHES_KEY = 'offlineBranches';

function isBrowser(): boolean {
  return typeof window !== 'undefined';
}

export function loadOfflineCredentials(): OfflineCredential[] {
  if (!isBrowser()) return [];
  try {
    const raw = localStorage.getItem(CREDENTIALS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as OfflineCredential[]) : [];
  } catch {
    return [];
  }
}

export function loadOfflineCashiers(): OfflineCredential[] {
  return loadOfflineCredentials().filter((c) => c.role === 'kasir' && c.key.startsWith('pin:'));
}

export function findOfflinePinCredential(userId: string): OfflineCredential | null {
  return loadOfflineCredentials().find((c) => c.key === `pin:${userId}`) ?? null;
}

export function findOfflinePasswordCredential(email: string): OfflineCredential | null {
  return loadOfflineCredentials().find((c) => c.key === `email:${email.toLowerCase().trim()}`) ?? null;
}

const BCRYPT_ROUNDS = 10;

export async function saveOfflineCredential(input: {
  key: string;
  userId: string;
  userName: string;
  role: string;
  tenantId?: string;
  branchId?: string;
  deviceId?: string;
  secret: string;
}): Promise<void> {
  if (!isBrowser()) return;
  const list = loadOfflineCredentials().filter((c) => c.key !== input.key);
  list.push({
    key: input.key,
    userId: input.userId,
    userName: input.userName,
    role: input.role,
    tenantId: input.tenantId,
    branchId: input.branchId,
    deviceId: input.deviceId,
    hash: await bcrypt.hash(input.secret, BCRYPT_ROUNDS),
  });
  localStorage.setItem(CREDENTIALS_KEY, JSON.stringify(list.slice(-20)));
}

export async function verifyOfflineSecret(credential: OfflineCredential, secret: string): Promise<boolean> {
  try {
    return await bcrypt.compare(secret, credential.hash);
  } catch {
    return false;
  }
}

export function clearOfflineCredentials(): void {
  if (!isBrowser()) return;
  localStorage.removeItem(CREDENTIALS_KEY);
}

export function saveOfflineBranches(branches: Array<{ id: string; name: string }>): void {
  if (!isBrowser()) return;
  localStorage.setItem(BRANCHES_KEY, JSON.stringify(branches));
}

export function loadOfflineBranches(): Array<{ id: string; name: string }> {
  if (!isBrowser()) return [];
  try {
    const raw = localStorage.getItem(BRANCHES_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as Array<{ id: string; name: string }>) : [];
  } catch {
    return [];
  }
}
