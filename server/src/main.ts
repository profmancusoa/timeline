import { creaApp } from './app.ts'

const app = await creaApp({ dati: process.env.DATI ?? './dati', log: true })

for (const segnale of ['SIGINT', 'SIGTERM'] as const) {
  process.once(segnale, () => void app.close().then(() => process.exit(0)))
}

await app.listen({ host: process.env.INDIRIZZO ?? '0.0.0.0', port: Number(process.env.PORTA ?? 3000) })
