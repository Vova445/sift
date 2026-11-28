export type MockCountry = { code: string; name: string };

// ISO 3166-1 alpha-2 country/territory codes. Names are localized at runtime.
const ISO_CODES = `AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW`.split(' ');

const FALLBACK_NAMES: Record<string, string> = {
  UA: 'Україна', US: 'United States', GB: 'United Kingdom', PL: 'Polska', DE: 'Deutschland',
  FR: 'France', ES: 'España', CA: 'Canada', AU: 'Australia', JP: '日本',
};

export function getMockCountries(locale: string): MockCountry[] {
  let names: Intl.DisplayNames | undefined;
  try {
    if (typeof Intl.DisplayNames === 'function') names = new Intl.DisplayNames([locale, 'en'], { type: 'region' });
  } catch { /* Some React Native runtimes omit Intl.DisplayNames or reject a locale. */ }
  return ISO_CODES.map(code => ({ code, name: names?.of(code) || FALLBACK_NAMES[code] || code }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));
}

export function mockBanksForCountry(countryCode: string) {
  const suffix = countryCode.toUpperCase();
  return [1, 2, 3, 4].map(index => ({
    id: `mock-${suffix}-${index}`,
    name: `Demo Bank ${index}`,
    provider: `Fixture ${suffix}`,
    note: 'Лише локальний сценарій · не справжній банк',
  }));
}

export function mockCurrency(countryCode: string) {
  const currencyByCountry: Record<string, string> = {
    UA:'UAH', US:'USD', GB:'GBP', PL:'PLN', CZ:'CZK', CH:'CHF', CA:'CAD', AU:'AUD', NZ:'NZD', JP:'JPY', CN:'CNY', HK:'HKD', SG:'SGD', IN:'INR', KR:'KRW', TH:'THB', AE:'AED', SA:'SAR', IL:'ILS', TR:'TRY', BR:'BRL', MX:'MXN', ZA:'ZAR', SE:'SEK', NO:'NOK', DK:'DKK', HU:'HUF', RO:'RON', BG:'BGN', IS:'ISK',
  };
  return currencyByCountry[countryCode] || 'EUR';
}
