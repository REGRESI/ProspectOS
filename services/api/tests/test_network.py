"""Career network analysis. All people and profile URLs below are fictional."""

import io
import zipfile
from datetime import date

import pytest
from fastapi import HTTPException

from app.network import classify, parse_connections, parse_date

TODAY = date(2026, 12, 3)

# Mirrors the official LinkedIn export, including the notes preamble.
LINKEDIN_EXPORT = """Notes:
"When exporting your connection data, you may notice that some of the email addresses are missing. You will only see email addresses for connections who have allowed their connections to see or download their email address using this setting https://www.linkedin.com/psettings/privacy/email. You can learn more here https://www.linkedin.com/help/linkedin/answer/261"

First Name,Last Name,URL,Email Address,Company,Position,Connected On
Anna,Beispiel,https://www.linkedin.com/in/fictional-anna,,Fiktiv Vermögensverwaltung GmbH,Geschäftsführerin,15 Oct 2026
Ben,Muster,https://www.linkedin.com/in/fictional-ben,ben@example.test,Deutsche Bank,Private Banker,02 Jan 2021
Cara,Test,https://www.linkedin.com/in/fictional-cara,,McKinsey & Company,Werkstudentin,01 Mar 2025
Dirk,Demo,https://www.linkedin.com/in/fictional-dirk,,Fitnessstudio Beispiel,Trainer,05 May 2024
Eva,Probe,https://www.linkedin.com/in/fictional-eva,,"Rothschild & Co",Vice President,12 Nov 2026
Eva,Probe,https://www.linkedin.com/in/fictional-eva,,"Rothschild & Co",Vice President,12 Nov 2026
Finn,Fake,,,,,
,,,,,,
"""


def test_classify_examples():
    assert classify("Deutsche Bank", "Private Banker") == ("wealth", "professional")
    assert classify("Deutsche Bank", "Filialleiter") == ("bank", "senior")
    assert classify("KPMG Corporate Finance", "Partner") == ("big4", "executive")
    assert classify("Bain Capital", "Associate") == ("pe_vc", "professional")
    assert classify("Bain & Company", "Consultant") == ("consulting", "professional")
    assert classify("Goldman Sachs", "Vice President") == ("ib", "senior")
    assert classify("Commerzbank AG", "Werkstudent Corporate Finance") == ("ib", "student")
    assert classify("Meyer GmbH", "Intern") == ("other", "student")
    assert classify("SAP", "Finance Business Partner") == ("other", "professional")
    assert classify("", "Investment Banking Analyst") == ("ib", "professional")
    assert classify("Muster Vermoegensverwaltung", "") == ("wealth", "unknown")


def test_dates():
    assert parse_date("02 Dec 2026") == date(2026, 12, 2)
    assert parse_date("02 Dez. 2026") == date(2026, 12, 2)
    assert parse_date("12/02/2026") == date(2026, 12, 2)
    assert parse_date("02.12.2026") == date(2026, 12, 2)
    assert parse_date("2026-12-02") == date(2026, 12, 2)
    assert parse_date("gestern") is None
    assert parse_date("31 Feb 2026") is None


def test_official_export_with_notes():
    result = parse_connections(LINKEDIN_EXPORT.encode(), today=TODAY)
    assert result["total"] == 6
    assert result["skipped"] == 1  # duplicate Eva; the empty line is ignored
    assert result["relevant"] == 4
    by_name = {r["first_name"]: r for r in result["rows"]}
    assert by_name["Anna"]["sector"] == "wealth"
    assert by_name["Anna"]["seniority"] == "executive"
    assert by_name["Anna"]["connected_on"] == "2026-10-15"
    assert by_name["Ben"]["email"] == "ben@example.test"
    assert by_name["Eva"]["linkedin_url"] == "https://www.linkedin.com/in/fictional-eva"
    assert by_name["Finn"]["sector"] == "other"
    assert by_name["Finn"]["seniority"] == "unknown"
    assert result["rows"][0]["first_name"] == "Anna"  # wealth, executive, recent
    assert result["rows"][-1]["relevant"] is False
    sectors = {s["key"]: s["count"] for s in result["sectors"]}
    assert sectors["wealth"] == 2 and sectors["other"] == 2
    assert {c["company"] for c in result["top_companies"]} >= {"Deutsche Bank", "Rothschild & Co"}


def test_zip_and_excel_semicolon_cp1252():
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w") as z:
        z.writestr("Basic_LinkedInDataExport/Connections.csv", LINKEDIN_EXPORT)
        z.writestr("Basic_LinkedInDataExport/Profile.csv", "x")
    assert parse_connections(archive.getvalue(), today=TODAY)["total"] == 6
    excel = "Vorname;Nachname;URL;E-Mail-Adresse;Unternehmen;Position;Verbunden am\n"
    excel += "Jörg;Müller;;;Sparkasse Offenburg/Ortenau;Kundenberater;02.12.2026\n"
    result = parse_connections(excel.encode("cp1252"), today=TODAY)
    row = result["rows"][0]
    assert (row["first_name"], row["last_name"], row["sector"]) == ("Jörg", "Müller", "bank")
    assert row["connected_on"] == "2026-12-02"


def test_rejects_wrong_files():
    with pytest.raises(HTTPException) as err:
        parse_connections(b"Name,Stadt\nA,B\n")
    assert err.value.status_code == 422
    empty_zip = io.BytesIO()
    with zipfile.ZipFile(empty_zip, "w") as z:
        z.writestr("Profile.csv", "x")
    with pytest.raises(HTTPException):
        parse_connections(empty_zip.getvalue())
    with pytest.raises(HTTPException) as err:
        parse_connections(b"x" * (10 * 1024 * 1024 + 1))
    assert err.value.status_code == 413


def test_endpoint_scoped_and_not_stored(context, admin):
    c, (ws, other_ws, foreign), _ = context
    path = "/v1/workspaces/{}/network/analyze"
    files = {"file": ("Connections.csv", LINKEDIN_EXPORT.encode(), "text/csv")}
    response = c.post(path.format(ws), files=files)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 6 and "nichts gespeichert" in body["notice"]
    contacts = c.get(f"/v1/workspaces/{ws}/contacts").json()
    assert contacts["total"] == 0
    assert c.post(path.format(foreign), files=files).status_code == 404
    c.headers.pop("X-CSRF-Token")
    assert c.post(path.format(ws), files=files).status_code == 403


def test_endpoint_accepts_large_networks(context):
    c, (ws, *_), _ = context
    header = "First Name,Last Name,URL,Email Address,Company,Position,Connected On\n"
    lines = [
        f"Demo{i},Beispiel{i},https://www.linkedin.com/in/fictional-{i},,"
        f"Fiktiv Vermoegensverwaltung {i},Analyst,02 Dec 2026"
        for i in range(4000)
    ]
    payload = (header + "\n".join(lines)).encode()
    assert len(payload) > 256 * 1024  # above the default request body limit
    response = c.post(
        f"/v1/workspaces/{ws}/network/analyze",
        files={"file": ("Connections.csv", payload, "text/csv")},
    )
    assert response.status_code == 200, response.text
    assert response.json()["total"] == 4000
