import psycopg
from psycopg.rows import dict_row


CONNECTION_OPTIONS = {
    'connect_timeout': 8,
    'row_factory': dict_row,
    'options': '-c timezone=UTC',
}


def connect():
    # libpq 读取 PGHOST/PGSERVICE、SSL 选项和本机密码文件。
    return psycopg.connect(**CONNECTION_OPTIONS)


def create_pool():
    from psycopg_pool import ConnectionPool

    return ConnectionPool(
        kwargs={**CONNECTION_OPTIONS, 'connect_timeout': 12},
        min_size=2,
        max_size=8,
        timeout=20,
        check=ConnectionPool.check_connection,
        open=False,
    )
