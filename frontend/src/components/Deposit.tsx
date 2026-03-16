import { useState } from 'react';
import { api } from '../api';

interface Props {
  currentUser: { id: string; name: string; api_key: string } | null;
}

// Note: uuid is needed for idempotency key generation.
// Since we don't want to add uuid to frontend, we'll generate a simple random key.
function generateKey(): string {
  return `dep-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export default function Deposit({ currentUser }: Props) {
  const [amount, setAmount] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;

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
      await api.deposit(currentUser.api_key, currentUser.id, amountNum, idempotencyKey);
      setSuccess(`Successfully deposited ₦${amountNum.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
      setAmount('');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  if (!currentUser) {
    return <p style={{ color: '#888' }}>Select a user to make a deposit.</p>;
  }

  return (
    <div>
      <h2>Deposit Funds</h2>
      <p style={{ color: '#666', marginBottom: 16 }}>Depositing to: <strong>{currentUser.name}</strong></p>

      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label htmlFor="amount">Amount (NGN)</label>
          <input
            id="amount"
            type="number"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
            min="0.01"
            step="0.01"
          />
        </div>
        <button type="submit" className="btn-primary" disabled={loading || !amount}>
          {loading ? 'Processing...' : 'Deposit'}
        </button>
      </form>

      {error && <p className="error">{error}</p>}
      {success && <p className="success">{success}</p>}
    </div>
  );
}
