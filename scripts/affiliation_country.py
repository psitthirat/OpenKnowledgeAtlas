"""
Which country does an affiliation string state?

OpenAlex matches an author to an institution and gives the institution's home
country, so staff in a country office count as based at the head office: IFPRI in
Addis Ababa becomes the United States. This reads the country from the text the
author wrote instead: the last country, or well-known city, in the first
affiliation listed. Used to label affiliations OpenAlex could not match
(fetch_field.py) and to test how much the head-office rule matters
(export_extra_metrics.py).

Checked on the development economics records in December 2026: it agrees with
OpenAlex for 95% of the affiliations that have both, and most of the rest are
country offices. Of 38 differences read by hand, 36 were right. The health policy
records, where many authors only write a city in the United States, added the rules
for Georgia, Cambridge and Beth Israel below.
"""
import re

from scripts.title_places import NAMES

# Spellings and cities added to the country names used for titles.
MORE = {
    'AR': r"Buenos Aires",
    'AT': r"Vienna",
    'AU': r"Canberra|Melbourne|Sydney",
    'BD': r"Dhaka",
    'BE': r"Belgique|Bruxelles|Brussels",
    'BF': r"Ouagadougou",
    'BJ': r"Bénin|Cotonou",
    'BO': r"La Paz(?=\W*$)",
    'CA': r"Ottawa|Toronto|Montr[eé]al|Vancouver",
    'CD': r"Kinshasa|R\.?D\.? ?Congo|République Démocratique du Congo|Bukavu|Goma",
    'CG': r"Brazzaville",
    'CH': r"Suisse|Geneva|Schweiz",
    'CI': r"Abidjan",
    'CL': r"Santiago de Chile",
    'CM': r"Cameroun|Yaound[eé]",
    'CN': r"Beijing|Shanghai|P\. ?R\. ?China",
    'CO': r"Bogot[aá]",
    'CU': r"Havana",
    'DE': r"Deutschland|Alemania",
    'DK': r"Copenhagen",
    'DZ': r"Algérie",
    'EC': r"Quito",
    'ES': r"España",
    'ET': r"Addis Ababa",
    'FR': r"Paris|Montpellier",
    'GB': r"U\.K\.?|London|Oxford|Cambridge(?!,? MA)|Reino Unido",
    'GH': r"Accra",
    'ID': r"Jakarta",
    'IN': r"New Delhi|Mumbai|Bangalore|Bengaluru|Kolkata|Hyderabad|Chennai",
    'IT': r"Italia|Rome(?=\W*$)",
    'JP': r"Tokyo",
    'KE': r"Nairobi",
    'KR': r"Seoul",
    'LB': r"Beirut|Liban",
    'MA': r"Maroc|Rabat",
    'ML': r"Bamako",
    'MW': r"Lilongwe",
    'MZ': r"Maputo|Moçambique",
    'NG': r"Abuja|Lagos|Ibadan",
    'NI': r"Managua",
    'NL': r"The Hague|Wageningen|Amsterdam|Rotterdam",
    'NO': r"Oslo",
    'NP': r"Kathmandu",
    'PH': r"Manila",
    'PK': r"Islamabad|Lahore|Karachi",
    'PT': r"Lisbo[an]",
    'RU': r"Moscow|Russian Federation",
    'RW': r"Kigali",
    'SE': r"Stockholm",
    'SN': r"Sénégal|Dakar",
    'TH': r"Bangkok",
    'TN': r"Tunisie|Tunis",
    'TR': r"TURKEY",
    'TZ': r"Dar es Salaam",
    'UG': r"Kampala",
    'US': r"U\.?S\.?A\.?|United States of America|Estados Unidos",
    'UY': r"Montevideo",
    'VN': r"Hanoi|Ho Chi Minh",
    'ZA': r"Pretoria|Johannesburg|Cape Town|Durban|Stellenbosch",
    'ZM': r"Lusaka",
    'ZW': r"Harare",
}
# Countries whose title pattern is too narrow, or too wide, for an address.
INSTEAD = {
    'GE': r"Tbilisi|Batumi|Kutaisi",  # "Georgia" alone is read by _georgia()
    'IL': r"(?<!Beth )Israel|Tel Aviv|Jerusalem",
    'JO': r"Jordan",
    'MX': r"México|(?<!New )Mexico|Mexique",
    'NE': r"Niger(?! Delta| State)|Niamey",
    'PE': r"Perú|Peru|Lima(?=\W*$)",
    'TD': r"Chad|Tchad",
}
US_STATES = (
    "Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Hawaii|"
    "Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|"
    "Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|"
    "New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|"
    "Tennessee|Texas|Utah|Vermont|Virginia|Washington|Wisconsin|Wyoming|Boston|Chicago"
)
US_CODES = (
    r"AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|"
    r"NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC|D\.C\."
)
# "Hong Kong, China" is Hong Kong, as in OpenAlex.
NOT_CHINA = [(code, re.compile(place + r"(?:,? ?(?:SAR|S\.A\.R\.?|Special Administrative Region))?\W*(?:P\.? ?R\.? ?|People.s Republic of |Republic of )?(?:China)?\W*$"))
             for code, place in (("HK", r"Hong ?Kong"), ("MO", r"Maca[uo]\b"), ("TW", "Taiwan"))]

_NAMES = {**{k: v + ("|" + MORE[k] if k in MORE else "") for k, v in NAMES.items()}, **INSTEAD}
_PATTERNS = {code: re.compile(r"(?<![\w-])(?:" + names + r")(?![\w])") for code, names in _NAMES.items()}
_US = re.compile(r"(?<![\w-])(?:" + US_STATES + r")(?![\w])|(?:, ?|\b)(?:" + US_CODES + r")(?:\.|,)?\s*(?:\d{5}(?:-\d{4})?)?\W*$")

# Georgia the country and Georgia the state, told apart by what else the text names.
_GEORGIA = re.compile(r"(?<![\w-])Georgia(?![\w])")
_GEORGIA_COUNTRY = re.compile(r"Tbilisi|Batumi|Kutaisi|Georgian|Ilia State|Caucasus|Curatio")
_GEORGIA_STATE = re.compile(
    r"Atlanta|Athens|Augusta|Savannah|Macon|Decatur|Smyrna|Duluth|Columbus|Marietta|Roswell|Alpharetta|Statesboro|Kennesaw|Norcross|"
    r"Oxford|Emory|Morehouse|University of Georgia|Georgia (?:State|Southern|Tech|Institute of Technology)")
# Cambridge without a state or country: these names place it in Massachusetts.
_CAMBRIDGE_US = re.compile(r"Harvard|MIT(?![\w])|Massachusetts|National Bureau of Economic Research|Cambridge Health Alliance|Abt Associates")


def _georgia(text):
    if _GEORGIA_COUNTRY.search(text):
        return "GE"
    return "US" if _GEORGIA_STATE.search(text) else None


def stated_country(text):
    """ISO2 code of the country stated in an affiliation, or None. Namibia comes back as 'NA' in quotes."""
    if not isinstance(text, str) or not text.strip():
        return None
    text = re.sub(r"\s+", " ", text.split(" | ")[0])
    if text.isupper():
        text = text.title().replace("Usa", "USA").replace("Uk", "UK")
    for code, pattern in NOT_CHINA:
        if pattern.search(text):
            return code
    hits = [(m.end(), code) for code, pattern in _PATTERNS.items() for m in pattern.finditer(text)]
    hits += [(m.end(), "US") for m in _US.finditer(text)]
    hits += [(m.end(), _georgia(text)) for m in _GEORGIA.finditer(text)]
    if not hits:
        return None
    end = max(e for e, _ in hits)
    if text[:end].endswith("Cambridge") and _CAMBRIDGE_US.search(text):
        return "US"
    codes = {code for e, code in hits if e == end}
    if codes == {"CD", "CG"}:  # "Democratic Republic of the Congo" contains "Republic of the Congo"
        codes = {"CD"}
    code = codes.pop() if len(codes) == 1 else ("US" if "US" in codes else None)
    return "'NA'" if code == "NA" else code
