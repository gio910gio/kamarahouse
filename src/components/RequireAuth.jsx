import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const RequireAuth = () => {
  const {
    authError,
    isConfigured,
    loading,
    profile,
    profileLoading,
    refreshProfile,
    session,
  } = useAuth();

  if (!isConfigured) {
    return (
      <div className="app-loading">
        <div className="loading-panel">
          <h1>Supabase არ არის დაკავშირებული</h1>
          <p>შეავსე .env.local ფაილში VITE_SUPABASE_URL და VITE_SUPABASE_ANON_KEY.</p>
        </div>
      </div>
    );
  }

  if (loading || (session && profileLoading)) {
    return (
      <div className="app-loading">
        <div className="loading-panel">
          <h1>იტვირთება</h1>
          <p>ვამოწმებთ ავტორიზაციას და მომხმარებლის როლს.</p>
        </div>
      </div>
    );
  }

  if (!session) {
    return <Navigate to="/login" replace />;
  }

  if (!profile) {
    return (
      <div className="app-loading">
        <div className="loading-panel">
          <h1>პროფილი ვერ ჩაიტვირთა</h1>
          <p>{authError || 'მომხმარებლის პროფილის მიღება ვერ მოხერხდა.'}</p>
          <button className="btn btn-primary" type="button" onClick={refreshProfile}>
            ხელახლა ცდა
          </button>
        </div>
      </div>
    );
  }

  return <Outlet />;
};

export default RequireAuth;
