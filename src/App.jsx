import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import RequireAuth from './components/RequireAuth';
import RequireRole from './components/RequireRole';
import Layout from './components/Layout';
import { AuthProvider } from './context/AuthContext';
import Login from './pages/Login';

const Audit = lazy(() => import('./pages/Audit'));
const Clients = lazy(() => import('./pages/Clients'));
const Company = lazy(() => import('./pages/Company'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Dictionary = lazy(() => import('./pages/Dictionary'));
const Journal = lazy(() => import('./pages/Journal'));
const MyPayroll = lazy(() => import('./pages/MyPayroll'));
const Orders = lazy(() => import('./pages/Orders'));
const PayrollDashboard = lazy(() => import('./pages/PayrollDashboard'));
const PayrollDirectory = lazy(() => import('./pages/PayrollDirectory'));
const PayrollJournal = lazy(() => import('./pages/PayrollJournal'));
const PayrollMigration = lazy(() => import('./pages/PayrollMigration'));
const PayrollMonthReport = lazy(() => import('./pages/PayrollMonthReport'));
const PayrollMonthsList = lazy(() => import('./pages/PayrollMonthsList'));
const PayrollReopenRequests = lazy(() => import('./pages/PayrollReopenRequests'));
const Reports = lazy(() => import('./pages/Reports'));
const Users = lazy(() => import('./pages/Users'));

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Suspense
          fallback={(
            <div className="app-loading">
              <div className="loading-panel">
                <h1>იტვირთება</h1>
                <p>გვერდის რესურსები იტვირთება...</p>
              </div>
            </div>
          )}
        >
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route element={<RequireAuth />}>
              <Route path="/" element={<Layout />}>
                <Route index element={<RequireRole exclude={['employee']}><Dashboard /></RequireRole>} />
                <Route path="orders" element={<RequireRole exclude={['employee']}><Orders /></RequireRole>} />
                <Route path="journal" element={<RequireRole exclude={['employee']}><Journal /></RequireRole>} />
                <Route path="clients" element={<RequireRole exclude={['employee']}><Clients /></RequireRole>} />
                <Route path="company" element={<RequireRole roles={['admin']}><Company /></RequireRole>} />
                <Route path="dictionary" element={<RequireRole exclude={['employee']}><Dictionary /></RequireRole>} />
                <Route path="reports" element={<RequireRole exclude={['employee']}><Reports /></RequireRole>} />
                <Route path="payroll" element={<RequireRole roles={['accountant', 'admin', 'director']}><PayrollDashboard /></RequireRole>} />
                <Route path="payroll/months" element={<RequireRole roles={['accountant', 'admin', 'director']}><PayrollMonthsList /></RequireRole>} />
                <Route path="payroll/journal" element={<RequireRole roles={['accountant', 'admin', 'director']}><PayrollJournal /></RequireRole>} />
                <Route path="payroll/months/:monthId" element={<RequireRole roles={['accountant', 'admin', 'director']}><PayrollMonthReport /></RequireRole>} />
                <Route path="payroll/reopen-requests" element={<RequireRole roles={['accountant', 'admin', 'director']}><PayrollReopenRequests /></RequireRole>} />
                <Route path="payroll/directory" element={<RequireRole roles={['accountant', 'admin', 'director']}><PayrollDirectory /></RequireRole>} />
                <Route path="payroll/migration" element={<RequireRole roles={['admin']}><PayrollMigration /></RequireRole>} />
                <Route path="my-payroll" element={<RequireRole roles={['employee']}><MyPayroll /></RequireRole>} />
                <Route path="users" element={<RequireRole roles={['admin']}><Users /></RequireRole>} />
                <Route path="audit" element={<RequireRole roles={['accountant', 'admin', 'director']}><Audit /></RequireRole>} />
              </Route>
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
