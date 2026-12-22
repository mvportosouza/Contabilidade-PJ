/**
 * Data legal de abertura constante no CNPJ.
 * A contagem do NMIA é mensal; o dia exato não altera o mês de início.
 */
export const COMPANY_ACTIVITY_START_DATE = "2026-04-01";

/**
 * Remove do mapa manual os valores que apenas espelham a referência contábil
 * do aplicativo ou o mapa calculado anterior. Esses valores não representam
 * uma escolha manual distinta e precisam voltar a acompanhar o cálculo.
 */
export function reconcileNoopManualPLOverrides(manualMap) {
  const manual = { ...(manualMap || {}) };
  let changed = false;

  for (const [key, value] of Object.entries(manual)) {
    const reference = ACCOUNTING_PL_BY_MONTH[key];
    // Only remove the four exact historical values previously auto-seeded
    // into pj_plm. Never delete custom overrides by comparing with pj_pl:
    // that map can itself mirror a legitimate user-entered amount.
    const isLegacySeed = reference != null && Number(value) === Number(reference);
    if (isLegacySeed) {
      delete manual[key];
      changed = true;
    }
  }

  return changed ? manual : { ...(manualMap || {}) };
}

/**
 * Valores de pró-labore de referência para os PAs de 2026.
 *
 * Os valores inicialmente informados pela contabilidade são usados como
 * referência. Quando a diferença para o cálculo automático do aplicativo
 * é pequena e foi expressamente aceita pelo proprietário, prevalece o valor
 * calculado pelo motor tributário.
 *
 * Um override manual salvo em pj_plm sempre tem prioridade sobre estes
 * valores. Os valores servem como referência inicial e entram no cálculo
 * do Fator R para os meses informados.
 */
export const ACCOUNTING_PL_BY_MONTH = Object.freeze({
  "2026-04": 1621.00,
  "2026-05": 4233.24,
  "2026-06": 5883.61,
  "2026-07": 6266.40,
});


const LEGACY_ACCOUNTING_PL_BY_MONTH = Object.freeze({
  "2026-04": 1621.00,
  "2026-05": 4233.24,
  "2026-06": 5908.26,
  "2026-07": 6266.40,
});

/**
 * Migra apenas o conjunto original semeado pelo aplicativo.
 *
 * Se o usuário tiver alterado qualquer um dos quatro valores, não fazemos
 * inferência sobre intenção e preservamos os dados existentes.
 */
export function reconcileLegacyAccountingPL(plMap) {
  const current = { ...(plMap || {}) };
  const legacyKeys = Object.keys(LEGACY_ACCOUNTING_PL_BY_MONTH);

  const matchesLegacySeed = legacyKeys.every((key) => (
    Object.prototype.hasOwnProperty.call(current, key)
    && Number(current[key]) === LEGACY_ACCOUNTING_PL_BY_MONTH[key]
  ));

  if (!matchesLegacySeed) return current;

  return {
    ...current,
    "2026-06": ACCOUNTING_PL_BY_MONTH["2026-06"],
  };
}
