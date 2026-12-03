/** @type {import('next').NextConfig} */
const nextConfig = {
  // pdf-parse (leitura da folha da contabilidade em /api/rh/folha) carrega o
  // pdf.js por require dinâmico; fica fora do bundle do servidor.
  experimental: { serverComponentsExternalPackages: ['pdf-parse'] },
}
module.exports = nextConfig
