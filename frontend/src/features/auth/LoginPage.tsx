/**
 * Sign-in screen: email + password form; after login returns to the page the user originally asked for.
 */
import { Button, Form, Input, Typography } from 'antd'
import { useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { errorMessage } from '../../api/client'
import { useAuth } from '../../auth/AuthContext'
import { EmailIcon, ErrorAlert, PasswordIcon } from '../../components/ui'
import { appConfig } from '../../config/app'
import { palette } from '../../utils/colors'

/** Year shown in the footer. */
const currentYear = new Date().getFullYear()

/** Decorative running-bond wall for the login side panel. */
function BrickBand() {
  const courses = Array.from({ length: 14 }, (_, course) => course)
  return (
    <svg viewBox="0 0 400 210" className="w-full max-w-md opacity-90" aria-hidden="true">
      <rect width="400" height="210" fill={palette.mortar} opacity="0.25" />
      {courses.map((course) => Array.from({ length: 9 }, (_, column) => (
        <rect key={`${course}-${column}`} x={column * 50 - (course % 2 ? 25 : 0) + 2} y={course * 15 + 2} width="46" height="12" rx="1"
              fill={palette.primary} opacity={0.75 + ((course * 7 + column * 13) % 10) / 40} />
      )))}
    </svg>
  )
}

/** Login page. */
export default function LoginPage() {
  const { user, login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [signingIn, setSigningIn] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const returnTo = (location.state as { from?: string } | null)?.from ?? '/'

  if (user) return <Navigate to={returnTo} replace />

  /** Submits the credentials. */
  const onFinish = async ({ email, password }: { email: string; password: string }) => {
    setSigningIn(true); setFailure(null)
    try { await login(email, password); navigate(returnTo, { replace: true }) }
    catch (error) { setFailure(errorMessage(error)) }
    finally { setSigningIn(false) }
  }

  return (
    <div className="flex h-full">
      <div className="hidden flex-1 flex-col justify-between p-12 text-white lg:flex" style={{ background: palette.charcoal }}>
        <div className="display-title text-3xl">{appConfig.name}</div>
        <div className="flex flex-col gap-6">
          <BrickBand />
          <div className="display-title text-5xl leading-none">Measure it. Design it.<br />Price it. Build it.</div>
          <div className="max-w-md opacity-75">Brick and block take-offs, a home designer with a 3D brick-by-brick view, coursing, mortar and concrete, and quotes your client can read.</div>
        </div>
        <div className="text-xs opacity-50">© {currentYear} {appConfig.name}</div>
      </div>
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <Typography.Title level={3}>Sign in</Typography.Title>
          <Typography.Paragraph type="secondary">Use your {appConfig.name} account.</Typography.Paragraph>
          {failure && <ErrorAlert className="!mb-4" title={failure} />}
          <Form layout="vertical" onFinish={onFinish} requiredMark={false}>
            <Form.Item name="email" label="Email" rules={[{ required: true, type: 'email' }]}>
              <Input prefix={<EmailIcon />} size="large" autoFocus autoComplete="username" />
            </Form.Item>
            <Form.Item name="password" label="Password" rules={[{ required: true }]}>
              <Input.Password prefix={<PasswordIcon />} size="large" autoComplete="current-password" />
            </Form.Item>
            <Button type="primary" htmlType="submit" size="large" block loading={signingIn}>Sign in</Button>
          </Form>
        </div>
      </div>
    </div>
  )
}
