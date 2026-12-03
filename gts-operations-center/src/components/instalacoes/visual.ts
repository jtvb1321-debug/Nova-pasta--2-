// Central de Instalacoes: identidade visual compartilhada (icones por etapa, estilo por estado, formatadores).
// O estado NUNCA depende so da cor: cada um tem icone e texto proprios.

import {
  Activity, AlertTriangle, Ban, BellRing, CalendarClock, Check, CircleDashed, Gauge, HelpCircle, MapPin, PackageCheck, Pause, Power,
  ShoppingCart, Truck, Unlock, UserCheck, Users, Wrench, XCircle, type LucideIcon,
} from 'lucide-react'
import type { ChaveEtapa, StatusEtapa } from '@/lib/instalacoes/tipos'

export const ICONE_ETAPA: Record<ChaveEtapa, LucideIcon> = {
  VENDA: ShoppingCart, CADASTRO: UserCheck, LIBERADO: Unlock, AGENDADO: CalendarClock, EQUIPE: Users, NOTIFICADA: BellRing,
  A_CAMINHO: Truck, NO_LOCAL: MapPin, INICIADA: Wrench, TESTES: Gauge, CONCLUIDA: PackageCheck, ATIVACAO: Power,
}

export interface VisualStatus { icone: LucideIcon; borda: string; fundo: string; texto: string; chip: string; nome: string }

export const VISUAL_STATUS: Record<StatusEtapa, VisualStatus> = {
  CONCLUIDO: { icone: Check, nome: 'Concluído', borda: 'border-emerald-500', fundo: 'bg-emerald-500/[0.07]', texto: 'text-emerald-700', chip: 'bg-emerald-500/15 text-emerald-800' },
  ATUAL: { icone: Activity, nome: 'Etapa atual', borda: 'border-sky-500 border-2', fundo: 'bg-sky-500/[0.09]', texto: 'text-sky-700', chip: 'bg-sky-500/15 text-sky-800' },
  PENDENTE: { icone: CircleDashed, nome: 'Etapa futura', borda: 'border-slate-300 border-dashed', fundo: 'bg-tema-superficie', texto: 'text-slate-500', chip: 'bg-slate-500/10 text-slate-600' },
  ATRASADO: { icone: AlertTriangle, nome: 'Atrasado', borda: 'border-orange-500 border-2', fundo: 'bg-orange-500/[0.09]', texto: 'text-orange-700', chip: 'bg-orange-500/15 text-orange-800' },
  BLOQUEADO: { icone: Ban, nome: 'Bloqueado', borda: 'border-red-500 border-2', fundo: 'bg-red-500/[0.08]', texto: 'text-red-700', chip: 'bg-red-500/15 text-red-800' },
  PAUSADO: { icone: Pause, nome: 'Pausado', borda: 'border-amber-400 border-2', fundo: 'bg-amber-400/[0.12]', texto: 'text-amber-700', chip: 'bg-amber-400/20 text-amber-800' },
  CANCELADO: { icone: XCircle, nome: 'Cancelado', borda: 'border-zinc-400 border-dashed', fundo: 'bg-zinc-500/[0.08]', texto: 'text-zinc-600', chip: 'bg-zinc-500/15 text-zinc-700' },
  NAO_REGISTRADO: { icone: HelpCircle, nome: 'Não registrado', borda: 'border-slate-400 border-dotted', fundo: 'bg-slate-500/[0.04]', texto: 'text-slate-600', chip: 'bg-slate-500/10 text-slate-600' },
}

export const COR_ARESTA = { CONCLUIDA: '#10b981', ATUAL: '#0ea5e9', FUTURA: '#94a3b8', BLOQUEIO: '#f97316' } as const

const FUSO = 'America/Fortaleza'
export function formatarDuracao(min: number | null | undefined): string {
  if (min === null || min === undefined) return '—'
  if (min < 1) return 'menos de 1 min'
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60), m = min % 60
  if (h < 24) return m ? `${h} h ${String(m).padStart(2, '0')} min` : `${h} h`
  const d = Math.floor(h / 24)
  return `${d} d ${h % 24} h`
}
export const formatarDataHora = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : null)
export const formatarDataHoraCompleta = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—')
export const formatarHora = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' }) : null)
