# Election Results App (Group 10)

A small Flask back-end that serves seven election research screens and connects them to the MySQL database `election_db`.

## What it does

| Page | Address | Reads from the database |
|---|---|---|
| Dashboard | http://127.0.0.1:5000/ | national totals, votes and seats by party, turnout by region, five closest races |
| Constituency results | /constituencies | any constituency: candidates, votes, shares, turnout, margin (linked region and constituency dropdowns) |
| Voting pattern analysis | /analysis | turnout for all 16 regions, party performance, regional comparison |
| Data entry | /data-entry | loads any polling station and **saves** its registered voters, rejected ballots and candidate votes |
| Polling stations | /polling-stations | searchable, paginated station register with constituency, region and return totals |
| Candidates | /candidates | filterable candidate list with party, constituency and vote totals |
| Political parties | /political-parties | party vote share, candidate counts and seats won |

"Results" opens the Constituencies page. Select a polling station code in the station register to open it in Data Entry.

## One-time setup (Windows)

1. **Install Python 3.10 or newer** from python.org. On the first installer screen, tick **Add python.exe to PATH**.
2. **Load the database** if you have not already: in MySQL Workbench open `database/election_db_full.sql` and click the lightning bolt. Check that it finishes (275 constituencies, 24,263 stations). **This script drops and rebuilds the `election_db` database. Back it up first if it already contains data you need.**
3. **Unzip this folder**, then open Command Prompt inside it (type `cmd` in the folder's address bar in File Explorer).
4. Install the project dependencies:
   ```
   pip install -r requirements.txt
   ```
5. Copy `.env.example` to `.env`, then edit `DB_PASSWORD` in `.env` with your MySQL password. The app reads this local file when it starts. `.env` is ignored by Git, so the password stays out of tracked project files. You can also set `DB_HOST`, `DB_PORT`, `DB_USER`, or `DB_NAME` there if your MySQL setup differs from the defaults.

## Run it

```
python app.py
```

Then open **http://127.0.0.1:5000** in your browser. Stop the app with Ctrl + C. (Or double-click `run.bat`.)

To check the database connection on its own, open http://127.0.0.1:5000/api/health. It should show `"status": "ok"` with the counts 275, 24263, 1160 and 102298.

## Before you test saving

The Data Entry page changes real rows. Take a backup first (change the path as you like):

```
mysqldump -u root -p election_db > backup_before_testing.sql
```

To undo test changes, restore station ACC-012-042 to 650 registered, 6 rejected, votes 310 / 285 / 8 / 3, or reload `database/election_db_full.sql`.

## Rules the Save button enforces

- Every number must be a whole number, with no negatives, and registered voters must be at least 1.
- Rejected ballots cannot exceed registered voters.
- Valid votes plus rejected ballots cannot exceed registered voters.
- Votes must be given for exactly the candidates standing in that station's constituency.
- A save either writes everything or nothing. Nothing is half-saved.

## Troubleshooting

| Problem | Fix |
|---|---|
| `Access denied for user 'root'` | Check `DB_USER` and set `DB_PASSWORD` in the same terminal where you start the app. |
| `Can't connect to MySQL server` | MySQL is not running. In an administrator Command Prompt run `net start MySQL80`. |
| `Unknown database 'election_db'` | Load `database/election_db_full.sql` first. |
| `'python' is not recognized` | Reinstall Python and tick "Add python.exe to PATH". |
| `Address already in use` | Another program uses port 5000. Close it, or change the port on the last line of `app.py`. |
| Pages look plain or icons show as words | The pages load Tailwind and Google Fonts from the internet. Connect to the internet and refresh. |
| Dropdown shows only "2024 Parliamentary Election" and "No baseline election loaded" | Correct: only one election is stored. The "Change vs baseline" column shows n/a until a second election is added. |

## Files

- `app.py`: the server and all data endpoints (`/api/...`)
- `config.py`: database settings
- `pages/`: the seven HTML pages
- `static/js/`: the scripts that fill each page from the API
- `database/election_db_full.sql`: the full database script
