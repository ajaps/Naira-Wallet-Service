import { useState, useEffect, useCallback } from 'react';
import { api, ApiTransaction } from '../api';

interface Props {
  currentUser: { id: string; name: string; api_key: string } | null;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString();
}

export default function Transactions({ currentUser }: Props) {
  const [transactions, setTransactions] = useState<ApiTransaction[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const fetchTransactions = useCallback(async () => {
    if (!currentUser) return;
    setLoading(true);
    setError('');
    try {
      const data = await api.getTransactions(currentUser.api_key, currentUser.id);
      setTransactions(data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    fetchTransactions();
  }, [fetchTransactions]);

  if (!currentUser) {
    return <p style={{ color: '#888' }}>Select a user to view transaction history.</p>;
  }

  const renderTx = (tx: ApiTransaction) => {
    const entryAmount = parseFloat(tx.entry_amount);
    const isDeposit = tx.type === 'deposit';
    const isCredit = entryAmount > 0;

    let typeLabel = '';
    let typeClass = '';
    let description = '';

    if (isDeposit) {
      typeLabel = 'Deposit';
      typeClass = 'tx-deposit';
      description = 'Funds added to wallet';
    } else if (isCredit) {
      typeLabel = 'Received';
      typeClass = 'tx-in';
      description = `From: ${tx.from_user_name ?? 'Unknown'}`;
    } else {
      typeLabel = 'Sent';
      typeClass = 'tx-out';
      description = `To: ${tx.to_user_name ?? 'Unknown'}`;
    }

    return (
      <div key={tx.id} className="tx-item">
        <div>
          <span className={`tx-type ${typeClass}`}>{typeLabel}</span>
          <p className="tx-meta" style={{ marginTop: 4 }}>{description}</p>
          <p className="tx-meta">{formatDate(tx.created_at)}</p>
        </div>
        <div style={{ textAlign: 'right' }}>
          <p className={`tx-amount ${isCredit || isDeposit ? 'positive' : 'negative'}`}>
            {isCredit || isDeposit ? '+' : '-'}₦{Math.abs(parseFloat(tx.amount)).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </div>
      </div>
    );
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h2 style={{ margin: 0 }}>Transaction History</h2>
        <button className="btn-secondary" onClick={fetchTransactions} disabled={loading}>
          Refresh
        </button>
      </div>

      {loading && <p style={{ color: '#888' }}>Loading...</p>}
      {error && <p className="error">{error}</p>}

      {!loading && transactions.length === 0 && (
        <p style={{ color: '#888', textAlign: 'center', padding: '24px 0' }}>No transactions yet.</p>
      )}

      <div className="tx-list">
        {transactions.map(renderTx)}
      </div>
    </div>
  );
}
