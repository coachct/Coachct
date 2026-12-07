// Running + Funcional tem dois formatos (club_aulas.sem_posicao):
//   tradicional   → posições no mapa da sala, reserva de lugar
//   estilo Hybrid → só vagas (40), sem marcar lugar
// Só a aula tradicional usa posição; todo o resto anda pelo contador de vagas.
export const CAPACIDADE_SEM_POSICAO = 40

export function usaPosicao(aula: { tipo?: string | null; sem_posicao?: boolean | null } | null | undefined): boolean {
  return aula?.tipo === 'running_funcional' && !aula?.sem_posicao
}
