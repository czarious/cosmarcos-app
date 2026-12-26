/* arquivo: teste-iphone.mjs */

/**
 * O app publicado num iPhone simulado — roda no Linux do GitHub depois de cada
 * publicação (.github/workflows/iphone.yml), porque no Windows o WebKit não abre.
 *
 * Motor WebKit (o do Safari) com tela, toque e navegador de iPhone. Passa pelo
 * que a mesa usa e grava foto de cada tela + um relatório. O que NÃO dá pra
 * simular aqui: instalar pela Tela de Início e o corte de ~7 dias do Safari.
 *
 * Uso: node teste-iphone.mjs <url> <pasta-de-saida>
 */

import { webkit, devices } from 'playwright'
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { medirToque } from './medir-toque.mjs'

const URL_APP = process.argv[2] ?? 'https://czarious.github.io/cosmarcos-app/'
const SAIDA = process.argv[3] ?? 'saida'
mkdirSync(SAIDA, { recursive: true })

const rel = { url: URL_APP, aparelho: 'iPhone 15', erros: [], passos: [] }
const passo = (nome, ok, detalhe) => rel.passos.push({ nome, ok, detalhe })

const nav = await webkit.launch()
const ctx = await nav.newContext({ ...devices['iPhone 15'], acceptDownloads: true, locale: 'pt-BR' })
const p = await ctx.newPage()
p.on('pageerror', (e) => rel.erros.push(`pageerror: ${e.message}`))
p.on('console', (m) => m.type() === 'error' && rel.erros.push(`console: ${m.text()}`))

const foto = (nome) => p.screenshot({ path: join(SAIDA, `${nome}.png`), fullPage: false })
const espera = (ms) => p.waitForTimeout(ms)

// Alvo de toque medido em cada tela que o roteiro abre; um passo só, no fim
const toquePequeno = new Map()
const medirAqui = async (onde) => {
  for (const x of await p.evaluate(medirToque)) if (!toquePequeno.has(x.classe)) toquePequeno.set(x.classe, `${onde}: ${x.classe} «${x.texto}» ${x.problema}`)
}

/**
 * Troca de aba pelo nome EXATO ("Ações" não pode casar com "Anotações"). Menu que ficou aberto é fechado antes.
 * Pelo nome acessível, não pelo texto: o ícone vem colado ("✧Perícias") e fica fora do nome por ser aria-hidden.
 */
async function abrirAba(nome) {
  if (await p.locator('.ss-menu').isVisible()) await p.locator('.ss-fechar').click()
  await p.locator('.ss-barra').click()
  await p.locator('.ss-menu').getByRole('button', { name: nome, exact: true }).click()
  await espera(400)
}

try {
  await p.goto(URL_APP, { waitUntil: 'networkidle' })
  await espera(1500)
  const topo = await p.locator('.cabecalho-fixo').innerText()
  passo('abre e mostra a ficha', topo.includes('Eccho'), topo.replace(/\n/g, ' ').slice(0, 90))
  await foto('01-principal')

  // O que o Safari precisa ter pro app funcionar
  rel.recursos = await p.evaluate(async () => ({
    userAgent: navigator.userAgent,
    serviceWorker: 'serviceWorker' in navigator,
    swRegistrado: !!(await navigator.serviceWorker?.getRegistration()),
    storagePersist: typeof navigator.storage?.persist === 'function',
    pluralRules: typeof Intl.PluralRules === 'function',
    structuredClone: typeof structuredClone === 'function',
    randomUUID: typeof crypto.randomUUID === 'function',
    cssHas: CSS.supports('selector(:has(a))'),
    dvh: CSS.supports('height', '100dvh'),
    htmlLang: document.documentElement.lang,
  }))

  // Todas as abas
  const abas = ['Perícias', 'Ações', 'Fabriais', 'Condições', 'Radiante', 'Inventário', 'Talentos', 'Personagem', 'Anotações', 'Principal']
  for (const [i, aba] of abas.entries()) {
    try {
      await abrirAba(aba)
      const nome = await p.locator('.ss-nome').innerText()
      passo(`aba ${aba}`, nome === aba, nome)
      await medirAqui(aba)
      await foto(`${String(i + 2).padStart(2, '0')}-${aba.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()}`)
    } catch (e) {
      passo(`aba ${aba}`, false, String(e).slice(0, 200))
    }
  }

  // Cabeçalho: a fogueira abre o descanso (antes do turno, que ainda trava no WebKit)
  await p.locator('.cf-fogueira').click()
  passo('fogueira abre o descanso', await p.locator('.cr-overlay .desc-painel').isVisible(), '')
  await foto('12-fogueira')
  await medirAqui('descanso')
  await p.locator('.cr-overlay .cr-fechar').click()

  // Turno: iniciar, lento, golpear
  await abrirAba('Ações')
  await p.getByRole('button', { name: 'Iniciar combate' }).click()
  await p.getByRole('button', { name: /Turno lento/ }).click()
  await p.locator('.carrossel-aba-aberta .ataque-acoes .usar-linha').first().click()
  // "Usar" só planeja (v0.9.0); o gasto é no Confirmar
  const planejadas = await p.locator('.turno-acoes .turno-pip-plano').count()
  passo('turno: Golpear entra no plano (1 ▶)', planejadas === 1, `${planejadas} planejada(s)`)
  await medirAqui('turno')
  await p.getByRole('button', { name: /Confirmar/ }).click()
  const gastos = await p.locator('.turno-acoes .turno-pip-gasto').count()
  passo('turno: Confirmar gasta 1 ▶', gastos === 1, `${gastos} gasto(s)`)
  await foto('12-turno')
  await p.getByRole('button', { name: 'Encerrar turno' }).click()
  await p.getByRole('button', { name: 'Fim do combate' }).click()

  // Engrenagem, versão e inglês
  await p.locator('.engrenagem').click()
  const versao = await p.locator('.menu-versao').innerText()
  passo('engrenagem mostra a versão', /v\d+\.\d+\.\d+/.test(versao), versao)
  await foto('13-engrenagem')
  await medirAqui('Configurações')
  await p.getByRole('button', { name: 'English' }).click()
  await p.locator('.cr-overlay .cr-fechar').click()
  await abrirAba('Actions')
  const emIngles = await p.locator('.cabecalho-fixo').innerText()
  passo('inglês', emIngles.includes('HEALTH'), emIngles.replace(/\n/g, ' ').slice(0, 90))
  await foto('14-ingles-acoes')
  await p.locator('.engrenagem').click()
  await p.getByRole('button', { name: 'Português' }).click()
  await p.locator('.cr-overlay .cr-fechar').click()

  // Letra Grande: a aba mais cheia cabe na largura do iPhone?
  await p.locator('.engrenagem').click()
  await p.getByRole('button', { name: 'Grande', exact: true }).click()
  await p.locator('.cr-overlay .cr-fechar').click()
  await abrirAba('Ações')
  const vaza = await p.evaluate(() => {
    const aba = document.querySelector('.carrossel-aba-aberta')
    const borda = aba.getBoundingClientRect().right + 1
    return [...aba.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > borda).map((e) => e.className).slice(0, 5)
  })
  passo('letra Grande: nada sai da tela', vaza.length === 0, vaza.join(', ') || 'cabe')
  await foto('14b-letra-grande')
  await medirAqui('Ações com letra Grande')
  await p.locator('.engrenagem').click()
  await p.getByRole('button', { name: 'Pequeno', exact: true }).click()
  await p.locator('.cr-overlay .cr-fechar').click()
  passo('alvos de toque ≥ 44px e campos com letra ≥ 16px', toquePequeno.size === 0, [...toquePequeno.values()].join(' · ').slice(0, 600) || 'todos')

  // Exportar e backup: o arquivo baixa?
  for (const [rotulo, nome] of [['Exportar pro Shards', 'exportar'], ['Baixar backup', 'backup']]) {
    try {
      await p.locator('.engrenagem').click()
      const [baixado] = await Promise.all([p.waitForEvent('download', { timeout: 8000 }), p.getByRole('button', { name: rotulo }).click()])
      passo(`download: ${nome}`, true, baixado.suggestedFilename())
    } catch (e) {
      passo(`download: ${nome}`, false, String(e).slice(0, 200))
      await p.keyboard.press('Escape').catch(() => {})
    }
  }
  const botaoBackup = (await p.locator('.botao-backup').getAttribute('class')) ?? ''
  passo('backup baixado: o botão do backup fica em dia', !botaoBackup.includes('backup-mudou'), botaoBackup)

  // Importar a ficha de outro jogador e ver se ela fica depois de reabrir
  const semente = await (await p.request.get(new URL('personagens/eccho.json', URL_APP).href)).json()
  semente.characters[0].meta.name = 'Jogador iPhone' // o nome que o app lê é o do meta
  semente.characters[0].id = 'teste-iphone'
  const arq = join(SAIDA, 'jogador-iphone.json')
  writeFileSync(arq, JSON.stringify(semente))
  await p.locator('.engrenagem').click()
  await p.getByRole('button', { name: 'Importar JSON' }).first().click() // pede confirmação
  const [seletor] = await Promise.all([p.waitForEvent('filechooser'), p.locator('.menu-confirma .menu-perigo').click()])
  await seletor.setFiles(arq)
  await espera(800)
  await p.reload({ waitUntil: 'networkidle' })
  await espera(1200)
  const depois = await p.locator('.cabecalho-fixo').innerText()
  passo('outra ficha continua depois de reabrir', depois.includes('Jogador iPhone'), depois.replace(/\n/g, ' ').slice(0, 60))
  await foto('15-outra-ficha')
} catch (e) {
  // 1500: o motivo do clique ("intercepta", "instável") vem no fim do call log
  rel.erros.push(`roteiro parou: ${String(e).slice(0, 1500)}`)
  await foto('99-onde-parou').catch(() => {})
}

await nav.close()
writeFileSync(join(SAIDA, 'relatorio.json'), JSON.stringify(rel, null, 2))
const falhas = rel.passos.filter((x) => !x.ok)
const parou = rel.erros.some((x) => x.startsWith('roteiro parou'))
// Erro de console da CSP é a foto do Playwright injetando estilo — ruído, fica só no relatório
const errosReais = rel.erros.filter((x) => !x.includes('Content Security Policy'))
// Saída curta de propósito: o resumo e só o que deu errado (o relatório inteiro vai no artefato)
const resumo = `${rel.passos.length} passos, ${falhas.length} falha(s), ${errosReais.length} erro(s) de página`
console.log(resumo)
for (const f of falhas) console.log(`FALHOU ${f.nome}: ${f.detalhe}`)
for (const e of errosReais) console.log(`ERRO ${e}`)
// O quadro da rodada no GitHub (Actions → a rodada → Summary)
if (process.env.GITHUB_STEP_SUMMARY) {
  const linhas = rel.passos.map((x) => `| ${x.ok ? '✅' : '❌'} | ${x.nome} | ${String(x.detalhe ?? '').replace(/\|/g, '/').slice(0, 80)} |`)
  const erros = errosReais.map((e) => `\n> ${e.slice(0, 300)}`)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, [`### iPhone — ${resumo}`, '', '| | Passo | Detalhe |', '|---|---|---|', ...linhas, ...erros, ''].join('\n'))
}
// Rodada verde com 10 abas falhando já passou despercebida: falha de passo deixa a rodada vermelha.
// Erro de console (CSP da foto do Playwright) não conta.
if (falhas.length || parou) process.exitCode = 1
