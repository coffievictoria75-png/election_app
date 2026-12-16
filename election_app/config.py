"""Database settings loaded from environment variables or a local .env file."""
import os

from dotenv import load_dotenv

load_dotenv()

DB_HOST = os.environ.get("DB_HOST", "127.0.0.1")
DB_PORT = int(os.environ.get("DB_PORT", "3306"))
DB_USER = os.environ.get("DB_USER", "root")
DB_PASSWORD = os.environ.get("DB_PASSWORD", "maxwellKojo@01")
DB_NAME = os.environ.get("DB_NAME", "election_db")
