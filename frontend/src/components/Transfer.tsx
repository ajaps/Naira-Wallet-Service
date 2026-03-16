import { useState } from 'react';
import { api, ApiUser } from '../api';

function generateKey(): string {
  return `txfr-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

interface Props {
  currentUser: { id: string; name: string; api_key: string } | null;
  users: ApiUser[];
}

export default function Transfer({ currentUser, users }: Props) {
  const [toUserId, setToUserId] = useState('');
  const [amount, setAmount] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const otherUsers = users.filter((u) => u.id !== currentUser?.id);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !toUserId) return;

    const amountNum = parseFloat(amount);
    if (isNaN(amountNum) || amountNum <= 0) {
      setError('Please enter a valid positive amount');
      return;
    }

    setLoading(true);
    setError('');
    setSuccess('');

    const idempotencyKey = generateKey();

    try {
      await api.transfer(
        currentUser.api_key,
        currentUser.id,
        toUserId,
        amountNum,
        idempotencyKey
      );
      const recipient = users.find((u) => u.id === toUserId);
      setSuccess(`Successfully transferred ₦${amountNum.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} to ${recipient?.name}`);
      setAmount('');
      setToUserId('');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  if (!currentUser) {
    return <p style={{ color: '#888' }}>Select a user to make a transfer.</p>;
  }

  return (
    <div>
      <h2>Transfer Funds</h2>
      <p style={{ color: '#666', marginBottom: 16 }}>From: <strong>{currentUser.name}</strong></p>

      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label htmlFor="recipient">Recipient</label>
          <select
            id="recipient"
            value={toUserId}
            onChange={(e) => setToUserId(e.target.value)}
          >
            <option value="">-- Select recipient --</option>
            {otherUsers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-group">
          <label htmlFor="transfer-amount">Amount (NGN)</label>
          <input
            id="transfer-amount"
            type="number"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
            min="0.01"
            step="0.01"
          />
        </div>
        <button
          type="submit"
          className="btn-primary"
          disabled={loading || !toUserId || !amount}
        >
          {loading ? 'Processing...' : 'Transfer'}
        </button>
      </form>

      {error && <p className="error">{error}</p>}
      {success && <p className="success">{success}</p>}
    </div>
  );
}
