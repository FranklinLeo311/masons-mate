/**
 * Sign-in screen: email + password form; after login returns to the page the user originally asked for.
 */
import { Button, Form, Input, Typography } from 'antd'
import { motion } from 'motion/react'
import { useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { errorMessage } from '../../api/client'
import { useAuth } from '../../auth/AuthContext'
import { EmailIcon, ErrorAlert, PasswordIcon } from '../../components/ui'
import { appConfig } from '../../config/app'
import { palette } from '../../utils/colors'

/** Year shown in the footer. */
const currentYear = new Date().getFullYear()

/** Decorative running-bond wall for the login side panel: the bricks are laid course by course from the bottom. */
function BrickBand() {
  const courses = Array.from({ length: 14 }, (_, course) => course)
  return (
    <svg viewBox="0 0 400 210" className="w-full max-w-md opacity-90" aria-hidden="true">
      <rect width="400" height="210" fill={palette.mortar} opacity="0.25" />
      {courses.map((course) => Array.from({ length: 9 }, (_, column) => (
        <motion.rect key={`${course}-${column}`} x={column * 50 - (course % 2 ? 25 : 0) + 2} y={course * 15 + 2} width="46" height="12" rx="1"
                     fill={palette.primary} initial={{ opacity: 0, y: course * 15 - 18 }}
                     animate={{ opacity: 0.75 + ((course * 7 + column * 13) % 10) / 40, y: course * 15 + 2 }}
                     transition={{ duration: 0.35, delay: (13 - course) * 0.09 + column * 0.025, ease: 'easeOut' }} />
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
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.2, duration: 0.5 }} className="display-title text-5xl leading-none">
            Measure it. Design it.<br />Price it. Build it.</motion.div>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 0.75 }} transition={{ delay: 1.5, duration: 0.5 }} className="max-w-md">
            Bricks, cement, sand and steel for every wall and slab, house cost by the sq ft, labour attendance and wages, a home
            designer with a 3D brick-by-brick view, and quotes in rupees with GST.</motion.div>
        </div>
        <div className="text-xs opacity-50">© {currentYear} {appConfig.name}</div>
      </div>
      <div className="flex flex-1 items-center justify-center p-6">
        <motion.div className="w-full max-w-sm" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.4 }}>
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
        </motion.div>
      </div>
    </div>
  )
}
