import { useState } from 'react';
import { api, ApiUser } from '../api';

interface Props {
  onCreated: (user: ApiUser) => void;
}

export default function CreateUser({ onCreated }: Props) {
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<{ name: string; api_key: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    setLoading(true);
    setError('');
    setCreated(null);

    try {
      const { user, wallet: _wallet } = await api.createUser(name.trim());
      setCreated({ name: user.name, api_key: user.api_key ?? '' });
      setName('');
      onCreated(user);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <h2>Create New User</h2>
      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label htmlFor="name">Full Name</label>
          <input
            id="name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Emeka Okafor"
            maxLength={255}
          />
        </div>
        <button type="submit" className="btn-primary" disabled={loading || !name.trim()}>
          {loading ? 'Creating...' : 'Create User & Wallet'}
        </button>
      </form>

      {error && <p className="error">{error}</p>}

      {created && (
        <div style={{ marginTop: 16, padding: 12, background: '#f0fdf4', borderRadius: 8, border: '1px solid #bbf7d0' }}>
          <p className="success">User <strong>{created.name}</strong> created successfully!</p>
          <p style={{ fontSize: 12, color: '#666', marginTop: 8 }}>
            <strong>API Key</strong> (save this — it won't be shown again):
          </p>
          <code style={{ fontSize: 11, wordBreak: 'break-all', display: 'block', marginTop: 4, padding: '6px 8px', background: '#e5e7eb', borderRadius: 4 }}>
            {created.api_key}
          </code>
        </div>
      )}
    </div>
  );
}
