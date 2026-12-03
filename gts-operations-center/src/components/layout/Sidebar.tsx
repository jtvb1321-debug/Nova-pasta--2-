'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { signOut, useSession } from 'next-auth/react'
import { cn, getInitials } from '@/lib/utils'
import { getPermissions } from '@/lib/permissions'
import {
  LayoutDashboard, Users, ClipboardList,
  Package, BarChart3, ShoppingCart, Settings,
  LogOut, ChevronLeft, ChevronRight, Bell,
  Monitor, TrendingUp, BrainCircuit, Map, ChevronDown, Shield,
  UserCog, DollarSign, Wallet, ClipboardCheck, Clock, Network, Wifi, Radio, Search, Activity, FileText, Truck, Gauge, PackageCheck,
} from 'lucide-react'
import { useState, useMemo, useEffect } from 'react'
import { SearchModal } from './SearchModal'

interface MenuItem {
  href:      string
  label:     string
  icon:      React.ElementType
  permissao: string
}

interface MenuGroup {
  label:     string
  permissao: string
  items:     MenuItem[]
}

const TODOS_GRUPOS: MenuGroup[] = [
  {
    label:     'Geral',
    permissao: 'verDashboard',
    items: [
      { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, permissao: 'verDashboard' },
    ],
  },
  {
    label:     'Operacional',
    permissao: 'verChamados',
    items: [
      { href: '/agenda',       label: 'Chamados',      icon: ClipboardList, permissao: 'verChamados' },
      { href: '/instalacoes',  label: 'Central de Instalações', icon: PackageCheck, permissao: 'verChamados' },
      { href: '/teams',        label: 'Equipes',       icon: Users,         permissao: 'verEquipes' },
      { href: '/frota',        label: 'Frota',         icon: Truck,         permissao: 'verFrota' },
      { href: '/desempenho',   label: 'Desempenho das Equipes', icon: TrendingUp, permissao: 'verDesempenho' },
      { href: '/gestao-desempenho', label: 'Gestão de Desempenho', icon: Gauge, permissao: 'gdVerIndicadores' },
      { href: '/diagnostico-conexao', label: 'Diagnóstico de Conexão', icon: Activity, permissao: 'verDiagnosticoConexao' },
      { href: '/inteligencia-operacional', label: 'Inteligência Operacional', icon: BrainCircuit, permissao: 'usarAssistenteIA' },
      { href: '/solicitacoes', label: 'Solicitacoes de Equipe', icon: ClipboardCheck, permissao: 'verSolicitacoes' },
      { href: '/horas-extras', label: 'Horas Extras', icon: Clock, permissao: 'verHorasExtras' },
    ],
  },
  {
    label:     'Monitoramento',
    permissao: 'verMapa',
    items: [
      { href: '/map', label: 'Mapa & Veiculos', icon: Map, permissao: 'verMapa' },
      { href: '/mapa-inmap', label: 'Mapa Inmap / Rede', icon: Network, permissao: 'verMapaInmap' },
      { href: '/smartolt', label: 'SmartOLT', icon: Wifi, permissao: 'verSmartOLT' },
      { href: '/link-dedicado', label: 'Clientes Dedicados', icon: Radio, permissao: 'verLinkDedicado' },
      { href: '/combustivel', label: 'Combustivel', icon: DollarSign, permissao: 'verCombustivel' },
    ],
  },
  {
    label:     'Estoque',
    permissao: 'verEstoque',
    items: [
      { href: '/inventory', label: 'Estoque & Movimentacoes', icon: Package, permissao: 'verEstoque' },
    ],
  },
  {
    label:     'Comercial',
    permissao: 'verVendas',
    items: [
      { href: '/sales',           label: 'Vendas',         icon: ShoppingCart, permissao: 'verVendas' },
      { href: '/clientes', label: 'Clientes', icon: Users, permissao: 'verClientes' },
      { href: '/orcamentos', label: 'Orçamentos', icon: FileText, permissao: 'verOrcamentos' },
      { href: '/minha-comissao',  label: 'Minha Comissao', icon: Wallet,       permissao: 'verMinhaComissao' },
      { href: '/financeiro', label: 'Financeiro',  icon: DollarSign,   permissao: 'verFinanceiro' },
      { href: '/reports',    label: 'Relatorios',  icon: BarChart3,    permissao: 'verRelatorios' },
    ],
  },
  {
    label:     'Sistema',
    permissao: 'verAuditoria',
    items: [
      { href: '/users',    label: 'Usuarios',      icon: UserCog, permissao: 'editarUsuarios' },
      { href: '/audit',    label: 'Auditoria',     icon: Shield,  permissao: 'verAuditoria' },
      { href: '/tv',       label: 'Modo TV',       icon: Monitor, permissao: 'verTV' },
      { href: '/settings', label: 'Configuracoes', icon: Settings,permissao: 'verConfiguracoes' },
    ],
  },
]

export function Sidebar({ variante }: { variante?: 'orbia' } = {}) {
  const dashboard = variante === 'orbia'
  const pathname = usePathname()
  const { data: session } = useSession()
  const [collapsed, setCollapsed] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [gruposAbertos, setGruposAbertos] = useState<Record<string, boolean>>({
    Geral:          true,
    Operacional:    true,
    Monitoramento:  true,
    Estoque:        true,
    Comercial:      true,
    Sistema:        false,
  })

  // Celular: o menu comeca recolhido (so icones) para sobrar espaco ao conteudo; o botao continua expandindo.
  useEffect(() => {
    try { if (window.matchMedia('(max-width: 767px)').matches) setCollapsed(true) } catch {}
  }, [])

  const role        = (session?.user as any)?.role || 'OPERADOR'
  const permissions = useMemo(() => getPermissions(role), [role])

  const menuGroups = useMemo(() => {
    return TODOS_GRUPOS
      .map(group => ({
        ...group,
        items: group.items.filter(item =>
          (permissions as any)[item.permissao] === true
        ),
      }))
      .filter(group => group.items.length > 0)
  }, [permissions])

  function toggleGrupo(label: string) {
    setGruposAbertos(prev => ({ ...prev, [label]: !prev[label] }))
  }

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault()
        setSearchOpen(true)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [])

  return (
    <aside className={cn(
      'relative flex flex-col h-screen bg-tema-superficie border-r border-tema-linha transition-all duration-300 z-50',
      collapsed ? 'w-16' : dashboard ? 'w-[250px]' : 'w-60'
    )}>
      {/* Logo */}
      <div className="flex items-center gap-3 px-3 py-3 border-b border-tema-linha flex-shrink-0">
        <div className="flex-shrink-0 w-10 h-10 rounded-xl overflow-hidden flex items-center justify-center bg-gradient-to-br from-orange-500/15 to-transparent p-1 ring-1 ring-orange-500/25">
          <img src="/images/orbia-simbolo.svg" alt="Orbia" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
        </div>
        {!collapsed && (
          <div className="overflow-hidden">
            <p className="font-bold text-sm leading-tight">
              <span className="text-tema-tinta">Orbi</span>
              <span className="text-orange-600">a</span>
            </p>
            {!dashboard && <p className="text-tema-apagado text-xs">Operations Center</p>}
          </div>
        )}
      </div>

      {/* Botao colapsar */}
      <button
        onClick={() => setCollapsed(!collapsed)}
        className="absolute -right-3 top-6 w-6 h-6 bg-tema-superficie border border-tema-linha-forte rounded-full flex items-center justify-center text-tema-suave hover:text-tema-tinta transition-colors z-10"
      >
        {collapsed ? <ChevronRight className="w-3 h-3" /> : <ChevronLeft className="w-3 h-3" />}
      </button>

      {/* Pesquisar */}
      <div className="px-2 pt-3 flex-shrink-0">
        <button
          onClick={() => setSearchOpen(true)}
          title={collapsed ? 'Pesquisar (Ctrl+K)' : undefined}
          className={cn(
            'flex items-center gap-2 w-full bg-tema-contraste/[0.03] hover:bg-tema-contraste/[0.06] border border-tema-linha rounded-lg text-sm text-tema-suave hover:text-tema-tinta transition-all',
            collapsed ? 'justify-center py-2' : 'px-3 py-2'
          )}
        >
          <Search className="w-3.5 h-3.5 flex-shrink-0" />
          {!collapsed && (
            <>
              <span className="flex-1 text-left truncate">Pesquisar...</span>
              <div className="flex items-center gap-0.5 flex-shrink-0">
                <kbd className="text-xs bg-tema-contraste/[0.06] px-1.5 py-0.5 rounded font-mono">Ctrl</kbd>
                <kbd className="text-xs bg-tema-contraste/[0.06] px-1.5 py-0.5 rounded font-mono">K</kbd>
              </div>
            </>
          )}
        </button>
      </div>

      {/* Menu */}
      <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-1">
        {menuGroups.map((group) => {
          const grupoAberto = gruposAbertos[group.label] ?? true
          const temAtivo = group.items.some(i =>
            pathname === i.href || pathname.startsWith(i.href + '/')
          )
          return (
            <div key={group.label}>
              {!collapsed && (
                <button
                  onClick={() => toggleGrupo(group.label)}
                  className={cn(
                    'w-full flex items-center justify-between px-3 py-1.5 mb-0.5 rounded-lg transition-colors',
                    temAtivo ? 'text-orange-600' : 'text-tema-apagado hover:text-tema-suave'
                  )}
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider">{group.label}</span>
                  <ChevronDown className={cn('w-3 h-3 transition-transform duration-200', grupoAberto ? 'rotate-0' : '-rotate-90')} />
                </button>
              )}
              {collapsed && <div className="w-6 h-px bg-tema-linha mx-auto my-2" />}
              {(grupoAberto || collapsed) && (
                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const isActive = pathname === item.href || pathname.startsWith(item.href + '/')
                    const Icon = item.icon
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        title={collapsed ? item.label : undefined}
                        className={cn(
                          'flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-all duration-150 group relative',
                          isActive
                            ? dashboard
                              ? 'bg-orange-500/10 text-orange-700 font-semibold border border-transparent'
                              : 'bg-gradient-to-r from-orange-500/15 to-orange-500/[0.02] text-orange-700 font-semibold border border-orange-500/25'
                            : 'text-tema-suave font-medium hover:text-tema-tinta hover:bg-tema-contraste/[0.03] border border-transparent'
                        )}
                      >
                        {isActive && (
                          <span className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-6 bg-orange-500 rounded-r-full" />
                        )}
                        <Icon className={cn('flex-shrink-0 w-4 h-4', isActive ? 'text-orange-600' : '')} />
                        {!collapsed && <span className={dashboard ? 'leading-tight' : 'truncate'}>{item.label}</span>}
                        {collapsed && (
                          <div className="absolute left-full ml-3 px-2 py-1 bg-tema-tinta text-white text-xs rounded-md opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50">
                            {item.label}
                          </div>
                        )}
                      </Link>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </nav>

      {/* Alerta estoque */}
      {!collapsed && !dashboard && permissions.verEstoque && (
        <div className="mx-2 mb-2 p-3 bg-red-500/10 border border-red-500/25 rounded-lg flex-shrink-0">
          <div className="flex items-center gap-2">
            <Bell className="w-3.5 h-3.5 text-red-600 flex-shrink-0" />
            <span className="text-xs text-red-700 font-medium">Estoque critico</span>
          </div>
          <p className="text-xs text-tema-apagado mt-1">Verifique os itens abaixo do minimo</p>
        </div>
      )}

      {/* Usuario */}
      <div className="border-t border-tema-linha p-3 flex-shrink-0">
        {!collapsed ? (
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-orange-500/15 ring-2 ring-orange-500/25 rounded-full flex items-center justify-center text-orange-700 text-xs font-bold flex-shrink-0">
              {session?.user?.name ? getInitials(session.user.name) : 'U'}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-tema-tinta truncate">{session?.user?.name || 'Usuario'}</p>
              <p className="text-xs text-orange-700/70 truncate font-medium">{role}</p>
            </div>
            <button
              onClick={() => signOut({ callbackUrl: '/login' })}
              className="text-tema-apagado hover:text-red-600 transition-colors"
              title="Sair"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <button
            onClick={() => signOut({ callbackUrl: '/login' })}
            className="w-full flex justify-center text-tema-apagado hover:text-red-600 transition-colors py-1"
            title="Sair"
          >
            <LogOut className="w-4 h-4" />
          </button>
        )}
      </div>

      {searchOpen && (
        <SearchModal onClose={() => setSearchOpen(false)} />
      )}
    </aside>
  )
}