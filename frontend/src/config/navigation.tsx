/**
 * Main menu definition - add an entry here to add a screen to the menu; entries are filtered by permission.
 */
import type { ReactNode } from 'react'
import { CalculatorIcon, CatalogIcon, DashboardIcon, DesignerIcon, EstimatesIcon, HouseCostIcon, LabourIcon, ProjectsIcon, SettingsIcon } from '../components/ui/icons'
import type { Permission } from './app'

export interface NavItem { key: string; path: string; label: string; icon: ReactNode; permission: Permission }

export const navigation: NavItem[] = [
  { key: 'dashboard', path: '/', label: 'Dashboard', icon: <DashboardIcon />, permission: 'projects:read' },
  { key: 'projects', path: '/projects', label: 'Jobs', icon: <ProjectsIcon />, permission: 'projects:read' },
  { key: 'designs', path: '/designs', label: 'Home Designer', icon: <DesignerIcon />, permission: 'projects:read' },
  { key: 'cost', path: '/cost', label: 'House Cost', icon: <HouseCostIcon />, permission: 'projects:read' },
  { key: 'tools', path: '/tools', label: 'Calculators', icon: <CalculatorIcon />, permission: 'projects:read' },
  { key: 'labour', path: '/labour', label: 'Labour & Wages', icon: <LabourIcon />, permission: 'projects:read' },
  { key: 'estimates', path: '/estimates', label: 'Estimates', icon: <EstimatesIcon />, permission: 'projects:read' },
  { key: 'catalog', path: '/catalog', label: 'Bricks & Prices', icon: <CatalogIcon />, permission: 'projects:read' },
  { key: 'settings', path: '/settings', label: 'Settings', icon: <SettingsIcon />, permission: 'settings:write' },
]
