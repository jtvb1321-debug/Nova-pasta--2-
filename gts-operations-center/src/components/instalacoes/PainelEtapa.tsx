'use client'

// Painel lateral "Detalhes da etapa": dados da etapa/pendencia selecionada, historico, evidencias e as ACOES permitidas.
// As acoes novas (chegada, testes, ativacao, pendencias) vao para /api/instalacoes/.../acoes (validadas no servidor).
// Agendar e trocar equipe usam os endpoints JA existentes do chamado: as mesmas regras do Kanban, sem duplicar.

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ROTULO_PENDENCIA, type AcaoInstalacao, type GrafoInstalacao, type NoEtapa, type NoPendencia, type TipoPendencia } from '@/lib/instalacoes/tipos'
import { formatarDataHoraCompleta, formatarDuracao, ICONE_ETAPA, VISUAL_STATUS } from './visual'

export type Selecao = { tipo: 'etapa'; no: NoEtapa } | { tipo: 'pendencia'; p: NoPendencia }

interface Props {
  grafo: GrafoInstalacao
  selecao: Selecao | null
  onFechar: () => void
  /** Novo grafo devolvido pelo servidor depois de uma acao confirmada. */
  onGrafo: (g: GrafoInstalacao) => void
  /** Pede ao servidor o grafo de novo (apos agendar/trocar equipe pelos endpoints existentes). */
  onAtualizar: () => void
}

async function chamar<T = any>(url: string, metodo: 'POST' | 'PATCH', corpo: unknown): Promise<T> {
  const r = await fetch(url, { method: metodo, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) })
  const dados = await r.json().catch(() => null)
  if (!r.ok) { const e = new Error(dados?.error || 'Não foi possível concluir a ação.') as Error & { grafo?: GrafoInstalacao }; e.grafo = dados?.grafo ?? undefined; throw e }
  return dados as T
}

const campo = 'gts-input mt-0.5 block w-full py-1.5 text-xs'
const rotulo = 'block text-[11px] font-medium text-tema-suave'
const botao = 'gts-btn-primary min-h-10 w-full justify-center text-xs disabled:opacity-50'

export function PainelEtapa({ grafo, selecao, onFechar, onGrafo, onAtualizar }: Props) {
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [okMsg, setOkMsg] = useState<string | null>(null)

  const executar = async (acao: AcaoInstalacao, dados: Record<string, unknown>) => {
    setOcupado(true); setErro(null); setOkMsg(null)
    try {
      const novo = await chamar<GrafoInstalacao>(`/api/instalacoes/${grafo.chamadoId}/acoes`, 'POST', { acao, versao: grafo.versao, dados })
      onGrafo(novo); setOkMsg('Registrado.')
    } catch (e: any) {
      setErro(e.message)
      if (e.grafo) onGrafo(e.grafo) // alguem mudou antes: a tela se atualiza com a versao oficial
    } finally { setOcupado(false) }
  }
  const viaChamado = async (corpo: Record<string, unknown>) => {
    setOcupado(true); setErro(null); setOkMsg(null)
    try { await chamar(`/api/tickets/${grafo.chamadoId}`, 'PATCH', corpo); onAtualizar(); setOkMsg('Atualizado.') }
    catch (e: any) { setErro(e.message) } finally { setOcupado(false) }
  }

  if (!selecao) {
    return (
      <aside aria-label="Detalhes da etapa" className="flex h-full flex-col rounded-2xl border border-tema-linha bg-tema-superficie p-4">
        <h2 className="text-sm font-semibold text-tema-tinta">Detalhes da etapa</h2>
        <p className="mt-2 text-xs text-tema-suave">Clique em uma etapa do mapa para ver responsável, datas, evidências, histórico e as ações permitidas para você.</p>
        <ul className="mt-3 space-y-1 text-[11px] text-tema-suave" aria-label="Legenda dos estados">
          {(['CONCLUIDO', 'ATUAL', 'PENDENTE', 'ATRASADO', 'BLOQUEADO', 'PAUSADO', 'CANCELADO', 'NAO_REGISTRADO'] as const).map(s => {
            const v = VISUAL_STATUS[s]; const I = v.icone
            return <li key={s} className="flex items-center gap-2"><span className={cn('flex h-5 w-5 items-center justify-center rounded-md', v.chip)}><I className="h-3 w-3" aria-hidden /></span>{v.nome}</li>
          })}
        </ul>
      </aside>
    )
  }

  const isEtapa = selecao.tipo === 'etapa'
  const no = isEtapa ? selecao.no : null
  const p = isEtapa ? null : selecao.p
  const v = no ? VISUAL_STATUS[no.status] : null
  const Icone = no ? ICONE_ETAPA[no.chave] : null

  return (
    <aside aria-label="Detalhes da etapa" className="flex h-full flex-col overflow-hidden rounded-2xl border border-tema-linha bg-tema-superficie">
      <header className="flex items-start gap-2 border-b border-tema-linha p-3">
        {no && v && Icone && <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', v.chip)}><Icone className="h-5 w-5" aria-hidden /></span>}
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-tema-apagado">Detalhes da etapa</p>
          <h2 className="truncate text-sm font-semibold text-tema-tinta">{no ? `${String(no.numero).padStart(2, '0')} — ${no.nome}` : p!.rotulo}</h2>
          {no && v && <span className={cn('mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold', v.chip)}>{(() => { const I = v.icone; return <I className="h-3 w-3" aria-hidden /> })()}{no.statusRotulo}</span>}
          {p && <span className="mt-1 inline-block rounded-full bg-red-500/10 px-2 py-0.5 text-[11px] font-semibold text-red-800">{p.resolvida ? 'Resolvida' : 'Em aberto'}</span>}
        </div>
        <button type="button" onClick={onFechar} aria-label="Fechar detalhes" className="flex h-9 w-9 items-center justify-center rounded-lg text-tema-suave hover:bg-tema-contraste/[0.06]"><X className="h-4 w-4" aria-hidden /></button>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto p-3 text-xs">
        {erro && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-2 text-red-800">{erro}</p>}
        {okMsg && <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2 text-emerald-800">{okMsg}</p>}

        {no && (
          <>
            <Dados linhas={[
              ['Responsável', no.responsavel], ['Equipe', no.equipe], ['Técnicos', no.tecnicos.join(', ') || null],
              ['Início', no.inicioEm ? formatarDataHoraCompleta(no.inicioEm) : null], ['Conclusão', no.concluidoEm ? formatarDataHoraCompleta(no.concluidoEm) : null],
              ['Tempo decorrido', no.minutosNaEtapa !== null ? formatarDuracao(no.minutosNaEtapa) : null], ['Atraso', no.atrasoMin ? formatarDuracao(no.atrasoMin) : null],
              ...no.detalhes.map(d => [d.rotulo, d.valor] as [string, string]),
            ]} />
            {no.status === 'NAO_REGISTRADO' && <p className="rounded-lg bg-slate-500/10 p-2 text-tema-suave">Não há registro suficiente para comprovar esta etapa. Ela não conta no progresso.</p>}
            {no.status === 'CONCLUIDO' && <p className="text-[11px] text-tema-apagado">Etapa concluída: os dados históricos são somente leitura.</p>}
            {no.proximaAcao && <Bloco titulo="Próxima ação"><p className="text-tema-texto">{no.proximaAcao}</p></Bloco>}
            {no.observacoes && <Bloco titulo="Observações"><p className="whitespace-pre-line text-tema-texto">{no.observacoes}</p></Bloco>}
            {no.evidencias.length > 0 && (
              <Bloco titulo="Evidências">
                <ul className="space-y-1">
                  {no.evidencias.filter(e => e.tipo !== 'FOTO').map((e, i) => <li key={i} className="text-tema-texto"><span className="text-tema-suave">{e.rotulo}:</span> {e.valor}</li>)}
                </ul>
                {no.evidencias.some(e => e.tipo === 'FOTO') && (
                  <div className="mt-1 grid grid-cols-4 gap-1.5">
                    {no.evidencias.filter(e => e.tipo === 'FOTO').map((e, i) => (
                      <a key={i} href={e.url} target="_blank" rel="noreferrer" aria-label={e.rotulo} className="block overflow-hidden rounded-md border border-tema-linha">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={e.url} alt={e.rotulo} loading="lazy" className="aspect-square w-full object-cover" />
                      </a>
                    ))}
                  </div>
                )}
              </Bloco>
            )}
            <Historico itens={no.historico} />
            <Acoes grafo={grafo} no={no} ocupado={ocupado} executar={executar} viaChamado={viaChamado} />
          </>
        )}

        {p && (
          <>
            <Dados linhas={[['Tipo', p.rotulo], ['Etapa', grafo.etapas.find(e => e.chave === p.etapa)?.nome ?? null], ['Responsável', p.responsavel], ['Aberta em', formatarDataHoraCompleta(p.abertaEm)],
              [p.resolvida ? 'Tempo bloqueado' : 'Bloqueado há', formatarDuracao(p.minutosBloqueado)], ['Resolvida em', p.resolvidaEm ? formatarDataHoraCompleta(p.resolvidaEm) : null]]} />
            <Bloco titulo="Motivo"><p className="whitespace-pre-line text-tema-texto">{p.motivo}</p></Bloco>
            {p.resolucao && <Bloco titulo="Resolução"><p className="whitespace-pre-line text-tema-texto">{p.resolucao}</p></Bloco>}
            {!p.resolvida && <Bloco titulo="Ação necessária"><p className="text-tema-texto">{p.origem === 'CHAMADO' ? 'Reagendar o atendimento pelo chamado; a pendência sai sozinha quando o chamado seguir.' : 'Resolver a pendência e descrever o que foi feito.'}</p></Bloco>}
            {p.acoes.includes('RESOLVER_PENDENCIA') && <FormResolver ocupado={ocupado} onEnviar={resolucao => executar('RESOLVER_PENDENCIA', { pendenciaId: p.pendenciaId, resolucao })} />}
          </>
        )}
      </div>
    </aside>
  )
}

function Dados({ linhas }: { linhas: [string, string | null | undefined][] }) {
  const visiveis = linhas.filter(([, v]) => v)
  return (
    <dl className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-2 gap-y-1">
      {visiveis.map(([k, v]) => <div key={k} className="contents"><dt className="text-tema-suave">{k}</dt><dd className="break-words font-medium text-tema-tinta tabular-nums">{v}</dd></div>)}
    </dl>
  )
}
function Bloco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return <section><h3 className="mb-0.5 text-[11px] font-semibold uppercase tracking-wide text-tema-apagado">{titulo}</h3>{children}</section>
}
function Historico({ itens }: { itens: NoEtapa['historico'] }) {
  if (!itens.length) return <Bloco titulo="Histórico"><p className="text-tema-apagado">Sem registros para esta etapa.</p></Bloco>
  return (
    <Bloco titulo="Histórico">
      <ol className="space-y-1.5 border-l border-tema-linha pl-3">
        {[...itens].reverse().map((h, i) => (
          <li key={i} className="relative"><span className="absolute -left-[17px] top-1.5 h-2 w-2 rounded-full bg-orange-500" aria-hidden />
            <p className="text-tema-texto">{h.resumo}</p><p className="text-[11px] tabular-nums text-tema-apagado">{formatarDataHoraCompleta(h.em)}{h.ator ? ` · ${h.ator}` : ''}</p></li>
        ))}
      </ol>
    </Bloco>
  )
}

// ------------------------------------------------------------------------------------------ formularios das acoes
function Acoes({ grafo, no, ocupado, executar, viaChamado }: { grafo: GrafoInstalacao; no: NoEtapa; ocupado: boolean; executar: (a: AcaoInstalacao, d: Record<string, unknown>) => void; viaChamado: (c: Record<string, unknown>) => void }) {
  if (!no.acoes.length) return null
  return (
    <section aria-label="Ações permitidas" className="space-y-3 border-t border-tema-linha pt-3">
      <h3 className="text-[11px] font-semibold uppercase tracking-wide text-tema-apagado">Ações permitidas</h3>
      {no.acoes.includes('AGENDAR') && <FormAgendar ocupado={ocupado} reagendar={!!grafo.cabecalho.agendadoPara} onEnviar={iso => viaChamado({ dataAgendada: iso })} />}
      {no.acoes.includes('ALTERAR_EQUIPE') && <FormEquipe ocupado={ocupado} atual={grafo.cabecalho.equipe} onEnviar={equipeId => viaChamado({ equipeId })} />}
      {no.acoes.includes('REGISTRAR_CHEGADA') && <FormSimples rotulo="Observação (opcional)" botaoTexto="Registrar chegada ao local" ocupado={ocupado} obrigatorio={false} onEnviar={observacao => executar('REGISTRAR_CHEGADA', { observacao })} />}
      {no.acoes.includes('REGISTRAR_TESTES') && <FormTestes ocupado={ocupado} onEnviar={d => executar('REGISTRAR_TESTES', d)} />}
      {no.acoes.includes('ATIVAR_ENCERRAR') && <FormSimples rotulo="Observação da ativação (opcional)" botaoTexto="Ativar e encerrar" confirmar="Confirmar a ativação do serviço e o encerramento desta instalação?" ocupado={ocupado} obrigatorio={false} onEnviar={observacao => executar('ATIVAR_ENCERRAR', { observacao })} />}
      {no.acoes.includes('ABRIR_PENDENCIA') && <FormPendencia ocupado={ocupado} onEnviar={d => executar('ABRIR_PENDENCIA', d)} />}
    </section>
  )
}

function FormSimples({ rotulo: r, botaoTexto, onEnviar, ocupado, obrigatorio, confirmar }: { rotulo: string; botaoTexto: string; onEnviar: (t: string) => void; ocupado: boolean; obrigatorio: boolean; confirmar?: string }) {
  const [t, setT] = useState('')
  return (
    <form onSubmit={e => { e.preventDefault(); if (confirmar && !window.confirm(confirmar)) return; onEnviar(t) }} className="space-y-1.5">
      <label className={rotulo}>{r}<textarea value={t} onChange={e => setT(e.target.value)} rows={2} maxLength={300} required={obrigatorio} className={campo} /></label>
      <button type="submit" disabled={ocupado} className={botao}>{botaoTexto}</button>
    </form>
  )
}

function FormResolver({ ocupado, onEnviar }: { ocupado: boolean; onEnviar: (t: string) => void }) {
  return <FormSimples rotulo="Como foi resolvida?" botaoTexto="Registrar resolução" ocupado={ocupado} obrigatorio onEnviar={onEnviar} />
}

function FormAgendar({ ocupado, reagendar, onEnviar }: { ocupado: boolean; reagendar: boolean; onEnviar: (iso: string) => void }) {
  const [v, setV] = useState('')
  return (
    <form onSubmit={e => { e.preventDefault(); if (!v) return; const d = new Date(v); if (d.getTime() < Date.now() - 60_000) { window.alert('Escolha uma data e horário futuros.'); return } onEnviar(d.toISOString()) }} className="space-y-1.5">
      <label className={rotulo}>{reagendar ? 'Novo dia e horário' : 'Dia e horário'}<input type="datetime-local" value={v} onChange={e => setV(e.target.value)} required className={campo} /></label>
      <button type="submit" disabled={ocupado || !v} className={botao}>{reagendar ? 'Reagendar' : 'Agendar'}</button>
    </form>
  )
}

function FormEquipe({ ocupado, atual, onEnviar }: { ocupado: boolean; atual: string | null; onEnviar: (id: string) => void }) {
  const equipes = useQuery<{ id: string; nome: string }[]>({ queryKey: ['inst-equipes'], queryFn: async () => (await fetch('/api/teams')).json(), staleTime: 60_000 })
  const [id, setId] = useState('')
  return (
    <form onSubmit={e => { e.preventDefault(); if (id) onEnviar(id) }} className="space-y-1.5">
      <label className={rotulo}>{atual ? `Alterar equipe (atual: ${atual})` : 'Selecionar equipe'}
        <select value={id} onChange={e => setId(e.target.value)} required className={campo}><option value="">Escolha…</option>{(equipes.data ?? []).map(q => <option key={q.id} value={q.id}>{q.nome}</option>)}</select>
      </label>
      <button type="submit" disabled={ocupado || !id} className={botao}>{atual ? 'Alterar equipe' : 'Selecionar equipe'}</button>
    </form>
  )
}

const ITENS_TESTE = ['ONU sincronizada', 'Wi-Fi testado', 'Navegação testada', 'Cliente orientado']
function FormTestes({ ocupado, onEnviar }: { ocupado: boolean; onEnviar: (d: Record<string, unknown>) => void }) {
  const [pot, setPot] = useState(''), [down, setDown] = useState(''), [up, setUp] = useState(''), [obs, setObs] = useState('')
  const [lista, setLista] = useState<Record<string, boolean>>({})
  const [resultado, setResultado] = useState<'APROVADO' | 'REPROVADO'>('APROVADO')
  return (
    <form onSubmit={e => { e.preventDefault(); onEnviar({ resultado, potenciaDbm: pot, downMbps: down, upMbps: up, observacao: obs, checklist: ITENS_TESTE.map(item => ({ item, ok: !!lista[item] })) }) }} className="space-y-2">
      <div className="grid grid-cols-3 gap-1.5">
        <label className={rotulo}>Potência (dBm)<input inputMode="decimal" value={pot} onChange={e => setPot(e.target.value)} placeholder="-21,5" className={campo} /></label>
        <label className={rotulo}>Down (Mbps)<input inputMode="decimal" value={down} onChange={e => setDown(e.target.value)} className={campo} /></label>
        <label className={rotulo}>Up (Mbps)<input inputMode="decimal" value={up} onChange={e => setUp(e.target.value)} className={campo} /></label>
      </div>
      <fieldset className="space-y-1"><legend className={rotulo}>Checklist</legend>
        {ITENS_TESTE.map(item => <label key={item} className="flex min-h-8 items-center gap-2 text-tema-texto"><input type="checkbox" checked={!!lista[item]} onChange={e => setLista(l => ({ ...l, [item]: e.target.checked }))} className="h-4 w-4" />{item}</label>)}
      </fieldset>
      <fieldset className="flex gap-3"><legend className={rotulo}>Resultado</legend>
        {(['APROVADO', 'REPROVADO'] as const).map(r => <label key={r} className="flex min-h-8 items-center gap-1.5 text-tema-texto"><input type="radio" name="resultado-testes" checked={resultado === r} onChange={() => setResultado(r)} />{r === 'APROVADO' ? 'Aprovado' : 'Reprovado'}</label>)}
      </fieldset>
      <label className={rotulo}>Observações<textarea value={obs} onChange={e => setObs(e.target.value)} rows={2} maxLength={300} className={campo} /></label>
      <button type="submit" disabled={ocupado} className={botao}>Registrar testes</button>
    </form>
  )
}

function FormPendencia({ ocupado, onEnviar }: { ocupado: boolean; onEnviar: (d: Record<string, unknown>) => void }) {
  const [aberto, setAberto] = useState(false)
  const [tipo, setTipo] = useState<TipoPendencia>('MATERIAL'), [motivo, setMotivo] = useState('')
  if (!aberto) return <button type="button" onClick={() => setAberto(true)} className="gts-btn-secondary min-h-10 w-full justify-center text-xs">Registrar pendência ou bloqueio</button>
  return (
    <form onSubmit={e => { e.preventDefault(); onEnviar({ tipo, motivo }) }} className="space-y-1.5 rounded-lg border border-tema-linha p-2">
      <label className={rotulo}>Tipo<select value={tipo} onChange={e => setTipo(e.target.value as TipoPendencia)} className={campo}>{(Object.keys(ROTULO_PENDENCIA) as TipoPendencia[]).map(t => <option key={t} value={t}>{ROTULO_PENDENCIA[t]}</option>)}</select></label>
      <label className={rotulo}>Motivo<textarea value={motivo} onChange={e => setMotivo(e.target.value)} rows={2} maxLength={300} required minLength={3} className={campo} /></label>
      <div className="flex gap-2"><button type="submit" disabled={ocupado} className={botao}>Registrar</button><button type="button" onClick={() => setAberto(false)} className="gts-btn-secondary min-h-10 text-xs">Cancelar</button></div>
    </form>
  )
}
