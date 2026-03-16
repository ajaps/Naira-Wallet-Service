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

export default function App() {
  const [tab, setTab] = useState<Tab>('create');
  const [users, setUsers] = useState<ApiUser[]>([]);
  const [currentUser, setCurrentUser] = useState<StoredUser | null>(() => {
    const stored = localStorage.getItem('wallet_user');
    return stored ? JSON.parse(stored) : null;
  });

  useEffect(() => {
    api.getUsers().then(setUsers).catch(console.error);
  }, []);

  const refreshUsers = () => {
    api.getUsers().then(setUsers).catch(console.error);
  };

  const selectUser = (user: ApiUser) => {
    const stored = { id: user.id, name: user.name, api_key: user.api_key };
    setCurrentUser(stored);
    localStorage.setItem('wallet_user', JSON.stringify(stored));
  };

  const logout = () => {
    setCurrentUser(null);
    localStorage.removeItem('wallet_user');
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
        <div className="user-select">
          <select
            value={currentUser?.id ?? ''}
            onChange={(e) => {
              const user = users.find((u) => u.id === e.target.value);
              if (user) selectUser(user);
            }}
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
              Logged in as <strong>{currentUser.name}</strong>
            </span>
            <button className="btn-secondary" onClick={logout} style={{ whiteSpace: 'nowrap' }}>
              Logout
            </button>
          </>
        )}
      </div>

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
              selectUser(user as ApiUser);
              setTab('balance');
            }}
          />
        )}
        {tab === 'balance' && (
          <Balance currentUser={currentUser} />
        )}
        {tab === 'deposit' && (
          <Deposit currentUser={currentUser} />
        )}
        {tab === 'transfer' && (
          <Transfer currentUser={currentUser} users={users} />
        )}
        {tab === 'history' && (
          <Transactions currentUser={currentUser} />
        )}
      </div>
    </div>
  );
}
