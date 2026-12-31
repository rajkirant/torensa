"""Builds src/data/transitRules.json for the Transit Visa Checker from official lists.

Run: python3 scripts/generate-transit-rules.py (needs pycountry). Update the lists below
from the sources listed for each hub, and set CHECKED to the date you checked them.

Every country name is resolved to an ISO code; an unknown name stops the build.
"""
import json
import os

import pycountry  # pip install pycountry

ALIASES = {
    "Congo Dem. Republic": "CD", "Democratic Republic of the Congo": "CD", "Congo (DR)": "CD",
    "Congo": "CG", "Republic of the Congo": "CG", "Congo (Republic of)": "CG",
    "Ivory Coast": "CI", "Côte d'Ivoire": "CI", "Iran": "IR", "Russia": "RU", "Syria": "SY",
    "Vietnam": "VN", "South Korea": "KR", "Republic of Korea": "KR", "Korea (South)": "KR",
    "Korea (DPR)": "KP", "Taiwan": "TW", "Moldova": "MD", "Tanzania": "TZ", "Venezuela": "VE",
    "Bolivia": "BO", "Laos": "LA", "Palestine": "PS", "Myanmar": "MM", "Brunei": "BN",
    "Czech Republic": "CZ", "Slovak Republic": "SK", "Turkey": "TR", "Vatican": "VA",
    "Vatican City": "VA", "Federated States of Micronesia": "FM", "Micronesia": "FM",
    "Republic of the Marshall Islands": "MH", "St Lucia": "LC", "St. Lucia": "LC",
    "St. Kitts and Nevis": "KN", "St. Vincent and the Grenadines": "VC", "Eswatini": "SZ",
    "Naoero": "NR", "Kosovo": "XK", "Hong Kong": "HK", "Macau": "MO", "United Kingdom": "GB",
    "United States of America": "US", "United States": "US", "North Macedonia": "MK",
    "Cape Verde": "CV", "Timor-Leste": "TL", "Northern Cyprus": "XN",
}

COUNTRY_NAMES = {c.alpha_2: getattr(c, "common_name", None) or c.name for c in pycountry.countries}
COUNTRY_NAMES.update({"XK": "Kosovo", "TW": "Taiwan", "KR": "South Korea", "KP": "North Korea",
                      "RU": "Russia", "IR": "Iran", "SY": "Syria", "VN": "Vietnam", "LA": "Laos",
                      "MD": "Moldova", "BO": "Bolivia", "VE": "Venezuela", "TZ": "Tanzania",
                      "PS": "Palestine", "CD": "DR Congo", "CG": "Republic of the Congo",
                      "CI": "Côte d'Ivoire", "FM": "Micronesia", "VA": "Vatican City",
                      "MK": "North Macedonia", "BN": "Brunei", "CZ": "Czechia", "TR": "Türkiye",
                      "GB": "United Kingdom", "US": "United States", "HK": "Hong Kong (SAR passport)",
                      "MO": "Macau (SAR passport)", "SZ": "Eswatini", "CV": "Cabo Verde", "TL": "Timor-Leste"})
# Territories without their own passports are left out of the nationality picker.
SKIP = {"AQ", "BV", "HM", "UM", "TF", "IO", "AX", "BQ", "CX", "CC", "GF", "GP", "MQ", "YT", "RE",
        "BL", "MF", "PM", "SJ", "WF", "NC", "PF", "EH", "GS", "NF", "TK", "NU", "CK", "PN", "SH",
        "FK", "GI", "MS", "AI", "VG", "KY", "TC", "AS", "GU", "MP", "PR", "VI", "GL", "FO", "AW",
        "CW", "SX", "GG", "JE", "IM"}


def code(name: str) -> str:
    name = name.strip()
    if name in ALIASES:
        return ALIASES[name]
    try:
        return pycountry.countries.lookup(name).alpha_2
    except LookupError:
        raise SystemExit(f"Unknown country name: {name!r}")


def codes(text: str) -> list[str]:
    return sorted({code(n) for n in text.split(",") if n.strip()})


SCHENGEN_COMMON = codes("Afghanistan, Bangladesh, Democratic Republic of the Congo, Eritrea, Ethiopia, Ghana, Iran, Iraq, Nigeria, Pakistan, Somalia, Sri Lanka")
# The UK residence permit exemption is national: France-Visas and NetherlandsWorldwide list it, but the EU-wide
# rules (Visa Code Art. 3(5)) and the German Federal Foreign Office do not (checked 1 Jan 2027).
UK_PERMIT = "A UK residence permit (a UK visa does not count)"
SCHENGEN_EXEMPT = [
    "A valid Schengen visa (type C or D) or residence permit from any Schengen country",
    "A valid visa or residence permit from Ireland, Cyprus, Bulgaria or Romania",
    "A valid US, Canadian or Japanese visa, or a US green card, Canadian PR card or Japanese residence card",
    UK_PERMIT,
    "Being the family member of an EU, EEA or Swiss citizen, or holding a diplomatic passport",
]
SCHENGEN_RULES = "You only qualify for airside transit if you stay in the international area and fly on to a non-Schengen country. Connecting at two Schengen airports, or flying on to a Schengen country, needs a Schengen visa."

UK_DATV = codes("Afghanistan, Albania, Algeria, Angola, Bangladesh, Belarus, Botswana, Burundi, Cameroon, China, Colombia, Congo, Congo Dem. Republic, Dominica, Egypt, El Salvador, Eritrea, Eswatini, Ethiopia, Gambia, Georgia, Ghana, Guinea, Guinea-Bissau, Honduras, India, Iran, Iraq, Ivory Coast, Jamaica, Jordan, Kenya, Kosovo, Lebanon, Lesotho, Liberia, Libya, Malawi, Moldova, Mongolia, Myanmar, Namibia, Naoero, Nepal, Nicaragua, Nigeria, North Macedonia, Pakistan, Palestine, Russia, Rwanda, Senegal, Serbia, Sierra Leone, Somalia, South Africa, South Sudan, Sri Lanka, St Lucia, Sudan, Syria, Tanzania, Timor-Leste, Trinidad and Tobago, Turkey, Uganda, Venezuela, Vanuatu, Vietnam, Yemen, Zimbabwe")

US_VWP = codes("Andorra, Australia, Austria, Belgium, Brunei, Chile, Croatia, Czech Republic, Denmark, Estonia, Finland, France, Germany, Greece, Hungary, Iceland, Ireland, Israel, Italy, Japan, Latvia, Liechtenstein, Lithuania, Luxembourg, Malta, Monaco, Netherlands, New Zealand, Norway, Poland, Portugal, Qatar, San Marino, Singapore, Slovakia, Slovenia, South Korea, Spain, Sweden, Switzerland, Taiwan, United Kingdom")

CA_ETA = codes("Andorra, Australia, Austria, Bahamas, Barbados, Belgium, Brunei, Bulgaria, Chile, Croatia, Cyprus, Czech Republic, Denmark, Estonia, Finland, France, Germany, Greece, Hong Kong, Hungary, Iceland, Ireland, Israel, Italy, Japan, Latvia, Liechtenstein, Lithuania, Luxembourg, Malta, Monaco, Netherlands, New Zealand, Norway, Papua New Guinea, Poland, Portugal, Qatar, South Korea, Romania, Samoa, San Marino, Singapore, Slovakia, Slovenia, Solomon Islands, Spain, Sweden, Switzerland, Taiwan, United Arab Emirates, Vatican, United Kingdom")
CA_ETA_CONDITIONAL = codes("Antigua and Barbuda, Argentina, Brazil, Costa Rica, Indonesia, Malaysia, Mexico, Morocco, Panama, Philippines, St. Kitts and Nevis, St. Lucia, St. Vincent and the Grenadines, Seychelles, Thailand, Trinidad and Tobago, Uruguay")
CA_TWOV = codes("China, Indonesia, Philippines, Thailand, Taiwan")

AU_TWOV = codes("Andorra, Argentina, Austria, Belgium, Brunei, Bulgaria, Canada, Chile, Croatia, Cyprus, Czech Republic, Denmark, Estonia, Federated States of Micronesia, Fiji, Finland, France, Germany, Greece, Hungary, Iceland, Indonesia, Ireland, Italy, Japan, Kiribati, Latvia, Liechtenstein, Lithuania, Luxembourg, Malaysia, Malta, Marshall Islands, Mexico, Monaco, Nauru, Netherlands, New Zealand, Norway, Oman, Palau, Papua New Guinea, Philippines, Poland, Portugal, Qatar, Romania, Samoa, San Marino, Singapore, Slovakia, Slovenia, Solomon Islands, South Africa, South Korea, Spain, Sweden, Switzerland, Thailand, Tonga, Tuvalu, United Arab Emirates, United Kingdom, United States of America, Uruguay, Vanuatu, Vatican, Hong Kong, Taiwan")

NZ_TRANSIT_WAIVER = codes("Bahamas, Bermuda, Bolivia, China, Colombia, Costa Rica, Ecuador, Federated States of Micronesia, Fiji, Indonesia, Kiribati, Nauru, Palau, Panama, Papua New Guinea, Paraguay, Peru, Philippines, Republic of the Marshall Islands, Samoa, Solomon Islands, Thailand, Tonga, Tuvalu, Vanuatu, Venezuela")
NZ_VISA_WAIVER = codes("Andorra, Argentina, Austria, Bahrain, Belgium, Brazil, Brunei, Bulgaria, Canada, Chile, Croatia, Cyprus, Czech Republic, Denmark, Estonia, Finland, France, Germany, Greece, Hong Kong, Hungary, Iceland, Ireland, Israel, Italy, Japan, South Korea, Latvia, Liechtenstein, Lithuania, Luxembourg, Macau, Malaysia, Malta, Mauritius, Mexico, Monaco, Netherlands, Norway, Oman, Poland, Portugal, Qatar, Romania, San Marino, Saudi Arabia, Seychelles, Singapore, Slovak Republic, Slovenia, Spain, Sweden, Switzerland, Taiwan, United Arab Emirates, United States of America, Uruguay, Vatican City, United Kingdom")

HK_AIRSIDE_VISA = codes("Afghanistan, Central African Republic, Congo (DR), Côte d'Ivoire, Eritrea, Eswatini, Gambia, Guinea-Bissau, Iran, Iraq, Korea (DPR), Liberia, Libya, Nigeria, Sierra Leone, Somalia, South Sudan, Sudan, Syria, Yemen, Angola, Bangladesh, Burundi, Cameroon, Congo (Republic of), Ethiopia, Ghana, Rwanda, Sri Lanka, Togo, Pakistan")

TR_ETRANSIT = codes("Afghanistan, Burkina Faso, Cameroon, Chad, Guinea, India, Mauritania, Nepal, Somalia, Yemen")

CHECKED = "2027-01-01"


def schengen(hub_id, label, airports, national, sources, extra_note=None, uk_permit=False):
    return {
        "id": hub_id, "label": label, "airports": airports, "kind": "list",
        "airsideVisa": sorted(set(SCHENGEN_COMMON) | set(national)),
        "visaName": "airport transit visa (Schengen type A)",
        "exemptions": [e for e in SCHENGEN_EXEMPT if uk_permit or e != UK_PERMIT],
        "conditions": [SCHENGEN_RULES] + ([extra_note] if extra_note else []),
        "landside": "To leave the airport, change airports or collect bags you need whatever the country requires for entry (a Schengen visa for most visa-required nationalities).",
        "sources": sources, "checked": CHECKED,
    }


hubs = [
    {
        "id": "uk", "label": "United Kingdom (London Heathrow, Manchester)", "airports": "LHR, MAN", "kind": "list",
        "airsideVisa": UK_DATV, "visaName": "Direct Airside Transit Visa (DATV)",
        "exemptions": [
            "A valid visa for Australia, Canada, New Zealand or the USA (or one used in the last 6 months on the same trip)",
            "A permanent residence permit from Australia, Canada, New Zealand or the USA (including a US green card)",
            "An EEA or Swiss residence permit, or an EEA or Swiss category D visa",
            "Diplomatic or service passport holders of some countries",
        ],
        "conditions": [
            "Airside transit means arriving and leaving by air, with an onward flight from the same airport, without passing UK border control. You can't transit airside to Ireland.",
            "Visa-free nationalities who stay airside don't need an ETA. If you pass through UK border control, ETA or visa rules for entry apply.",
        ],
        "landside": "Passing through UK border control (to change airports or collect bags) needs a Visitor in Transit visa if you're a visa national, or an ETA if you're from an ETA country.",
        "sources": [
            {"label": "GOV.UK: UK visa requirements for international carriers", "url": "https://www.gov.uk/government/publications/uk-visa-requirements-list-for-carriers/uk-visa-requirements-for-international-carriers"},
            {"label": "GOV.UK: Visa to pass through the UK in transit", "url": "https://www.gov.uk/transit-visa"},
        ], "checked": CHECKED,
    },
    schengen("germany", "Germany (Frankfurt, Munich, Berlin, Düsseldorf, Hamburg)", "FRA, MUC, BER, DUS, HAM",
             codes("Cuba, Jordan, Lebanon, Mali, South Sudan, Sudan, Syria, Turkey"),
             [{"label": "Federal Foreign Office: Transit at a German airport", "url": "https://www.auswaertiges-amt.de/en/visa-service/buergerservice/faq/33-transit-606710"},
              {"label": "EU Visa Code Handbook, Annex 7B (national lists)", "url": "https://home-affairs.ec.europa.eu/policies/schengen/visa-policy_en"}],
             "Only Frankfurt, Munich, Berlin Brandenburg, Düsseldorf and Hamburg have international transit areas. Jordanians with a visa for Australia, Israel or New Zealand who connect within 12 hours are exempt."),
    schengen("netherlands", "Netherlands (Amsterdam Schiphol)", "AMS",
             codes("Central African Republic, Chad, Cuba, Guinea, Guinea-Bissau, Mauritania, Nepal, Senegal, Sierra Leone, South Sudan, Sudan, Syria, Turkey, Yemen"),
             [{"label": "Netherlands Worldwide: Airport transit visa", "url": "https://www.netherlandsworldwide.nl/visa-the-netherlands/visa-required-transit-netherlands"},
              {"label": "EU Visa Code Handbook, Annex 7B (national lists)", "url": "https://home-affairs.ec.europa.eu/policies/schengen/visa-policy_en"}],
             uk_permit=True),
    schengen("france", "France (Paris Charles de Gaulle)", "CDG, ORY",
             codes("Angola, Bolivia, Cameroon, Central African Republic, Chad, Republic of the Congo, Côte d'Ivoire, Cuba, Dominican Republic, Guinea, Haiti, Mali, Mauritania, Nepal, Philippines, Russia, Senegal, Sierra Leone, South Sudan, Sudan, Syria, Togo, Turkey, Uzbekistan"),
             [{"label": "France-Visas: Airport transit visa", "url": "https://france-visas.gouv.fr/en/airport-transit-visa"},
              {"label": "EU Visa Code Handbook, Annex 7B (national lists)", "url": "https://home-affairs.ec.europa.eu/policies/schengen/visa-policy_en"}],
             "Russian citizens only need it when arriving from Armenia, Azerbaijan, Georgia, Ukraine, Belarus, Moldova, Türkiye or Egypt, and Filipino seafarers with a seafarer's ID are exempt. Paris Orly has limited airside connections, so check with your airline.",
             uk_permit=True),
    schengen("schengen", "Other Schengen airports (Rome, Madrid, Zurich, Vienna, etc.)", "FCO, MAD, ZRH, VIE and others", [],
             [{"label": "European Commission: Visa policy (airport transit visa lists)", "url": "https://home-affairs.ec.europa.eu/policies/schengen/visa-policy_en"}],
             "This uses the common EU list only. Spain, Italy, Switzerland, Austria and other countries add their own nationalities, so check that country's list too."),
    {
        "id": "usa", "label": "United States (any airport)", "airports": "JFK, LAX, SFO, ORD and others", "kind": "usa",
        "vwp": US_VWP, "visaFree": ["CA", "BM"],
        "conditions": ["The US has no airside transit area, so every connecting passenger goes through US immigration, even on a short layover."],
        "sources": [
            {"label": "US State Department: Transit visa", "url": "https://travel.state.gov/content/travel/en/us-visas/other-visa-categories/transit.html"},
            {"label": "US State Department: Visa Waiver Program", "url": "https://travel.state.gov/content/travel/en/us-visas/tourism-visit/visa-waiver-program.html"},
        ], "checked": CHECKED,
    },
    {
        "id": "canada", "label": "Canada (Toronto, Vancouver, Montréal, Calgary)", "airports": "YYZ, YVR, YUL, YYC", "kind": "canada",
        "eta": CA_ETA, "etaConditional": CA_ETA_CONDITIONAL, "twov": CA_TWOV,
        "conditions": ["A Canadian transit visa covers connections of 48 hours or less between two international flights."],
        "sources": [
            {"label": "IRCC: Transit through Canada", "url": "https://www.canada.ca/en/immigration-refugees-citizenship/services/visit-canada/transit.html"},
            {"label": "IRCC: Entry requirements by country", "url": "https://www.canada.ca/en/immigration-refugees-citizenship/services/visit-canada/entry-requirements-country.html"},
            {"label": "IRCC: Transit Without Visa Program", "url": "https://www.canada.ca/en/immigration-refugees-citizenship/services/visit-canada/transit/without-visa/eligibility.html"},
        ], "checked": CHECKED,
    },
    {
        "id": "australia", "label": "Australia (Sydney, Melbourne, Brisbane, Perth)", "airports": "SYD, MEL, BNE, PER", "kind": "australia",
        "twov": AU_TWOV,
        "conditions": [
            "Transit without a visa needs all of these: arrive by air, a confirmed onward flight to a third country within 8 hours, documents for your destination, and staying in the transit lounge without clearing immigration.",
            "Some Australian airports have limited transit facilities, so you may have to clear immigration and need a visa anyway.",
        ],
        "sources": [
            {"label": "Home Affairs: Transit without visa", "url": "https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/transit-771/travellers-eligible-to-transit-without-visa"},
            {"label": "Home Affairs: Transit visa (subclass 771)", "url": "https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/transit-771"},
        ], "checked": CHECKED,
    },
    {
        "id": "newzealand", "label": "New Zealand (Auckland)", "airports": "AKL", "kind": "newzealand",
        "transitWaiver": NZ_TRANSIT_WAIVER, "visaWaiver": NZ_VISA_WAIVER,
        "conditions": [
            "Auckland is the only New Zealand airport where you can transit. You must stay in the transit area for no more than 24 hours.",
            "Passengers travelling to or from Australia can usually transit with an NZeTA instead of a transit visa.",
        ],
        "sources": [
            {"label": "Immigration NZ: Transit visa", "url": "https://www.immigration.govt.nz/new-zealand-visas/visas/visa/transit-visa"},
            {"label": "Immigration NZ: Transit visa waiver countries", "url": "https://www.immigration.govt.nz/visit/transiting-through-new-zealand/transit-visa-waiver-countries-and-territories/"},
        ], "checked": CHECKED,
    },
    {
        "id": "uae", "label": "United Arab Emirates (Dubai, Abu Dhabi)", "airports": "DXB, AUH", "kind": "open",
        "headline": "No visa needed if you stay in the transit area.",
        "conditions": [
            "Your onward flight must leave from the same airport. Connecting between Dubai International (DXB) and Al Maktoum (DWC) means entering the UAE.",
            "To leave the airport, you need visa-free entry, a visa on arrival, or a 48 or 96 hour transit visa arranged through a UAE airline.",
        ],
        "sources": [{"label": "UAE Government portal: Transit visa", "url": "https://u.ae/en/information-and-services/visa-and-emirates-id/transit-visa"}], "checked": CHECKED,
    },
    {
        "id": "qatar", "label": "Qatar (Doha Hamad)", "airports": "DOH", "kind": "open",
        "headline": "No visa needed if you stay in the transit area.",
        "conditions": ["To leave the airport on a layover, check Visit Qatar: many nationalities enter visa-free, and Qatar Airways passengers can get a transit visa for up to 96 hours."],
        "sources": [{"label": "Visit Qatar: Visas", "url": "https://visitqatar.com/intl-en/plan-your-trip/visas"}], "checked": CHECKED,
    },
    {
        "id": "singapore", "label": "Singapore (Changi)", "airports": "SIN", "kind": "open",
        "headline": "No visa needed if you stay in the transit area.",
        "conditions": [
            "You need your onward boarding pass, or be able to get it at a transfer desk inside the transit area.",
            "Most low-cost connections, separate tickets and a visit to Jewel mean clearing immigration, where Singapore's entry rules apply.",
        ],
        "sources": [{"label": "ICA Singapore: Transiting through Singapore", "url": "https://www.ica.gov.sg/enter-transit-depart/transiting-singapore"}], "checked": CHECKED,
    },
    {
        "id": "hongkong", "label": "Hong Kong", "airports": "HKG", "kind": "list",
        "airsideVisa": HK_AIRSIDE_VISA, "visaName": "Hong Kong visa (needed even for airside transit)",
        "exemptions": ["Diplomatic and official passport holders of some listed countries"],
        "conditions": ["Other nationalities can transit airside without a visa as long as they stay in the airport transit area."],
        "landside": "Leaving the transit area means entering Hong Kong, where Hong Kong's entry rules apply.",
        "sources": [{"label": "Hong Kong Immigration Department: Visit and transit visas", "url": "https://www.immd.gov.hk/eng/services/visas/visit-transit/visit-visa-entry-permit.html"}], "checked": CHECKED,
    },
    {
        "id": "turkey", "label": "Türkiye (Istanbul)", "airports": "IST, SAW", "kind": "open",
        "headline": "Usually no visa if you stay in the transit area.",
        "exceptions": {"codes": TR_ETRANSIT, "text": "If you're flying on to Mexico, Panama, Colombia or Venezuela through Istanbul Airport, you need a free electronic airport transit visa from evisa.gov.tr before you travel."},
        "conditions": ["Connecting between Istanbul Airport (IST) and Sabiha Gökçen (SAW) means entering Türkiye."],
        "sources": [{"label": "Republic of Türkiye e-Visa", "url": "https://www.evisa.gov.tr/en/"}], "checked": CHECKED,
    },
    {
        "id": "malaysia", "label": "Malaysia (Kuala Lumpur)", "airports": "KUL", "kind": "open",
        "headline": "No visa needed if you stay in the transit area for under 24 hours.",
        "conditions": ["KLIA (Terminal 1) and KLIA2 are separate. Moving between them, or a self-transfer on AirAsia, means clearing immigration, where Malaysia's entry rules apply."],
        "sources": [{"label": "Immigration Department of Malaysia", "url": "https://www.imi.gov.my/"}], "checked": CHECKED,
    },
    {
        "id": "thailand", "label": "Thailand (Bangkok)", "airports": "BKK, DMK", "kind": "open",
        "headline": "No visa needed if you stay in the transit area for under 12 hours.",
        "conditions": ["Longer layovers, or connecting between Suvarnabhumi (BKK) and Don Mueang (DMK), mean entering Thailand under its entry rules (or a transit visa)."],
        "sources": [{"label": "Ministry of Foreign Affairs of Thailand: Transit visa", "url": "https://image.mfa.go.th/mfa/0/n3gTFT2TOE/Visa_Requirements/Transit_Visa_(TS).pdf"}], "checked": CHECKED,
    },
    {
        "id": "china", "label": "China (Beijing, Shanghai, Guangzhou)", "airports": "PEK, PKX, PVG, CAN", "kind": "open",
        "headline": "No visa needed for a direct transit of up to 24 hours, staying in the airport.",
        "conditions": [
            "The 24-hour rule needs a confirmed onward ticket to a third country or region.",
            "Citizens of 57 countries can also leave the airport for up to 240 hours (10 days) under the visa-free transit policy, through 65 designated ports.",
        ],
        "sources": [{"label": "National Immigration Administration: Visa-free transit policies", "url": "https://en.nia.gov.cn/n147418/n147463/c183412/content.html"}], "checked": CHECKED,
    },
    {
        "id": "japan", "label": "Japan (Tokyo Narita, Haneda, Osaka)", "airports": "NRT, HND, KIX", "kind": "open",
        "headline": "No visa needed if you stay in the transit area with a same-day connection.",
        "conditions": ["Leaving the airport, even for a few hours, needs a visa unless your nationality is visa-exempt for Japan."],
        "sources": [{"label": "Embassy of Japan: Visa Q&A (transit)", "url": "https://www.hk.emb-japan.go.jp/itpr_en/visa_Q_A.html"}], "checked": CHECKED,
    },
]

countries = sorted(
    ({"code": c, "name": n} for c, n in COUNTRY_NAMES.items() if c not in SKIP and c != "XN"),
    key=lambda x: x["name"],
)
out = {"checked": CHECKED, "countries": countries, "hubs": hubs}
path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "data", "transitRules.json")
import os
os.makedirs(os.path.dirname(path), exist_ok=True)
json.dump(out, open(path, "w"), ensure_ascii=False, indent=1)
print(len(countries), "countries,", len(hubs), "hubs; UK DATV", len(UK_DATV), "AU TWOV", len(AU_TWOV), "NZ VW", len(NZ_VISA_WAIVER))
