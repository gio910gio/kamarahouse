import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const RequireRole = ({ roles, exclude = [], children }) => {
  const { profile, profileLoading } = useAuth();

  if (profileLoading || !profile) {
    return (
      <div className="app-loading">
        <div className="loading-panel">
          <h1>იტვირთება</h1>
          <p>ვამოწმებთ მომხმარებლის როლს...</p>
        </div>
      </div>
    );
  }

  const allowed =
    (!roles || roles.includes(profile.role)) &&
    !exclude.includes(profile.role);

  if (!allowed) {
    return <Navigate to={profile.role === 'employee' ? '/my-payroll' : '/'} replace />;
  }

  return children;
};

export default RequireRole;
