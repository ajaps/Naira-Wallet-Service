export interface User {
  id: string;
  name: string;
  api_key: string;
  created_at: Date;
}

export interface Wallet {
  id: string;
  user_id: string;
  created_at: Date;
}

export interface Transaction {
  id: string;
  type: 'deposit' | 'transfer';
  idempotency_key: string | null;
  reference_wallet_id: string;
  counter_wallet_id: string | null;
  amount: string;
  created_at: Date;
}

export interface LedgerEntry {
  id: string;
  transaction_id: string;
  wallet_id: string;
  amount: string;
  created_at: Date;
}

export interface AuthenticatedRequest extends Express.Request {
  user?: User;
}
