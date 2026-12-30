export type DisclaimerLang = 'es' | 'en';

interface DisclaimerContent {
  title: string;
  updated: string;
  summaryTitle: string;
  summary: string;
  sections: { title: string; text?: string; items?: string[] }[];
}

/** Las dos versiones deben decir lo mismo: al cambiar una, cambiar la otra y la fecha. */
export const DISCLAIMER: Record<DisclaimerLang, DisclaimerContent> = {
  es: {
    title: 'Aviso legal',
    updated: 'Última actualización: 30 de diciembre de 2026',
    summaryTitle: 'No uses esta aplicación para decidir inversiones',
    summary:
      'Esta aplicación es una ayuda para el control y registro personal. No es una herramienta de inversión ni ofrece asesoramiento. Sus estimaciones pueden fallar y no deben usarse para invertir dinero real.',
    sections: [
      {
        title: '1. Finalidad y carácter personal',
        text: 'La aplicación sirve para registrar y consultar operaciones, saldos, dividendos y opciones que cargás vos. No ejecuta órdenes, no custodia fondos ni valores y no se conecta con tus brokers. No reemplaza los estados de cuenta oficiales: ante cualquier diferencia, valen los de tu broker o entidad financiera.',
        items: [
          'Es un proyecto personal, sin fines comerciales. Está accesible públicamente solo por el modo en que se aloja; no se ofrece ni se promociona como servicio.',
          'No tiene ventas, suscripciones, publicidad ni registro de usuarios, y su autor no recibe los datos que se cargan.',
          'Quien decida usarlo lo hace por su cuenta y sin que exista obligación de soporte, mantenimiento o continuidad.',
        ],
      },
      {
        title: '2. No es asesoramiento',
        text: 'Nada de lo que muestra la aplicación es asesoramiento financiero, legal, contable o fiscal, ni una recomendación, oferta o invitación a comprar, vender o mantener un instrumento financiero. El contenido es general y automático: no tiene en cuenta tus objetivos, tu situación económica ni tu tolerancia al riesgo. Usarla no crea una relación de asesoramiento, fiduciaria ni de cliente.',
      },
      {
        title: '3. Las estimaciones pueden fallar',
        text: 'Los precios objetivo, valores intrínsecos, veredictos (por ejemplo, «Atractivo» o «Caro»), escenarios, alertas e indicadores de calidad son resultados de fórmulas, con fines informativos y educativos.',
        items: [
          'Dependen de supuestos y datos históricos que pueden ser erróneos o no repetirse.',
          'Pueden contener errores de cálculo o de programación, y usar aproximaciones cuando falta un dato.',
          'Pequeños cambios en los supuestos pueden producir resultados muy distintos.',
          'No deben usarse como base para invertir. Verificá todo con fuentes oficiales y consultá a un profesional habilitado en tu país.',
        ],
      },
      {
        title: '4. Datos de terceros',
        text: 'Las cotizaciones, los datos de empresas y los tipos de cambio provienen de terceros. Pueden estar demorados, incompletos, equivocados o no disponibles. Las alertas pueden no activarse o llegar tarde. Los nombres y marcas pertenecen a sus titulares; mencionarlos no implica afiliación ni respaldo. El uso de cada proveedor se rige por sus propias condiciones.',
      },
      {
        title: '5. Riesgos',
        text: 'Invertir implica riesgos, incluida la pérdida total del capital. Las opciones pueden generar pérdidas considerables y no son adecuadas para todas las personas. Las variaciones del tipo de cambio pueden afectar los resultados. Los rendimientos pasados y las proyecciones no garantizan resultados futuros.',
      },
      {
        title: '6. Impuestos',
        text: 'Los cálculos de ganancias, retenciones e ingresos son orientativos y no sirven como declaración ni como respaldo fiscal. Consultá a un profesional en tu jurisdicción.',
      },
      {
        title: '7. Privacidad y copias de seguridad',
        items: [
          'Tus registros se guardan en este navegador. La aplicación no los envía a un servidor propio.',
          'Al consultar cotizaciones, datos de empresas o tipos de cambio, tu navegador se conecta directamente con los proveedores, que reciben lo consultado (ticker o moneda), tu clave de API si corresponde y datos técnicos como tu dirección IP. El servicio que aloja la aplicación también puede recibir datos técnicos. Cada uno aplica su propia política de privacidad y puede estar en otro país.',
          'Un resumen de actividad, sin importes ni tickers, se comparte dentro de este mismo navegador con Personal Hub.',
          'Las claves de API se guardan en el navegador. Cualquier persona con acceso a tu perfil podría leerlas.',
          'Si borrás los datos del navegador, perdés la información. Hacer copias de seguridad y protegerlas es tu responsabilidad.',
        ],
      },
      {
        title: '8. Sin garantías y límite de responsabilidad',
        text: 'La aplicación se ofrece «tal cual» y «según disponibilidad», sin garantías de exactitud, disponibilidad o adecuación a un fin determinado. En la máxima medida que permita la ley, sus autores no responden por pérdidas de inversión, lucro cesante, pérdida de datos ni otros daños derivados de su uso. Las decisiones que tomes son tu responsabilidad. Nada de este aviso excluye responsabilidades o derechos que la ley no permita excluir o limitar, incluidos los de las personas consumidoras.',
      },
      {
        title: '9. Estados Unidos',
        text: 'La aplicación y sus autores no actúan como asesores de inversión, corredores ni agentes de valores (investment adviser o broker-dealer), ni como asesores en negociación de materias primas, y no declaran estar registrados ante la SEC, FINRA, la CFTC ni autoridades estatales. El contenido no es asesoramiento personalizado en el sentido de la Investment Advisers Act de 1940. Antes de operar opciones, leé el documento «Characteristics and Risks of Standardized Options» de la OCC.',
      },
      {
        title: '10. Unión Europea y Espacio Económico Europeo',
        text: 'La aplicación no presta servicios de inversión, incluido el asesoramiento, en el sentido de la Directiva 2014/65/UE (MiFID II). Sus resultados no se ofrecen como recomendaciones de inversión en el sentido del Reglamento (UE) 596/2014 sobre abuso de mercado ni como documentos de datos fundamentales. No cuenta con autorización ni aprobación de ESMA ni de autoridades nacionales. Se mantienen los derechos que te correspondan por el Reglamento (UE) 2016/679 (RGPD) y las normas de protección al consumidor.',
      },
      {
        title: '11. Uruguay',
        text: 'La aplicación no realiza intermediación en valores ni asesoramiento en inversiones, y no constituye oferta pública de valores en el sentido de la Ley N.º 18.627. No está registrada, autorizada ni supervisada por el Banco Central del Uruguay. Se mantienen los derechos que te correspondan por la Ley N.º 18.331 de Protección de Datos Personales y la Ley N.º 17.250 de Relaciones de Consumo.',
      },
      {
        title: '12. Otras jurisdicciones, cambios e idiomas',
        text: 'La aplicación no está dirigida a lugares donde su uso sea contrario a la ley. Este aviso puede cambiar; la fecha de arriba indica la versión vigente. Se publica en español e inglés. Si hay diferencias, prevalece la versión en español, salvo que la ley aplicable disponga otra cosa.',
      },
    ],
  },
  en: {
    title: 'Legal disclaimer',
    updated: 'Last updated: December 30, 2026',
    summaryTitle: 'Do not use this application to make investment decisions',
    summary:
      'This application is an aid for personal tracking and record-keeping. It is not an investment tool and does not provide advice. Its estimates may be wrong and must not be used to invest real money.',
    sections: [
      {
        title: '1. Purpose and personal nature',
        text: 'The application lets you record and review trades, balances, dividends and options that you enter yourself. It does not execute orders, hold funds or securities, or connect to your brokers. It does not replace official account statements: if there is any discrepancy, those of your broker or financial institution prevail.',
        items: [
          'It is a personal, non-commercial project. It is publicly accessible only because of the way it is hosted; it is not offered or promoted as a service.',
          'It has no sales, subscriptions, advertising or user registration, and its author does not receive the data entered.',
          'Anyone who decides to use it does so on their own initiative, with no obligation of support, maintenance or continuity on the part of the author.',
        ],
      },
      {
        title: '2. Not advice',
        text: 'Nothing shown in the application is financial, legal, accounting or tax advice, or a recommendation, offer or solicitation to buy, sell or hold any financial instrument. The content is general and automated: it does not consider your objectives, financial situation or risk tolerance. Using it does not create an advisory, fiduciary or client relationship.',
      },
      {
        title: '3. Estimates may be wrong',
        text: 'Target prices, intrinsic values, verdicts (for example, “Atractivo” (attractive) or “Caro” (expensive)), scenarios, alerts and quality indicators are the output of formulas, for informational and educational purposes.',
        items: [
          'They depend on assumptions and historical data that may be wrong or may not be repeated.',
          'They may contain calculation or programming errors, and may use approximations when data is missing.',
          'Small changes in the assumptions can produce very different results.',
          'They must not be used as a basis for investing. Verify everything against official sources and consult a professional licensed in your country.',
        ],
      },
      {
        title: '4. Third-party data',
        text: 'Quotes, company data and exchange rates come from third parties. They may be delayed, incomplete, incorrect or unavailable. Alerts may not trigger or may arrive late. Names and trademarks belong to their owners; mentioning them does not imply affiliation or endorsement. Use of each provider is governed by its own terms.',
      },
      {
        title: '5. Risks',
        text: 'Investing involves risk, including the total loss of capital. Options can cause substantial losses and are not suitable for everyone. Exchange rate movements may affect results. Past performance and projections do not guarantee future results.',
      },
      {
        title: '6. Taxes',
        text: 'Calculations of gains, withholdings and income are for guidance only and are not a tax return or tax documentation. Consult a professional in your jurisdiction.',
      },
      {
        title: '7. Privacy and backups',
        items: [
          'Your records are stored in this browser. The application does not send them to a server of its own.',
          'When requesting quotes, company data or exchange rates, your browser connects directly to the providers, which receive the item requested (ticker or currency), your API key where applicable, and technical data such as your IP address. The service hosting the application may also receive technical data. Each applies its own privacy policy and may be located in another country.',
          'An activity summary, without amounts or tickers, is shared with Personal Hub within this same browser.',
          'API keys are stored in the browser. Anyone with access to your profile could read them.',
          'If you clear your browser data, you lose the information. Making backups and keeping them safe is your responsibility.',
        ],
      },
      {
        title: '8. No warranties and limitation of liability',
        text: 'The application is provided “as is” and “as available”, without warranties of accuracy, availability or fitness for a particular purpose. To the maximum extent permitted by law, its authors are not liable for investment losses, lost profits, loss of data or other damages arising from its use. The decisions you make are your responsibility. Nothing in this disclaimer excludes liabilities or rights that the law does not allow to be excluded or limited, including consumer rights.',
      },
      {
        title: '9. United States',
        text: 'The application and its authors do not act as an investment adviser, broker-dealer or commodity trading advisor, and do not claim to be registered with the SEC, FINRA, the CFTC or any state authority. The content is not personalized advice within the meaning of the Investment Advisers Act of 1940. Before trading options, read the OCC document “Characteristics and Risks of Standardized Options”.',
      },
      {
        title: '10. European Union and European Economic Area',
        text: 'The application does not provide investment services, including investment advice, within the meaning of Directive 2014/65/EU (MiFID II). Its results are not offered as investment recommendations within the meaning of Regulation (EU) No 596/2014 on market abuse, or as key information documents. It has not been authorized or approved by ESMA or any national authority. Your rights under Regulation (EU) 2016/679 (GDPR) and consumer protection rules are preserved.',
      },
      {
        title: '11. Uruguay',
        text: 'The application does not carry out securities intermediation or provide investment advice, and does not constitute a public offering of securities within the meaning of Law No. 18,627. It is not registered with, authorized or supervised by the Central Bank of Uruguay. Your rights under Law No. 18,331 on Personal Data Protection and Law No. 17,250 on Consumer Relations are preserved.',
      },
      {
        title: '12. Other jurisdictions, changes and languages',
        text: 'The application is not directed at places where its use would be contrary to law. This disclaimer may change; the date above indicates the current version. It is published in Spanish and English. If there are differences, the Spanish version prevails, unless applicable law provides otherwise.',
      },
    ],
  },
};
