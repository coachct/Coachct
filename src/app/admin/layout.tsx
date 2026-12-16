'use client'
import SidebarLayout from '@/components/layout/SidebarLayout'
import { Dumbbell, Footprints, Clock, Users, ShoppingCart, BarChart3, UserCog, BookOpen, Settings, MessageCircle, Instagram, Activity, Weight, Timer, CalendarDays, Briefcase } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { DONO_USER_ID } from '@/lib/dono'
import { podeVerRH } from '@/lib/rh'
const nav = [
  {
    label: 'Coach CT',
    icon: Dumbbell,
    children: [
      { label: 'Calendário Coach CT', href: '/admin/agenda' },
      { label: 'Horários populares',  href: '/admin/horarios' },
      { label: 'Relatório Coach CT',  href: '/admin/relatorios/coach-ct' },
      { label: 'Crédito extra por aula', href: '/admin/relatorios/credito-extra' },
    ],
  },
  {
    // Menu próprio: a tela de entradas é operacional (quem entrou hoje) e o
    // relatório é a leitura histórica. Espaço pra crescer sem entulhar Coach CT.
    label: 'Musculação Livre',
    icon: Weight,
    children: [
      { label: 'Entradas de hoje', href: '/admin/musculacao-livre' },
      { label: 'Relatório',        href: '/admin/musculacao-livre/relatorio' },
      { label: 'Treinos do aluno', href: '/admin/musculacao-livre/treinos' },
    ],
  },
  {
    label: 'JustClub',
    icon: Footprints,
    children: [
      { label: 'Cadastrar Aulas',  href: '/admin/justclub' },
      { label: 'Calendário Club',  href: '/admin/justclub/calendario' },
      { label: 'Relatório Club',   href: '/admin/justclub/relatorio' },
      { label: 'Cancelamentos',    href: '/admin/cancelamentos' },
      { label: 'Reservas TotalPass', href: '/admin/justclub/reservas-totalpass' },
      { label: 'Reservas Wellhub', href: '/admin/justclub/reservas-wellhub' },
      { label: 'Planos dos apps',  href: '/admin/relatorios/planos-apps' },
      { label: 'Mapa de Posições', href: '/admin/posicoes' },
      { label: 'Enquete de horário', href: '/admin/enquete-horario' },
      { label: 'Playlists do dia', href: '/admin/playlists' },
    ],
  },
  {
    label: 'Fila de espera',
    icon: Clock,
    children: [
      { label: 'Fila de espera', href: '/admin/fila-espera' },
    ],
  },
  {
    label: 'Sistema',
    icon: Activity,
    children: [
      { label: 'Saúde das Integrações', href: '/admin/saude' },
    ],
  },
  {
    label: 'Clientes',
    icon: Users,
    children: [
      { label: 'Clientes',            href: '/admin/clientes' },
      { label: 'Importar Clientes',   href: '/admin/importar' },
      { label: 'Frequência de alunos', href: '/admin/relatorios/frequencia' },
      { label: 'Clientes sem treinar', href: '/admin/relatorios/inativos' },
      { label: 'Avaliações de aula',  href: '/admin/avaliacoes' },
      { label: 'Cobrança No-Show',    href: '/admin/cobranca-noshow' },
    ],
  },
  {
    label: 'WhatsApp',
    icon: MessageCircle,
    children: [
      { label: 'Conversas', href: '/admin/conversas' },
    ],
  },
  {
    label: 'Instagram',
    icon: Instagram,
    children: [
      { label: 'Conversas', href: '/admin/conversas-instagram' },
    ],
  },
  {
    label: 'Comercial',
    icon: ShoppingCart,
    children: [
      { label: 'Vendas',   href: '/admin/vendas' },
      { label: 'Carrinho abandonado', href: '/admin/carrinho-abandonado' },
      { label: 'Feedback de estreia', href: '/admin/feedback-estreia' },
      { label: 'Planos',   href: '/admin/planos' },
      { label: 'Produtos', href: '/admin/produtos' },
      { label: 'Cupons',   href: '/admin/cupons' },
      { label: 'Loja · Produtos e estoque', href: '/admin/loja' },
      { label: 'Loja · Vendas',             href: '/admin/loja/vendas' },
      { label: 'Disparo de e-mail',  href: '/admin/email-campanha' },
      { label: 'Funil da campanha',  href: '/admin/relatorios/campanha' },
    ],
  },
  {
    label: 'Financeiro & Relatórios',
    icon: BarChart3,
    children: [
      { label: 'Visão Geral',          href: '/admin/financeiro' },
      { label: 'Receitas',             href: '/admin/financeiro/receitas' },
      { label: 'Notas Fiscais',        href: '/admin/financeiro/notas-fiscais' },
      { label: 'Valores check-in',     href: '/admin/financeiro/valores-checkin' },
      { label: 'Check-ins Apps',       href: '/admin/financeiro/checkins-wellhub' },
      { label: 'Contas a Pagar',       href: '/admin/financeiro/contas-a-pagar' },
      { label: 'Docs da contabilidade', href: '/admin/financeiro/contabilidade' },
      { label: 'Recorrentes',          href: '/admin/financeiro/recorrentes' },
      { label: 'Parcelamentos fiscais', href: '/admin/financeiro/parcelamentos' },
      { label: 'Funcionários',         href: '/admin/financeiro/funcionarios' },
      { label: 'Fornecedores',         href: '/admin/financeiro/fornecedores' },
      { label: 'Pagamentos',           href: '/admin/relatorios/pagamentos' },
      { label: 'Custo × Retorno',      href: '/admin/relatorios/custo' },
      { label: 'Custo × Retorno · Club', href: '/admin/relatorios/custo-club' },
      { label: 'Faturamento por aula · Club', href: '/admin/relatorios/faturamento-club' },
      { label: 'Analytics de Coaches', href: '/admin/analytics' },
    ],
  },
  {
    // Grade separada do RH (03/12/2026): as duas escalas saíram de Coach CT e
    // JustClub e ficam juntas aqui. As telas são as mesmas.
    label: 'Grade',
    icon: CalendarDays,
    children: [
      { label: 'Escala Coach CT', href: '/admin/escala' },
      { label: 'Escala Club',     href: '/admin/justclub/escala-club' },
    ],
  },
  {
    label: 'Coaches',
    icon: UserCog,
    children: [
      { label: 'Coaches',       href: '/admin/coaches' },
      { label: 'Pagto Coaches', href: '/admin/relatorios/pagamentos-coaches' },
    ],
  },
  {
    label: 'Treinos (Ju)',
    icon: BookOpen,
    children: [
      { label: 'Biblioteca de exercícios', href: '/ju/biblioteca' },
      { label: 'Biblioteca de treinos',    href: '/ju/montar' },
      { label: 'Treinos do mês',           href: '/ju/treinos' },
    ],
  },
  {
    // Categoria própria, separada dos treinos de musculação da Ju
    label: 'Running & Hybrid',
    icon: Timer,
    children: [
      { label: 'Treinos',    href: '/ju/hibrido' },
      { label: 'Calendário', href: '/ju/hibrido/calendario' },
      { label: 'Running + Funcional (TV)', href: '/ju/running-funcional' },
    ],
  },
  {
    label: 'Configurações',
    icon: Settings,
    children: [
      { label: 'Unidades',    href: '/admin/unidades' },
      { label: 'Permissões',  href: '/admin/permissoes' },
      { label: 'Trocar senha', href: '/trocar-senha' },
    ],
  },
]
// Exclusivo do Ricardo: não aparece pra Ju (coordenadora) nem pro Financeiro (admin).
// Esconder o item é só visual — a trava real é a RPC acerto_ju, que só responde a ele.
// Entra como último item do grupo Financeiro & Relatórios.
const itemDono = { label: 'Financeiro Coordenação', href: '/admin/acerto-ju' }
const navComDono = nav.map(g =>
  g.label === 'Financeiro & Relatórios' ? { ...g, children: [...g.children, itemDono] } : g
)
// Grupo RH: só Ricardo e Ju (src/lib/rh.ts). Entra logo antes de "Grade".
const grupoRH = {
  label: 'RH',
  icon: Briefcase,
  children: [
    { label: 'Pendências', href: '/admin/rh/pendencias' },
    { label: 'Pessoas', href: '/admin/rh/pessoas' },
    { label: 'Documentos', href: '/admin/rh/documentos' },
    { label: 'Contratos e saídas', href: '/admin/rh/contratos' },
    { label: 'Remuneração', href: '/admin/rh/remuneracao' },
    { label: 'Folha da contabilidade', href: '/admin/rh/folha' },
  ],
}
function comRH(itens: typeof nav) {
  const i = itens.findIndex(g => g.label === 'Grade')
  return [...itens.slice(0, i), grupoRH, ...itens.slice(i)]
}
// Dados bancários: só Ricardo e Ju (decisão de 10/12/2026). Entra no grupo
// Financeiro & Relatórios logo depois de Fornecedores. A trava real é a RLS (eh_rh()).
const itemDadosBancarios = { label: 'Dados bancários', href: '/admin/financeiro/dados-bancarios' }
const itemPagamentosDia = { label: 'Pagamentos do dia', href: '/admin/financeiro/pagamentos-do-dia' }
const itemFechamentoCoaches = { label: 'Fechamento dos coaches', href: '/admin/financeiro/fechamento-coaches' }
function comDadosBancarios(itens: typeof nav) {
  return itens.map(g => {
    if (g.label !== 'Financeiro & Relatórios') return g
    const i = g.children.findIndex(c => c.href === '/admin/financeiro/fornecedores')
    return { ...g, children: [...g.children.slice(0, i + 1), itemDadosBancarios, itemFechamentoCoaches, itemPagamentosDia, ...g.children.slice(i + 1)] }
  })
}
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()
  const base = user?.id === DONO_USER_ID ? navComDono : nav
  const navItems = podeVerRH(user?.id) ? comDadosBancarios(comRH(base)) : base
  return (
    <SidebarLayout navItems={navItems}role="admin" rolesPermitidos={['admin', 'coordenadora']}>
      {children}
    </SidebarLayout>
  )
}
