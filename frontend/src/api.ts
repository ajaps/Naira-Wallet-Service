const BASE_URL = '/api';

export interface ApiUser {
  id: string;
  name: string;
  api_key?: string; // present only on POST /users (shown once); absent from GET /users
  created_at: string;
}

export interface ApiWallet {
  id: string;
  created_at: string;
}

export interface ApiTransaction {
  id: string;
  type: string;
  amount: string;
  entry_amount: string;
  from_user_name: string | null;
  to_user_name: string | null;
  from_user_id: string | null;
  to_user_id: string | null;
  created_at: string;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  apiKey?: string
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> ?? {}),
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const res = await fetch(`${BASE_URL}${path}`, { ...options, headers });
  const data = await res.json();

  if (!data.success) {
    throw new Error(data.error ?? 'Request failed');
  }

  return data.data;
}

export const api = {
  createUser: (name: string) =>
    request<{ user: ApiUser; wallet: ApiWallet }>('/users', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  getUsers: () => request<Omit<ApiUser, 'api_key'>[]>('/users'),

  // Verify an API key by fetching the user's balance. Returns user info on success.
  loginWithApiKey: (apiKey: string, userId: string) =>
    request<{ wallet_id: string; balance: string; user_id: string }>(
      `/wallet/${userId}/balance`,
      {},
      apiKey
    ),

  deposit: (apiKey: string, userId: string, amount: number, idempotencyKey?: string) =>
    request('/wallet/deposit', {
      method: 'POST',
      body: JSON.stringify({ user_id: userId, amount }),
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
    }, apiKey),

  transfer: (
    apiKey: string,
    fromUserId: string,
    toUserId: string,
    amount: number,
    idempotencyKey?: string
  ) =>
    request('/wallet/transfer', {
      method: 'POST',
      body: JSON.stringify({ from_user_id: fromUserId, to_user_id: toUserId, amount }),
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
    }, apiKey),

  getBalance: (apiKey: string, userId: string) =>
    request<{ wallet_id: string; balance: string; user_id: string }>(
      `/wallet/${userId}/balance`,
      {},
      apiKey
    ),

  getTransactions: (apiKey: string, userId: string) =>
    request<ApiTransaction[]>(`/wallet/${userId}/transactions`, {}, apiKey),
};
