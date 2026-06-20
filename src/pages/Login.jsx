import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { LockKeyhole, LogIn } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import './Login.css';

const Login = () => {
  const { authError, session, signIn } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (session) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    const loginEmail = identifier.includes('@') ? identifier.trim() : `u${identifier.trim()}@example.com`;
    await signIn(loginEmail, password);
    setSubmitting(false);
  };

  return (
    <main className="login-screen">
      <section className="login-panel">
        <div className="login-brand">
          <div className="login-mark">
            <LockKeyhole size={26} />
          </div>
          <div>
            <h1>KamaraHouse</h1>
            <p>ქვის ქარხნის შიდა სისტემა</p>
          </div>
        </div>

        <form className="login-form" onSubmit={handleSubmit}>
          <label className="input-group">
            <span className="input-label">მომხმარებელი / პირადი ნომერი</span>
            <input
              className="input-field"
              type="text"
              autoComplete="username"
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              required
            />
          </label>

          <label className="input-group">
            <span className="input-label">პაროლი</span>
            <input
              className="input-field"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>

          {authError ? <div className="form-error">{authError}</div> : null}

          <button className="btn btn-primary" type="submit" disabled={submitting}>
            <LogIn size={18} />
            {submitting ? 'შესვლა...' : 'შესვლა'}
          </button>
        </form>
      </section>
    </main>
  );
};

export default Login;
