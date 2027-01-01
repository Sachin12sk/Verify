import { resolveApiUrl } from './apiClient';

export interface AuthStatusResponse {
  configured: boolean;
  source: 'env' | 'claimed' | 'unclaimed' | 'env-error';
  isTemporary: boolean;
  updatedAt?: string;
  configError?: string;
  missingEnvVars?: string[];
}

export interface AuthSessionResponse {
  token: string;
  expiresAt: number;
  adminId: string;
  source: 'env' | 'claimed';
  isTemporary: boolean;
}

export interface AuthMeResponse {
  adminId: string;
  expiresAt: number;
  source: 'env' | 'claimed';
  isTemporary: boolean;
}

async function requestJSON<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) ?? {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(resolveApiUrl(path), {
      ...options,
      headers,
      signal: options.signal ?? controller.signal,
    });
    const contentType = response.headers.get('content-type') ?? '';
    const data = contentType.includes('application/json')
      ? await response.json().catch(() => null)
      : null;

    if (!response.ok) {
      const serverMsg =
        data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string'
          ? (data as { error: string }).error
          : '';
      if (serverMsg) throw new Error(serverMsg);
      if (response.status === 401) {
        throw new Error('Invalid credentials or session expired. Please sign in again.');
      }
      throw new Error(`Request failed (${response.status}).`);
    }
    if (data === null) {
      throw new Error('Unexpected response from Admin authentication server.');
    }
    return data as T;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Admin server request timed out. Please try again.');
    }
    if (err instanceof TypeError) {
      throw new Error('Unable to reach the Admin server. Please check your connection.');
    }
    throw err;
  } finally {
    window.clearTimeout(timeout);
  }
}

/**
 * Safe URL sanitizer for image sources and external links.
 * Allows relative paths, https:, http:, and verified image data URLs only.
 */
export function isSafeImageUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const adminApi = {
  getAuthStatus: () =>
    requestJSON<AuthStatusResponse>('/api/admin/auth/status'),

  setupInitialAdmin: (adminId: string, password: string) =>
    requestJSON<AuthSessionResponse>('/api/admin/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ adminId, password }),
    }),

  login: (adminId: string, password: string) =>
    requestJSON<AuthSessionResponse>('/api/admin/auth/login', {
      method: 'POST',
      body: JSON.stringify({ adminId, password }),
    }),

  me: (token: string) =>
    requestJSON<AuthMeResponse>('/api/admin/auth/me', {}, token),

  logout: (token: string) =>
    requestJSON<{ ok: boolean }>(
      '/api/admin/auth/logout',
      { method: 'POST' },
      token
    ),

  changePassword: (
    token: string,
    payload: {
      currentPassword: string;
      newPassword: string;
      newAdminId?: string;
    }
  ) =>
    requestJSON<{
      ok: boolean;
      token: string;
      expiresAt: number;
      adminId: string;
      isTemporary: boolean;
    }>(
      '/api/admin/auth/change-password',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token
    ),

  uploadImage: async (token: string, file: File): Promise<string> => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      throw new Error('Only JPG, PNG, or WebP images are allowed.');
    }
    if (file.size > 3 * 1024 * 1024) {
      throw new Error('Image must be under 3 MB.');
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.readAsDataURL(file);
    });
    const result = await requestJSON<{ url: string }>(
      '/api/admin/upload-image',
      {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
      },
      token
    );
    return result.url;
  },
};
