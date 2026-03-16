import { useState, useEffect, useCallback } from 'react';
import { api } from '../api';

interface Props {
  currentUser: { id: string; name: string; api_key: string } | null;
}

export default function Balance({ currentUser }: Props) {
  const [balance, setBalance] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const fetchBalance = useCallback(async () => {
    if (!currentUser) return;
    setLoading(true);
    setError('');
    try {
      const data = await api.getBalance(currentUser.api_key, currentUser.id);
      setBalance(data.balance);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    fetchBalance();
  }, [fetchBalance]);

  if (!currentUser) {
    return <p style={{ color: '#888' }}>Select a user to view balance.</p>;
  }

  return (
    <div>
      <h2>Wallet Balance</h2>
      <p style={{ color: '#666', marginBottom: 16 }}>{currentUser.name}'s wallet</p>

      {loading && <p style={{ color: '#888' }}>Loading...</p>}

      {!loading && balance !== null && (
        <div className="balance-display">
          ₦{parseFloat(balance).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </div>
      )}

      {error && <p className="error">{error}</p>}

      <button
        className="btn-secondary"
        onClick={fetchBalance}
        disabled={loading}
        style={{ marginTop: 16 }}
      >
        Refresh
      </button>
    </div>
  );
}
