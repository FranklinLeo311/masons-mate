/**
 * Main application frame for signed-in users: collapsible side menu (a slide-in drawer on phones), top bar with the
 * imperial/metric switch, theme toggle and user menu, and the routed page content.
 */
import { Avatar, Drawer, Dropdown, Grid, Layout, Menu, Typography } from 'antd'
import type { MenuProps } from 'antd'
import { useMemo, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { DarkModeIcon, IconButton, LightModeIcon, LogoutIcon, MenuIcon, PageTransition, PanelToggle, Spacer, UnitSystemToggle, UserIcon } from '../components/ui'
import { useSetting } from '../api/hooks'
import { appConfig } from '../config/app'
import { navigation } from '../config/navigation'
import { palette } from '../utils/colors'
import { readStored, writeStored } from '../utils/storage'

const { Header, Sider, Content } = Layout

/** Three courses of running bond: the app mark. */
function BrickMark() {
  return (
    <svg viewBox="0 0 32 32" className="h-8 w-8 shrink-0 rounded-md" aria-hidden="true">
      <rect width="32" height="32" fill={palette.mortar} />
      <g fill={palette.primary}>
        <rect x="2" y="3" width="13" height="7" /><rect x="17" y="3" width="13" height="7" />
        <rect x="-5" y="12" width="13" height="7" /><rect x="10" y="12" width="13" height="7" /><rect x="25" y="12" width="13" height="7" />
        <rect x="2" y="21" width="13" height="7" /><rect x="17" y="21" width="13" height="7" />
      </g>
    </svg>
  )
}

/** Layout shell around every authenticated page. */
export default function AppLayout({ dark, onToggleTheme }: { dark: boolean; onToggleTheme: () => void }) {
  const { user, logout, can } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [collapsed, setCollapsed] = useState(() => readStored(appConfig.storage.nav) === 'collapsed')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const screens = Grid.useBreakpoint()
  const isCompact = !screens.lg
  const city = useSetting<string>('region.city', '')
  const state = useSetting<string>('region.state', '')
  const region = [city, state].filter(Boolean).join(', ')

  // Menu entries the user may see.
  const menuItems = useMemo<MenuProps['items']>(() => navigation.filter((entry) => can(entry.permission))
    .map((entry) => ({ key: entry.key, icon: entry.icon, label: entry.label })), [can])

  // Highlights the entry with the longest path matching the current URL.
  const selectedKeys = useMemo(() => {
    const match = [...navigation].sort((first, second) => second.path.length - first.path.length)
      .find((entry) => (entry.path === '/' ? location.pathname === '/' : location.pathname.startsWith(entry.path)))
    return match ? [match.key] : []
  }, [location.pathname])

  /** Navigates to the clicked menu entry (closing the phone drawer). */
  const onMenuClick: MenuProps['onClick'] = ({ key }) => {
    const target = navigation.find((entry) => entry.key === key)
    if (target) { navigate(target.path); setDrawerOpen(false) }
  }

  /** Logo and name; the name is hidden when the menu is collapsed. */
  const brand = (showName: boolean) => (
    <div className="flex h-14 items-center gap-2 px-4 text-white">
      <BrickMark />
      {showName && <div className="leading-tight"><div className="display-title text-xl">{appConfig.name}</div><div className="text-[11px] opacity-60">{appConfig.tagline}</div></div>}
    </div>
  )
  const menu = <Menu theme="dark" mode="inline" selectedKeys={selectedKeys} items={menuItems} onClick={onMenuClick} />

  return (
    <Layout className="h-full">
      {isCompact ? (
        <Drawer placement="left" open={drawerOpen} onClose={() => setDrawerOpen(false)} size={250} closable={false}
                styles={{ body: { padding: 0, background: dark ? '#141414' : palette.charcoal } }}>
          {brand(true)}{menu}
        </Drawer>
      ) : (
        <Sider collapsible trigger={null} collapsed={collapsed} width={220} collapsedWidth={64} className="!relative z-20">
          <PanelToggle className="absolute -right-3 top-[18px] z-30" pointsTo={collapsed ? 'right' : 'left'} label={collapsed ? 'Expand menu' : 'Collapse menu'}
                       onClick={() => { setCollapsed(!collapsed); writeStored(appConfig.storage.nav, collapsed ? 'open' : 'collapsed') }} />
          {brand(!collapsed)}
          <div className="h-[calc(100%-56px)] overflow-y-auto">{menu}</div>
        </Sider>
      )}
      <Layout>
        <Header className="flex items-center gap-2 border-b border-black/5 !px-3 md:gap-3 md:!px-4" style={{ height: 56, lineHeight: '56px' }}>
          {isCompact && <IconButton tooltip="Menu" size="middle" type="text" icon={<MenuIcon />} onClick={() => setDrawerOpen(true)} />}
          {region && <span className="hidden truncate text-xs opacity-60 sm:inline">{region}</span>}
          <Spacer />
          <UnitSystemToggle />
          {!isCompact && <IconButton tooltip={dark ? 'Light mode' : 'Dark mode'} size="middle" type="text" icon={dark ? <LightModeIcon /> : <DarkModeIcon />} onClick={onToggleTheme} />}
          <Dropdown menu={{ items: [
            { key: 'who', label: <div><div className="font-medium">{user?.full_name}</div><Typography.Text type="secondary" className="text-xs">{user?.email} · {user?.role}</Typography.Text></div>, disabled: true },
            { type: 'divider' },
            ...(isCompact ? [{ key: 'theme', icon: dark ? <LightModeIcon /> : <DarkModeIcon />, label: dark ? 'Light mode' : 'Dark mode', onClick: onToggleTheme }] : []),
            { key: 'logout', icon: <LogoutIcon />, label: 'Sign out', onClick: () => { logout(); navigate('/login') } },
          ] }}>
            <Avatar className="cursor-pointer" style={{ background: palette.primary }} icon={!user?.full_name ? <UserIcon /> : undefined}>{user?.full_name?.[0]}</Avatar>
          </Dropdown>
        </Header>
        <Content className="overflow-auto">
          <PageTransition routeKey={location.pathname.split('/').slice(0, 2).join('/')}><Outlet /></PageTransition>
        </Content>
      </Layout>
    </Layout>
  )
}
