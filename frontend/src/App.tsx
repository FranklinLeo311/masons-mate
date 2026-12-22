/**
 * Root component: theme (light/dark) and the route table.
 * Every screen except the login page is wrapped in RequireAuth and rendered inside AppLayout; routes are lazy-loaded.
 */
import { App as AntApp, ConfigProvider, theme } from 'antd'
import { MotionConfig } from 'motion/react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './auth/AuthContext'
import { LoadingState } from './components/ui'
import { appConfig } from './config/app'
import AppLayout from './layouts/AppLayout'
import { palette } from './utils/colors'
import { readStored, writeStored } from './utils/storage'

const LoginPage = lazy(() => import('./features/auth/LoginPage'))
const DashboardPage = lazy(() => import('./features/dashboard/DashboardPage'))
const ProjectsPage = lazy(() => import('./features/projects/ProjectsPage'))
const ProjectDetailPage = lazy(() => import('./features/projects/ProjectDetailPage'))
const CalculatorsPage = lazy(() => import('./features/calculators/CalculatorsPage'))
const DesignsPage = lazy(() => import('./features/designer/DesignsPage'))
const DesignerPage = lazy(() => import('./features/designer/DesignerPage'))
const EstimatesPage = lazy(() => import('./features/estimates/EstimatesPage'))
const EstimateDetailPage = lazy(() => import('./features/estimates/EstimateDetailPage'))
const CatalogPage = lazy(() => import('./features/catalog/CatalogPage'))
const SettingsPage = lazy(() => import('./features/settings/SettingsPage'))
const HouseCostPage = lazy(() => import('./features/costing/HouseCostPage'))
const LabourPage = lazy(() => import('./features/labour/LabourPage'))

/** Full-size spinner shown while a lazy page or the current user is loading. */
const Loading = () => <LoadingState fill />

/** Redirects to /login (remembering the requested URL) when nobody is signed in. */
function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <Loading />
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  return <>{children}</>
}

/** App shell: Ant Design theme provider plus all routes; the theme choice is kept in localStorage. */
export default function App() {
  const [dark, setDark] = useState(() => readStored(appConfig.storage.theme) === 'dark')
  useEffect(() => { writeStored(appConfig.storage.theme, dark ? 'dark' : 'light') }, [dark])

  return (
    <ConfigProvider
      theme={{
        algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
        token: { colorPrimary: palette.primary, colorLink: palette.chalk, borderRadius: 6, fontFamily: 'Barlow, "Segoe UI", system-ui, sans-serif', fontSize: 14 },
        components: {
          Layout: { headerBg: dark ? '#141414' : '#ffffff', siderBg: dark ? '#141414' : palette.charcoal, bodyBg: dark ? '#0b0d0c' : '#eceeed' },
          Menu: { darkItemBg: 'transparent', darkSubMenuItemBg: 'transparent', darkItemSelectedBg: palette.primary },
          Table: { headerBg: dark ? '#1f1f1f' : '#f1f2f1' },
        },
      }}
    >
      <MotionConfig reducedMotion="user">
      <AntApp className="h-full">
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<RequireAuth><AppLayout dark={dark} onToggleTheme={() => setDark((isDark) => !isDark)} /></RequireAuth>}>
              <Route index element={<DashboardPage />} />
              <Route path="projects" element={<ProjectsPage />} />
              <Route path="projects/:projectId" element={<ProjectDetailPage />} />
              <Route path="tools" element={<Navigate to="/tools/wall" replace />} />
              <Route path="tools/:tool" element={<CalculatorsPage />} />
              <Route path="designs" element={<DesignsPage />} />
              <Route path="designs/:designId" element={<DesignerPage />} />
              <Route path="estimates" element={<EstimatesPage />} />
              <Route path="estimates/:estimateId" element={<EstimateDetailPage />} />
              <Route path="catalog" element={<CatalogPage />} />
              <Route path="cost" element={<HouseCostPage />} />
              <Route path="labour" element={<LabourPage />} />
              <Route path="labour/:tab" element={<LabourPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="settings/:tab" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </Suspense>
      </AntApp>
      </MotionConfig>
    </ConfigProvider>
  )
}
