import { lazy, Suspense, type ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { Loading } from './components/ui'
import AppLayout from './layouts/AppLayout'
import { useSession } from './lib/auth'

const Landing = lazy(() => import('./pages/public/Landing'))
const Signup = lazy(() => import('./pages/public/Signup'))
const Login = lazy(() => import('./pages/public/Login'))
const Forgot = lazy(() => import('./pages/public/Forgot'))
const Reset = lazy(() => import('./pages/public/Reset'))
const Booking = lazy(() => import('./pages/booking/Booking'))
const ManageBooking = lazy(() => import('./pages/booking/ManageBooking'))

const Dashboard = lazy(() => import('./pages/app/Dashboard'))
const Agenda = lazy(() => import('./pages/app/Agenda'))
const Clients = lazy(() => import('./pages/app/Clients'))
const ClientDetail = lazy(() => import('./pages/app/ClientDetail'))
const Services = lazy(() => import('./pages/app/Services'))
const StaffPage = lazy(() => import('./pages/app/Staff'))
const Finance = lazy(() => import('./pages/app/Finance'))
const Reports = lazy(() => import('./pages/app/Reports'))
const Notifications = lazy(() => import('./pages/app/Notifications'))
const BrandingPage = lazy(() => import('./pages/app/Branding'))
const SettingsPage = lazy(() => import('./pages/app/Settings'))
const UsersPage = lazy(() => import('./pages/app/Users'))
const Billing = lazy(() => import('./pages/app/Billing'))
const Audit = lazy(() => import('./pages/app/Audit'))
const Account = lazy(() => import('./pages/app/Account'))

const MasterLogin = lazy(() => import('./pages/master/MasterLogin'))
const MasterLayout = lazy(() => import('./pages/master/MasterLayout'))
const MasterDashboard = lazy(() => import('./pages/master/MasterDashboard'))
const MasterTenants = lazy(() => import('./pages/master/MasterTenants'))
const MasterTenant = lazy(() => import('./pages/master/MasterTenant'))
const MasterPlans = lazy(() => import('./pages/master/MasterPlans'))
const MasterBilling = lazy(() => import('./pages/master/MasterBilling'))
const MasterAudit = lazy(() => import('./pages/master/MasterAudit'))

/** Bloqueia telas sem a permissão necessária (o servidor também valida). */
function Guard({ perm, children }: { perm: string; children: ReactNode }) {
  const { can } = useSession()
  return can(perm) ? children : <Navigate to="/app/agenda" replace />
}
function Home() {
  const { can } = useSession()
  return can('dashboard.view') ? <Dashboard /> : <Navigate to="/app/agenda" replace />
}

export default function App() {
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/cadastro" element={<Signup />} />
        <Route path="/login" element={<Login />} />
        <Route path="/recuperar-senha" element={<Forgot kind="user" />} />
        <Route path="/redefinir-senha" element={<Reset kind="user" />} />
        <Route path="/empresa/:slug" element={<Booking />} />
        <Route path="/empresa/:slug/agendamento/:code" element={<ManageBooking />} />

        <Route path="/app" element={<AppLayout />}>
          <Route index element={<Home />} />
          <Route path="agenda" element={<Agenda />} />
          <Route path="clientes" element={<Guard perm="clients.view"><Clients /></Guard>} />
          <Route path="clientes/:id" element={<Guard perm="clients.view"><ClientDetail /></Guard>} />
          <Route path="servicos" element={<Guard perm="services.manage"><Services /></Guard>} />
          <Route path="equipe" element={<Guard perm="staff.manage"><StaffPage /></Guard>} />
          <Route path="financeiro" element={<Guard perm="finance.view"><Finance /></Guard>} />
          <Route path="relatorios" element={<Guard perm="reports.view"><Reports /></Guard>} />
          <Route path="notificacoes" element={<Guard perm="notifications.manage"><Notifications /></Guard>} />
          <Route path="personalizar" element={<Guard perm="branding.manage"><BrandingPage /></Guard>} />
          <Route path="configuracoes" element={<Guard perm="settings.manage"><SettingsPage /></Guard>} />
          <Route path="usuarios" element={<Guard perm="users.manage"><UsersPage /></Guard>} />
          <Route path="assinatura" element={<Billing />} />
          <Route path="atividades" element={<Guard perm="audit.view"><Audit /></Guard>} />
          <Route path="conta" element={<Account />} />
        </Route>

        <Route path="/master/login" element={<MasterLogin />} />
        <Route path="/master/recuperar-senha" element={<Forgot kind="master" />} />
        <Route path="/master/redefinir-senha" element={<Reset kind="master" />} />
        <Route path="/master" element={<MasterLayout />}>
          <Route index element={<MasterDashboard />} />
          <Route path="empresas" element={<MasterTenants />} />
          <Route path="empresas/:id" element={<MasterTenant />} />
          <Route path="planos" element={<MasterPlans />} />
          <Route path="cobranca" element={<MasterBilling />} />
          <Route path="atividades" element={<MasterAudit />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  )
}

function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-slate-50 p-6 text-center">
      <p className="text-5xl font-bold text-indigo-600">404</p>
      <p className="text-slate-600">Página não encontrada.</p>
      <a href="/" className="text-sm font-medium text-indigo-600 underline">Voltar ao início</a>
    </div>
  )
}
