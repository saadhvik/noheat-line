import os

from psycopg_pool import ConnectionPool

URL = os.environ.get("DATABASE_URL", "postgresql://noheat:noheat@127.0.0.1:5434/noheat")


def pool(size: int = 8, url: str = URL) -> ConnectionPool:
    return ConnectionPool(url, min_size=1, max_size=size, open=True)
