// Filtro da busca de clientes (admin e recepção): nome, CPF, e-mail e telefone.
//
// Telefone: metade da base está gravada com máscara ("(11) 9-7259-0707") e a
// outra metade só com dígitos. Por isso a comparação é por regex que aceita
// qualquer coisa que não seja dígito entre um número e outro — assim
// "11972590707" acha o cadastro nos dois formatos, e também funciona digitando
// só um pedaço (ex.: os 4 últimos).
//
// Só entra quando o texto digitado parece telefone (apenas dígitos e máscara,
// com 4+ dígitos), pra não poluir a busca por nome.
export function filtroBuscaClientes(busca: string): string {
  const termo = busca.trim()
  const partes = [`nome.ilike.%${termo}%`, `cpf.ilike.%${termo}%`, `email.ilike.%${termo}%`]
  const digitos = termo.replace(/\D/g, '')
  if (digitos.length >= 4 && /^[\d\s()+.-]+$/.test(termo)) {
    const telefone = `telefone.match.${digitos.split('').join('[^0-9]*')}`
    // Parênteses quebram a sintaxe do or() do PostgREST: digitou "(11) 9..."
    // é telefone com certeza, então busca só por ele.
    if (/[()]/.test(termo)) return telefone
    partes.push(telefone)
  }
  return partes.join(',')
}
