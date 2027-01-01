# Investment Portfolio Tracker

Aplicación web (SPA) para el seguimiento personal de inversiones: acciones en varios brokers y cuentas, opciones (Covered Calls y Cash Secured Puts), dividendos, cash flow, watchlist con alertas y snapshots mensuales.

**Aviso / Disclaimer:** es una ayuda para el control y registro personal, no una herramienta de inversión. Las estimaciones pueden fallar y no deben usarse para invertir. / This is an aid for personal tracking and record-keeping, not an investment tool. Estimates may be wrong and must not be used to invest. Texto completo / full text: [aviso legal / legal disclaimer](https://alexevh.github.io/investment-tracker/#/disclaimer).

**Privacidad:** no hay backend ni base de datos remota. Todo se guarda en el navegador (IndexedDB). Las únicas conexiones salientes son las consultas de cotizaciones, que envían solo el ticker y tu API key al proveedor que elijas, las de tipos de cambio (Frankfurter, sin clave) y la descarga del histórico del VIX (GitHub, sin clave).

## Uso

```bash
npm install
npm run dev        # desarrollo: http://localhost:5173
npm run build      # build estático en dist/
npm run preview    # sirve dist/ localmente
npm test           # tests de dominio e integración (Vitest + fake-indexeddb)
npm run typecheck
```

Publicada en **https://alexevh.github.io/investment-tracker/** mediante GitHub Actions (`.github/workflows/deploy.yml`: tests + build en cada push a `main`, publicado en la rama `gh-pages`).

`dist/` puede publicarse en cualquier hosting estático (GitHub Pages, Netlify, una carpeta local, etc.). Usa rutas con hash (`#/...`) y `base: './'`, así que no necesita reglas de reescritura y funciona en una subruta.

### Primeros pasos

1. **Configuración → Proveedores de cotizaciones:** pegá una API key gratuita de Finnhub o Twelve Data y tocá *Probar*.
2. **Cuentas y Cash:** creá los brokers y sus cuentas. Con *Fijar saldo* cargás el efectivo actual.
3. **Posiciones → Registrar operación:** cargá cada posición. Para las que ya tenías, desmarcá *Descontar el importe del efectivo*.
4. Registrá opciones y dividendos en sus pestañas.
5. **Exportá un backup periódicamente** (Configuración → Exportar backup completo). Si borrás los datos del sitio en el navegador, perdés la información.

## Proveedores de cotizaciones (verificado en diciembre de 2026)

| Proveedor | Clave | Plan gratuito | CORS | Uso en la app |
|---|---|---|---|---|
| Finnhub | Sí | ~60 llamadas/min; tiempo real en EE. UU.; no informa la moneda | ✅ | Principal |
| Twelve Data | Sí | 8 créditos/min, 800/día (1 por símbolo); cobertura global | ✅ | Respaldo |
| Alpha Vantage | Sí | 25/día, 5/min | ✅ | Último recurso (desactivado por defecto) |
| Financial Modeling Prep | Sí | 250/día, EOD, principalmente EE. UU. (`/stable`) | ✅ | Opcional (desactivado) |
| Stooq | Clave vía CAPTCHA (desde mar-2026) | — | ❌ | No usado |
| Yahoo Finance (no oficial) | — | — | ❌ | No usado |
| Frankfurter (FX, BCE) | No | uso razonable | ✅ | Tipos de cambio |

**Cómo funciona:**

- **Consulta online cada 2 horas:** una cotización obtenida hace menos de 2 h (configurable, mínimo 30 min) no se vuelve a pedir, aunque recargues la página o vuelvas a la pestaña. Un ticker que falló tampoco se reintenta hasta el próximo intervalo.
- **Excepciones:** al registrar una compra se consulta de inmediato la cotización de ese ticker. Un ticker nuevo sin cotización (p. ej. recién agregado a la watchlist) se consulta al aparecer. El botón de actualización manual fuerza la consulta.
- **Limitador por proveedor:** una ventana deslizante de 60 s respeta el plan gratuito.
- **Fallback:** si un proveedor falla para un ticker, se prueba el siguiente.
- **Pausas por error:** una clave inválida pausa ese proveedor 30 min y un límite alcanzado lo pausa 2 min. La app sigue funcionando con los últimos precios.
- **Antigüedad visible:** cada cotización muestra fuente, fecha de obtención y fecha del dato de mercado. Se marca *desactualizada* según el umbral configurado.
- **Precio manual:** está disponible por ticker y el próximo refresco exitoso lo reemplaza.
- **Mercados no estadounidenses:** se configura un *símbolo para el proveedor* por instrumento (p. ej. `SAN.MC`).

**Limitaciones conocidas:**

- **Claves visibles en el navegador:** las API keys quedan en IndexedDB y cualquiera con acceso al perfil del navegador puede leerlas. Usá claves gratuitas.
- **Cupo diario:** la watchlist muestra las llamadas que quedan por proveedor y cuándo se reinician, en hora local. Twelve Data reinicia a la medianoche UTC. Alpha Vantage y FMP no publican un horario: se cuentan 24 h desde cada llamada, que es el plazo máximo. Solo cuenta lo consultado desde este navegador.
- **Sin proxy a propósito:** Yahoo y Stooq bloquean llamadas desde el navegador (CORS). Usarlos requeriría un proxy, y este proyecto evita deliberadamente cualquier backend.
- **Divisas de Frankfurter:** cubre las monedas del BCE. Para otras (ARS, UYU, …) cargá el tipo de cambio manualmente en Configuración.
- **Fines de semana y feriados:** el dato de mercado es el del último cierre. La app lo muestra, pero no lo trata como error.
- **Reloj de Wall Street (Dashboard):** cuenta regresiva al cierre o a la próxima apertura del horario regular. Los feriados y cierres anticipados se calculan con las reglas del NYSE; no contempla cierres extraordinarios ni pre/after market.
- **Sentimiento del mercado (Dashboard):** estimación propia de 0 (miedo) a 100 (codicia); no es el índice de CNN, que no tiene API pública. Promedia cuatro señales, cada una según su lugar entre los valores del último año: VIX contra su promedio de 50 días, SPY contra su promedio de 125 días, y rendimiento de 20 días de SPY y de HYG contra IEF. El VIX sale del repositorio público `datasets/finance-vix` (sin clave, ~1 día de atraso); el resto usa Twelve Data (3 créditos por rueda). Sin esa clave se muestra solo el VIX.

## Arquitectura

```
src/
  domain/        Modelos y cálculos financieros puros (sin React ni IndexedDB) — testeados
    types.ts       Modelo de datos
    money.ts       Aritmética decimal (decimal.js) y acumulador por moneda
    ledger.ts      Derivación de posiciones (costo promedio ponderado) y efectivo
    options.ts     Prima, capital comprometido, retornos, días, break-even
    income.ts      Ingresos (dividendos/primas/costos) por mes, año y moneda
    incomeGoal.ts  Meta anual de ingresos y su avance
    valuation.ts   Valuación consolidada con FX, distribución
    fx.ts          Conversión a moneda de reporte (nunca asume 1:1)
    snapshots.ts   Construcción de snapshots mensuales
    watchlist.ts   Evaluación de alertas
    marketHours.ts Horario, feriados y cierres anticipados del NYSE
    sentiment.ts   Índice propio de miedo y codicia
  db/            Dexie (IndexedDB) + repositorios con validaciones de negocio
  services/
    quotes/        Abstracción de proveedores, caché, limitador y fallback
    fx/            Tipos de cambio (Frankfurter + manuales)
    sentiment/     Datos del índice de sentimiento (VIX y Twelve Data)
    snapshotService.ts  Ciclo de vida de snapshots
    backup/        Esquema Zod versionado, migraciones, export/import
  store/         Zustand: filtros de UI (localStorage) y estado de cotizaciones
  hooks/         Suscripción reactiva a IndexedDB (useLiveQuery) y valuación memoizada
  app/           Layout, contexto de datos, tareas en segundo plano
  pages/         Vistas
  ui/            Componentes, formato, tabla ordenable, gráficos (Recharts)
```

Stack: React 19, TypeScript, Vite, Mantine 8, Recharts 3, Zustand, Dexie 4, Zod 4 y decimal.js.

### Decisiones de consistencia financiera

- **El ledger es la fuente de verdad.** Posiciones y efectivo no se almacenan: se derivan de las compras/ventas, movimientos de efectivo, opciones y los dividendos marcados para sumar a la caja. Cada registro impacta una sola vez, así que no puede haber doble conteo.
- **Dividendos y efectivo:** cada dividendo indica si se suma a la caja o se ignora. Por defecto se ignora, porque muchos se reinvierten automáticamente; un dividendo reinvertido se registra además como una compra que no afecta el efectivo. Siempre cuenta como ingreso. Las primas de opciones sí se acreditan siempre en el efectivo.
  - Una venta siempre queda registrada.
  - El sistema rechaza cualquier alta, edición o borrado que deje una posición en negativo en algún momento, incluso retroactivamente.
  - Una posición no admite operaciones en monedas distintas.
- **Precio medio:** costo promedio ponderado. Las comisiones de compra se suman al costo. Las ventas generan ganancia realizada y el precio medio no cambia.
- **Capital invertido, valor de mercado y efectivo** se muestran por separado. Lo mismo con la ganancia realizada (ventas) frente a la no realizada (cotización), y con los ingresos cobrados (dividendos/primas) frente a las ganancias.
- **Opciones:** la prima entra al efectivo al abrir. Mientras la opción está abierta se muestra como *cobrada, no realizada*. El resultado neto (prima − recompra − comisiones) solo existe cuando la operación finaliza. Al marcar una opción como **asignada** se genera automáticamente la compra (CSP) o la venta (CC) de las acciones al strike, vinculada a la opción. Si cambia el estado, esa operación se elimina.
- **Meta anual de ingresos** (en *Cash Flow*): dividendos más primas, netos de recompras y comisiones, de todas las cuentas. Cada enero el avance empieza de cero y la meta se hereda del año anterior hasta que se cambie. Si se define, [Personal Hub](https://alexevh.github.io/personal-hub/) recibe el aviso de que se cumplió, sin importes.
- **Monedas:** el efectivo se lleva por cuenta y por moneda. Los totales consolidados usan la moneda de reporte con el tipo de cambio mostrado. Si falta un tipo de cambio, el importe se excluye y se señala: nunca se suma como equivalente.
- **Precisión:** la aritmética usa `decimal.js` y se redondea solo al mostrar.

### Snapshots mensuales

- **Período:** como máximo un snapshot por mes (`YYYY-MM`). El ledger se evalúa hasta el último día del mes, así que la composición es exacta.
- **Mes en curso:** su snapshot está *abierto* y se actualiza automáticamente.
- **Cambio de mes:** el snapshot anterior se *cierra*. Se recalcula con el ledger al cierre y con los precios y tipos de cambio que tenía congelados, y desde ahí es inmutable.
- **Correcciones:** solo se hacen de forma explícita y quedan registradas con su motivo. Recalculan con las operaciones cargadas tarde y permiten corregir precios.
- **Meses sin snapshot:** si la app no se abrió en algún mes, ese mes puede *reconstruirse*. La composición es exacta, pero los precios son los actuales y quedan marcados como no históricos.
- **Contenido:** cada snapshot guarda el efectivo por cuenta y moneda, las posiciones (cantidad, precio medio, cotización usada con su fecha y fuente), los totales, los ingresos (mes, año y acumulado, también por moneda original), la distribución, los tipos de cambio usados y el registro de correcciones.

### Backup JSON

- **Contenido:** un único archivo con `app`, `schemaVersion`, `exportedAt` y `data`. Incluye todas las tablas y la configuración. Las API keys solo se incluyen si lo marcás.
- **Validación de la importación:**
  - formato JSON;
  - identificador de la app;
  - versión de esquema (rechaza versiones futuras y migra las anteriores vía `MIGRATIONS`);
  - tipos con Zod;
  - integridad referencial (IDs únicos y referencias existentes);
  - consistencia del ledger (sin posiciones negativas, opciones asignadas con su operación vinculada).
- **Restauración atómica:** se hace en una única transacción. Si algo falla, los datos actuales quedan intactos.

Para cambiar el modelo: incrementá `BACKUP_SCHEMA_VERSION`, agregá la migración en `MIGRATIONS` y una nueva `version()` en `src/db/db.ts`.

## Fórmulas de opciones

- **Prima total:** prima por acción × multiplicador × contratos.
- **Capital comprometido:**
  - CSP: strike × multiplicador × contratos.
  - CC: precio de referencia × multiplicador × contratos. La referencia puede ser la cotización al abrir, el precio medio, el strike o un valor manual, y queda fija.
- **Retorno:** prima total / capital × 100.
- **Anualizado:** retorno × 365 / días de la operación (apertura → vencimiento).
- **Diario:** retorno / días de la operación.
- **Días restantes:** hoy → vencimiento (solo para opciones abiertas).

## Vistas de la watchlist

Un selector elige entre **Lista** (todas juntas), **Por mi objetivo** (el precio de la alerta) y **Por objetivo del análisis** (la mediana de los modelos de valuación). Las dos últimas agrupan por distancia al objetivo, en secciones colapsables: **verde** (en el objetivo o por debajo), **amarillo** (cerca, hasta 10 % por defecto, editable) y **rojo** (lejos). En las alertas “≥ objetivo” el sentido se invierte. Las que no tienen objetivo, análisis o cotización van en un grupo gris aparte.

## Análisis de valor intrínseco (watchlist)

Al agregar una empresa a la watchlist se abre su análisis. El precio objetivo de la alerta es opcional: se puede usar el precio de compra sugerido.

| Modelo | Fórmula | Datos |
|---|---|---|
| Graham (revisado, 1974) | V = BPA × (8,5 + 2g) × 4,4 / Y; se muestra también el número de Graham √(22,5 × BPA × VL) | BPA, crecimiento, rendimiento AAA (Y) |
| Lynch | P/E justo = g + rendimiento por dividendo; V = BPA × (g + div.); ratio (g + div.) / P/E | BPA, crecimiento, dividendo |
| DCF | FCF por acción: g los años 1–5, convergencia lineal al crecimiento perpetuo en los años 6–10, valor terminal de Gordon, descuento 10 % | FCF, crecimiento |
| DCF de Pabrai (*The Dhandho Investor*) | g los años 1–5, g/2 los años 6–10, venta a 10× el FCF del año 10, tasa exigida 15 % | FCF, crecimiento |

- **Precio objetivo** = mediana de los modelos que aplican. **Comprar por debajo de** = objetivo × (1 − margen de seguridad, 30 %).
- **Veredicto**: atractivo (≤ precio de compra), por debajo del valor, cerca del valor justo (hasta +10 %) o caro.
- **Datos**: Finnhub (`/stock/metric`) con la API key del usuario, como máximo cada 7 días. Alpha Vantage (`OVERVIEW`, `CASH_FLOW`, `EARNINGS`; hasta 3 de las 25 llamadas diarias) solo se consulta si Finnhub no está configurado o falla, o para el FFO de los REITs. El crecimiento del proveedor es histórico (BPA a 5 años), con tope de 20 %; si Finnhub no lo informa se aproxima con el de los ingresos y se avisa en pantalla.
- **Calidad y alertas**: compara 12 meses con el promedio de 5 años (ganancia, FCF, ROIC, márgenes), FCF contra ganancia, dividendos sobre FCF, crecimiento de ingresos a 3/5/10 años y adquisiciones (aproximadas por el aumento del goodwill). No modifica el precio objetivo. Finnhub aporta parte de los ratios; el resto sale de los estados trimestrales de Alpha Vantage, que se piden con un botón (3 llamadas) y quedan guardados. Se muestra cuándo se actualizaron y la fecha estimada de los próximos resultados (Finnhub, `/calendar/earnings`), y se avisa cuando conviene volver a pedirlos. ROIC = resultado operativo después de impuestos / (patrimonio neto + deuda).
- **8 pilares** (Everything Money): P/E y P/FCF con promedios de 5 años < 22,5, ROIC de 5 años > 9 %, menos acciones, FCF, ganancia e ingresos mayores que hace 5 años, y deuda a largo plazo < 5 años de FCF. No se aplican a REITs. Si el balance está en otra moneda que la cotización, los múltiplos quedan sin datos.
- **Valor por escenarios** (bajo, medio, alto): ingresos por acción proyectados × margen, descontados al retorno deseado. Por FCF suma los flujos de cada año más la venta final al múltiplo; por ganancias cuenta solo la venta, para no contar dos veces lo reinvertido. Junto a los supuestos se ve el histórico a 1, 5 y 10 años (ROIC, crecimiento, márgenes), y el P/E y P/FCF de salida pueden compartir valor o ir separados. Los resultados se actualizan al tocar *Calcular*, que además guarda los supuestos por ticker. No modifica el precio objetivo.
- **REITs**: el BPA no sirve porque la depreciación de los inmuebles lo deprime, así que se valúan con FFO/AFFO y dividendos. Modelos: múltiplo P/FFO justo (15× por defecto; usa AFFO si está cargado), dividendo descontado de Gordon V = D × (1 + g) / (r − g) con r = 9 %, Lynch con FFO, y DCF y DCF de Pabrai sobre AFFO/FFO. Graham no aplica. También se muestra el payout sobre FFO/AFFO, con aviso si el dividendo no está cubierto. La detección es automática por industria (Alpha Vantage `Industry`, Finnhub `profile2`) y se puede cambiar a mano. El FFO de Alpha Vantage es aproximado (beneficio neto + depreciación); el AFFO se carga a mano.
- Cualquier dato se puede corregir a mano. Las correcciones se guardan aparte y una actualización no las pisa. Los supuestos (tasas, tope, margen) son editables. Todo viaja en el backup.

## Verificación

- **Tests unitarios** (`src/domain/domain.test.ts`): precio medio, ventas, separación por cuenta, efectivo derivado, recompras, métricas de CSP/CC, ingresos por moneda y FX, valuación con faltantes, snapshot y alertas.
- **Tests de integración** (`src/db/integration.test.ts`, IndexedDB simulada):
  - reglas del ledger;
  - asignación de opciones;
  - cierre de mes con precios congelados;
  - corrección registrada;
  - round-trip del backup;
  - rechazo de backups inválidos.

Todos estos criterios de aceptación tienen cobertura automatizada o los verificó un flujo E2E en Chrome headless:

- brokers y cuentas;
- posiciones en distintas cuentas;
- valor consolidado;
- CC/CSP con cálculo de retornos;
- dividendos y cash flow;
- watchlist con alertas;
- snapshots;
- export/import;
- persistencia tras recargar.

Las cotizaciones en vivo se verificaron contra Twelve Data y Alpha Vantage con sus claves *demo* públicas.
