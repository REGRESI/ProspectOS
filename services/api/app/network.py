"""Career network analysis for the user's own LinkedIn connections export.

Input is the official LinkedIn data export (Connections.csv, optionally inside the
export ZIP). Nothing is scraped and nothing is stored: the file is parsed in memory,
classified with deterministic rules and returned to the caller.
"""

import csv
import hashlib
import io
import re
import unicodedata
import zipfile
from datetime import date

from fastapi import HTTPException

from app.imports import normalize_url

MAX_UPLOAD = 10 * 1024 * 1024
MAX_ROWS = 30000

SECTORS = {
    "wealth": "Vermögensverwaltung & Private Banking",
    "pe_vc": "Private Equity & Venture Capital",
    "ib": "Investment Banking & M&A",
    "asset_management": "Asset Management & Fonds",
    "consulting": "Unternehmensberatung",
    "big4": "Big Four & Wirtschaftsprüfung",
    "bank": "Banken",
    "finance_other": "Versicherung, Fintech & Finanzmarkt",
    "other": "Sonstige",
}
SECTOR_POINTS = {
    "wealth": 45,
    "pe_vc": 42,
    "ib": 42,
    "asset_management": 38,
    "consulting": 34,
    "big4": 30,
    "bank": 24,
    "finance_other": 16,
    "other": 0,
}
SENIORITY = {
    "executive": "Geschäftsführung / Partner",
    "senior": "Führungskraft",
    "professional": "Professional",
    "student": "Student / Praktikant",
    "unknown": "Unbekannt",
}
SENIORITY_POINTS = {
    "executive": 30,
    "senior": 26,
    "professional": 18,
    "student": 20,
    "unknown": 6,
}


def norm(value):
    """Lowercase, fold umlauts and accents so rules match 'Vermögen' and 'Vermoegen'."""
    text = (value or "").lower()
    for src, dst in (("ä", "ae"), ("ö", "oe"), ("ü", "ue"), ("ß", "ss")):
        text = text.replace(src, dst)
    text = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in text if not unicodedata.combining(ch))


def w(*terms):
    """Whole-word alternatives, e.g. 'ey' must not match 'Meyer'."""
    return r"(?<![a-z0-9])(?:" + "|".join(terms) + r")(?![a-z0-9])"


def s(*terms):
    """Substring alternatives for German compound stems."""
    return "(?:" + "|".join(terms) + ")"


# Order matters: the first matching sector wins. Brand names are checked before
# generic words, so "KPMG Corporate Finance" stays Big Four and "Bain Capital" is PE.
COMPANY_RULES = [
    (
        "pe_vc",
        [
            w(r"bain capital", r"kkr", r"blackstone", r"eqt", r"carlyle", r"permira", r"cvc"),
            w(r"apax", r"advent international", r"triton", r"cinven", r"hg ?capital", r"ardian"),
            w(r"partners group", r"dbag", r"deutsche beteiligungs ag", r"aurelius", r"capiton"),
            w(r"afinum", r"auctus", r"paragon partners", r"equistone", r"waterland", r"ufenau"),
            w(r"gimv", r"hannover finanz", r"high-tech gruenderfonds", r"htgf", r"earlybird"),
            w(r"project a", r"cherry ventures", r"lakestar", r"hv capital", r"speedinvest"),
            w(r"point nine", r"la famiglia", r"holtzbrinck ventures", r"aquila capital"),
            w(r"bregal", r"emeram", r"odewald", r"quadriga capital", r"steadfast capital"),
            w(
                r"warburg pincus",
                r"tpg",
                r"silver lake",
                r"general atlantic",
                r"hellman & friedman",
            ),
        ],
        [
            s(r"private equity", r"venture capital", r"beteiligungsgesellschaft"),
            w(r"ventures", r"capital partners", r"equity partners", r"vc"),
        ],
    ),
    (
        "ib",
        [
            w(r"goldman sachs", r"j\.? ?p\.? ?morgan", r"jpmorgan", r"morgan stanley"),
            w(r"bank of america", r"bofa", r"citi", r"citigroup", r"citibank", r"barclays"),
            w(r"rothschild", r"rothschild & co", r"lazard", r"evercore", r"moelis", r"perella"),
            w(r"pjt partners", r"centerview", r"houlihan lokey", r"lincoln international"),
            w(r"jefferies", r"nomura", r"macquarie", r"oaklins", r"clearwater international"),
            w(r"alantra", r"dc advisory", r"imap", r"carlsquare", r"gca altium", r"baird"),
            w(r"mizuho", r"william blair", r"canaccord", r"stifel", r"greenhill", r"guggenheim"),
        ],
        [s(r"corporate finance", r"investment bank", r"m&a advisory", r"mergers")],
    ),
    (
        "consulting",
        [
            w(r"mckinsey", r"mckinsey & company", r"boston consulting group", r"bcg"),
            w(r"bain & company", r"bain", r"roland berger", r"oliver wyman", r"kearney"),
            w(r"arthur d\. little", r"strategy&", r"simon-kucher", r"simon kucher", r"horvath"),
            w(r"zeb", r"porsche consulting", r"capgemini invent", r"accenture", r"q_perior"),
            w(r"berylls", r"struktur management partner", r"mhp", r"camelot", r"fti consulting"),
            w(r"alvarez & marsal", r"alixpartners", r"management consulting"),
        ],
        [s(r"unternehmensberatung", r"strategieberatung", r"managementberatung", r"consulting")],
    ),
    (
        "big4",
        [
            w(r"kpmg", r"pwc", r"pricewaterhousecoopers", r"ey", r"ernst & young", r"deloitte"),
            w(r"bdo", r"grant thornton", r"forvis mazars", r"mazars", r"baker tilly"),
            w(r"ebner stolz", r"roedl & partner", r"roedl", r"rsm", r"warth & klein"),
        ],
        [s(r"wirtschaftspruefung", r"steuerberatung")],
    ),
    (
        "wealth",
        [
            w(r"berenberg", r"metzler", r"hauck aufhaeuser", r"hauck & aufhaeuser", r"warburg"),
            w(r"bethmann", r"merck finck", r"donner & reuschel", r"lgt", r"julius baer"),
            w(r"ubs", r"pictet", r"lombard odier", r"vontobel", r"safra sarasin", r"quirin"),
            w(r"mlp", r"flossbach von storch", r"feri", r"tresides", r"azemos", r"vz"),
            w(r"vermoegenszentrum", r"sutor", r"weberbank", r"degussa bank", r"fuerst fugger"),
        ],
        [
            s(r"vermoegensverwalt", r"vermoegensmanagement", r"vermoegensberat", r"wealth"),
            s(r"private bank", r"privatbank", r"bankhaus", r"family office", r"finanzberatung"),
        ],
    ),
    (
        "asset_management",
        [
            w(r"dws", r"allianz global investors", r"union investment", r"deka", r"blackrock"),
            w(r"amundi", r"pimco", r"fidelity", r"vanguard", r"invesco", r"schroders"),
            w(r"universal-investment", r"universal investment", r"hansainvest", r"ampega"),
            w(r"meag", r"helaba invest", r"acatis", r"dje kapital"),
        ],
        [
            s(r"asset management", r"investment management", r"kapitalverwaltung"),
            s(r"fondsgesellschaft", r"capital management", r"fund management"),
            w(r"kvg", r"investments"),
        ],
    ),
    (
        "bank",
        [
            w(r"deutsche bank", r"commerzbank", r"dz bank", r"lbbw", r"helaba", r"bayernlb"),
            w(r"nord/lb", r"nordlb", r"kfw", r"ing", r"ing-diba", r"comdirect", r"consorsbank"),
            w(r"dkb", r"postbank", r"targobank", r"santander", r"hypovereinsbank", r"unicredit"),
            w(r"bnp paribas", r"societe generale", r"hsbc", r"credit suisse", r"natixis"),
            w(r"bundesbank", r"ezb", r"ecb", r"europaeische zentralbank", r"oldenburgische"),
        ],
        [
            s(r"sparkasse", r"volksbank", r"raiffeisenbank", r"landesbank", r"genossenschaftsbank"),
            w(r"vr bank", r"vr-bank", r"psd bank", r"sparda-bank", r"sparda bank", r"bank"),
        ],
    ),
    (
        "finance_other",
        [
            w(r"allianz", r"axa", r"generali", r"munich re", r"hannover re", r"talanx", r"ergo"),
            w(r"signal iduna", r"r\+v", r"debeka", r"swiss life", r"zurich insurance", r"hdi"),
            w(r"gothaer", r"deutsche boerse", r"boerse stuttgart", r"bafin", r"bloomberg"),
            w(r"lseg", r"refinitiv", r"msci", r"moody's", r"moodys", r"s&p global", r"fitch"),
            w(r"scope ratings", r"trade republic", r"scalable capital", r"n26", r"raisin"),
        ],
        [s(r"versicherung", r"fintech", r"finanzdienstleist")],
    ),
]

# Applied to the job title. Strong finance roles override the employer sector for
# banks and generalists, e.g. "Private Banker" at Deutsche Bank counts as wealth.
ROLE_RULES = [
    ("pe_vc", [s(r"private equity", r"venture capital"), w(r"pe", r"vc")]),
    (
        "ib",
        [
            s(r"investment bank", r"corporate finance", r"mergers", r"leveraged finance"),
            s(r"capital markets", r"kapitalmarkt"),
            w(r"m&a", r"m & a", r"ecm", r"dcm", r"coverage"),
        ],
    ),
    (
        "wealth",
        [
            s(r"wealth", r"private bank", r"vermoegensverwalt", r"vermoegensberat"),
            s(r"vermoegensmanag", r"family office", r"anlageberat", r"relationship manager"),
            s(r"private client", r"privatkunden(?:betreuer|berater)?.*(?:vermoegen|premium)"),
            s(r"portfoliomanag", r"portfolio manag", r"finanzberater", r"financial advisor"),
        ],
    ),
    ("asset_management", [s(r"asset manag", r"fondsmanag", r"fund manag", r"investment analyst")]),
    (
        "consulting",
        [s(r"management consult", r"strategy consult", r"unternehmensberat", r"strategieberat")],
    ),
    ("big4", [s(r"wirtschaftspruef", r"steuerberat", r"auditor", r"tax advis")]),
]
ROLE_OVERRIDABLE = {"bank", "ib", "wealth", "asset_management", "finance_other", None}
SPECIALIST = ("wealth", "ib", "pe_vc", "asset_management")

SENIORITY_RULES = [
    (
        "executive",
        [
            w(r"ceo", r"cfo", r"coo", r"cio", r"cto", r"founder", r"co-founder", r"gruender"),
            w(
                r"mitgruender",
                r"inhaber",
                r"inhaberin",
                r"owner",
                r"vorstand",
                r"vorstandsmitglied",
            ),
            s(r"geschaeftsfuehr", r"geschaeftsleitung", r"managing director", r"managing partner"),
            w(r"partner", r"partnerin", r"head of", r"bereichsleiter", r"bereichsleiterin"),
            w(
                r"(?<!vice )president",
                r"chairman",
                r"generalbevollmaechtigter",
                r"niederlassungsleiter",
            ),
        ],
    ),
    (
        "senior",
        [
            w(r"director", r"direktor", r"direktorin", r"vice president", r"vp", r"svp", r"avp"),
            w(
                r"principal",
                r"senior manager",
                r"engagement manager",
                r"teamleiter",
                r"teamleiterin",
            ),
            w(r"abteilungsleiter", r"abteilungsleiterin", r"filialdirektor", r"prokurist"),
            w(r"team lead", r"gruppenleiter", r"gruppenleiterin", r"filialleiter"),
        ],
    ),
    (
        "student",
        [
            s(r"werkstudent", r"working student", r"praktikant", r"auszubildend"),
            w(r"intern", r"internship", r"student", r"studentin", r"trainee", r"azubi"),
            w(r"dualer student", r"duale studentin", r"student assistant", r"hiwi", r"tutor"),
        ],
    ),
    (
        "professional",
        [
            w(r"associate", r"analyst", r"analystin", r"consultant", r"beraterin", r"berater"),
            w(r"manager", r"managerin", r"specialist", r"spezialist", r"referent", r"referentin"),
            w(r"advisor", r"betreuer", r"betreuerin", r"sachbearbeiter", r"officer", r"banker"),
            s(r"berater", r"manager", r"analyst", r"engineer", r"entwickler", r"kaufm"),
        ],
    ),
]


def _compile(rules):
    return [(key, [re.compile(p) for p in patterns]) for key, patterns in rules]


_BRANDS = _compile([(key, brands) for key, brands, _ in COMPANY_RULES])
_GENERIC = _compile([(key, generic) for key, _, generic in COMPANY_RULES])
_ROLE = _compile(ROLE_RULES)
_SENIORITY = _compile(SENIORITY_RULES)


def _first(rules, text):
    if not text:
        return None
    for key, patterns in rules:
        if any(p.search(text) for p in patterns):
            return key
    return None


def classify(company, position):
    """Return (sector, seniority) for an employer and job title."""
    company_n, position_n = norm(company), norm(position)
    brand, generic = _first(_BRANDS, company_n), _first(_GENERIC, company_n)
    by_company = brand or generic
    if brand in ("bank", "finance_other") and generic in SPECIALIST:
        by_company = generic  # "Deutsche Bank Wealth Management" is wealth
    by_role = _first(_ROLE, position_n)
    if by_role and by_company in ROLE_OVERRIDABLE:
        # A generic bank keeps its own sector unless the role is a real finance track.
        if by_company is None or by_role in SPECIALIST:
            sector = by_role
        else:
            sector = by_company
    else:
        sector = by_company or "other"
    # "Finance Business Partner" is a job title, not a firm partner.
    title = re.sub(r"(business|vertriebs|sales|channel)[ -]?partner(in)?", " ", position_n)
    seniority = _first(_SENIORITY, title) or ("unknown" if not position_n else "professional")
    return sector, seniority


MONTHS = {
    "jan": 1,
    "feb": 2,
    "mar": 3,
    "maer": 3,
    "mrz": 3,
    "apr": 4,
    "may": 5,
    "mai": 5,
    "jun": 6,
    "jul": 7,
    "aug": 8,
    "sep": 9,
    "oct": 10,
    "okt": 10,
    "nov": 11,
    "dec": 12,
    "dez": 12,
}


def parse_date(value):
    """LinkedIn writes '02 Dec 2026'; re-saved files may use 12/02/2026 or 02.12.2026."""
    text = norm(value).strip().rstrip(".")
    if not text:
        return None
    try:
        m = re.fullmatch(r"(\d{1,2})\.? ?([a-z]{3})[a-z]*\.? (\d{4})", text)
        if m:
            return date(int(m[3]), MONTHS[m[2]], int(m[1]))
        m = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})", text)
        if m:
            return date(int(m[1]), int(m[2]), int(m[3]))
        m = re.fullmatch(r"(\d{1,2})\.(\d{1,2})\.(\d{4})", text)
        if m:
            return date(int(m[3]), int(m[2]), int(m[1]))
        m = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{4})", text)
        if m:
            return date(int(m[3]), int(m[1]), int(m[2]))
    except (KeyError, ValueError):
        return None
    return None


HEADER_ALIASES = {
    "first_name": ("first name", "vorname"),
    "last_name": ("last name", "nachname"),
    "linkedin_url": ("url", "profile url", "profil-url", "linkedin url"),
    "email": ("email address", "e-mail address", "e-mail-adresse", "email", "e-mail"),
    "company": ("company", "unternehmen", "firma"),
    "position": ("position", "job title", "titel", "jobtitel"),
    "connected_on": ("connected on", "verbunden am", "vernetzt am", "connected"),
}


def _decode(payload):
    if payload[:2] == b"PK":
        try:
            with zipfile.ZipFile(io.BytesIO(payload)) as archive:
                members = [
                    m for m in archive.infolist() if norm(m.filename).endswith("connections.csv")
                ]
                if not members:
                    raise HTTPException(
                        422, "Im ZIP fehlt Connections.csv. Bitte den LinkedIn-Export prüfen."
                    )
                if members[0].file_size > MAX_UPLOAD:
                    raise HTTPException(413, "Connections.csv ist größer als 10 MB.")
                payload = archive.read(members[0])
        except zipfile.BadZipFile:
            raise HTTPException(422, "ZIP-Datei ist beschädigt.") from None
    for encoding in ("utf-8-sig", "cp1252"):
        try:
            return payload.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise HTTPException(422, "Datei konnte nicht gelesen werden. Bitte als CSV exportieren.")


def _locate_header(lines, delimiter):
    for index, line in enumerate(lines[:25]):
        cells = [norm(c).strip() for c in next(csv.reader([line], delimiter=delimiter), [])]
        mapping = {}
        for key, aliases in HEADER_ALIASES.items():
            for pos, cell in enumerate(cells):
                if cell in aliases and key not in mapping:
                    mapping[key] = pos
        if "first_name" in mapping and ("company" in mapping or "position" in mapping):
            return index, mapping
    return None, None


def parse_connections(payload, today=None):
    if len(payload) > MAX_UPLOAD:
        raise HTTPException(413, "Datei darf höchstens 10 MB groß sein.")
    source = _decode(payload)
    lines = source.splitlines()
    for delimiter in (",", ";", "\t"):
        start, mapping = _locate_header(lines, delimiter)
        if start is not None:
            break
    else:
        raise HTTPException(
            422,
            "Keine LinkedIn-Kontaktliste erkannt. Erwartet wird Connections.csv aus dem "
            "LinkedIn-Datenexport mit den Spalten First Name, Last Name, Company, Position.",
        )
    today = today or date.today()
    reader = csv.reader(io.StringIO("\n".join(lines[start + 1 :])), delimiter=delimiter)
    rows, seen, skipped = [], set(), 0
    for raw in reader:
        if not any(cell.strip() for cell in raw):
            continue
        if len(rows) >= MAX_ROWS:
            raise HTTPException(422, f"Höchstens {MAX_ROWS} Kontakte pro Datei.")

        def cell(key, raw=raw):
            pos = mapping.get(key)
            value = raw[pos] if pos is not None and pos < len(raw) else ""
            return unicodedata.normalize("NFC", value.strip())[:300]

        first, last = cell("first_name"), cell("last_name")
        if not first and not last:
            skipped += 1
            continue
        try:
            url = normalize_url(cell("linkedin_url"))
        except ValueError:
            url = None
        company, position = cell("company"), cell("position")
        identity = url or norm(f"{first}|{last}|{company}")
        if identity in seen:
            skipped += 1
            continue
        seen.add(identity)
        connected = parse_date(cell("connected_on"))
        sector, seniority = classify(company, position)
        factors = [
            {"label": SECTORS[sector], "points": SECTOR_POINTS[sector]},
        ]
        seniority_points = SENIORITY_POINTS[seniority]
        if sector == "other":
            seniority_points //= 3
        factors.append({"label": SENIORITY[seniority], "points": seniority_points})
        if connected:
            age = (today - connected).days
            if age <= 365:
                factors.append({"label": "Vernetzt im letzten Jahr", "points": 12})
            elif age <= 3 * 365:
                factors.append({"label": "Vernetzt in den letzten 3 Jahren", "points": 6})
        email = cell("email")
        rows.append(
            {
                "id": hashlib.sha256(identity.encode()).hexdigest()[:16],
                "first_name": first,
                "last_name": last,
                "linkedin_url": url,
                "email": email if "@" in email else None,
                "company": company,
                "position": position,
                "connected_on": connected.isoformat() if connected else None,
                "sector": sector,
                "sector_label": SECTORS[sector],
                "seniority": seniority,
                "seniority_label": SENIORITY[seniority],
                "relevant": sector != "other",
                "score": min(100, sum(f["points"] for f in factors)),
                "factors": factors,
            }
        )
    if not rows:
        raise HTTPException(422, "Die Datei enthält keine Kontakte.")
    rows.sort(key=lambda r: (-r["score"], norm(r["company"]), norm(r["last_name"])))
    by_sector = {key: 0 for key in SECTORS}
    companies = {}
    for row in rows:
        by_sector[row["sector"]] += 1
        if row["relevant"] and row["company"]:
            entry = companies.setdefault(
                norm(row["company"]),
                {"company": row["company"], "sector": row["sector"], "count": 0},
            )
            entry["count"] += 1
    top = sorted(companies.values(), key=lambda c: (-c["count"], norm(c["company"])))[:30]
    return {
        "total": len(rows),
        "relevant": sum(r["relevant"] for r in rows),
        "skipped": skipped,
        "sectors": [
            {"key": key, "label": label, "count": by_sector[key]} for key, label in SECTORS.items()
        ],
        "top_companies": top,
        "rows": rows,
    }
