"""Election Results backend: serves the research pages and a JSON API over MySQL."""
import csv
import decimal
import io
import logging
import os

import mysql.connector
from flask import Flask, Response, jsonify, request, send_from_directory
from mysql.connector import pooling

import config

BASE = os.path.dirname(os.path.abspath(__file__))
app = Flask(__name__, static_folder=os.path.join(BASE, "static"), static_url_path="/static")
logging.basicConfig(level=logging.INFO)
log = logging.getLogger("election")

_pool = None


def pool():
    global _pool
    if _pool is None:
        cfg = dict(host=config.DB_HOST, port=config.DB_PORT, user=config.DB_USER,
                   password=config.DB_PASSWORD, database=config.DB_NAME, use_pure=True,
                   charset="utf8mb4", autocommit=True)
        if os.environ.get("DB_SOCKET"):
            cfg["unix_socket"] = os.environ["DB_SOCKET"]
        _pool = pooling.MySQLConnectionPool(pool_name="election", pool_size=5, **cfg)
    return _pool


def clean(v):
    if isinstance(v, decimal.Decimal):
        return int(v) if v == v.to_integral_value() else float(v)
    return v


def query(sql, params=(), conn=None):
    """Run a SELECT and return a list of dicts (Decimals converted to numbers)."""
    own = conn is None
    c = conn or pool().get_connection()
    try:
        cur = c.cursor(dictionary=True)
        cur.execute(sql, params)
        rows = [{k: clean(v) for k, v in r.items()} for r in cur.fetchall()]
        cur.close()
        return rows
    finally:
        if own:
            c.close()


def one(sql, params=(), conn=None):
    rows = query(sql, params, conn)
    return rows[0] if rows else None


class ApiError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.message, self.status = message, status


@app.errorhandler(ApiError)
def api_error(e):
    return jsonify(error=e.message), e.status


@app.errorhandler(mysql.connector.Error)
def db_error(e):
    log.exception("database error")
    return jsonify(error="The database could not complete the request: %s" % e), 500


@app.errorhandler(404)
def not_found(e):
    return jsonify(error="Not found"), 404


# ------------------------------------------------------------------ helpers
PARTY_NAMES = {"IND": "Independent Candidates"}


def election_id():
    eid = request.args.get("election_id", type=int)
    if eid:
        return eid
    row = one("SELECT election_id FROM elections ORDER BY election_year DESC, election_id DESC LIMIT 1")
    if not row:
        raise ApiError("No elections found in the database", 404)
    return row["election_id"]


def party_names():
    names = {r["abbreviation"]: r["party_name"] for r in query("SELECT abbreviation, party_name FROM parties")}
    names.update(PARTY_NAMES)
    return names


def turnout(cast, reg):
    return round(100.0 * cast / reg, 2) if reg else 0.0


def totals(eid):
    r = one("""SELECT COALESCE(SUM(registered_voters),0) AS registered, COALESCE(SUM(valid_votes),0) AS valid_votes,
                      COALESCE(SUM(rejected_ballots),0) AS rejected, COALESCE(SUM(ballots_cast),0) AS ballots_cast,
                      COUNT(*) AS stations
               FROM v_station_summary WHERE election_id = %s""", (eid,))
    r["turnout_pct"] = turnout(r["ballots_cast"], r["registered"])
    r["constituencies"] = one("SELECT COUNT(DISTINCT constituency_id) AS n FROM candidates WHERE election_id=%s", (eid,))["n"]
    return r


RANKED = """WITH ranked AS (
    SELECT v.*,
           ROW_NUMBER() OVER (PARTITION BY election_id, constituency_id ORDER BY votes DESC) AS rnk,
           SUM(votes)   OVER (PARTITION BY election_id, constituency_id) AS total_valid
    FROM v_constituency_votes v WHERE election_id = %s
)"""


def parties_summary(eid, tot):
    names = party_names()
    votes = query("SELECT party, SUM(votes) AS votes FROM v_constituency_votes WHERE election_id=%s GROUP BY party ORDER BY votes DESC", (eid,))
    seats = {r["party"]: r["seats"] for r in query(RANKED + " SELECT party, COUNT(*) AS seats FROM ranked WHERE rnk = 1 GROUP BY party", (eid,))}
    valid = tot["valid_votes"] or 1
    out = []
    for r in votes:
        s = seats.get(r["party"], 0)
        out.append(dict(party=r["party"], name=names.get(r["party"], r["party"]), votes=r["votes"],
                        share=round(100.0 * r["votes"] / valid, 2), seats=s,
                        seat_share=round(100.0 * s / tot["constituencies"], 2) if tot["constituencies"] else 0))
    return out


def regions_summary(eid):
    rows = query("""SELECT rg.region_id, rg.region_name AS region, COUNT(DISTINCT co.constituency_id) AS constituencies,
                           SUM(s.registered_voters) AS registered, SUM(s.ballots_cast) AS ballots_cast,
                           SUM(s.rejected_ballots) AS rejected
                    FROM v_station_summary s
                    JOIN constituencies co ON co.constituency_id = s.constituency_id
                    JOIN regions rg ON rg.region_id = co.region_id
                    WHERE s.election_id = %s GROUP BY rg.region_id, rg.region_name""", (eid,))
    for r in rows:
        r["turnout_pct"] = turnout(r["ballots_cast"], r["registered"])
    rows.sort(key=lambda r: -r["turnout_pct"])
    return rows


def closest_races(eid, limit=5):
    return query(RANKED + """
        SELECT co.constituency_name AS constituency, rg.region_name AS region,
               w.full_name AS winner, w.party AS winner_party, ru.full_name AS runner_up, ru.party AS runner_up_party,
               w.votes AS winner_votes, ru.votes AS runner_up_votes, w.votes - ru.votes AS margin_votes,
               ROUND(100.0 * (w.votes - ru.votes) / w.total_valid, 2) AS margin_pct
        FROM ranked w
        JOIN ranked ru ON ru.election_id = w.election_id AND ru.constituency_id = w.constituency_id AND ru.rnk = 2
        JOIN constituencies co ON co.constituency_id = w.constituency_id
        JOIN regions rg ON rg.region_id = co.region_id
        WHERE w.rnk = 1 ORDER BY margin_pct, co.constituency_name LIMIT %s""", (eid, limit))


def tier(pct):
    return 1 if pct > 82 else 2 if pct >= 80 else 3 if pct >= 75 else 4


# ------------------------------------------------------------------ pages
PAGES = {"/": "dashboard.html", "/constituencies": "constituencies.html",
         "/analysis": "analysis.html", "/data-entry": "data_entry.html",
         "/polling-stations": "polling_stations.html", "/candidates": "candidates.html",
         "/political-parties": "political_parties.html"}


def make_page_route(fname):
    def view():
        return send_from_directory(os.path.join(BASE, "pages"), fname)
    view.__name__ = "page_" + fname.replace(".", "_")
    return view


for path, fname in PAGES.items():
    app.add_url_rule(path, view_func=make_page_route(fname))


# ------------------------------------------------------------------ API
@app.get("/api/health")
def health():
    r = one("SELECT (SELECT COUNT(*) FROM constituencies) AS constituencies, (SELECT COUNT(*) FROM polling_stations) AS polling_stations, "
            "(SELECT COUNT(*) FROM candidates) AS candidates, (SELECT COUNT(*) FROM results) AS results")
    return jsonify(status="ok", **r)


@app.get("/api/elections")
def elections():
    rows = query("SELECT election_id AS id, election_year AS year, election_type AS type FROM elections ORDER BY election_year DESC, election_id DESC")
    for r in rows:
        r["label"] = "%s %s Election" % (r["year"], r["type"])
    return jsonify(rows)


@app.get("/api/dashboard")
def dashboard():
    eid = election_id()
    tot = totals(eid)
    parties = parties_summary(eid, tot)
    lead = parties[0] if parties else None
    return jsonify(election_id=eid, totals=tot, parties=parties, regions=regions_summary(eid),
                   closest=closest_races(eid, 5),
                   majority=bool(lead and lead["seats"] * 2 > tot["constituencies"]),
                   leader=lead["party"] if lead else None)


@app.get("/api/analysis")
def analysis():
    eid = election_id()
    tot = totals(eid)
    regions = regions_summary(eid)
    base_id = request.args.get("baseline_id", type=int)
    base = {}
    if base_id and base_id != eid:
        base = {r["region_id"]: r["turnout_pct"] for r in regions_summary(base_id)}
    for r in regions:
        r["tier"] = tier(r["turnout_pct"])
        r["change_pts"] = round(r["turnout_pct"] - base[r["region_id"]], 2) if r["region_id"] in base else None
    parties = parties_summary(eid, tot)
    # region x party: votes and seats
    rv = query("""SELECT co.region_id, v.party, SUM(v.votes) AS votes FROM v_constituency_votes v
                  JOIN constituencies co ON co.constituency_id = v.constituency_id
                  WHERE v.election_id = %s GROUP BY co.region_id, v.party""", (eid,))
    rs = query(RANKED + """ SELECT co.region_id, r.party, COUNT(*) AS seats FROM ranked r
                  JOIN constituencies co ON co.constituency_id = r.constituency_id
                  WHERE r.rnk = 1 GROUP BY co.region_id, r.party""", (eid,))
    by = {}
    for r in regions:
        by[r["region_id"]] = dict(region=r["region"], npp_votes=0, ndc_votes=0, other_votes=0,
                                  npp_seats=0, ndc_seats=0, other_seats=0, turnout_pct=r["turnout_pct"],
                                  constituencies=r["constituencies"])
    for x in rv:
        d = by.get(x["region_id"])
        if d:
            k = "npp_votes" if x["party"] == "NPP" else "ndc_votes" if x["party"] == "NDC" else "other_votes"
            d[k] += x["votes"]
    for x in rs:
        d = by.get(x["region_id"])
        if d:
            k = "npp_seats" if x["party"] == "NPP" else "ndc_seats" if x["party"] == "NDC" else "other_seats"
            d[k] += x["seats"]
    party_regions = []
    for d in by.values():
        two = d["npp_votes"] + d["ndc_votes"]
        d["npp_two_party_pct"] = round(100.0 * d["npp_votes"] / two, 1) if two else None
        party_regions.append(d)
    party_regions.sort(key=lambda d: -(d["npp_two_party_pct"] or 0))
    margin = None
    if len(parties) >= 2:
        diff = parties[0]["votes"] - parties[1]["votes"]
        margin = dict(first=parties[0]["party"], second=parties[1]["party"], votes=diff,
                      pct_points=round(parties[0]["share"] - parties[1]["share"], 2))
    national_change = None
    if base:
        national_change = round(tot["turnout_pct"] - totals(base_id)["turnout_pct"], 2)
    return jsonify(election_id=eid, baseline_id=base_id if base else None, totals=tot, regions=regions,
                   parties=parties, party_regions=party_regions, margin=margin,
                   national_change_pts=national_change)



@app.get("/api/export/constituencies.csv")
def export_constituencies():
    eid = election_id()
    rows = query("""
        WITH ranked AS (
          SELECT v.*, ROW_NUMBER() OVER (PARTITION BY election_id, constituency_id ORDER BY votes DESC) AS rnk,
                 SUM(votes) OVER (PARTITION BY election_id, constituency_id) AS total_valid
          FROM v_constituency_votes v WHERE election_id = %s),
        margins AS (
          SELECT w.constituency_id, w.party AS winner_party, w.votes - ru.votes AS margin_votes,
                 ROUND(100.0 * (w.votes - ru.votes) / w.total_valid, 2) AS margin_pct
          FROM ranked w JOIN ranked ru ON ru.constituency_id = w.constituency_id AND ru.rnk = 2 WHERE w.rnk = 1),
        shares AS (
          SELECT constituency_id,
                 SUM(CASE WHEN party = 'NPP' THEN votes ELSE 0 END) AS npp_votes,
                 SUM(CASE WHEN party = 'NDC' THEN votes ELSE 0 END) AS ndc_votes,
                 SUM(CASE WHEN party NOT IN ('NPP','NDC') THEN votes ELSE 0 END) AS other_votes
          FROM v_constituency_votes WHERE election_id = %s GROUP BY constituency_id),
        turnout AS (
          SELECT constituency_id, COUNT(*) AS stations, SUM(registered_voters) AS registered, SUM(valid_votes) AS valid_votes,
                 SUM(rejected_ballots) AS rejected, SUM(ballots_cast) AS ballots_cast,
                 ROUND(100.0 * SUM(ballots_cast) / SUM(registered_voters), 2) AS turnout_pct
          FROM v_station_summary WHERE election_id = %s GROUP BY constituency_id)
        SELECT co.constituency_code, co.constituency_name, rg.region_name, t.stations, t.registered, t.valid_votes,
               t.rejected, t.ballots_cast, t.turnout_pct, s.npp_votes, s.ndc_votes, s.other_votes,
               m.winner_party, m.margin_votes, m.margin_pct
        FROM constituencies co JOIN regions rg ON rg.region_id = co.region_id
        JOIN turnout t ON t.constituency_id = co.constituency_id JOIN shares s ON s.constituency_id = co.constituency_id
        JOIN margins m ON m.constituency_id = co.constituency_id ORDER BY co.constituency_id""", (eid, eid, eid))
    buf = io.StringIO()
    if rows:
        w = csv.DictWriter(buf, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    return Response(buf.getvalue(), mimetype="text/csv",
                    headers={"Content-Disposition": "attachment; filename=constituencies.csv"})


@app.get("/api/regions")
def regions():
    return jsonify(query("SELECT region_id AS id, region_name AS name FROM regions ORDER BY region_name"))


@app.get("/api/constituencies")
def constituencies():
    eid = election_id()
    rid = request.args.get("region_id", type=int)
    sql = """SELECT co.constituency_id AS id, co.constituency_code AS code, co.constituency_name AS name, co.region_id
             FROM constituencies co WHERE EXISTS (SELECT 1 FROM candidates c WHERE c.constituency_id = co.constituency_id AND c.election_id = %s)"""
    params = [eid]
    if rid:
        sql += " AND co.region_id = %s"
        params.append(rid)
    return jsonify(query(sql + " ORDER BY co.constituency_name", params))


@app.get("/api/constituency/<int:cid>")
def constituency(cid):
    eid = election_id()
    co = one("""SELECT co.constituency_id AS id, co.constituency_code AS code, co.constituency_name AS name,
                       rg.region_id, rg.region_name AS region FROM constituencies co JOIN regions rg ON rg.region_id = co.region_id
                WHERE co.constituency_id = %s""", (cid,))
    if not co:
        raise ApiError("Constituency not found", 404)
    t = one("""SELECT COUNT(*) AS stations, COALESCE(SUM(registered_voters),0) AS registered, COALESCE(SUM(valid_votes),0) AS valid_votes,
                      COALESCE(SUM(rejected_ballots),0) AS rejected, COALESCE(SUM(ballots_cast),0) AS ballots_cast
               FROM v_station_summary WHERE constituency_id = %s AND election_id = %s""", (cid, eid))
    t["turnout_pct"] = turnout(t["ballots_cast"], t["registered"])
    t["stations_total"] = one("SELECT COUNT(*) AS n FROM polling_stations WHERE constituency_id = %s", (cid,))["n"]
    t["rejected_pct"] = round(100.0 * t["rejected"] / t["ballots_cast"], 2) if t["ballots_cast"] else 0
    names = party_names()
    cands = query("""SELECT candidate_id, full_name AS name, party, votes FROM v_constituency_votes
                     WHERE constituency_id = %s AND election_id = %s ORDER BY votes DESC, full_name""", (cid, eid))
    for c in cands:
        c["party_name"] = names.get(c["party"], c["party"])
        c["share"] = round(100.0 * c["votes"] / t["valid_votes"], 2) if t["valid_votes"] else 0
    margin = None
    if len(cands) >= 2:
        d = cands[0]["votes"] - cands[1]["votes"]
        margin = dict(votes=d, pct=round(100.0 * d / t["valid_votes"], 2) if t["valid_votes"] else 0,
                      winner=cands[0]["name"], runner_up=cands[1]["name"])
    return jsonify(constituency=co, totals=t, candidates=cands, margin=margin)


@app.get("/api/stations")
def stations():
    cid = request.args.get("constituency_id", type=int)
    if not cid:
        raise ApiError("constituency_id is required")
    return jsonify(query("SELECT station_id AS id, station_code AS code, station_name AS name FROM polling_stations WHERE constituency_id = %s ORDER BY station_code", (cid,)))


@app.get("/api/polling-stations")
def polling_stations():
    """Search station records with their constituency, region, and election return."""
    eid = election_id()
    rid = request.args.get("region_id", type=int)
    cid = request.args.get("constituency_id", type=int)
    q = (request.args.get("q") or "").strip()[:100]
    page = max(1, request.args.get("page", default=1, type=int) or 1)
    page_size = min(100, max(1, request.args.get("page_size", default=25, type=int) or 25))
    where = ["1=1"]
    params = []
    if rid:
        where.append("rg.region_id = %s")
        params.append(rid)
    if cid:
        where.append("co.constituency_id = %s")
        params.append(cid)
    if q:
        like = "%" + q + "%"
        where.append("(ps.station_code LIKE %s OR ps.station_name LIKE %s OR co.constituency_name LIKE %s OR rg.region_name LIKE %s)")
        params.extend([like] * 4)
    clause = " AND ".join(where)
    total = one("""SELECT COUNT(*) AS n FROM polling_stations ps
                  JOIN constituencies co ON co.constituency_id = ps.constituency_id
                  JOIN regions rg ON rg.region_id = co.region_id WHERE """ + clause, params)["n"]
    summary = one("""SELECT COUNT(s.station_id) AS stations_with_returns,
                          ROUND(AVG(s.turnout_pct), 2) AS average_turnout
                   FROM polling_stations ps
                   JOIN constituencies co ON co.constituency_id = ps.constituency_id
                   JOIN regions rg ON rg.region_id = co.region_id
                   LEFT JOIN v_station_summary s ON s.station_id = ps.station_id AND s.election_id = %s
                   WHERE """ + clause, [eid] + params)
    rows = query("""SELECT ps.station_id AS id, ps.station_code AS code, ps.station_name AS name,
                         co.constituency_id, co.constituency_code, co.constituency_name AS constituency,
                         rg.region_id, rg.region_name AS region,
                         s.registered_voters, s.valid_votes, s.rejected_ballots,
                         s.ballots_cast, s.turnout_pct
                  FROM polling_stations ps
                  JOIN constituencies co ON co.constituency_id = ps.constituency_id
                  JOIN regions rg ON rg.region_id = co.region_id
                  LEFT JOIN v_station_summary s ON s.station_id = ps.station_id AND s.election_id = %s
                  WHERE """ + clause + " ORDER BY ps.station_code LIMIT %s OFFSET %s",
                  [eid] + params + [page_size, (page - 1) * page_size])
    return jsonify(rows=rows, total=total, summary=summary, page=page, page_size=page_size, pages=(total + page_size - 1) // page_size)


@app.get("/api/candidates")
def candidates():
    eid = election_id()
    rid = request.args.get("region_id", type=int)
    cid = request.args.get("constituency_id", type=int)
    pid = request.args.get("party_id", type=int)
    independent = request.args.get("party") == "IND"
    q = (request.args.get("q") or "").strip()[:100]
    where = ["c.election_id = %s"]
    params = [eid]
    if rid:
        where.append("co.region_id = %s")
        params.append(rid)
    if cid:
        where.append("c.constituency_id = %s")
        params.append(cid)
    if independent:
        where.append("c.party_id IS NULL")
    elif pid:
        where.append("c.party_id = %s")
        params.append(pid)
    if q:
        like = "%" + q + "%"
        where.append("(c.full_name LIKE %s OR co.constituency_name LIKE %s OR co.constituency_code LIKE %s OR p.party_name LIKE %s OR p.abbreviation LIKE %s)")
        params.extend([like] * 5)
    rows = query("""SELECT c.candidate_id AS id, c.full_name AS name,
                          COALESCE(p.party_name, 'Independent Candidates') AS party_name,
                          COALESCE(p.abbreviation, 'IND') AS party,
                          co.constituency_id, co.constituency_code, co.constituency_name AS constituency,
                          rg.region_id, rg.region_name AS region, COALESCE(SUM(r.votes), 0) AS votes
                   FROM candidates c
                   JOIN constituencies co ON co.constituency_id = c.constituency_id
                   JOIN regions rg ON rg.region_id = co.region_id
                   LEFT JOIN parties p ON p.party_id = c.party_id
                   LEFT JOIN results r ON r.candidate_id = c.candidate_id
                   WHERE """ + " AND ".join(where) + " GROUP BY c.candidate_id, c.full_name, p.party_name, p.abbreviation, co.constituency_id, co.constituency_code, co.constituency_name, rg.region_id, rg.region_name ORDER BY votes DESC, c.full_name",
                  params)
    return jsonify(rows=rows, total=len(rows))


@app.get("/api/parties")
def political_parties():
    eid = election_id()
    rows = query("""SELECT p.party_id AS id, p.party_name AS name, p.abbreviation,
                          COUNT(DISTINCT c.candidate_id) AS candidates,
                          COALESCE(SUM(cv.votes), 0) AS votes
                   FROM parties p
                   LEFT JOIN candidates c ON c.party_id = p.party_id AND c.election_id = %s
                   LEFT JOIN (SELECT candidate_id, SUM(votes) AS votes FROM results GROUP BY candidate_id) cv
                     ON cv.candidate_id = c.candidate_id
                   GROUP BY p.party_id, p.party_name, p.abbreviation ORDER BY votes DESC, p.party_name""", (eid,))
    seats = {r["party"]: r["seats"] for r in query(RANKED + " SELECT party, COUNT(*) AS seats FROM ranked WHERE rnk=1 GROUP BY party", (eid,))}
    for r in rows:
        r["seats"] = seats.get(r["abbreviation"], 0)
    independents = one("""SELECT COUNT(*) AS candidates, COALESCE(SUM(cv.votes),0) AS votes
                          FROM candidates c LEFT JOIN (SELECT candidate_id, SUM(votes) AS votes FROM results GROUP BY candidate_id) cv
                          ON cv.candidate_id = c.candidate_id WHERE c.election_id=%s AND c.party_id IS NULL""", (eid,))
    if independents["candidates"]:
        rows.append(dict(id=None, name="Independent Candidates", abbreviation="IND",
                         candidates=independents["candidates"], votes=independents["votes"],
                         seats=seats.get("IND", 0)))
    total_votes = sum(r["votes"] for r in rows) or 1
    for r in rows:
        r["vote_share"] = round(100.0 * r["votes"] / total_votes, 2)
    return jsonify(rows=rows, total_votes=total_votes)


def station_context(sid, eid, conn=None):
    st = one("""SELECT ps.station_id AS id, ps.station_code AS code, ps.station_name AS name, ps.constituency_id,
                       co.constituency_code, co.constituency_name, rg.region_name AS region
                FROM polling_stations ps JOIN constituencies co ON co.constituency_id = ps.constituency_id
                JOIN regions rg ON rg.region_id = co.region_id WHERE ps.station_id = %s""", (sid,), conn)
    if not st:
        raise ApiError("Polling station not found", 404)
    return st


@app.get("/api/station/<int:sid>")
def station(sid):
    eid = election_id()
    st = station_context(sid, eid)
    ret = one("SELECT registered_voters, rejected_ballots FROM station_returns WHERE station_id=%s AND election_id=%s", (sid, eid))
    names = party_names()
    cands = query("""SELECT c.candidate_id, c.full_name AS name, COALESCE(p.abbreviation,'IND') AS party,
                            COALESCE(r.votes, 0) AS votes
                     FROM candidates c LEFT JOIN parties p ON p.party_id = c.party_id
                     LEFT JOIN results r ON r.candidate_id = c.candidate_id AND r.station_id = %s
                     WHERE c.constituency_id = %s AND c.election_id = %s
                     ORDER BY c.candidate_id""", (sid, st["constituency_id"], eid))
    for c in cands:
        c["party_name"] = names.get(c["party"], c["party"])
    return jsonify(station=st, election_id=eid, has_return=bool(ret),
                   registered_voters=ret["registered_voters"] if ret else 0,
                   rejected_ballots=ret["rejected_ballots"] if ret else 0, candidates=cands)


def as_int(v, label, minimum=0):
    if isinstance(v, bool) or v is None or v == "":
        raise ApiError("%s must be a whole number" % label)
    try:
        n = int(v)
        if float(v) != n:
            raise ValueError
    except (TypeError, ValueError):
        raise ApiError("%s must be a whole number" % label)
    if n < minimum:
        raise ApiError("%s cannot be below %d" % (label, minimum))
    if n > 100_000_000:
        raise ApiError("%s is too large" % label)
    return n


@app.post("/api/station/<int:sid>")
def save_station(sid):
    body = request.get_json(silent=True) or {}
    eid = as_int(body.get("election_id"), "Election", 1)
    reg = as_int(body.get("registered_voters"), "Registered voters", 1)
    rej = as_int(body.get("rejected_ballots"), "Rejected ballots", 0)
    items = body.get("votes")
    if not isinstance(items, list) or not items:
        raise ApiError("Votes for every candidate are required")
    votes = {}
    for it in items:
        cand = as_int(it.get("candidate_id"), "Candidate", 1)
        if cand in votes:
            raise ApiError("A candidate appears twice")
        votes[cand] = as_int(it.get("votes"), "Votes", 0)
    conn = pool().get_connection()
    try:
        conn.autocommit = False
        st = station_context(sid, eid, conn)
        if not one("SELECT 1 AS x FROM elections WHERE election_id=%s", (eid,), conn):
            raise ApiError("Election not found", 404)
        valid_ids = {r["candidate_id"] for r in query(
            "SELECT candidate_id FROM candidates WHERE constituency_id=%s AND election_id=%s", (st["constituency_id"], eid), conn)}
        if set(votes) != valid_ids:
            raise ApiError("Votes must be given for exactly the candidates standing in %s" % st["constituency_name"])
        valid = sum(votes.values())
        if rej > reg:
            raise ApiError("Rejected ballots (%d) cannot exceed registered voters (%d)" % (rej, reg))
        if valid + rej > reg:
            raise ApiError("Votes plus rejected ballots (%d) cannot exceed registered voters (%d)" % (valid + rej, reg))
        cur = conn.cursor()
        cur.execute("""INSERT INTO station_returns (station_id, election_id, registered_voters, rejected_ballots)
                       VALUES (%s,%s,%s,%s)
                       ON DUPLICATE KEY UPDATE registered_voters = VALUES(registered_voters), rejected_ballots = VALUES(rejected_ballots)""",
                    (sid, eid, reg, rej))
        cur.executemany("""INSERT INTO results (station_id, candidate_id, votes) VALUES (%s,%s,%s)
                           ON DUPLICATE KEY UPDATE votes = VALUES(votes)""",
                        [(sid, c, v) for c, v in votes.items()])
        cur.close()
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.autocommit = True
        conn.close()
    cast = valid + rej
    log.info("saved station %s election %s: reg=%s valid=%s rej=%s", sid, eid, reg, valid, rej)
    return jsonify(saved=True, station=st["code"], valid_votes=valid, ballots_cast=cast, turnout_pct=turnout(cast, reg))


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
