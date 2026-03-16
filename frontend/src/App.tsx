import { useState, useEffect } from 'react';
import { api, ApiUser } from './api';
import CreateUser from './components/CreateUser';
import Deposit from './components/Deposit';
import Transfer from './components/Transfer';
import Balance from './components/Balance';
import Transactions from './components/Transactions';

type Tab = 'create' | 'balance' | 'deposit' | 'transfer' | 'history';

interface StoredUser {
  id: string;
  name: string;
  api_key: string;
}

// Persist api_keys for ALL users created in this browser, keyed by user ID.
// This lets the user switch between accounts without re-entering keys.
function getSavedKeys(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem('wallet_keys') ?? '{}');
  } catch {
    return {};
  }
}

function saveKey(userId: string, apiKey: string) {
  const keys = getSavedKeys();
  keys[userId] = apiKey;
  localStorage.setItem('wallet_keys', JSON.stringify(keys));
}

export default function App() {
  const [tab, setTab] = useState<Tab>('create');
  const [users, setUsers] = useState<Omit<ApiUser, 'api_key'>[]>([]);
  const [currentUser, setCurrentUser] = useState<StoredUser | null>(() => {
    const stored = localStorage.getItem('wallet_user');
    return stored ? JSON.parse(stored) : null;
  });

  // API-key login prompt — only shown when the key isn't already saved locally
  const [pendingUserId, setPendingUserId] = useState('');
  const [pendingUserName, setPendingUserName] = useState('');
  const [keyInput, setKeyInput] = useState('');
  const [keyError, setKeyError] = useState('');
  const [keyLoading, setKeyLoading] = useState(false);

  const [showApiKey, setShowApiKey] = useState(false);

  useEffect(() => {
    api.getUsers().then(setUsers).catch(console.error);
  }, []);

  const refreshUsers = () => {
    api.getUsers().then(setUsers).catch(console.error);
  };

  const storeUser = (user: StoredUser) => {
    setCurrentUser(user);
    localStorage.setItem('wallet_user', JSON.stringify(user));
    saveKey(user.id, user.api_key);
  };

  const logout = () => {
    setCurrentUser(null);
    localStorage.removeItem('wallet_user');
    setPendingUserId('');
    setKeyInput('');
    setKeyError('');
    setShowApiKey(false);
  };

  const handleUserSelect = (userId: string) => {
    if (!userId || userId === currentUser?.id) return;
    const user = users.find((u) => u.id === userId);
    if (!user) return;

    // If we already have this user's key saved, switch instantly — no prompt needed
    const savedKey = getSavedKeys()[userId];
    if (savedKey) {
      storeUser({ id: userId, name: user.name, api_key: savedKey });
      setTab('balance');
      return;
    }

    // Otherwise prompt for the key
    setPendingUserId(userId);
    setPendingUserName(user.name);
    setKeyInput('');
    setKeyError('');
  };

  const handleKeyLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyInput.trim() || !pendingUserId) return;

    setKeyLoading(true);
    setKeyError('');

    try {
      await api.loginWithApiKey(keyInput.trim(), pendingUserId);
      storeUser({ id: pendingUserId, name: pendingUserName, api_key: keyInput.trim() });
      setPendingUserId('');
      setKeyInput('');
      setTab('balance');
    } catch {
      setKeyError('Invalid API key for this user');
    } finally {
      setKeyLoading(false);
    }
  };

  const tabs: { key: Tab; label: string }[] = [
    { key: 'create', label: 'Create User' },
    { key: 'balance', label: 'Balance' },
    { key: 'deposit', label: 'Deposit' },
    { key: 'transfer', label: 'Transfer' },
    { key: 'history', label: 'History' },
  ];

  return (
    <div>
      <div className="header">
        <h1>NairaWallet</h1>
        <p className="subtitle">Fast, secure naira transfers for everyone</p>
      </div>

      <div className="user-bar">
        {!pendingUserId ? (
          <>
            <div className="user-select">
              <select
                value={currentUser?.id ?? ''}
                onChange={(e) => handleUserSelect(e.target.value)}
              >
                <option value="">-- Select a user --</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>
            {currentUser && (
              <>
                <span style={{ fontSize: 13, color: '#666' }}>
                  <strong>{currentUser.name}</strong>
                </span>
                <button
                  className="btn-secondary"
                  onClick={() => setShowApiKey((v) => !v)}
                  style={{ whiteSpace: 'nowrap', fontSize: 12 }}
                >
                  {showApiKey ? 'Hide key' : 'Show key'}
                </button>
                <button className="btn-secondary" onClick={logout} style={{ whiteSpace: 'nowrap' }}>
                  Logout
                </button>
              </>
            )}
          </>
        ) : (
          <form onSubmit={handleKeyLogin} style={{ display: 'flex', gap: 8, flex: 1, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, color: '#555', alignSelf: 'center' }}>
              Enter API key for <strong>{pendingUserName}</strong>:
            </span>
            <input
              type="password"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="Paste your API key"
              style={{ flex: 1, minWidth: 200 }}
              autoFocus
            />
            <button type="submit" className="btn-primary" disabled={keyLoading || !keyInput.trim()}>
              {keyLoading ? 'Verifying…' : 'Sign in'}
            </button>
            <button type="button" className="btn-secondary" onClick={() => setPendingUserId('')}>
              Cancel
            </button>
            {keyError && <p className="error" style={{ width: '100%', margin: 0 }}>{keyError}</p>}
          </form>
        )}
      </div>

      {/* API key display — shown when user clicks "Show key" */}
      {currentUser && showApiKey && (
        <div style={{ marginBottom: 16, padding: '10px 14px', background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: 8, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, color: '#92400e', fontWeight: 600 }}>API Key:</span>
          <code style={{ fontSize: 11, wordBreak: 'break-all', flex: 1, color: '#78350f' }}>
            {currentUser.api_key}
          </code>
          <button
            className="btn-secondary"
            style={{ fontSize: 12, padding: '4px 10px' }}
            onClick={() => navigator.clipboard.writeText(currentUser.api_key)}
          >
            Copy
          </button>
        </div>
      )}

      <div className="tabs">
        {tabs.map((t) => (
          <button
            key={t.key}
            className={`tab ${tab === t.key ? 'active' : ''}`}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="card">
        {tab === 'create' && (
          <CreateUser
            onCreated={(user) => {
              refreshUsers();
              if (user.api_key) {
                storeUser({ id: user.id, name: user.name, api_key: user.api_key });
              }
              setTab('balance');
            }}
          />
        )}
        {tab === 'balance' && <Balance currentUser={currentUser} />}
        {tab === 'deposit' && <Deposit currentUser={currentUser} />}
        {tab === 'transfer' && <Transfer currentUser={currentUser} users={users} />}
        {tab === 'history' && <Transactions currentUser={currentUser} />}
      </div>
    </div>
  );
}
