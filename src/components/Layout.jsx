import { Suspense, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  CalendarRange,
  ChevronDown,
  ClipboardList,
  DatabaseBackup,
  FileBarChart,
  FileClock,
  FileText,
  LayoutDashboard,
  LibraryBig,
  LogOut,
  RotateCcw,
  Users,
  UserCog,
  WalletCards,
} from 'lucide-react';
import EmptyState from './EmptyState';
import { useAuth } from '../context/AuthContext';
import { roleLabels } from '../lib/constants';
import { initials } from '../lib/format';
import './Layout.css';

const logoUrl = '/kamara-logo-light.png';
const payrollRoles = ['accountant', 'admin', 'director'];

const navItems = [
  { to: '/', label: 'მთავარი', icon: LayoutDashboard, end: true, exclude: ['employee'] },
  { to: '/orders', label: 'შეკვეთები', icon: FileText, exclude: ['employee'] },
  { to: '/journal', label: 'შეკვეთების ჟურნალი', icon: ClipboardList, exclude: ['employee'] },
  { to: '/clients', label: 'კლიენტები', icon: Users, exclude: ['employee'] },
  { to: '/dictionary', label: 'ცნობარი', icon: BookOpen, exclude: ['employee'] },
  { to: '/reports', label: 'რეპორტები', icon: FileBarChart, exclude: ['employee'] },
  { type: 'payroll', roles: payrollRoles },
  { to: '/my-payroll', label: 'ჩემი ხელფასი', icon: WalletCards, roles: ['employee'] },
  { to: '/users', label: 'თანამშრომლები', icon: UserCog, roles: ['admin'] },
  { to: '/audit', label: 'ისტორია', icon: FileClock, roles: ['accountant', 'admin', 'director'] },
];

const payrollNavItems = [
  { to: '/payroll/months', label: 'თვის რეპორტები', icon: CalendarRange, roles: payrollRoles },
  { to: '/payroll/journal', label: 'სამუშაოების ჟურნალი', icon: ClipboardList, roles: payrollRoles },
  { to: '/payroll/reopen-requests', label: 'გახსნის მოთხოვნები', icon: RotateCcw, roles: payrollRoles },
  { to: '/payroll/directory', label: 'სახელფასო ცნობარი', icon: LibraryBig, roles: payrollRoles },
  { to: '/payroll/migration', label: 'ისტორიული მიგრაცია', icon: DatabaseBackup, roles: ['admin'] },
];

const pageTitles = {
  '/': 'მთავარი დაფა',
  '/orders': 'შეკვეთები',
  '/journal': 'საერთო ჟურნალი',
  '/clients': 'კლიენტები',
  '/company': 'კომპანიის ინფორმაცია',
  '/dictionary': 'ცნობარი',
  '/reports': 'რეპორტები',
  '/payroll': 'სახელფასო Dashboard',
  '/payroll/months': 'თვის რეპორტები',
  '/payroll/journal': 'სამუშაოების ჟურნალი',
  '/payroll/reopen-requests': 'გახსნის მოთხოვნები',
  '/payroll/directory': 'სახელფასო ცნობარი',
  '/payroll/migration': 'ისტორიული მიგრაცია',
  '/my-payroll': 'ჩემი ხელფასი',
  '/users': 'თანამშრომლები',
  '/audit': 'ცვლილებების ისტორია',
};

const Layout = () => {
  const { profile, signOut, user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const payrollRouteActive =
    location.pathname === '/payroll' || location.pathname.startsWith('/payroll/');
  const [payrollOpen, setPayrollOpen] = useState(payrollRouteActive);

  const displayName = profile?.full_name || user?.email || 'მომხმარებელი';
  const displayRole = roleLabels[profile?.role] || 'როლი არ არის მინიჭებული';
  const visibleNavItems = navItems.filter(
    (item) =>
      (!item.roles || item.roles.includes(profile?.role)) &&
      (!item.exclude || !item.exclude.includes(profile?.role)),
  );
  const visiblePayrollItems = payrollNavItems.filter(
    (item) => !item.roles || item.roles.includes(profile?.role),
  );
  const pageTitle = location.pathname.startsWith('/payroll/months/')
    ? 'თვის სახელფასო რეპორტი'
    : pageTitles[location.pathname] || 'შიდა სისტემა';

  useEffect(() => {
    if (payrollRouteActive) {
      setPayrollOpen(true);
    }
  }, [payrollRouteActive]);

  const togglePayrollMenu = () => {
    setPayrollOpen((current) => !current);
    navigate('/payroll');
  };

  return (
    <div className="layout-container">
      <aside className="sidebar">
        <div className="sidebar-header">
          <img src={logoUrl} alt="KamaraStone" className="logo" />
          {profile?.role === 'admin' ? (
            <NavLink className="sidebar-company-link" to="/company">
              კომპანიის ინფო
            </NavLink>
          ) : (
            <span>KamaraHouse</span>
          )}
        </div>

        <nav className="sidebar-nav" aria-label="მთავარი ნავიგაცია">
          {visibleNavItems.map((item) => {
            if (item.type === 'payroll') {
              return (
                <div className={`nav-group ${payrollOpen ? 'open' : ''}`} key="payroll">
                  <button
                    aria-controls="payroll-submenu"
                    aria-expanded={payrollOpen}
                    className={`nav-item nav-group-toggle ${payrollRouteActive ? 'active' : ''}`}
                    type="button"
                    onClick={togglePayrollMenu}
                  >
                    <WalletCards size={20} />
                    <span>ხელფასები</span>
                    <ChevronDown className="nav-group-chevron" size={18} />
                  </button>

                  {payrollOpen ? (
                    <div className="nav-submenu" id="payroll-submenu">
                      {visiblePayrollItems.map((payrollItem) => {
                        const PayrollIcon = payrollItem.icon;

                        return (
                          <NavLink
                            className={({ isActive }) =>
                              isActive ? 'nav-item nav-subitem active' : 'nav-item nav-subitem'
                            }
                            key={payrollItem.to}
                            to={payrollItem.to}
                          >
                            <PayrollIcon size={18} />
                            <span>{payrollItem.label}</span>
                          </NavLink>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            }

            const Icon = item.icon;
            return (
              <NavLink
                className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}
                end={item.end}
                key={item.to}
                to={item.to}
              >
                <Icon size={20} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <button className="nav-item nav-button" type="button" onClick={signOut}>
            <LogOut size={20} />
            <span>გასვლა</span>
          </button>
        </div>
      </aside>

      <main className="main-content">
        <header className="top-header">
          <h1 className="page-title">{pageTitle}</h1>

          <div className="user-profile">
            <div className="user-info">
              <div className="user-name">{displayName}</div>
              <div className="user-role">{displayRole}</div>
            </div>
            <div className="avatar">{initials(displayName)}</div>
          </div>
        </header>

        <div className="content-area">
          <Suspense fallback={<EmptyState title="იტვირთება" description="გვერდი იტვირთება..." />}>
            <Outlet />
          </Suspense>
        </div>
      </main>
    </div>
  );
};

export default Layout;
