import { creaApp } from './app.ts'

const app = await creaApp({ dati: process.env.DATI ?? './dati', backup: process.env.BACKUP, log: true })

for (const segnale of ['SIGINT', 'SIGTERM'] as const) {
  process.once(segnale, () => void app.close().then(() => process.exit(0)))
}

await app.listen({ host: '0.0.0.0', port: 3000 })
